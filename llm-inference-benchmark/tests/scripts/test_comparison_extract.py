"""Comparison projection over GuideLLM generation reports."""

import json
from pathlib import Path
from typing import Any

import pytest

from scripts.extract_run_metrics import (
    ExtractionError,
    extract_benchmarks_file,
    extract_level,
    main,
)


def _level(concurrency: int) -> dict[str, Any]:
    def metric(median: float, mean: float) -> dict[str, Any]:
        return {
            "successful": {
                "mean": mean,
                "median": median,
                "percentiles": {"p50": 999, "p95": median + 1, "p99": median + 2},
            }
        }

    return {
        "config": {"strategy": {"max_concurrency": concurrency}},
        "metrics": {
            "request_latency": metric(0.5, 0.6),
            "request_concurrency": metric(1, 1.5),
            "time_to_first_token_ms": metric(54, 60),
            "inter_token_latency_ms": metric(14, 17),
            "tokens_per_second": metric(101, 102),
            "output_tokens_per_second": metric(64, 65),
            "request_totals": {"successful": 3, "errored": 1, "incomplete": 2, "total": 6},
        },
        "requests": [{"prompt": "must stay out of comparison output"}],
    }


def test_comparison_shape_and_units() -> None:
    assert extract_level(_level(2)) == {
        "concurrency": 2,
        "zero_latency_suspect": False,
        "tokens_per_second_mean": 102,
        "output_tokens_per_second_mean": 65,
        "request_concurrency_mean": 1.5,
        "request_latency_seconds": {"mean": 0.6, "p50": 0.5, "p95": 1.5, "p99": 2.5},
        "time_to_first_token_ms": {"p50": 54, "p95": 55},
        "inter_token_latency_ms": {"p50": 14, "p95": 15},
        "request_totals": {"successful": 3, "errored": 1, "incomplete": 2, "total": 6},
    }


@pytest.mark.parametrize(
    ("ttft", "itl", "suspect"), [(0, 0, True), (0, 1, False), (None, 0, False)]
)
def test_comparison_zero_latency(ttft: int | None, itl: int, suspect: bool) -> None:
    level = _level(1)
    level["metrics"]["time_to_first_token_ms"]["successful"]["median"] = ttft
    level["metrics"]["inter_token_latency_ms"]["successful"]["median"] = itl
    row = extract_level(level)
    assert row["zero_latency_suspect"] is suspect
    assert row["time_to_first_token_ms"]["p50"] == ttft


def test_comparison_cli(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    report = tmp_path / "benchmarks.json"
    levels = [_level(8), _level(4)]
    report.write_text(json.dumps({"benchmarks": levels}))
    args = [str(tmp_path), "--layout", "comparison"]
    assert main(args) == 0
    rows = json.loads(capsys.readouterr().out)
    assert [row["concurrency"] for row in rows] == [8, 4]
    target = tmp_path / "out" / "report.json"
    assert main([*args, "--output", str(target)]) == 0
    assert json.loads(target.read_text()) == rows
    with pytest.raises(SystemExit, match="2"):
        main([*args, "--include-raw"])
    del levels[1]["metrics"]["request_latency"]
    report.write_text(json.dumps({"benchmarks": levels}))
    with pytest.raises(ExtractionError, match="level 1.*request_latency"):
        extract_benchmarks_file(report)
    with pytest.raises(SystemExit, match="2"):
        main([*args, "--output", str(target)])
    assert json.loads(target.read_text()) == rows
