"""Lignes de progression structurées du sous-processus de banc (étape 022).

Le résumé humain précède :data:`BENCH_PROGRESS_MARKER`, le JSON de
:class:`BenchProgressReport` le suit. Le planificateur ne relit que ce JSON :
le texte humain sert au journal du pod, jamais au décodage.

Le lecteur est incrémental et travaille en octets : une ligne tordue en fin de
fichier reste en attente au lieu de faire échouer le suivi.
"""

from __future__ import annotations

import json
import os
from collections.abc import Iterable
from pathlib import Path
from typing import IO, Any, cast

from loguru import logger

from apps.engine.models.bench_progress import (
    BENCH_PROGRESS_SEQUENCE,
    BenchProgressReport,
    BenchProgressStage,
    BenchWorkItem,
)

__all__ = [
    "BENCH_PROGRESS_MARKER",
    "BENCH_PROGRESS_SEQUENCE",
    "BenchLogProgressReader",
    "BenchProgressReport",
    "BenchProgressStage",
    "BenchRunProgress",
    "BenchWorkItem",
    "bench_progress_from_log_line",
    "format_progress_summary",
    "format_work_list",
    "log_bench_progress",
    "read_reports",
]

#: Sentinelle machine entre le résumé humain et le JSON, espaces compris.
BENCH_PROGRESS_MARKER = " ||bench-progress|| "

_WORK_SEPARATOR = ", "
_SUMMARY_SEPARATOR = " | "
_EMPTY_WORK = "none"
_COMPLETED_LABEL = "completed:"
_CURRENT_LABEL = "current:"
_REMAINING_LABEL = "remaining:"


def _coerce_work_item(item: BenchWorkItem | tuple[str, int] | str) -> BenchWorkItem:
    """Ramène un item de travail à sa forme canonique 009."""
    if isinstance(item, BenchWorkItem):
        return item
    if isinstance(item, str):
        # Un libellé déjà formaté (« unique-prompts @ 8 ») reste tel quel.
        dataset, separator, rate = item.rpartition(" @ ")
        if separator and rate.strip().isdigit():
            return BenchWorkItem(dataset=dataset, rate=int(rate.strip()))
        raise ValueError(f"item de travail illisible : {item!r}")
    dataset, rate = item
    return BenchWorkItem(dataset=str(dataset), rate=int(rate))


def format_work_list(items: Iterable[BenchWorkItem | tuple[str, int] | str] | None) -> str:
    """Formate une liste de travail humaine, dans l'ordre reçu.

    >>> format_work_list([BenchWorkItem(dataset="unique-prompts", rate=8)])
    'unique-prompts @ 8'
    """
    if items is None:
        return ""
    return _WORK_SEPARATOR.join(
        f"{item.dataset} @ {item.rate}" for item in (_coerce_work_item(value) for value in items)
    )


def _summary_head(report: BenchProgressReport) -> str:
    detail = " ".join(report.detail.splitlines())
    return f"{report.stage.value} {detail}".strip()


def format_progress_summary(report: BenchProgressReport) -> str:
    """Résumé humain d'un rapport, sans le marqueur ni le JSON.

    Un rapport sans aucun travail se réduit à l'étape et au détail ; les trois
    listes ne sont affichées que lorsqu'un plan existe, pour que les annonces
    de préparation restent lisibles.
    """
    head = _summary_head(report)
    if not report.completed_work and report.current_work is None and not report.remaining_work:
        return head
    current = (
        format_work_list([report.current_work]) if report.current_work is not None else _EMPTY_WORK
    )
    completed = format_work_list(report.completed_work) or _EMPTY_WORK
    remaining = format_work_list(report.remaining_work) or _EMPTY_WORK
    return _SUMMARY_SEPARATOR.join(
        (
            head,
            f"{_COMPLETED_LABEL} {completed}",
            f"{_CURRENT_LABEL} {current}",
            f"{_REMAINING_LABEL} {remaining}",
        )
    )


def log_bench_progress(report: BenchProgressReport) -> str:
    """Écrit UNE ligne ``logger.info`` : résumé humain, marqueur, JSON.

    :return: la ligne exacte émise, utile aux tests et aux appelants.
    """
    line = f"{format_progress_summary(report)}{BENCH_PROGRESS_MARKER}{report.model_dump_json()}"
    logger.info(line)
    return line


def bench_progress_from_log_line(
    line: str | bytes, *, encoding: str = "utf-8"
) -> BenchProgressReport | None:
    """Décode une ligne de journal, ou ``None`` si elle n'est pas exploitable.

    Le marqueur est cherché n'importe où : le sink loguru ajoute un préfixe
    horodaté avant le message. Un marqueur présent dans le résumé humain ou
    dans une chaîne JSON ne doit pas masquer le vrai payload : chaque
    occurrence est essayée jusqu'à en trouver une qui se décode. Une ligne
    tronquée ou un JSON invalide ne lève jamais : le suivi incrémental doit
    pouvoir réessayer au poll suivant.
    """
    text = line.decode(encoding, errors="replace") if isinstance(line, bytes) else line
    text = text.rstrip("\r\n")
    decoder = json.JSONDecoder()
    start = 0
    while True:
        marker_index = text.find(BENCH_PROGRESS_MARKER, start)
        if marker_index < 0:
            return None
        payload = text[marker_index + len(BENCH_PROGRESS_MARKER) :].strip()
        if payload:
            try:
                raw, end = decoder.raw_decode(payload)
                if payload[end:].strip():
                    start = marker_index + 1
                    continue
                if isinstance(raw, dict):
                    return BenchProgressReport.model_validate(raw)
            except (ValueError, TypeError, RecursionError):
                pass
        start = marker_index + 1


class BenchRunProgress:
    """Écrivain de progression d'un run de banc.

    Le plan est ordonné : ``completed_work + [current_work] + remaining_work``
    reconstitue toujours les items encore planifiés, dans l'ordre. Les
    transitions ``start_level`` et ``finish_current_level`` émettent chacune
    une ligne ; :meth:`report` construit un instantané que l'appelant émet via
    :func:`log_bench_progress` (ou :meth:`announce`).
    """

    def __init__(
        self,
        work_plan: Iterable[BenchWorkItem | tuple[str, int] | str] | None = None,
        *,
        plan: Iterable[BenchWorkItem | tuple[str, int] | str] | None = None,
        completed_work: Iterable[BenchWorkItem | tuple[str, int] | str] = (),
        current_work: BenchWorkItem | tuple[str, int] | str | None = None,
        remaining_work: Iterable[BenchWorkItem | tuple[str, int] | str] | None = None,
        logger_: Any | None = None,
    ) -> None:
        if work_plan is not None and plan is not None:
            raise ValueError("fournir work_plan ou plan, pas les deux")
        seed = work_plan if work_plan is not None else plan
        if seed is not None and remaining_work is not None:
            raise ValueError("fournir work_plan/plan ou remaining_work, pas les deux")
        if seed is not None:
            remaining_work = seed
        self.completed_work: list[BenchWorkItem] = [
            _coerce_work_item(item) for item in completed_work
        ]
        self.current_work: BenchWorkItem | None = (
            _coerce_work_item(current_work) if current_work is not None else None
        )
        self.remaining_work: list[BenchWorkItem] = [
            _coerce_work_item(item) for item in (remaining_work or ())
        ]
        self._logger = logger_

    @property
    def work_plan(self) -> list[BenchWorkItem]:
        """Plan complet reconstitué, travail courant inclus."""
        plan = list(self.completed_work)
        if self.current_work is not None:
            plan.append(self.current_work)
        plan.extend(self.remaining_work)
        return plan

    @property
    def plan(self) -> list[BenchWorkItem]:
        """Alias de :attr:`work_plan`."""
        return self.work_plan

    def _emit(self, report: BenchProgressReport) -> BenchProgressReport:
        if self._logger is None:
            log_bench_progress(report)
        else:
            self._logger.info(
                f"{format_progress_summary(report)}"
                f"{BENCH_PROGRESS_MARKER}"
                f"{report.model_dump_json()}"
            )
        return report

    def _snapshot(self, stage: BenchProgressStage | str, detail: str) -> BenchProgressReport:
        return BenchProgressReport(
            stage=stage,
            detail=detail,
            completed_work=list(self.completed_work),
            current_work=self.current_work,
            remaining_work=list(self.remaining_work),
        )

    def start_level(
        self,
        dataset: str | BenchWorkItem | tuple[str, int],
        rate: int | None = None,
        *,
        emit: bool = True,
    ) -> BenchProgressReport:
        """Place un niveau en cours et retire sa première occurrence du reste."""
        if rate is None:
            item = _coerce_work_item(dataset)
        else:
            item = BenchWorkItem(dataset=str(dataset), rate=int(rate))
        if self.current_work is not None:
            self.finish_current_level(emit=emit)
        try:
            self.remaining_work.remove(item)
        except ValueError:
            pass
        self.current_work = item
        report = self._snapshot(BenchProgressStage.BENCHMARKING, "")
        return self._emit(report) if emit else report

    def finish_current_level(self, *, emit: bool = True) -> BenchProgressReport | None:
        """Clôt le niveau courant ; sans niveau courant, ne fait rien."""
        if self.current_work is None:
            return None
        self.completed_work.append(self.current_work)
        self.current_work = None
        report = self._snapshot(BenchProgressStage.BENCHMARKING, "")
        return self._emit(report) if emit else report

    def skip_level(
        self,
        dataset: str | BenchWorkItem | tuple[str, int],
        rate: int | None = None,
    ) -> BenchWorkItem | None:
        """Retire un niveau sauté du reste, sans le compter comme terminé."""
        item = (
            _coerce_work_item(dataset)
            if rate is None
            else BenchWorkItem(dataset=str(dataset), rate=int(rate))
        )
        try:
            self.remaining_work.remove(item)
        except ValueError:
            return None
        return item

    def report(self, stage: BenchProgressStage | str, detail: str = "") -> BenchProgressReport:
        """Construit un instantané pur, sans écrire de ligne."""
        return self._snapshot(stage, detail)

    def announce(
        self,
        stage: BenchProgressStage | str,
        detail: str = "",
    ) -> BenchProgressReport:
        """Construit un instantané et l'émet en une seule ligne."""
        return self._emit(self.report(stage, detail))


class BenchLogProgressReader:
    """Lecteur incrémental de ``bench.log``, tolérant aux lignes tordues."""

    def __init__(
        self,
        log_path: str | Path | None = None,
        offset: int = 0,
        *,
        path: str | Path | None = None,
        encoding: str = "utf-8",
        pending: str | bytes = "",
    ) -> None:
        if log_path is not None and path is not None:
            raise ValueError("fournir log_path ou path, pas les deux")
        source = log_path if log_path is not None else path
        self._path: Path | None = Path(source) if source is not None else None
        self._offset = int(offset)
        self._encoding = encoding
        self._pending = pending.encode("utf-8") if isinstance(pending, str) else pending
        self._inode: int | None = None
        self._anchor = b""
        self._line_offset = 0

    @property
    def offset(self) -> int:
        """Position d'octets déjà consommée dans le fichier."""
        return self._offset

    @offset.setter
    def offset(self, value: int) -> None:
        self._offset = int(value)

    @property
    def pending(self) -> str:
        """Fragment de fin non terminé, décodé pour l'inspection."""
        return self._pending.decode(self._encoding, errors="replace")

    @pending.setter
    def pending(self, value: str | bytes) -> None:
        self._pending = value.encode(self._encoding) if isinstance(value, str) else value

    @property
    def log_path(self) -> Path | None:
        """Chemin suivi, s'il est connu."""
        return self._path

    @property
    def path(self) -> Path | None:
        """Alias de :attr:`log_path`."""
        return self._path

    def read_reports(
        self,
        log_path: str | Path | IO[str] | Iterable[str] | None = None,
        offset: int | None = None,
        *,
        path: str | Path | None = None,
        log_path_kw: str | Path | None = None,
        reset: bool = False,
    ) -> list[BenchProgressReport]:
        """Lit les rapports nouveaux depuis le dernier appel.

        Une source peut être un chemin, un handle texte ou un itérable de
        lignes. Un chemin absent retourne ``[]`` ; un fichier tronqué ou
        remplacé repart de zéro.
        """
        if log_path is not None and path is not None:
            raise ValueError("fournir log_path ou path, pas les deux")
        source: str | Path | IO[str] | Iterable[str] | None = log_path
        if source is None:
            source = path if path is not None else log_path_kw
        if source is None:
            source = self._path
        if offset is not None:
            # Un offset explicite déplace la lecture : l'ancre et le fragment
            # en attente décrivent l'ancienne position et ne sont plus valides.
            self._offset = int(offset)
            self._anchor = b""
            self._pending = b""
        if reset:
            self._offset = 0
            self._pending = b""
            self._inode = None
            self._anchor = b""
            self._line_offset = 0
        if source is None:
            return []
        if isinstance(source, (str, os.PathLike)):
            return self._read_path(Path(source))
        return self._read_lines(source)

    def _read_path(self, path: Path) -> list[BenchProgressReport]:
        # Identité et taille sont lues sur le descripteur réellement ouvert :
        # un remplacement entre ``stat`` et ``open`` ne doit pas décaler la
        # lecture ni faire relire un fichier différent.
        try:
            with path.open("rb") as handle:
                stat = os.fstat(handle.fileno())
                reset = self._offset > stat.st_size or (
                    self._inode is not None and stat.st_ino != self._inode
                )
                if not reset and self._offset > 0 and self._anchor:
                    anchor_start = max(0, self._offset - len(self._anchor))
                    handle.seek(anchor_start)
                    if handle.read(self._offset - anchor_start) != self._anchor:
                        reset = True
                if reset:
                    self._offset = 0
                    self._pending = b""
                    self._anchor = b""
                self._inode = stat.st_ino
                handle.seek(self._offset)
                data = handle.read()
        except OSError:
            return []
        if not data and not self._pending:
            return []
        previous_offset = self._offset
        reports = self._consume_bytes(data)
        consumed = self._offset - previous_offset
        if consumed > 0:
            self._anchor = (self._anchor + data[:consumed])[-64:]
        return reports

    def _read_lines(self, source: IO[str] | Iterable[str]) -> list[BenchProgressReport]:
        reports: list[BenchProgressReport] = []
        if hasattr(source, "read"):
            # ``read()`` ne renvoie que le texte non consommé : chaque ligne
            # retournée est nouvelle, même après un premier appel. Un dernier
            # fragment incomplet reste en attente pour le poll suivant.
            data = cast(IO[str], source).read()
            if not data:
                return []
            pending = self._pending.decode(self._encoding, errors="replace")
            lines = (pending + data).splitlines(keepends=True)
            tail = None
            if lines and not lines[-1].endswith(("\n", "\r")):
                tail = lines.pop()
        else:
            all_lines = list(cast(Iterable[str], source))
            lines = all_lines[self._line_offset :]
            self._line_offset = len(all_lines)
            tail = None
        for line in lines:
            report = bench_progress_from_log_line(line, encoding=self._encoding)
            if report is not None:
                reports.append(report)
        if tail is not None:
            report = bench_progress_from_log_line(tail, encoding=self._encoding)
            if report is not None:
                reports.append(report)
                self._pending = b""
            else:
                self._pending = tail.encode(self._encoding)
        elif hasattr(source, "read"):
            self._pending = b""
        return reports

    def _consume_bytes(self, data: bytes) -> list[BenchProgressReport]:
        reports: list[BenchProgressReport] = []
        # L’offset reste au début du fragment en attente : `data` le contient
        # déjà. Ne pas le préfixer une seconde fois.
        buffer = data
        start = 0
        while True:
            newline = buffer.find(b"\n", start)
            if newline < 0:
                break
            raw_line = buffer[start:newline]
            start = newline + 1
            report = bench_progress_from_log_line(raw_line, encoding=self._encoding)
            if report is not None:
                reports.append(report)
        tail = buffer[start:]
        if tail:
            # Une ligne complète sans newline final est exploitable ; un
            # fragment réellement tordu reste en attente et sera relu.
            report = bench_progress_from_log_line(tail, encoding=self._encoding)
            if report is not None:
                reports.append(report)
                self._pending = b""
                self._offset += len(buffer)
                return reports
            self._pending = tail
            self._offset += start
            return reports
        self._pending = b""
        self._offset += len(buffer)
        return reports


def read_reports(
    source: str | Path | IO[str] | Iterable[str],
    offset: int = 0,
    **kwargs: Any,
) -> list[BenchProgressReport]:
    """Lit un fichier ou un flux avec un lecteur neuf (raccourci module)."""
    return BenchLogProgressReader().read_reports(source, offset=offset, **kwargs)
