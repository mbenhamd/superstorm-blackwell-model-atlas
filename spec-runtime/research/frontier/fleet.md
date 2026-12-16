[Research index](README.md) · [23 checkpoints](../../models/fleet/README.md) · [Compare with incumbents](../engines/registry-matrix.md) · [Company test](../../bench/fleet.md)

# Which paper techniques survive these checkpoints?

**15 December 2026 · Research hypotheses.** The links identify the versions read. Treat preprint results as author reports. None of the following speed figures is a result from the company's cluster. Each experiment has a version that can be tried before implementing a new engine.

## 1 · Keep exact selection while shrinking score traffic

[AttnEx, sections 3.5–4](https://arxiv.org/html/2612.01233v1) combines two interventions. It changes per-layer head counts through training and offers a streaming top-k path that avoids a full score matrix on long contexts. The authors evaluate DeepSeek-V3.2 and GLM-5.1 with Hopper kernels. Their choices for head reduction and crossover sizes cannot be imported into these checkpoints. [IndexCache, sections 3–4](https://arxiv.org/html/2603.12201v1) also shows that where reuse occurs matters for accuracy.

**Our experiment.** Preserve every trained head, scoring rule, producer and selection budget. Add a provider option for identical ranking on a stream of score tiles. Start on 05, then cover 18, 09 and 15. Use the existing engine's best selection kernel and a materialized reference. A full query with 237,000 candidate scores in FP32 has 948,000 bytes of scores. At 32 queries that is 30,336,000 bytes for a single matrix. The final 2,048 unsigned 32-bit IDs per query occupy 262,144 bytes. These are endpoint sizes, not an expected traffic ratio. An incumbent may already stream, compress groups or store fewer scores.

**Exactness argument.** Give eligible finite scores a total order consistent with the checkpoint and its tie policy. Partition candidates into disjoint sets of logical IDs. Within each set keep its best k. Any discarded ID has k better IDs in that same set and cannot be in the global best k. Merge the survivors with the identical comparator. This proves the reduction given equal input scores. It does not prove that different tensor-core accumulation produces those scores. Never truncate a threshold bin with unresolved ties. Reject nonfinite or ambiguous cases according to the agreed reference. A reused group selection must be expanded for each reader with its own position and page mapping.

**Challenge.** Put all winners in one tile, repeat scores at the kth boundary, shuffle pages, mask all positions and give the last partial group the highest eligible values. Measure candidate spill, scan bytes, sort cost, workspace, consumer gather and the slowest rank. Test 128, 512, 2,048 and 237,000 valid positions plus group edges. Drop the fusion if materialization is already hidden, the fallback tail is worse or selected positions drift. Altering the trained head count or the sharing map belongs to a separate quality experiment.

## 2 · Compile the state graph and exploit only the sharing that exists

[TimelyRT, sections 3–5 and Table 2](https://arxiv.org/html/2612.14413v1) makes time and state explicit across serving stages. Across its twelve Prefix-Agent setups, throughput is 1.10× versus vLLM and 0.99× versus SGLang by geometric mean. The per-group results vary. A compiler alone does not establish a fleet advantage.

**Our extension to test.** Emit separate lifetime intervals for latent history, selected logical positions, unfinished groups, recurrent versions, slow transfers and speculative branches. Run the same region graph through an interpreter and a prebound plan. Compare with an incumbent extension that receives just the producer table. The [placement experiment](../../runtime/lib/plan/stage-cuts.md) shows that the same optimization affects the two backbones differently. Include compiler and recapture time, load-time memory, invalidations, launch gaps and effort to add the next model. Stop adding compiler machinery if the simple table achieves the same end-to-end outcome.

## 3 · Pay for a usable restart rather than a raw hit

[CoRE and APP, sections 3–5](https://arxiv.org/html/2612.16206v1) coordinate cross-tier KV residency and victim selection. Their serving experiment uses four Ascend 910B accelerators, Qwen3-30B-A3B-Instruct-2507, vLLM 0.30.0 and Mooncake. Their reported reductions in mean TTFT concern those workloads. One trace is reconstructed from token counts. The study does not demonstrate correctness of hybrid recurrent restores on the fleet.

**Our extension to test.** Assign a value to the smallest complete restart bundle. In 09 or 15, one missing convolution tail or group accumulator can invalidate otherwise resident pages. For each candidate eviction estimate extra recompute, transfer and queue delay caused by losing the last complete bundle for one or more active sessions. Charge only marginal bytes whose last lease can retire. Use measured return probabilities from a chronological training slice. Compare against LRU, session affinity, prefix length, and policy using the same residency but no completeness information. Include a cold-traffic floor. Abandon the more complex score when future returns are too unpredictable or policy cost exceeds saved wait.

[DeepSeek's technical report, section 3.2.2](https://arxiv.org/html/2609.19969v1) explicitly studies the quality tradeoff of bounded sliding-window replay. Give the 128-position shortcut its own mode on 01–04. Keep complete-history replay and exact stored restart as controls. A quality-tested approximation can be useful, but a prefix created that way requires separate provenance.

## 4 · Move deterministic table lookups off the critical path

[Engram, system design](https://arxiv.org/html/2601.07372v1) exploits token-derived addresses to prefetch from host memory. Unlike routed experts, an observed prefix can determine some future lookup addresses before earlier layers finish. The [DeepSeek](../../models/fleet/deepseek.md) and [Qwen4](../../models/fleet/qwen.md) cases are a useful paired test of which infrastructure can be shared.

**Our experiment.** On each device compare fully resident when it fits, synchronous gather, deduplicated gather and bounded prefetch. Freeze hash parameters, EOS reset rules, inverse permutation and rounding. Separate prompt, one-token decode and tentative draft rows. Limit staging bytes and cancel interest on rejected branches while retaining pending DMA ownership. Vary NUMA placement and compete against concurrent prefix restore and EP traffic. Record unique rows per request, useful transferred bytes, late and unused prefetch, ready-to-use time and queue delay. Disable the path where staging or exposed links cost more than the saved HBM.

## 5 · Treat low-bit KV as a separate model-quality question

[BitDecoding-FP4, sections 3–5, Fig. 10 and Appendix G](https://arxiv.org/html/2611.09825v1) coordinates query residuals, probability quantization and native FP4 execution. The end-to-end serving figure uses Qwen3-4B and Qwen3-30B-A3B with long prompts on B300. The paper's separate sparse-MLA case reports memory and quality, omitting latency speedup because the active window is fixed. It does not supply an MI355X result.

**Our experiment.** Start with 17's full dense history, 20/21's global layers and an unmodified local window. Compare BF16, supported FP8 and independently qualified low-bit history with identical weights. Separate storage-only packing followed by higher-precision attention from arithmetic in low precision. Re-evaluate the exact native encodings and decode kernels on each target. Then try a separate capacity experiment on indexed latent histories. Do not quantize recurrent matrices, the selector or the draft head as a side effect. Evaluate retrieval at multiple distances, tool arguments, long-run divergence, real peak resident bytes, dequantization, graph eligibility and completed sessions per GPU-hour.

**Stop rule.** A lossy path needs a predefined quality margin on each required dataset and long-session task, including rare failure strata. If the apparent improvement requires a different weight set, shorter context or less challenging evaluation, report a different experiment. Keep capacity-only improvements distinct from lower latency at the same concurrency.

## Research order with four P0 tracks

Start with the exact streaming selector, shared-source analysis, restart-bundle attribution and a held-out importer in parallel. Each has a cheaper extension control. Put the numerical alternatives on a separate branch of the experiment schedule after the exact reference is available. The [expert placement cases](../../runtime/providers/expert-shapes.md) and [earlier speculation review](verification.md) cover compute imbalance and verification cost. They must be measured together before optimizing one at the expense of the other.
