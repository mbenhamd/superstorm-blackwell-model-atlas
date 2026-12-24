"""Tests de l'itérateur de datasets streaming et de son point de patch."""

from __future__ import annotations

from collections.abc import Iterator
from itertools import islice
from pathlib import Path
from typing import Any, cast

import pytest
import torch
from guidellm.benchmark.schemas.accumulator import GenerativeBenchmarkTimings
from guidellm.data.deserializers import DatasetDeserializerFactory
from guidellm.data.loaders import torch as guidellm_torch
from guidellm.data.loaders.torch import DatasetsIterator
from guidellm.schemas.data.deserializers import FileDataArgs

import apps.engine.infra.guidellm_streaming as streaming_module
from apps.engine.infra.guidellm_measurement_window import bounded_measurement_window
from apps.engine.infra.guidellm_streaming import (
    StreamingDatasetsIterator,
    streaming_request_loader,
)


class CountingDataset:
    """Dataset itérable qui compte les lignes effectivement consommées."""

    def __init__(self, values: list[Any]):
        self.values = values
        self.consumed = 0

    def __iter__(self) -> Iterator[Any]:
        for value in self.values:
            self.consumed += 1
            yield value


def finalizer(row: list[dict[str, Any]]) -> Any:
    """Extrait la valeur du dataset, comme le finalizer GuideLLM."""
    return row[0]["dataset"]


def iterator(*datasets: Any, samples: int = 3) -> StreamingDatasetsIterator:
    return StreamingDatasetsIterator(
        datasets=list(datasets),
        data_samples=samples,
        preprocessors=[],
        finalizer=finalizer,
    )


def test_construction_does_not_consume_the_dataset() -> None:
    dataset = CountingDataset([1, 2, 3])

    StreamingDatasetsIterator(
        datasets=[cast(Any, dataset)],
        data_samples=3,
        preprocessors=[],
        finalizer=finalizer,
    )

    assert dataset.consumed == 0


def test_no_precache_is_materialized() -> None:
    built = iterator(CountingDataset([1, 2, 3]))

    assert built.precache is None


def test_iteration_yields_every_requested_row() -> None:
    built = iterator(CountingDataset([1, 2, 3]))

    assert list(built) == [1, 2, 3]


def test_positive_budget_replays_the_first_epoch_sequence() -> None:
    dataset = CountingDataset([1, 2, 3])
    built = iterator(dataset)

    assert list(built) == [1, 2, 3]
    assert dataset.consumed == 3
    assert list(built) == [1, 2, 3]
    assert dataset.consumed == 3
    assert built.precache is None


def test_synthetic_budget_is_generated_lazily_and_replayed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class SyntheticTextDataset(CountingDataset):
        pass

    monkeypatch.setattr(streaming_module, "SyntheticTextDataset", SyntheticTextDataset)
    monkeypatch.setenv("BENCH_STREAM_SYNTHETIC", "1")
    monkeypatch.setattr(streaming_module, "_GUIDELLM_VERSION", "0.8.1")
    dataset = SyntheticTextDataset([1, 2, 3])
    built = iterator(dataset)

    first = iter(built)
    assert next(first) == 1
    assert dataset.consumed == 1
    assert list(first) == [2, 3]
    assert dataset.consumed == 3
    assert list(built) == [1, 2, 3]
    assert dataset.consumed == 3


def test_synthetic_lazy_path_is_version_gated(monkeypatch: pytest.MonkeyPatch) -> None:
    class SyntheticTextDataset(CountingDataset):
        pass

    monkeypatch.setattr(streaming_module, "SyntheticTextDataset", SyntheticTextDataset)
    monkeypatch.setenv("BENCH_STREAM_SYNTHETIC", "1")
    monkeypatch.setattr(streaming_module, "_GUIDELLM_VERSION", "0.8.2")
    dataset = SyntheticTextDataset([1, 2, 3])
    built = iterator(dataset)

    first = iter(built)
    assert next(first) == 1
    assert dataset.consumed == 3


def test_synthetic_interruption_does_not_duplicate_a_partial_cache(monkeypatch):
    monkeypatch.setattr(streaming_module, "SyntheticTextDataset", CountingDataset)
    monkeypatch.setenv("BENCH_STREAM_SYNTHETIC", "1")
    dataset = CountingDataset([1, 2, 3])
    built = iterator(dataset)
    assert next(iter(built)) == 1
    assert dataset.consumed == 1
    built.set_epoch(1)
    assert list(built) == [1, 2, 3]
    assert list(built) == [1, 2, 3]
    assert dataset.consumed == 4


def test_unbounded_load_restarts_from_the_generator_each_epoch() -> None:
    dataset = CountingDataset([1, 2, 3])
    built = iterator(dataset, samples=0)

    assert list(built) == [1, 2, 3]
    assert dataset.consumed == 3
    assert list(built) == [1, 2, 3]
    assert dataset.consumed == 6


def test_shortage_raises_the_guidellm_error() -> None:
    built = iterator(CountingDataset([1, 2]), samples=3)

    with pytest.raises(ValueError, match="Requested 3 samples, but only 2"):
        list(built)


def test_empty_results_raise_the_guidellm_error() -> None:
    built = StreamingDatasetsIterator(
        datasets=[cast(Any, CountingDataset([1]))],
        data_samples=1,
        preprocessors=[],
        finalizer=lambda row: None,
    )

    with pytest.raises(ValueError, match="yielded zero results"):
        list(built)


def test_worker_split_is_zero_based_and_disjoint(monkeypatch: pytest.MonkeyPatch) -> None:
    class WorkerInfo:
        num_workers = 2
        id = 1

    monkeypatch.setattr(torch.utils.data, "get_worker_info", lambda: WorkerInfo())
    built = iterator(CountingDataset([1, 2, 3, 4, 5, 6]), samples=6)

    assert list(built) == [2, 4, 6]


def test_zero_samples_streams_every_row_like_the_reference() -> None:
    built = iterator(CountingDataset([1, 2, 3]), samples=0)

    assert list(built) == [1, 2, 3]


def test_single_worker_gets_everything(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(torch.utils.data, "get_worker_info", lambda: None)
    built = iterator(CountingDataset([1, 2, 3]))

    assert list(built) == [1, 2, 3]


def test_worker_without_owned_rows_does_not_raise(monkeypatch: pytest.MonkeyPatch) -> None:
    class WorkerInfo:
        num_workers = 2
        id = 1

    monkeypatch.setattr(torch.utils.data, "get_worker_info", lambda: WorkerInfo())
    built = iterator(CountingDataset([1]), samples=1)

    assert list(built) == []


def test_failed_row_does_not_shift_worker_ownership(monkeypatch: pytest.MonkeyPatch) -> None:
    class WorkerInfo:
        num_workers = 2
        id = 0

    def finalizer_with_one_failure(row: list[dict[str, Any]]) -> Any:
        value = row[0]["dataset"]
        if value == 1:
            raise RuntimeError("ligne invalide")
        return value

    def build() -> StreamingDatasetsIterator:
        return StreamingDatasetsIterator(
            datasets=[cast(Any, CountingDataset([1, 2, 3, 4, 5, 6, 7, 8]))],
            data_samples=7,
            preprocessors=[],
            finalizer=finalizer_with_one_failure,
        )

    monkeypatch.setattr(torch.utils.data, "get_worker_info", lambda: WorkerInfo())
    assert list(build()) == [2, 4, 6, 8]

    WorkerInfo.id = 1
    assert list(build()) == [3, 5, 7]


def test_streaming_context_swaps_and_restores_the_iterator() -> None:
    original = guidellm_torch.DatasetsIterator

    with streaming_request_loader():
        assert guidellm_torch.DatasetsIterator is StreamingDatasetsIterator

    assert guidellm_torch.DatasetsIterator is original


def test_streaming_context_restores_on_error() -> None:
    original = guidellm_torch.DatasetsIterator

    with pytest.raises(RuntimeError):
        with streaming_request_loader():
            raise RuntimeError("boom")

    assert guidellm_torch.DatasetsIterator is original


def test_streaming_iterator_keeps_the_parent_contract() -> None:
    assert issubclass(StreamingDatasetsIterator, DatasetsIterator)


def test_failed_rows_do_not_consume_the_requested_budget() -> None:
    def finalizer_with_one_failure(row: list[dict[str, Any]]) -> Any:
        value = row[0]["dataset"]
        if value == 1:
            raise RuntimeError("ligne invalide")
        return value

    built = StreamingDatasetsIterator(
        datasets=[cast(Any, CountingDataset([1, 2, 3]))],
        data_samples=2,
        preprocessors=[],
        finalizer=finalizer_with_one_failure,
    )

    assert list(built) == [2, 3]


def test_all_processing_errors_raise_the_zero_yield_error() -> None:
    def failing_finalizer(row: list[dict[str, Any]]) -> Any:
        raise RuntimeError("boom")

    built = StreamingDatasetsIterator(
        datasets=[cast(Any, CountingDataset([1, 2]))],
        data_samples=2,
        preprocessors=[],
        finalizer=failing_finalizer,
    )

    with pytest.raises(ValueError, match="processed 2 rows but yielded zero results"):
        list(built)


def test_all_fetch_errors_raise_the_zero_yield_error_without_negative_count() -> None:
    class FailingDataset:
        def __iter__(self) -> Iterator[Any]:
            raise RuntimeError("lecture impossible")
            yield  # pragma: no cover

    built = iterator(FailingDataset(), samples=1)

    with pytest.raises(ValueError, match="processed 1 rows but yielded zero results"):
        list(built)


def test_jsonl_deserializer_is_lazy_repeatable_and_restored(tmp_path: Path) -> None:
    path = tmp_path / "requests.jsonl"
    path.write_text('{"prompt": "a"}\n{"prompt": "b"}\ninvalid\n')
    config = FileDataArgs(kind="json_file", path=path)
    factory = DatasetDeserializerFactory
    original = vars(factory)["deserialize"]
    with pytest.raises(ValueError, match="line 3"), streaming_request_loader():
        rows = factory.deserialize(config, cast(Any, None), 42)
        assert rows.column_names == ["prompt"]
        loader = iterator(rows, samples=2)
        assert list(loader) == list(loader) == [{"prompt": "a"}, {"prompt": "b"}]
        assert loader._replay_cache is None
        list(iterator(rows, samples=3))
    assert vars(factory)["deserialize"] is original


def test_measurement_window_clamps_only_known_times() -> None:
    timings = GenerativeBenchmarkTimings(measure_end=100)
    original = GenerativeBenchmarkTimings.finalized_measure_end
    with pytest.raises(RuntimeError), bounded_measurement_window():
        assert timings.finalized_measure_end == 100
        timings.request_end = 12
        assert timings.finalized_measure_end == 12
        timings.request_end = 120
        assert timings.finalized_measure_end == 100
        timings.measure_end = -1
        assert timings.finalized_measure_end == -1
        raise RuntimeError
    assert GenerativeBenchmarkTimings.finalized_measure_end is original


@pytest.mark.parametrize("samples", [0, 6])
def test_huggingface_rows_are_sharded_only_once(
    monkeypatch: pytest.MonkeyPatch, samples: int
) -> None:
    from types import SimpleNamespace

    from datasets import Dataset

    source = Dataset.from_dict({"value": list(range(6)), "text": [["a", "b"]] * 6})
    for worker_id in (0, 1):
        info = SimpleNamespace(num_workers=2, id=worker_id)
        monkeypatch.setattr(torch.utils.data, "get_worker_info", lambda info=info: info)
        stream = iterator(source.to_iterable_dataset(num_shards=1), samples=samples)
        expected = [{"value": i, "text": ["a", "b"]} for i in range(worker_id, 6, 2)]
        assert list(stream) == expected
        assert list(stream) == expected
        assert torch.utils.data.get_worker_info() is info


@pytest.mark.parametrize(("size", "workers"), [(3, 2), (2, 3), (4, 1)])
def test_timed_jsonl_interleaves_uneven_epochs_in_source_order(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, size: int, workers: int
) -> None:
    from types import SimpleNamespace

    path = tmp_path / "perf.jsonl"
    path.write_text("".join(f'{{"index":{i}}}\n' for i in range(size)))
    shards = []
    for worker in range(workers):
        info = SimpleNamespace(id=worker, num_workers=workers)
        monkeypatch.setattr(torch.utils.data, "get_worker_info", lambda info=info: info)
        stream = iterator(streaming_module._StreamingJsonlRows(path), samples=0)
        shards.append(list(islice(stream, 7)))
        assert stream._replay_cache is None
    assert [row["index"] for batch in zip(*shards, strict=True) for row in batch] == [
        i % size for i in range(7 * workers)
    ]
