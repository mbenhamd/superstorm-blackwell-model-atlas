"""Itérateur de datasets GuideLLM qui diffuse les lignes sans les précharger.

GuideLLM 0.8.1 construit un ``DatasetsIterator`` qui matérialise toutes les
lignes dans ``precache``. Sur les JSONL de plusieurs centaines de mégaoctets
du banc, cette copie reste en mémoire pendant toute la durée du niveau, alors
que le loader PyTorch ne lit chaque ligne qu'une fois. Cette sous-classe
conserve le contrat observable de l'itérateur d'origine — nombre exact de
lignes, erreur explicite en cas de pénurie, répartition par worker et rejeu
d'époque — mais remplace le préchargement par le générateur paresseux.
"""

from __future__ import annotations

import contextlib
import json
import os
from collections.abc import Generator, Iterator
from contextlib import contextmanager
from importlib.metadata import PackageNotFoundError, version
from itertools import islice
from pathlib import Path
from typing import Any, TypeVar
from unittest.mock import patch

import torch
from guidellm.data.deserializers import DatasetDeserializerFactory
from guidellm.data.deserializers.synthetic import SyntheticTextDataset
from guidellm.data.loaders import torch as guidellm_torch
from guidellm.data.loaders.torch import DatasetsIterator
from guidellm.data.schemas import DatasetType
from guidellm.logger import logger
from guidellm.schemas.data.deserializers import FileDataArgs

from datasets import IterableDataset as HuggingFaceIterableDataset

__all__ = [
    "StreamingDatasetsIterator",
    "streaming_request_loader",
]

DataT = TypeVar("DataT")

try:
    _GUIDELLM_VERSION = version("guidellm")
except PackageNotFoundError:  # pragma: no cover - only source checkouts
    _GUIDELLM_VERSION = ""
_LAZY_SYNTHETIC_VERSION = "0.8.1"


class _StreamingJsonlRows:
    """Expose the column metadata used by GuideLLM without building an Arrow table."""

    info = None

    def __init__(self, path: Path) -> None:
        self.path = path
        with path.open(encoding="utf-8") as source:
            self.column_names = list(self._row(source.readline(), 1))

    @staticmethod
    def _row(line: str, number: int) -> dict[str, Any]:
        try:
            row = json.loads(line)
        except ValueError:
            raise ValueError(f"Invalid JSONL at line {number}") from None
        if not isinstance(row, dict) or not row:
            raise ValueError(f"Expected a JSON object at line {number}")
        return row

    def __iter__(self) -> Iterator[dict[str, Any]]:
        with self.path.open(encoding="utf-8") as source:
            for number, line in enumerate(source, start=1):
                yield self._row(line, number)


def _dataset_rows(dataset: Any) -> Iterator[Any]:
    """Let GuideLLM partition valid rows exactly once, including in Torch workers."""
    if isinstance(dataset, HuggingFaceIterableDataset) and torch.utils.data.get_worker_info():
        # Dataset.__iter__ shards in a worker. The public batch iterator bypasses
        # that hook while retaining formatting and distributed source selection.
        for batch in dataset.iter(batch_size=1):
            yield {name: values[0] for name, values in batch.items()}
        return
    yield from dataset


class StreamingDatasetsIterator(DatasetsIterator[DataT]):
    """Itérateur GuideLLM sans préchargement, à contrat identique.

    Les préprocesseurs dépendants des données reçoivent toujours l'ensemble des
    datasets à la construction ; seules les lignes transformées ne sont plus
    conservées. ``precache`` reste ``None`` pour que l'itération passe par
    :meth:`generator`, y compris pendant le rejeu d'une nouvelle époque.
    """

    def __init__(
        self,
        datasets: list[DatasetType],
        data_samples: int,
        preprocessors: list[Any],
        finalizer: Any,
    ):
        self.datasets = datasets
        self.preprocessors = preprocessors
        for preprocessor in self.preprocessors:
            setup_data = getattr(preprocessor, "setup_data", None)
            if setup_data is not None:
                setup_data(datasets=self.datasets)
        self.finalizer = finalizer
        self.data_samples = data_samples
        self.precache: list[Any] | None = None
        # Pour un budget positif, la référence matérialise une fois les
        # ``data_samples`` premiers résultats puis rejoue cette liste à chaque
        # époque. On conserve ce comportement avec un cache borné par le
        # budget, sans matérialiser le dataset complet.
        self._replay_cache: list[DataT] | None = None
        self._stream_file = len(datasets) == 1 and isinstance(datasets[0], _StreamingJsonlRows)
        self._lazy_synthetic = (
            os.getenv("BENCH_STREAM_SYNTHETIC") == "1"
            and _GUIDELLM_VERSION == _LAZY_SYNTHETIC_VERSION
            and bool(self.datasets)
            and all(isinstance(dataset, SyntheticTextDataset) for dataset in self.datasets)
        )
        self.epoch = 0

    def generator(  # noqa: C901
        self,
        max_items: int | None = None,
        modulus: int | None = None,
        offset: int | None = None,
        epoch: int = 0,
    ) -> Iterator[DataT]:
        """Produit les lignes à la demande avec la répartition par worker.

        La sélection d'un worker est ``(index + worker_id) % num_workers`` sur
        l'index zéro-based des résultats valides, comme la répartition du
        préchargement de la référence ; elle ne dépend pas de l'ordre
        d'épuisement des datasets.
        """
        gen_count = 0
        valid_index = 0
        attempt_count = 0
        nonempty_count = 0
        yield_count = 0
        error_count = 0
        fetch_error_count = 0

        with contextlib.suppress(StopIteration):
            dataset_iters = []
            for dataset in self.datasets:
                set_epoch = getattr(dataset, "set_epoch", None)
                if callable(set_epoch):
                    with contextlib.suppress(Exception):
                        set_epoch(epoch)
                dataset_iters.append(_dataset_rows(dataset))

            while max_items is None or gen_count < max_items:
                row_fetched = False
                try:
                    row: list[dict[str, Any]] = [
                        {"dataset": next(dataset_iter)} for dataset_iter in dataset_iters
                    ]
                    attempt_count += 1
                    row_fetched = True
                    gen_count += 1

                    # La référence précharge d'abord les résultats valides,
                    # puis répartit cette liste entre les workers. Pour
                    # reproduire exactement cette répartition sans précharger,
                    # les préprocesseurs et le finalizer passent avant le
                    # filtre de propriété, et l'index est celui des résultats
                    # valides (zéro-based), non celui des lignes brutes.
                    for preprocessor in self.preprocessors:
                        row = preprocessor(row)

                    result = self.finalizer(row)
                    if not result:
                        continue

                    current_index = valid_index
                    valid_index += 1
                    nonempty_count += 1
                    if (
                        modulus is not None
                        and offset is not None
                        and ((current_index + offset) % modulus) != 0
                    ):
                        continue

                    yield result
                    yield_count += 1
                except StopIteration:
                    raise
                except Exception as err:  # noqa: BLE001
                    if self._stream_file:
                        raise
                    error_count += 1
                    if row_fetched:
                        # Une ligne invalide ne consomme pas le budget demandé :
                        # l'itération continue avec la ligne suivante.
                        gen_count -= 1
                    else:
                        # L'échec de lecture est une tentative, pas une ligne
                        # comptée dans le budget ni sélectionnée par ce worker.
                        attempt_count += 1
                        fetch_error_count += 1
                    logger.error(
                        "Skipping data row due to error: {}. "
                        "Check data format and preprocessor configuration.",
                        err,
                    )

        if (
            yield_count == 0
            and nonempty_count == 0
            and (gen_count > 0 or error_count > 0 or fetch_error_count > 0)
        ):
            empty_count = max(gen_count - error_count, 0)
            raise ValueError(
                f"Dataset iterator processed {attempt_count} rows but yielded "
                f"zero results ({error_count} errors; {empty_count} empty). "
                "Check your data and data arguments."
            )

        if max_items is not None and gen_count < max_items:
            raise ValueError(
                f"Requested {max_items} samples, but only {gen_count} "
                "available from the provided datasets."
            )

    def _file_rows(self) -> Iterator[DataT]:
        if self.data_samples > 0:
            yield from self.generator(max_items=self.data_samples, epoch=self.epoch)
            return
        while True:
            rows = self.generator(epoch=self.epoch)
            try:
                first = next(rows)
            except StopIteration:
                raise ValueError("Cannot replay an empty JSONL dataset") from None
            yield first
            yield from rows

    def __iter__(self) -> Iterator[DataT]:
        """Itère sans préchargement, en respectant la répartition PyTorch.

        Avec un budget positif, les résultats de la première époque sont
        mémorisés puis rejoués, comme la liste ``precache`` de la référence.
        Sans budget, chaque époque repart du générateur, toujours sans
        matérialiser le dataset.
        """
        worker_info = torch.utils.data.get_worker_info()
        worker_modulus = worker_info.num_workers if worker_info is not None else 1
        worker_index = worker_info.id if worker_info is not None else 0
        if self._stream_file:
            # Shard the continuous sequence, not each epoch independently. For
            # three rows and two workers, worker 1 owns row zero on pass two.
            yield from islice(self._file_rows(), worker_index, None, worker_modulus)
            return
        if self.data_samples > 0:
            if self._lazy_synthetic and self._replay_cache is None:
                # Ne publier le cache qu'après la dernière ligne. Une époque
                # interrompue rejoue la même graine sans doubler son préfixe.
                cache: list[DataT] = []
                for index, item in enumerate(self.generator(max_items=self.data_samples, epoch=0)):
                    cache.append(item)
                    if (index + worker_index) % worker_modulus == 0:
                        yield item
                self._replay_cache = cache
                return
            if self._replay_cache is None:
                self._replay_cache = list(
                    self.generator(max_items=self.data_samples, epoch=self.epoch)
                )
            for index, item in enumerate(self._replay_cache):
                if (index + worker_index) % worker_modulus == 0:
                    yield item
            return
        # Comme la référence, zéro signifie « toutes les lignes » : le
        # préchargement est désactivé et le générateur n'est pas plafonné.
        yield from self.generator(
            max_items=None,
            modulus=worker_modulus,
            offset=worker_index,
            epoch=self.epoch,
        )


@contextmanager
def streaming_request_loader() -> Generator[None]:
    """Scope both class replacements to this benchmark, including on failure."""
    original = DatasetDeserializerFactory.deserialize

    def deserialize(config: Any, processor_factory: Any, random_seed: int) -> Any:
        if (
            isinstance(config, FileDataArgs)
            and config.kind == "json_file"
            and config.path.suffix.lower() == ".jsonl"
            and not config.load_kwargs
        ):
            return _StreamingJsonlRows(config.path)
        return original(config=config, processor_factory=processor_factory, random_seed=random_seed)

    with (
        patch.object(guidellm_torch, "DatasetsIterator", StreamingDatasetsIterator),
        patch.object(DatasetDeserializerFactory, "deserialize", staticmethod(deserialize)),
    ):
        yield
