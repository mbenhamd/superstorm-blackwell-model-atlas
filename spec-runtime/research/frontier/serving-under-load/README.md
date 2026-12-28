[Latency and scheduling](../latency.md) · [Research priorities](../../SOTA.md) · [Qualification](../../../bench/QUALIFICATION.md)

# Which streams met both deadlines?

**28 December 2026 · P0 B · Reanalysis of a public L40S experiment.** At eight clients the three engines delivered **118–119.4 output tokens/s**. Require a first token within 3 s and no chunk gap above 500 ms, and the same runs delivered **118.0, 48.6 and 1.2 passing tokens/s**. Define which delays count before ranking the engines.

[Offline explorer](LLM-serving-explorer.html) · [Original 11-page report](LLM-serving-runtime-report.pdf) · [Corrections and evidence by page](evidence.md) · [Pinned AIPerf exports](https://github.com/michalwojdylak/llm-inference-benchmarks/tree/721f035ebe317b2c7bfc6d90944d2b5cfc4292a3/aiperf-workspace/results_matched)

Download the HTML and open it locally. Try **Fast start**, select **TensorRT-LLM · 8 clients** under the table and compare the four streaming rules. The CSV includes all four outcomes for each displayed run. Use the two-engine filter to compare the historical vLLM and SGLang results. The PDF preserves the original review. Read the [SLOWeave metric correction and release update](evidence.md) before using its recommendations.

## Count the intersection

The [experiment](https://michalwojdylak.com/blog/llm-inference-benchmarks-vllm-sglang-tensorrt-llm) used Qwen3-32B on one NVIDIA L40S, a 35,328-token FP8 KV budget and a 9,216-token sequence limit. Each cell below has eight closed-loop clients, nominally 1,024 input and exactly 256 output tokens, 30 excluded warmups and 300 profiled responses. The exports record 1,032–1,033 input tokens. These are **single runs** from November 1–2. TensorRT-LLM used a separate weight conversion. No installed KServe route, quality parity or current engine performance follows from this comparison.

| Engine | All output tok/s | Passed both | Missed first token only | Missed stream only | Missed both | Passing tok/s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| SGLang 0.5.9 | 118.0 | 300 | 0 | 0 | 0 | 118.0 |
| TensorRT-LLM 1.2.1 | 119.4 | 122 | 0 | 178 | 0 | 48.6 |
| vLLM 0.32.0 | 119.2 | 3 | 259 | 33 | 5 | 1.2 |

At a 95% threshold, 285 responses must pass. The failure breakdown suggests different investigations.

- **SGLang** passed 284 at 2.6 s and 300 at 2.7 s with the same 500 ms maximum. One response separates the first result from the gate. Retest the boundary on fresh runs before choosing a service target.
- **TensorRT-LLM** already met the 3 s first-token target on every request. Increasing that allowance cannot fix any of the 178 streaming misses. Compare server send times with client arrivals to distinguish batching from buffering.
- **vLLM** missed first-token time alone on 259 requests. Even a perfect first token would leave only 262 streams under the gap limit. Reducing the queue alone cannot reach 285 if the gap distribution stays fixed.

### One deadline, three different questions

Hold first-token time and the numerical streaming limit fixed within each row. Count passing requests out of 300. The longest-gap column rejects even one interruption over the limit.

| Input / output | Engine at 8 clients | First token | Limit | Mean ITL | Within-stream p99 gap | Longest gap |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1,024 / 256 | TensorRT-LLM | 2 s | 100 ms | 300 | 224 | 16 |
| 8,000 / 512 | SGLang | 60 s | 100 ms | 300 | 300 | 70 |
| 8,000 / 512 | vLLM | 60 s | 100 ms | 298 | 295 | 1 |

**Ten of the 224 passing TensorRT-LLM streams still paused for over a second.** With 255 measured intervals, linear p99 interpolates between the 252nd and 253rd sorted values. Two arbitrarily long pauses can leave that statistic unchanged. Bundling also changes the sample size. Use the observed count per stream. Long inputs above use an illustrative 60 s window to expose this distinction. They have only one tested concurrency.

[AIPerf 0.11.0 mean ITL](https://github.com/ai-dynamo/aiperf/blob/38687855e98044fcf12ee48c6794128f10b6780b/src/aiperf/metrics/types/inter_token_latency_metric.py) divides request latency minus time to first token (TTFT) by output tokens minus one. Its [chunk metric](https://github.com/ai-dynamo/aiperf/blob/38687855e98044fcf12ee48c6794128f10b6780b/src/aiperf/metrics/types/inter_chunk_latency_metric.py) measures the time between adjacent content arrivals, excluding usage-only and terminal markers. A chunk may carry multiple tokens. These logs cannot reconstruct individual token times inside a burst. Preserve a visible-text clock separately for reasoning workloads.

**Does counting co-delivered tokens change the result?** Choose [Bundled tokens](LLM-serving-explorer.html#bundles) for a separate, conditional fourth metric. At 2 s and 150 ms, 239 of 300 TensorRT-LLM streams at eight clients pass by observed chunk p99. Adding a zero for each assumed additional token in a chunk raises that count to 282, clearing 90%. The longest-gap count stays at 26. The [VelServe analysis](../velserve.md#can-a-scoring-choice-change-the-decision) explains the assumption, the missing token evidence and the difference from the paper’s first-token deadline.

**A pooled p99 can reverse the verdict.** For TensorRT-LLM at 64 clients, exact linear interpolation gives 858 ms, AIPerf estimates 1,052 ms and 282 of 300 streams pause longer than a second. [Why the three numbers agree with the same logs](evidence.md#why-a-one-second-threshold-flips).

## Where the queue becomes expensive

| Standard workload, 32 → 64 clients | Output tok/s | Relative change | p99 TTFT in seconds | Streams with a pause over 1 s |
| --- | ---: | ---: | ---: | ---: |
| SGLang | 282.1 → 283.3 | +0.42% | 28.29 → 53.36 | 178 → 185 |
| TensorRT-LLM | 295.1 → 298.7 | +1.23% | 23.38 → 46.23 | 280 → 282 |
| vLLM | 230.3 → 228.9 | −0.62% | 16.57 → 63.47 | 298 → 294 |

The [summary](https://github.com/michalwojdylak/llm-inference-benchmarks/blob/721f035ebe317b2c7bfc6d90944d2b5cfc4292a3/aiperf-workspace/results_matched/summary.json) puts mean decoding occupancy near 21–25 in these six runs. More clients can wait without increasing useful batch width. The small rate changes have no replication error estimate. The measured grid skips 9–31 clients. Refine that interval first for the 3 s / 500 ms case, with lower loads for stricter targets.

**Check whether KV capacity explains the result.** The current [publisher card](https://huggingface.co/Qwen/Qwen3-32B-FP8/blob/aa55da1ecc13d006e8b8e4f54579b1ea8c3db2df/README.md) and [config](https://huggingface.co/Qwen/Qwen3-32B-FP8/blob/aa55da1ecc13d006e8b8e4f54579b1ea8c3db2df/config.json) give 64 layers, 8 KV heads and 128 values per head. At one byte per KV element, a full unsharded position costs `2 × 64 × 8 × 128 = 131,072` bytes. The cap represents **4.3125 GiB** of payload before scales, alignment, allocator overhead and workspace. Weight FP8 alone does not set KV precision. The actual November weight revision is unresolved.

Without sharing or page rounding, full reservations fit at most `floor(35,328 / (1,033 + 256)) = 27` short requests or `floor(35,328 / (8,009 + 512)) = 4` long ones. Partial sequences can coexist above those counts. The author's 71,552-token TensorRT-LLM diagnostic fits eight long reservations and reports 81.8 versus 25.1 tok/s. It has only 24 profiled requests and stays outside the matched set. Compare equal KV budgets first, then each engine's natural allocation under equal total memory.

## What to test in Sillage

1. **Start on the required KServe path with vLLM and SGLang.** Capture the installed version, resource kind, runtime, rendered command, image digest, probe behavior, buffering and route. All remain unknown here. Freeze the target, tokenizer, template, precision, output policy, quality test, topology, GPU allocation and cache state. Qualify B300 and MI355X separately. [Release-specific controls](evidence.md#what-to-pin-for-a-rerun)
2. **Locate the delay.** Record scheduled arrival, dispatch, admission, first content, every subsequent content chunk and terminal status. Compare with server emission times and prefill/decode spans. Cross cold unique prompts with warm shared histories. If server emissions are regular while the client stalls, investigate gateway buffering and connection reuse before changing the worker.
3. **Vary one constraint.** With speculation disabled, sweep active requests separately from prefill work. For a stall correlated with long prefills, compare smaller chunks against the [deadline policy](../latency.md) at the same offered rate. Track oldest waiting prompts, replayed positions, preemptions and the slowest rank. If decode-only already misses, reducing prefill cannot cover the deficit. Compare routing and KV handoff only after this control.
4. **Confirm on new traffic.** Separate highest passing output, highest tested passing client count and highest stable open-loop arrival rate. Charge errors, rejections, cancellations and missing terminals to the offered cohort. Include drain, dedicated draft GPUs and both pools in allocated GPU-seconds. Reject a gain that loses quality, starves long requests or grows backlog. Use [paired blocks](../../../bench/statistics.md) and the existing [P0 B criteria](../../../bench/QUALIFICATION.md). The example thresholds here have no approval status.

## Reproduce the arithmetic

From `spec-runtime/`, run the [standard-library checker](../../../tests/check_serving_explorer.py). The first command checks the embedded metrics and preset results. For a full comparison, use a checkout of the [benchmark revision](https://github.com/michalwojdylak/llm-inference-benchmarks/commit/721f035ebe317b2c7bfc6d90944d2b5cfc4292a3) outside the atlas.

```sh
python3 -B tests/check_serving_explorer.py
python3 -B tests/check_serving_explorer.py --exports /path/to/llm-inference-benchmarks/aiperf-workspace/results_matched
```

To reproduce the separate AIPerf estimate, replay the same files using the optional dependencies below. The base checks need only Python 3.10 or later.

```sh
uv run --no-project --python 3.12 --with crick==0.0.8 --with numpy==2.5.5 \
  tests/check_serving_explorer.py --tdigest --exports /path/to/llm-inference-benchmarks/aiperf-workspace/results_matched
```

The export check reads the shared summary plus 12 pairs of JSONL profiles and AIPerf summaries. It verifies the 25-file fingerprint and recalculates the four original millisecond values of every embedded row, the conditional p99 with zeros, pooled gap statistics and output rate. Only the 741 streams with fewer gaps than output tokens minus one need a separate value in the HTML. The 12 FP8 cells exclude AWQ and GPTQ. All 3,600 profiled requests have fixed output within each run, no reported errors and **1,152,000 output tokens** in total. The HTML embeds only derived numbers and public links.

For each stream, interpolate p99 at zero-based index `0.99 × (n − 1)` after sorting its gaps. Compare unrounded metrics with inclusive deadlines. For these fixed lengths only, passing output equals raw output times the joint pass fraction. For mixed lengths, sum actual generated tokens from passing requests and divide by the measured time. For a pair of responses with 10 and 990 tokens, passing only the shorter response yields 1% of the tokens even though half the requests pass.

This self-review reproduced calculations from public exports, without running a model or certifying the original measurements. Registry keys beginning with `SR28-` and the `serving_under_load_2026_12_28` lock entry in the atlas record provenance. Existing formal claims and qualification thresholds are unchanged.
