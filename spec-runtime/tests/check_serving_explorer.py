"""Recompute the L40S case study offline, optionally from the pinned AIPerf exports."""

import argparse
import json
import re
from hashlib import sha256
from math import isclose, isfinite
from pathlib import Path
from statistics import mean, median, quantiles

STUDY = Path(__file__).resolve().parents[1] / "research/frontier/serving-under-load"
PIN = "721f035ebe317b2c7bfc6d90944d2b5cfc4292a3"
BASE = f"https://github.com/michalwojdylak/llm-inference-benchmarks/blob/{PIN}/aiperf-workspace/results_matched/"
EXPORTS_SHA256 = "0d51911477c7a9d79a628c91cb77f4a564504bdd6d69fb40397b396507e8eb69"
ENGINES = {"SGLang": "sglang", "TensorRT-LLM": "tensorrtllm", "vLLM": "vllm"}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def close(x, y, field):
    require(isclose(x, y, rel_tol=1e-11, abs_tol=1e-8), f"{field}: {x} != {y}")


def p99(values):
    return quantiles(values, n=100, method="inclusive")[98]


def read_runs():
    html = (STUDY / "LLM-serving-explorer.html").read_text(encoding="utf-8")
    (payload,) = re.findall(
        r'<script type="application/json" id="runs">(.*?)</script>', html, re.DOTALL
    )
    (padding,) = re.findall(
        r'<script type="application/json" id="bundles">(.*?)</script>', html, re.DOTALL
    )
    bundles = json.loads(padding)
    runs = {}
    for run in json.loads(payload):
        key = run["w"], run["c"], run["name"]
        rows = run["rows"]
        require(key not in runs and len(rows) == 300, key)
        require(
            all(
                len(row) == 4
                and all(isfinite(x) and x >= 0 for x in row)
                and row[2] <= row[3]
                for row in rows
            ),
            key,
        )
        close(run["tt99"], p99([r[0] for r in rows]) / 1000, key)
        close(run["mean"], mean(r[1] for r in rows), key)
        values = bundles.pop("/".join(map(str, key)))
        require(values.keys() <= {str(i) for i in range(len(rows))}, key)
        run["bundled"] = values
        for i, row in enumerate(rows):
            padded = values.get(str(i), row[2])
            require(0 <= padded <= row[2], key)
            row.append(padded)
        runs[key] = run
    require(not bundles, "Unexpected zero-gap data")
    expected = {
        (w, c, e)
        for e in ENGINES
        for w, c in [("std", 8), ("std", 32), ("std", 64), ("long", 8)]
    }
    require(runs.keys() == expected, "Unexpected workload, concurrency or engine")
    require(sum(d["n"] for d in runs.values()) == 1_100_252, "Chunk interval count")
    require(sum(len(d["bundled"]) for d in runs.values()) == 741, "Bundled streams")
    return runs


def score(run, ttft_ms, column, limit_ms):
    return sum(row[0] <= ttft_ms and row[column] <= limit_ms for row in run["rows"])


def check_scenarios(runs):
    # The PDF presets use only the nine short-prompt runs and a 95% joint gate.
    short = [r for (w, _, _), r in runs.items() if w == "std"]
    for ttft, column, limit, minimum, winner in [
        (2000, 1, 100, 285, ("TensorRT-LLM", 8, 300, 119.4)),
        (3000, 3, 500, 285, ("SGLang", 8, 300, 118.0)),
        (1000, 2, 50, 285, None),
        (20000, 1, 100, 285, ("TensorRT-LLM", 32, 293, 288.2)),
        (2000, 4, 150, 270, ("TensorRT-LLM", 8, 282, 112.2)),
    ]:
        candidates = []
        for run in short:
            passed = score(run, ttft, column, limit)
            if winner is None:
                require(passed == 0, "Strict preset had a passing stream")
            if passed >= minimum:
                candidates.append(
                    (run["tps"] * passed / 300, run["name"], run["c"], passed)
                )
        if winner:
            rate, name, clients, passed = max(candidates)
            require((name, clients, passed, round(rate, 1)) == winner, winner)
    for engine, expected in [
        ("vLLM", (3, 259, 33, 5)),
        ("TensorRT-LLM", (122, 0, 178, 0)),
        ("SGLang", (300, 0, 0, 0)),
    ]:
        rows = runs["std", 8, engine]["rows"]
        outcomes = [(r[0] > 3000) + 2 * (r[3] > 500) for r in rows]
        require(tuple(outcomes.count(i) for i in range(4)) == expected, engine)
    sg = runs["std", 8, "SGLang"]
    require([score(sg, t, 3, 500) for t in (2600, 2700)] == [284, 300], "TTFT boundary")
    pooled = runs["std", 64, "TensorRT-LLM"]
    require(pooled["gap"] < 1000 < pooled["aiperfGap"], "Pooled p99 reversal")
    trt = runs["std", 8, "TensorRT-LLM"]
    require(
        [score(trt, 2000, i, 150) for i in (1, 2, 4, 3)] == [300, 239, 282, 26],
        "Bundled tokens preset",
    )
    require(
        sum(r[0] <= 2000 and r[4] <= 150 and r[3] > 1000 for r in trt["rows"]) == 37,
        "Long stalls under zero padding",
    )
    require(
        sum(r[2] > 150 >= r[4] for d in runs.values() for r in d["rows"]) == 92,
        "Changed streaming verdicts without TTFT",
    )
    require(
        [score(trt, 2000, i, 100) for i in (1, 2, 3)] == [300, 224, 16], "Metric switch"
    )
    require(
        sum(r[0] <= 2000 and r[2] <= 100 and r[3] > 1000 for r in trt["rows"]) == 10,
        "Long stalls hidden by a passing p99",
    )
    for e, counts in [("SGLang", [300, 300, 70]), ("vLLM", [298, 295, 1])]:
        require(
            [score(runs["long", 8, e], 60000, i, 100) for i in (1, 2, 3)] == counts, e
        )


def check_exports(runs, root, replay_digest=False):
    if replay_digest:
        from crick import TDigest

    files = {"summary.json": (root / "summary.json").read_bytes()}
    summaries = {item["run"]: item for item in json.loads(files["summary.json"])}
    total = 0
    for (work, clients, engine), run in runs.items():
        prompt, length = (1024, 256) if work == "std" else (8000, 512)
        prefix = f"{ENGINES[engine]}_Qwen3-32B-FP8_c{clients}_isl{prompt}_osl{length}_"
        match = re.fullmatch(
            re.escape(BASE) + f"({prefix}[0-9]{{8}}_[0-9]{{6}})/profile_export[.]jsonl",
            run["src"],
        )
        require(match, run["src"])
        name = match[1]
        for file in ("profile_export.jsonl", "profile_export_aiperf.json"):
            path = f"{name}/{file}"
            files[path] = (root / path).read_bytes()
        meta = json.loads(files[f"{name}/profile_export_aiperf.json"])
        summary = summaries[name]
        require(
            meta["aiperf_version"] == "0.11.0"
            and not meta["was_cancelled"]
            and not meta["error_summary"]
            and summary["errors"] == 0,
            name,
        )
        sketch = TDigest(compression=500) if replay_digest else None
        gaps, first, itls = [], [], []
        records = files[f"{name}/profile_export.jsonl"].splitlines()
        for i, (line, row) in enumerate(zip(records, run["rows"], strict=True)):
            raw = json.loads(line)
            info = raw["metadata"]
            require(
                info["benchmark_phase"] == "profiling" and not info["was_cancelled"],
                name,
            )
            m = {key: item["value"] for key, item in raw["metrics"].items()}
            require(
                length == m["output_sequence_length"] == m["usage_completion_tokens"],
                name,
            )
            require(m["input_sequence_length"] in (prompt + 8, prompt + 9), name)
            total += length
            ttft = m["time_to_first_token"]
            itl = (m["request_latency"] - ttft) / (length - 1)
            intervals = m["inter_chunk_latency"]
            # Sensitivity only. Conditional on whole tokens arriving in nonempty
            # groups, the zero count is known even if group sizes are unavailable.
            zeros = length - 1 - len(intervals)
            require(zeros >= 0 and min(intervals) >= 0, name)
            require((str(i) in run["bundled"]) == (zeros > 0), name)
            close(itl, m["inter_token_latency"], name)
            for x, y in zip(
                row,
                (
                    ttft,
                    itl,
                    p99(intervals),
                    max(intervals),
                    p99(intervals + [0] * zeros),
                ),
                strict=True,
            ):
                close(x, y, name)
            if sketch is not None:
                # The processor updates once per request in nanoseconds.
                sketch.update([round(ms * 1_000_000) for ms in intervals])
            gaps.extend(intervals)
            first.append(ttft)
            itls.append(itl)
        for key, values in [
            ("time_to_first_token", first),
            ("inter_token_latency", itls),
        ]:
            for stat, fn in [("avg", mean), ("p50", median), ("p99", p99)]:
                close(meta[key][stat], fn(values), f"{name} {key} {stat}")
        require(len(gaps) == run["n"], name)
        close(p99(gaps), run["gap"], name)
        if engine == "TensorRT-LLM" and clients == 64:
            require(sum(ms > 1000 for ms in gaps) == 626, "One-second intervals")
            require(
                sum(row[3] > 1000 for row in run["rows"]) == 282, "Affected streams"
            )
        close(meta["inter_chunk_latency"]["p99"], run["aiperfGap"], name)
        if sketch is not None:
            close(sketch.quantile(0.99) / 1_000_000, run["aiperfGap"], name)
        close(summary["occ"], run["occ"], name)
        for rate in (
            summary["tok_s"],
            meta["output_token_throughput"]["avg"],
            len(records) * length / meta["benchmark_duration"]["avg"],
        ):
            close(rate, run["tps"], name)
    require(total == 1_152_000, "Generated tokens")
    digest = sha256()
    for path, content in sorted(files.items()):
        digest.update((path + "\n").encode())
        digest.update(sha256(content).digest())
    require(
        digest.hexdigest() == EXPORTS_SHA256,
        "Export bytes differ from the pinned 25 files",
    )
    print(
        "PASS  25 pinned files, 1,152,000 output tokens and 1,100,252 client chunk intervals"
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--exports", type=Path, help="Local results_matched directory at " + PIN
    )
    parser.add_argument(
        "--tdigest",
        action="store_true",
        help="Also replay aggregate chunk p99 with crick 0.0.8",
    )
    args = parser.parse_args()
    if args.tdigest and not args.exports:
        parser.error("--tdigest requires --exports")
    runs = read_runs()
    check_scenarios(runs)
    print(
        "PASS  12 embedded runs, 3,600 responses, five presets and streaming controls"
    )
    if args.exports:
        check_exports(runs, args.exports, args.tdigest)
        if args.tdigest:
            print("PASS  12 AIPerf pooled p99 estimates replayed with t-digest")
