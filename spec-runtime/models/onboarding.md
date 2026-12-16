[Home](../README.md) · [Primitive catalog](../runtime/lib/schema/catalog.md) · [Qualification](../bench/QUALIFICATION.md)

# How a new model enters the runtime

Start with the [23 actual checkpoints](fleet/README.md), [compiler passes](../architecture/model-compiler.md) and [release registry comparison](../research/engines/registry-matrix.md).

Use the [portfolio checks](portfolio.md) and [Gemma fixture](gemma4/contract.md) to classify shape, state and layout changes.

Time to first valid logits and time to production qualification measure different things. Start both clocks when the approved revision and acceptance tasks become available. Track calendar wait, engineering hours, host builds, device hours, failed attempts, diagnosis and review separately.

## Classify the work before timing it

| Class | Example | Owners and acceptance |
| --- | --- | --- |
| Revision | New weights with existing mapping, shapes and precision | Importer manifest, model reference, changed tensor inventory and complete two-vendor replay. |
| New composition | Different layer order or grouped head arrangement expressible with existing operations | Family recipe, layout transform, shape and state proofs, new fixtures. No queue or device changes should be required. |
| New mathematical effect | A new recurrent update, router rule or mask | Schema and independent oracle first. Both providers need a legal implementation and state lifecycle. |
| New optimization or format | New weight scaling, cache encoding, fusion or assembly | Distinguish lossless representation from quantization. Establish packing, fallback, quality and target-specific performance. |

A compound change receives all applicable labels. Freeze classification before work. Publish reclassifications and their causes. A difficult R1 cannot quietly disappear from the headline result. Apply the two-day proposal to a declared held-out compatible revision, report R0 and R1 separately and log every scheduler edit.

## A reviewable importer packet

- The manifest binds artifact digests, configuration, tokenizer, special IDs, chat and tool rendering, named model reference, supported tasks and positions, adapters, modalities, stop policy and sampler defaults. Resolve every override explicitly.
- The tensor inventory maps each source key and shard to a logical role. Check rank, shape, dtype, padding, scale axes, fused projections, expert order, tied storage and every missing or unexpected tensor. Reconstruct the unsharded reference by inverse transformation.
- The semantic graph lists operation versions, repeated layer patterns, state groups, position and restart rules, numerical obligations and output conventions. Keep optional heads explicitly disabled until covered.
- The two target receipts record eligible and refused shape buckets, peak resources, fallback, first mismatched layer, quality results and performance status. A successful load proves only the loader path.

## Model coverage by risk

Use an approved dense GQA model for debugging. Use the [Qwen hybrid importer](qwen3_5/contract.md) to expose state and projection errors and the [GLM sparse model](glm5/moe.md) for expert contribution and dispatch. Public revisions are design probes. Compare them with internally approved artifacts before assigning operator support.

The fleet includes Gemma, Mistral, DeepSeek and Kimi. Treat GPT-OSS and Nemotron as separate probes outside the 23 checkpoints. Select a held-out family from the actual manifest and record the coverage gaps first. Do not infer a KV type, optional head, precision or hardware eligibility from a marketing name. A passing text-only path cannot claim support for image or audio inputs.
