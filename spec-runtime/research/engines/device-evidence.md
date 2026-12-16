[Design index](../../INDEX.md) · [Fleet study](../../bench/fleet.md) · [Precision ownership](../../runtime/lib/artifact/precision-map.md) · [Target qualification](../../runtime/providers/device-selection.md)

# Which GPU results can be compared?

**15 December 2026.** Keep separate numerical contracts and target-specific kernels. Drop the fixed rule linking pool capacity to kernel index width. The published ratios below describe different systems, operating points and output lengths. Use them to choose experiments. No row in the [per-device register](../../models/fleet/checkpoints.csv) changes status.

## Reconstruct the comparison before choosing a backend

The [MLCommons v6.0 summary](https://github.com/mlcommons/inference_results_v6.0/blob/4d3916ac9cf474b679cdfcf492d43a0559418ad1/summary_results.json) contains 520 records at the inspected commit. Filter on `Category == closed`, `Suite == datacenter`, `Model == llama2-70b-99`, `Nodes == 1` and `Total Accelerators == 8`. Join by scenario. Keep the submission ID, precision and missing cells. The table uses tokens/s from `Performance_Result` and computes AMD divided by the named B300 submission within each column.

| Submitter and system | Offline | Server | Interactive |
| --- | ---: | ---: | ---: |
| 6.0-0002 AMD MI355X, FP4 | 103,480 | 100,282 | 73,608.2 |
| 6.0-0073 NVIDIA DGX B300, FP4 | 112,954 | 107,318 | No row |
| AMD / NVIDIA | 91.61% | 93.44% | Undefined |
| 6.0-0024 Dell XE9780L B300, FP4 | 108,669 | 108,392 | 70,724.3 |
| AMD / Dell | 95.23% | 92.52% | 104.08% |
| 6.0-0010 Cisco B300 | 115,730 | 114,504 | No row |
| AMD / Cisco | 89.42% | 87.58% | Undefined |

The rounded 92%, 93% and 104% can be recovered by **changing the B300 comparator**. Another plausible 3.1× figure comes from 100,282 divided by 31,888.9, the Server score of MangoBoost's 6.0-0070 MI325X stack. That comparison also changes FP4 to FP8 weights, software and host processor. None of these ratios isolates an accelerator, programming language or kernel.

### The same two runs tell three stories

The two Interactive rows carry `inferred=1` in the summary. Their [AMD run log](https://github.com/mlcommons/inference_results_v6.0/blob/4d3916ac9cf474b679cdfcf492d43a0559418ad1/closed/AMD/results/8xMI355X_2xEPYC_9575F/llama2-70b-99/Interactive/performance/run_1/mlperf_log_summary.txt) and [Dell run log](https://github.com/mlcommons/inference_results_v6.0/blob/4d3916ac9cf474b679cdfcf492d43a0559418ad1/closed/Dell/results/XE9780L-B300-SXM-270GBx8_TRT/llama2-70b-99/Interactive/performance/run_1/mlperf_log_summary.txt) both report valid LoadGen Server runs in the Interactive directory, with 450 ms first-token and 40 ms time-per-output-token targets. The [ordinary AMD Server run](https://github.com/mlcommons/inference_results_v6.0/blob/4d3916ac9cf474b679cdfcf492d43a0559418ad1/closed/AMD/results/8xMI355X_2xEPYC_9575F/llama2-70b-99/Server/performance/run_1/mlperf_log_summary.txt) instead uses 2,000 ms and 200 ms. Include the directory and thresholds in the trial identity. Parsing only the LoadGen scenario field could merge them.

| Interactive run statistic | MI355X | Dell B300 |
| --- | ---: | ---: |
| Completed tokens/s | 73,608.25 | 70,724.35 |
| Completed samples/s | 260.10 | 258.26 |
| Implied tokens per completed sample | 283.00 | 273.85 |
| p99 first token, ms | 447.56 | 154.79 |
| p99 time per output token, ms | 38.89 | 39.87 |

The 1.0408× throughput ratio factors into approximately 1.0071× as many samples per second and 1.0334× as many tokens per sample. That is an identity using rounded logs. The logs do not explain why lengths differed. More generated tokens need not mean more successful jobs. Use equal replay lengths for kernel attribution and count completed sessions separately for product decisions. A percentile of request-level time per output token cannot certify the [client gap limits](../../architecture/requirements.md).

[AMD's v6.0 account](https://rocm.blogs.amd.com/artificial-intelligence/mlperf-inference-v6.0/README.html) describes vLLM request reordering, prefill, extension and decode paths, shuffled KV, AITER assembly decode and MXFP4 GEMM tuning. It provides no isolated HipKittens contribution for this score. The [v6.1 follow-up](https://rocm.blogs.amd.com/artificial-intelligence/mlperf-inf-v6.1/README.html) adds a concrete competitor to beat, `rocm_aiter_act_mul_and_mxfp4_group_quant`. Compare fused SiLU, multiplication and dynamic scaling against a separated implementation using identical group boundaries and rounding. Count extra input reads, temporary writes, scale reads and elapsed projection time.

[HipKittens Table 4](https://hazyresearch.stanford.edu/static/posts/2025-11-09-hk/hipkittens.pdf#page=9) contains its own negative control. For a square 9,216 BF16 GEMM on MI355X, changing row-major order to W7/C216 increased L2 hits from 55% to 79% while throughput fell from 1,113 to 991 TFLOP/s. W5/C25 reached 1,145. Sweep tile order at fixed arithmetic on [real expert shapes](../../runtime/providers/expert-shapes.md) and include work partition tails. Selecting by L2 hits alone would favor the slowest of these three.

## What AgentX measured

The [25 August GLM 5.3 comparison](https://inferencex.semianalysis.com/blog/glm-5-3-agentx-nvidia-vs-amd-sglang-150-toks) reports up to fivefold NVIDIA cost efficiency at 150 tokens/s/user p90 interactivity **with the open-source SGLang comparison**. Do not generalize this result to B200 with vLLM. No controlled experiment in that article separates address width, prefix retention or KV offload. In a [companion comparison](https://inferencex.semianalysis.com/blog/glm-5-3-agentx-mi355x-atom-vs-gb300-nvl72), AMD ATOM beats GB300 NVL72 on part of a different curve, using output length divided by end-to-end time. That axis includes the first-token wait. Neither result predicts the B300 and MI355X service curves for this fleet.

Run a matched replay on [05 and 08](../../models/fleet/glm.md) separately, with the same renderer, bytes, generated lengths, tool pauses, scheduling policy and precision **within each checkpoint comparison**. Cross prefix retention on/off with host offload on/off where the engine supports each combination. Record retained positions, cold replays, host traffic, queue time, token gaps and allocated GPU-hours. Keep address correctness mandatory in every arm. Add 09 as a separate hybrid recovery case. Report the tuned vLLM and SGLang alternatives and eligible vendor engines independently. Apply [paired pilot and confirmation rules](../../bench/statistics.md). If a tuned incumbent achieves the same [P0 outcomes](../../bench/QUALIFICATION.md), retain that control and drop the proposed native optimization.

## Replace the capacity threshold with an address proof

A test such as `DeviceTensorView::requires_64bit_kernel_indexing` can fail if it consults only one size. A 64-bit shape or host pointer does not establish representability in the provider's actual indexing instructions. [AITER issue 5765](https://github.com/ROCm/aiter/issues/5765) records a September observation on **MI350X**, ROCm 7.2.3 and `amd-aiter 0.1.21.post2`, with different outcomes for BF16 MLA variants at ratios 16, 32, 64 and 128. It motivates a regression test. The status of any deployed MI355X binary needs its own evidence.

**Worked example.** Assume one unpadded cache per layer for GLM rows 05–08, with BF16 storage for 512 latent and 64 rotary channels. Each position uses 1,152 bytes. In a common array of private sessions, 15 sessions of 237,000 positions occupy 4,095,360,000 bytes. Sixteen occupy 4,368,384,000. These are illustrative single-layer figures before other state or alignment. At byte offset zero and row numbering from zero, the following wide-integer checks expose the difference between where a row starts and where it ends.

| Exclusive byte limit from this base | First row crossing the limit | Bytes still available from its start | First row entirely past |
| --- | ---: | ---: | ---: |
| 2³¹, nonnegative signed 32-bit offsets | 1,864,135 | 128 | 1,864,136 |
| 2³², unsigned 32-bit offsets | 3,728,270 | 256 | 3,728,271 |

Row 3,728,270 begins at 4,294,967,040. A one-token query selecting that row crosses the second limit. Its own sequence length is irrelevant. If the pool reports just the physical bytes currently mapped in a sparse virtual reservation, even a small resident set can select a distant row. Conversely, an aligned 1 MiB region in an 8 GiB allocation may fit a narrow variant when every checked offset is relative to that region and every intermediate fits.

1. The planner records the admissible layout and candidate kernel variants. The provider declares each address expression's base, units, signedness, intermediate width, vector access width and alignment. Payload, scales, index lists, page tables, partial reductions and output all need separate bounds. Check both the launch's logical count and the maximum mapped physical ID. A count of 16 pages gives no upper bound of 15 on page IDs.
2. Before issue, the rank binds the physical view and [checks the reachable range](../../runtime/lib/schema/tensor-view.md). For unsigned byte offsets with exclusive limit `L` and a positive access width `w` at relative start `b`, require `b < L` and `w <= L - b`, in addition to the live mapped interval. Prove the arithmetic producing `b` in wider checked units. For a device-produced index stream, certify the full permitted domain and producer bounds or choose a qualified wider path up front. Avoid an uncapped device-to-host scan.
3. Exercise the rows immediately below, at and above both boundaries with distinct finite values and an independent FP32 projection. Repeat after permuting physical pages and on every enabled graph bucket, head ratio, page size and exact binary. Zero visible history must take the specified empty path. A changed binding invalidates any stale proof. No qualified variant means refusal before dispatch.
4. Keep a stable owner for the index and scale tables through final consumption. A cancellation after submission can suppress output while an earlier mapping is still being read. Require the rank's [last-use proof](../../runtime/lib/state/last-use.md) before reusing or rebinding it. A mismatched receipt cannot clear the charge.

This approach allows narrow local arithmetic behind a verified 64-bit base adjustment. Compare it to a fully wide implementation only after both pass the same references. Never select an unproven narrow variant to demonstrate a speedup.

## Replace a format flag with a numerical equation

Retain the distinction between encoded values and scales. Replace `is_unquantized()` based on group width with an explicit recipe. Even an INT8 tensor with a single scale per tensor requires decoding. Width one can also describe scaled individual elements. [HIP's device table](https://rocm.docs.amd.com/projects/HIP/en/docs-7.2.0/reference/low_fp_types.html) distinguishes native FNUZ FP8 on CDNA3 and OCP FP8 on CDNA4. Check the [MI355X gfx950 target](https://rocm.docs.amd.com/en/docs-10.0.0/reference/gpu-specs.html) and [B300 capability 10.3](https://developer.nvidia.com/cuda/gpus) independently. Neither target can infer the source encoding.

| Fixture | Independent expected result | Wrong shortcut it detects |
| --- | --- | --- |
| [E4M3FN and FNUZ](https://onnx.ai/onnx/technical/float8.html) | Byte `0x38` gives 1 and 0.5 respectively. Byte `0x80` gives negative zero and NaN. | Reinterpreting an FP8 byte or merely doubling the scale fails on exceptional values. |
| [OCP MXFP4](https://www.opencompute.org/documents/ocp-microscaling-formats-mx-v1-0-spec-final-pdf) | 32 E2M1 ones with E8M0 byte `0x7f` decode to 32 ones. The dot with all ones is 32. | The same scale byte in E4M3FN denotes NaN. |
| [NVFP4 reference recipe](https://docs.nvidia.com/deeplearning/transformer-engine-releases/release-2.16/user-guide/features/low_precision_training/nvfp4/nvfp4.html) | Same payload, global decoding multiplier 1 and two 16-lane E4M3 scales `0x38` and `0x3a` decode to 1 and 1.25. Dot is 36. | Exact repacking to a single MXFP4 group is impossible. No E2M1 magnitude in {0, 0.5, 1, 1.5, 2, 3, 4, 6} times a power of two equals 1.25. |

A boolean for the presence of a global scale loses where it applies. [CUTLASS grouped GEMM](https://docs.nvidia.com/cutlass/latest/media/docs/operators/tutorials/010_moe_grouped_gemm.html) applies two operand factors per group in an epilogue. [cuDNN's gated-attention path](https://docs.nvidia.com/cudnn/latest/operations/Attention/gated_attention_block) documents a local FP4 representation without a global scale. Bind the exact operation and schema version. For two synthetic experts with local outputs 32 and 16, effective multipliers 0.5 and 2, and routing weights of 0.5 each, the combined result is 24. Permuting the two scale entries alone yields 36. Both accesses are in bounds.

### Apply the tests to the original fleet

| Checkpoints | Required additional discriminator |
| --- | --- |
| [01–04](../../models/fleet/deepseek.md) | Match every intended role, including prediction experts. No automatic interpretation of `expert_dtype=fp4` as an NVFP4 recipe. |
| [05–11](../../models/fleet/glm.md) | Exercise the 1,152-byte synthetic layout above for full GLM. For Flash recompute bounds from the actual layout without the rotary tail. Row 08's layer 23 attention output uses a 128 × 128 FP8 weight block and dynamic 128-wide inputs despite global 32-wide FP4 settings. |
| [12–15](../../models/fleet/qwen.md) | Keep recurrence, activation, expert and cache precision independent. Crossing a shard cut must preserve global scale origins. |
| [16–19](../../models/fleet/mistral.md) | Recompute strides for Small and Medium. For Large compare the exact source, online conversion and row 19 separately. |
| [20–21](../../models/fleet/gemma.md) | Move an outlier across a 128-input boundary. Measure which neighboring values change before and after the activation reduction. |
| [22–23](../../models/fleet/kimi-inkling.md) | Swap expert order with and without its scale permutation. Only the complete permutation may preserve the reference. |

The artifact reader owns the decoded equation and evidence of any conversion. The provider owns layout, index arithmetic and the kernel variant. The qualification record binds both to the image and target. Invalidate the affected plans on an exporter, layout, compiled object or numerical policy change. Keep [dispatch](../../runtime/lib/artifact/precision-map.md) independent of scheduler policy.
