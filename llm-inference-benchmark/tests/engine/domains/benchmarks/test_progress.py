"""Tests du protocole de progression du banc (étape 022)."""

from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path
from typing import Any, cast

import pytest
from loguru import logger

from apps.engine.domains.benchmarks.progress import (
    BENCH_PROGRESS_MARKER,
    BenchLogProgressReader,
    BenchRunProgress,
    bench_progress_from_log_line,
    format_progress_summary,
    format_work_list,
    log_bench_progress,
)
from apps.engine.models.bench_progress import (
    BENCH_PROGRESS_SEQUENCE,
    BenchProgressReport,
    BenchProgressStage,
    BenchWorkItem,
)


@pytest.fixture
def captured_lines() -> Iterator[list[str]]:
    lines: list[str] = []
    sink_id = logger.add(
        lambda message: lines.append(str(message).rstrip("\n")),
        format="{message}",
        level="INFO",
    )
    try:
        yield lines
    finally:
        logger.remove(sink_id)


def _report(
    stage: BenchProgressStage = BenchProgressStage.BENCHMARKING,
    detail: str = "",
    completed: list[BenchWorkItem] | None = None,
    current: BenchWorkItem | None = None,
    remaining: list[BenchWorkItem] | None = None,
) -> BenchProgressReport:
    return BenchProgressReport(
        stage=stage,
        detail=detail,
        completed_work=completed or [],
        current_work=current,
        remaining_work=remaining or [],
    )


def test_format_work_list_single_and_multiple() -> None:
    assert format_work_list([BenchWorkItem(dataset="unique-prompts", rate=8)]) == (
        "unique-prompts @ 8"
    )
    assert (
        format_work_list(
            [
                BenchWorkItem(dataset="a", rate=1),
                BenchWorkItem(dataset="b", rate=16),
            ]
        )
        == "a @ 1, b @ 16"
    )
    assert format_work_list([]) == ""
    assert format_work_list(None) == ""


def test_format_progress_summary_zero_work_is_stage_and_detail() -> None:
    report = _report(BenchProgressStage.DATASET, "dataset 'x' (file-built)")
    assert format_progress_summary(report) == "dataset dataset 'x' (file-built)"


def test_format_progress_summary_work_branch() -> None:
    report = _report(
        detail="level 2/3",
        completed=[BenchWorkItem(dataset="unique-prompts", rate=1)],
        current=BenchWorkItem(dataset="unique-prompts", rate=8),
        remaining=[BenchWorkItem(dataset="unique-prompts", rate=16)],
    )
    assert format_progress_summary(report) == (
        "benchmarking level 2/3 | completed: unique-prompts @ 1"
        " | current: unique-prompts @ 8 | remaining: unique-prompts @ 16"
    )


def test_format_progress_summary_empty_parts_use_none() -> None:
    report = _report(current=BenchWorkItem(dataset="unique-prompts", rate=8))
    assert format_progress_summary(report) == (
        "benchmarking | completed: none | current: unique-prompts @ 8 | remaining: none"
    )


def test_log_bench_progress_emits_one_marked_line(captured_lines: list[str]) -> None:
    report = _report(current=BenchWorkItem(dataset="unique-prompts", rate=8))
    line = log_bench_progress(report)
    assert captured_lines == [line]
    assert line.count(BENCH_PROGRESS_MARKER) == 1
    assert line.startswith(format_progress_summary(report))
    assert bench_progress_from_log_line(line) == report


def test_bench_progress_from_log_line_accepts_noise_and_bytes() -> None:
    report = _report(detail="éàü")
    line = log_bench_progress(report)
    prefixed = f"2026-12-10 | INFO | bench - {line}"
    assert bench_progress_from_log_line(prefixed) == report
    assert bench_progress_from_log_line(prefixed.encode()) == report
    assert bench_progress_from_log_line("bruit guidellm") is None
    assert bench_progress_from_log_line("bruit" + BENCH_PROGRESS_MARKER + "pas du json") is None
    assert bench_progress_from_log_line("") is None


def test_writer_transitions_keep_split_invariant(captured_lines: list[str]) -> None:
    plan = [
        BenchWorkItem(dataset="unique-prompts", rate=1),
        BenchWorkItem(dataset="unique-prompts", rate=8),
        BenchWorkItem(dataset="chatbot", rate=4),
    ]
    progress = BenchRunProgress(plan)
    assert progress.remaining_work == plan
    assert progress.work_plan == plan

    progress.start_level("unique-prompts", 1)
    assert progress.completed_work == []
    assert progress.current_work == plan[0]
    assert progress.remaining_work == plan[1:]
    assert progress.completed_work + [progress.current_work] + progress.remaining_work == plan

    progress.finish_current_level()
    assert progress.completed_work == [plan[0]]
    assert progress.current_work is None
    assert progress.remaining_work == plan[1:]
    assert progress.completed_work + progress.remaining_work == plan

    progress.start_level(plan[1])
    progress.finish_current_level()
    progress.start_level("chatbot", 4)
    progress.finish_current_level()
    assert progress.completed_work == plan
    assert progress.remaining_work == []
    assert len(captured_lines) == 6


def test_writer_report_is_pure_and_announce_emits(captured_lines: list[str]) -> None:
    progress = BenchRunProgress([BenchWorkItem(dataset="x", rate=1)])
    report = progress.report(BenchProgressStage.PREPARING, "préparation")
    assert captured_lines == []
    assert report.stage is BenchProgressStage.PREPARING
    announced = progress.announce(BenchProgressStage.PREPARING, "préparation")
    assert len(captured_lines) == 1
    assert bench_progress_from_log_line(captured_lines[0]) == announced


def test_writer_skip_level_drops_from_remaining_without_completing() -> None:
    progress = BenchRunProgress(
        [
            BenchWorkItem(dataset="a", rate=1),
            BenchWorkItem(dataset="a", rate=2),
        ]
    )
    skipped = progress.skip_level("a", 2)
    assert skipped == BenchWorkItem(dataset="a", rate=2)
    assert progress.remaining_work == [BenchWorkItem(dataset="a", rate=1)]
    assert progress.completed_work == []
    assert progress.skip_level("absent", 1) is None


def test_stage_sequence_round_trip(captured_lines: list[str]) -> None:
    progress = BenchRunProgress()
    for stage in BENCH_PROGRESS_SEQUENCE:
        progress.announce(stage, stage.value)
    parsed = [bench_progress_from_log_line(line) for line in captured_lines]
    assert [report.stage for report in parsed if report is not None] == list(
        BENCH_PROGRESS_SEQUENCE
    )


def test_constructor_refuses_plan_and_remaining_work_together() -> None:
    with pytest.raises(ValueError, match="remaining_work"):
        BenchRunProgress(
            plan=[BenchWorkItem(dataset="a", rate=1)],
            remaining_work=[BenchWorkItem(dataset="b", rate=1)],
        )


def test_reader_accepts_a_text_handle_across_calls() -> None:
    class ChunkedHandle:
        def __init__(self, chunks: list[str]):
            self.chunks = iter(chunks)

        def read(self) -> str:
            return next(self.chunks, "")

    first = _report(detail="premier")
    second = _report(detail="second")
    handle = ChunkedHandle([log_bench_progress(first) + "\n", log_bench_progress(second) + "\n"])
    reader = BenchLogProgressReader()

    assert reader.read_reports(cast(Any, handle)) == [first]
    assert reader.read_reports(cast(Any, handle)) == [second]


def test_reader_round_trip_and_incremental(tmp_path: Path) -> None:
    path = tmp_path / "bench.log"
    first = _report(detail="un")
    second = _report(detail="deux")
    path.write_text(log_bench_progress(first) + "\n", encoding="utf-8")

    reader = BenchLogProgressReader(path)
    assert reader.read_reports() == [first]
    assert reader.read_reports() == []

    with path.open("a", encoding="utf-8") as handle:
        handle.write(log_bench_progress(second) + "\n")
    assert reader.read_reports() == [second]
    assert reader.offset == path.stat().st_size


def test_reader_keeps_torn_tail_pending(tmp_path: Path) -> None:
    path = tmp_path / "bench.log"
    report = _report(detail="tronqué")
    line = log_bench_progress(report)
    path.write_text(line[: len(line) // 2], encoding="utf-8")

    reader = BenchLogProgressReader(path)
    assert reader.read_reports() == []
    assert reader.pending
    assert reader.offset == 0

    with path.open("a", encoding="utf-8") as handle:
        handle.write(line[len(line) // 2 :] + "\n")
    assert reader.read_reports() == [report]
    assert reader.pending == ""


def test_reader_parses_complete_line_without_final_newline(tmp_path: Path) -> None:
    path = tmp_path / "bench.log"
    report = _report(detail="sans newline")
    path.write_text(log_bench_progress(report), encoding="utf-8")
    reader = BenchLogProgressReader(path)
    assert reader.read_reports() == [report]
    assert reader.read_reports() == []


def test_reader_missing_then_created(tmp_path: Path) -> None:
    path = tmp_path / "bench.log"
    reader = BenchLogProgressReader(path)
    assert reader.read_reports() == []
    report = _report()
    path.write_text(log_bench_progress(report) + "\n", encoding="utf-8")
    assert reader.read_reports() == [report]


def test_reader_resets_after_truncation(tmp_path: Path) -> None:
    path = tmp_path / "bench.log"
    first = _report(detail="premier")
    second = _report(detail="second")
    path.write_text(log_bench_progress(first) + "\n", encoding="utf-8")
    reader = BenchLogProgressReader(path)
    assert reader.read_reports() == [first]

    path.write_text("", encoding="utf-8")
    assert reader.read_reports() == []

    path.write_text(log_bench_progress(second) + "\n", encoding="utf-8")
    assert reader.read_reports() == [second]


def test_reader_resets_when_same_inode_is_refilled_past_offset(tmp_path: Path) -> None:
    path = tmp_path / "bench.log"
    first = _report(detail="premier")
    second = _report(detail="second")
    path.write_text(log_bench_progress(first) + "\n", encoding="utf-8")
    reader = BenchLogProgressReader(path)
    assert reader.read_reports() == [first]

    # Aucun poll pendant que le fichier est court : le même inode est réécrit
    # au-delà de l'ancien offset, ce qui rend la taille seule insuffisante.
    path.write_text(log_bench_progress(second) + "\n", encoding="utf-8")
    assert reader.read_reports() == [second]


def test_reader_handles_torn_multibyte_and_invalid_lines(tmp_path: Path) -> None:
    path = tmp_path / "bench.log"
    report = _report(detail="jeu-éàü")
    line = log_bench_progress(report)
    encoded = line.encode("utf-8")
    split = encoded.index("é".encode()) + 1
    path.write_bytes(b"ligne invalide avec marqueur " + BENCH_PROGRESS_MARKER.encode() + b"x\n")
    path.write_bytes(path.read_bytes() + encoded[:split])

    reader = BenchLogProgressReader(path)
    assert reader.read_reports() == []
    assert reader.pending

    with path.open("ab") as handle:
        handle.write(encoded[split:] + b"\n")
    assert reader.read_reports() == [report]


def test_reader_explicit_offset_discards_stale_pending(tmp_path: Path) -> None:
    reader = BenchLogProgressReader(tmp_path / "missing.log", pending="fragment périmé")

    assert reader.read_reports(offset=0) == []
    assert reader.pending == ""


def test_parser_ignores_pathologically_nested_json() -> None:
    nested = '{"a":' * 20000 + "0" + "}" * 20000
    line = f"préfixe {BENCH_PROGRESS_MARKER} {nested}"

    assert bench_progress_from_log_line(line) is None


def test_reader_accepts_text_handle(tmp_path: Path) -> None:
    path = tmp_path / "bench.log"
    report = _report()
    path.write_text(log_bench_progress(report) + "\n", encoding="utf-8")
    reader = BenchLogProgressReader()
    with path.open(encoding="utf-8") as handle:
        assert reader.read_reports(handle) == [report]


def test_parser_tries_every_marker_occurrence() -> None:
    report = _report(detail="marqueur " + BENCH_PROGRESS_MARKER + " dans le résumé")
    line = log_bench_progress(report)

    assert bench_progress_from_log_line(line) == report
    assert line.count(BENCH_PROGRESS_MARKER) >= 2


def test_parser_rejects_trailing_non_whitespace() -> None:
    report = _report()
    line = log_bench_progress(report)
    assert bench_progress_from_log_line(line + " bruit") is None
    assert bench_progress_from_log_line(line + "   ") == report


def test_reader_keeps_text_handle_tail_pending() -> None:
    class ChunkedHandle:
        def __init__(self, chunks: list[str]):
            self.chunks = iter(chunks)

        def read(self) -> str:
            return next(self.chunks, "")

    report = _report(detail="fragmenté")
    line = log_bench_progress(report)
    split = len(line) // 2
    handle = ChunkedHandle([line[:split], line[split:] + "\n"])
    reader = BenchLogProgressReader()

    assert reader.read_reports(cast(Any, handle)) == []
    assert reader.pending
    assert reader.read_reports(cast(Any, handle)) == [report]
    assert reader.pending == ""


def test_reader_keeps_complete_lines_before_a_valid_unterminated_tail() -> None:
    class ChunkedHandle:
        def __init__(self, chunks: list[str]):
            self.chunks = iter(chunks)

        def read(self) -> str:
            return next(self.chunks, "")

    first = _report(detail="premier")
    second = _report(detail="second")
    handle = ChunkedHandle([log_bench_progress(first) + "\n" + log_bench_progress(second)])
    reader = BenchLogProgressReader()

    assert reader.read_reports(cast(Any, handle)) == [first, second]
    assert reader.pending == ""


def test_reader_decodes_paths_with_the_configured_encoding(tmp_path: Path) -> None:
    path = tmp_path / "bench.log"
    report = _report(detail="éàü")
    path.write_bytes((log_bench_progress(report) + "\n").encode("latin-1"))

    reader = BenchLogProgressReader(path, encoding="latin-1")

    assert reader.read_reports() == [report]
