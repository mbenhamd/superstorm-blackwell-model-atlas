#!/usr/bin/env python3
"""Optional offline check against a trusted local benchmark checkout, using its Python."""
import argparse
from pathlib import Path
import subprocess
import sys

PIN = "54601f06aa94280d40f17a525010b8646dff9f2e"


def require(ok, message):
    if not ok:
        raise ValueError(message)


def main(root):
    root = root.resolve(strict=True)
    head = subprocess.check_output(["git", "-C", str(root), "rev-parse", "HEAD"], text=True).strip()
    require(head == PIN, "benchmark revision changed: review the contract before updating the pin")
    require((root / "apps/engine/models/benchmark_sustainability.py").is_file(), "wrong package root")
    pending = subprocess.check_output(["git", "-C", str(root), "status", "--porcelain",
                                       "--", "apps/engine", "tests/utils.py"], text=True)
    require(not pending, "use a clean checkout for benchmark imports")
    # Load only the trusted local library and its synthetic MetricRow factory.
    sys.dont_write_bytecode = True
    sys.path.insert(0, str(root))
    from tests.utils import metric_row
    from apps.engine.models.benchmark_sustainability import (
        assess_concurrency_points, find_max_sustainable_concurrency, sweep_is_saturated
    )
    from apps.engine.models.sustainable_throughput import CLASSIC_EXPECTATION as classic
    from check_qualification import compare

    ceiling = classic.ttft_threshold_ms(1560)
    require(ceiling == 1200 and classic.max_itl_ms == 26, "Classic profile changed")
    for ttft in (800, 1040):
        levels = [1, 2, 4, 8, 16, 32, 48, 64]
        delays = [245, 262, 288, 315, 465, ttft, 1280, 1570]
        rows = [metric_row(n, prompt_tokens=1560, ttft_p95=t, itl_p95=i)
                for n, t, i in zip(levels, delays, [10, 11, 12, 14, 16, 19, 21, 28], strict=True)]
        points = assess_concurrency_points(rows, classic)
        require([p.passed for p in points] == [True] * 6 + [False] * 2, "level verdict drift")
        require(find_max_sustainable_concurrency(points) == 32 and sweep_is_saturated(points),
                "concurrency frontier changed")
    require(compare(800, 1040, 1000, int(ceiling), 1000, (1000, 0, 0, 0)) == "investigate",
            "relative alert missing")
    print("PASS  synthetic pair, Classic C_max 32 in both arms, first-token p95 +30%, investigate")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("benchmark_root", type=Path)
    main(parser.parse_args().benchmark_root)
