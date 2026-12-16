[Design](../../../architecture/concepts.md) · [Tensor bytes](weight-bytes.md) · [Scale rules](precision-map.md) · [Engine evidence](../../../research/engines/flat-models.md)

# A weight walk must account for every destination slice

Keep one traversal of the logical module tree. The purpose of that traversal is to emit requirements. Compile those requirements against the selected inventory and topology before issuing any reads of payload data. An exact set of loaded parameter names is insufficient. A single packed weight can have three equally named writers and one missing section.

This is a cold-path specification. It can sit inside the current [model compiler](../../../architecture/model-compiler.md) without a new runtime subsystem. The model reader names the logical values. The format reader describes the file coordinates and scale laws. The planner owns the rank cut and the provider owns physical packing. Neither the scheduler nor a generic linear layer class should parse model repository names.

## The smallest useful records

| Record | Essential fields | Who can issue it |
| --- | --- | --- |
| Required value | Component, layer, operation, role, expert or head interval, axes, source or derivation, component enabling condition, numerical contract | Family recipe, independent of the file contents |
| Source slice | Manifest and file key, container coordinates, logical axis map, type, packing and scale dependencies, provenance of the layout | Checked artifact reader |
| Destination slice | Rank, local storage ID, role, half-open logical interval, layout and output scale domain, allowed replication or alias | Placement and packing passes |
| Binding | Source or typed derivation → destination, transformation order, prerequisite IDs, reason for any duplicate reader, expected inverse or numerical check | Loader plan compiled once per artifact and placement |
| Completion | Plan generation, binding ID, bytes or elements by unit, completed validation and last-use evidence, terminal outcome | Executing owner, after transfer and conversion have actually finished |

A role is a typed identity, independent of the spelling of a file key. Include branch identity for target, draft, vision, adapter and output head. Give each direct buffer, including a persistent running statistic, its own requirement. Keep derived tables out of the checkpoint inventory unless the format actually supplies them. A derivation must specify inputs, formula, parameters and a check. A name that happened to be absent cannot be promoted to a derivation.

## Compile once and audit both directions

1. **Expand demand.** Select the feature contract before opening data shards. Walk only the reviewed modules, in a deterministic order. Intern the ID for each distinct mathematical value. If two consumers are tied, record both readers and one source identity. Generate every required local destination after placement, including scale planes and nonzero padding policy. Reject unsupported or ambiguous layouts.
2. **Resolve supply.** Enumerate the chosen manifest's names and header ranges once. Expand the [precision rules](precision-map.md) in the publisher's namespace. Apply one documented external-to-logical mapping. Keep aliases, legitimate duplicate inputs and source precedence explicit. A source arriving twice through separate manifests is a conflict until the dialect declares a relationship and the values are verified.
3. **Prove coverage.** For each destination plane, order half-open intervals by start and then end within a canonical row, head or block domain. Require an exact, disjoint cover of the declared valid region. Check other axes, nibble origin and scales before treating a row as complete. For strided layouts use the provider's inverse map to verify the correspondence. Validate initialized padding separately. Hashing names alone loses intervals and multiplicity.
4. **Prove supply accounting.** Every source region has a consumer, a documented duplicate or a scoped disposition such as disabled component or format metadata. An off-stage role needs a positive owner at another participating stage or a checked derivation. A fused source may have multiple consumers. Record the allowed fan-out for each logical section independently. Unknown tensors remain unresolved. Never infer that a missing destination is optional.
5. **Issue bounded transfers.** Topologically order bindings by dependency. Coalesce adjacent checked byte ranges only if layout, source owner and transfer lifetime allow it. Permit concurrent reads into distinct destinations or one read followed by a documented fan-out. Bound host mappings, pinned bytes, pending weight/scale pairs and peak old-plus-new packs. A first-half arrival may fill private storage but cannot make a partially paired role ready.
6. **Seal or quarantine the generation.** Join one successful completion for each required binding on each rank, matching the same manifest, role map and group plan. Deduplicate identical receipts by `(generation, rank, binding, phase)`. Refuse conflicting receipts, duplicate writers, unexpected generations and incomplete scale pairs. Retain all old owners until outstanding work retires. A failed candidate stays invisible. A previously active generation may continue serving if its resources and execution context remain healthy.

Partial visibility is permissible only via a separate, explicitly requested and fully checked feature contract. If a promised prediction head fails to bind, fail that plan. Ordinary decoding may still have its own qualified plan. The distinction prevents a hidden loss of speculative acceptance.

## Worked trace · rank 5 of eight, Gemma full layer 5

The [20 and 21 configurations](../../../models/fleet/gemma.md) give 32 queries, four global KV heads, global head width 512 and hidden width 5,376. Full layers use one raw projection for K and V. [vLLM's Gemma mapper](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/gemma4.py#L91-L131) illustrates fan-out from a single K source. The [QKV layer](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/layers/linear.py#L1141-L1161) defines replicated KV heads and [uses the replication factor](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/layers/linear.py#L1381-L1399) to select a source shard.

Assume a text-only fixture, no adapter, output-major source matrices and a rank-local pack in order Q, K, V. Use zero-based indices. The following trace is a proposed representation of the loaded projection, independent of the published files' byte order. It excludes bias, padding, activation scales and allocation granularity.

| Source role and rows | Logical consumer | Rank 5 pack rows | Reason |
| --- | --- | --- | --- |
| Q [10,240, 12,288) | Query heads 20–23 | [0, 2,048) | Four queries per rank |
| K [1,024, 1,536) | Key head 2 | [2,048, 2,560) | Two-way replication across ranks 4 and 5 |
| Same K [1,024, 1,536) | Raw value head 2 | [2,560, 3,072) | Explicit fan-out, followed by a separate V transform |

The source contains only 2,560 distinct rows used by this rank. The packed form occupies 3,072 rows. At one payload byte per value the two sizes are **13.125 MiB and 15.75 MiB** respectively. A shared calculation can remove the duplicated input projection only if the downstream consumers remain distinct, including their normalization, rotation, adapter and cache-write obligations.

For row 20, 42 scale columns correspond to the 5,376 input features. Rank 5 reads Q scale rows [80,96) and K scale rows [8,12) of the respective matrices. In the example pack the output scale rows are [0,16), [16,20), [20,24). Row 21 uses per-channel weight scales instead. These counts describe the source schemes before any provider-specific conversion.

| TP | Local Q heads | Local KV heads | Ranks per KV head | QKV payload MiB per rank | Row 20 scale factors distinct / packed | Row 21 scale factors distinct / packed |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 32 | 4 | 1 | 105 | 6,048 / 6,720 | 18,432 / 20,480 |
| 2 | 16 | 2 | 1 | 52.5 | 3,024 / 3,360 | 9,216 / 10,240 |
| 4 | 8 | 1 | 1 | 26.25 | 1,512 / 1,680 | 4,608 / 5,120 |
| 8 | 4 | 1 | 2 | 15.75 | 840 / 1,008 | 2,560 / 3,072 |

**Reproduction.** For TP T in the table, let q = 32/T and k = max(1,4/T). Distinct weight rows are 512(q+k), packed rows 512(q+2k). Multiply rows by 5,376 for payload bytes, by 42/128 for row 20 weight factors, or by one for row 21. The analytical check enumerated each rank at each T for both public text configurations, confirming every Q head is used once globally and every K head supplies exactly twice the replication count in the duplicated pack. No file payload or device kernel was executed.

**Mutation test.** Put the head index, role and original channel into independent sidecar labels on a tiny reference. Replace K head 2 by head 3 on rank 5, leave destination shapes and names unchanged, then invert the mapping. A name set, element count and valid range test all pass. The expected Q-to-K relation fails because every query h must map to floor(h/8). Repeat with only the K scale slot changed. Repeat with all channels equal so only the role labels can catch the error.

## Counterexamples to a universal split rule

[MiMo issue 42803](https://github.com/vllm-project/vllm/issues/42803) reports a particular conversion with 24,576 Q, 1,536 K and 1,024 V rows in globally concatenated order. At TP8 a blind equal chunk contains 3,392 rows. Chunks 0 through 6 contain only Q. Chunk 7 contains 832 Q, all K and all V. Each intended rank instead needs 3,072 Q, 192 K and 128 V. This is a useful arithmetic regression fixture outside the company's fleet.

A separate [vLLM 0.35 FP8 reader](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/mimo_v2.py#L600-L646) describes a pre-sharded representation with **local Q, K and V inside each source chunk**. If checkpoint and execution partitions match and scales align, chunking can be correct. Other cases require a permutation, padding or explicit re-quantization with the original scales. The [prediction path](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/vllm/model_executor/models/mimo_v2_mtp.py#L293-L333) uses the same helper. The [tests](https://github.com/vllm-project/vllm/blob/4cc0dd4cb95e7cbe783e2532778520cfda95b914/tests/models/quantization/test_mimo_v2_qkv_shard.py#L188-L278) separate exact chunk and gather cases. A layout tag or exporter proof is mandatory. The same total shape admits both interpretations. Never infer section ordering from an observed output defect or from the distribution of scale bytes alone.

## Tied values, optional branches and delayed writes

| Case | What the walk must prove | Fault to inject |
| --- | --- | --- |
| Gemma 20/21 tied embedding and output head | Keep both role IDs, one declared logical value and all local copies needed by the two stages. If both inputs are supplied, verify the documented tie under the actual representation. | Supply two tensors of equal shape but different data. Reject the tie, even if the second name would usually be skipped. |
| [GLM 11](../../../models/fleet/glm.md) draft layer 45 | Apply the explicit FP8 rule to expert 7's up projection when that component is enabled. Record a scoped skip if it is disabled. A global expert policy cannot consume the branch by accident. | Supply all other expert slices of the same fused parameter, including gate and down. Omit only the up scale. Require the precise missing interval in the diagnostic. |
| [DeepSeek 04](../../../models/fleet/deepseek.md) shared expert | Preserve its logical identity even if the packed implementation appends it to the routed matrix. Emit distinct expected gate, up and down contributions. | Deliver the last routed expert twice instead of the shared one. One fused runtime parameter name may still be reported as loaded. |
| [Kimi 22](../../../models/fleet/kimi-inkling.md) and a separate draft | The observed text config declares zero NextN layers. An optional drafter requires its own approved artifact. [TokenSpeed's Kimi-K3 draft path](https://github.com/lightseekorg/tokenspeed/blob/ca7156588c4b43e91f05c7a13bd89746882cd9a9/python/tokenspeed/runtime/models/kimi_k3_nextn.py#L374-L392) can alias the target embedding off-pipeline. Its [last stage](https://github.com/lightseekorg/tokenspeed/blob/ca7156588c4b43e91f05c7a13bd89746882cd9a9/python/tokenspeed/runtime/models/kimi_k3_nextn.py#L505-L522) requires a loaded embedding under PP. | Demonstrate a missing checkpoint embedding in both topologies. Do not infer this auxiliary branch is present in the K3.1-Pro export. |
| Running statistics in a vision component | Distinguish required persistent buffers, synthesized temporaries and frozen parameters. Their training flags do not determine their loading obligations. | Supply non-default statistics and omit just the variance. Reject a missing required buffer before first output. |
| Two asynchronous shard readers | Join data and scales by role, slice, generation and encoding. A module hook can repack only after its complete prerequisite set is ready. | Deliver old scale, new weight, cancellation, then the correct scale. Reject old completion and retain each mapped source until its last DMA read is fenced. |

## Keep the evidence smaller than the model

Use range records per regular run of contiguous logical rows and scale blocks. Retain the first conflicting coordinates and aggregate counts per role. Expand only exceptional expert or stripe assignments. Avoid a per-element production bitmap. For a finite family of reversible packers, validate the index law on small exhaustive shapes, then compare actual loaded ranges against a separate reference by rank. A round-trip using a packer and its matching mistaken inverse cannot validate an assumed source order. Compare against independently generated role labels and trusted model outputs too.

Benchmark a serial reference, coalesced synchronous reads and bounded concurrent loading under the same storage and cache conditions. Separate metadata time, bytes reread, peak staging, transfer, format conversion, final barrier and first verified output. Record time to qualify a changed format on both devices. Keep concurrency only where startup improves under realistic simultaneous pod launches without starving serving transfers or losing the failure diagnostic.
