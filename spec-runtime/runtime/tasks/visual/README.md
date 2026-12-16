[Evidence and competitors](../../../research/engines/visual.md) · [Task contract](../../lib/schema/task-contracts.md) · [Optional targets](../../../architecture/visual-modules.csv) · [Visual profiles](../../../bench/visual-profiles.csv)

# Generating a picture or a clip with sound

**Proposed service family.** Keep generation of pixels separate from [consuming images or video](../multimodal/README.md). Begin with one existing specialist worker in its own pool and a single final output. The first engineering question is whether a worker can stop after one complete numerical update and resume without changing the next update. The second is whether a tiled decoder can assemble the same output with less live storage. Both questions can be tested independently. Neither changes the original four P0 commitments or qualifies a checkpoint.

## Service candidates

For the proposed [client endpoints](../../../rfc/0004-media-jobs.md), test Qwen-Image (I02) and MiniMax H3 (V02) against the [pinned visual revisions](../../../models/fleet/visual-revisions.csv). The [comparison protocol](../../../bench/visual-serving.md) records why the text-only FL2VA workload uses eight seconds. The two controls below stress numerical behavior. They do not inherit client routes.

**I02.** Freeze the rendered positive and negative inputs, two encoder outputs when used, latent shape, guidance rule, noise, scheduler and decoder. Once the final update commits, validate the image conversion, PNG encoding and bounded response. Refuse an encoder substitution or an implicit resize. Do not retry an uncertain synchronous response automatically.

**V02.** Tie both latent streams to one attempt and successor. Keep the two schedules and positions distinct. If a pause is supported, compare the next video state, audio state and joint result with uninterrupted execution. Restoring only the video side is an invalid restart. If a provider cannot prove the pause, budget through its next real stopping point. Decode each stream on its own time base. Accept the container only after verifying a single shared presentation interval and both track endpoints. A count of completed solver steps cannot satisfy this obligation.

A text prefix hit can save verified encoder work only under a separately approved equivalence rule. It conveys no permission to reuse a latent, a partially evaluated denoising step or a file. The first profiles disable such reuse. Maintain a distinct private object until the durable commit, then protect its lifetime through the last reader.

## Scope of the numerical examples

The raw RGB conversion, tiled decoder, solver formulas and storage calculations below belong to I01 and V01. The later service profiles use different components and final containers.

## Freeze two numerical controls

Use Diffusers revision `a83cd629b88fae29b533e7eb52909a3a669ae506` as the candidate reference implementation. The choices below are proposed experimental limits. Candidate repository identities were observed in public metadata. No weights, accelerator traces, access grants or inference outputs were obtained in this review.

| Profile | Identity and largest admitted case in this experiment | First refusal |
| --- | --- | --- |
| I01 | [FLUX.1-schnell card](https://huggingface.co/black-forest-labs/FLUX.1-schnell), [metadata](https://huggingface.co/api/models/black-forest-labs/FLUX.1-schnell) at `169573f54945f633efbe126a40a5676b4228363c`. Gated files. One 1024 × 1024 RGB image, four updates, guidance 0, BF16 model, text length setting 256. Bind the actual [FluxPipeline](https://github.com/huggingface/diffusers/blob/a83cd629b88fae29b533e7eb52909a3a669ae506/src/diffusers/pipelines/flux/pipeline_flux.py#L522-L574) components and FlowMatch Euler schedule. | Missing authorized artifact, different packing order, overlong prompt or width 1025. No implicit resize. |
| V01 | [Wan2.1-T2V-1.3B-Diffusers card](https://huggingface.co/Wan-AI/Wan2.1-T2V-1.3B-Diffusers), [tree revision](https://huggingface.co/Wan-AI/Wan2.1-T2V-1.3B-Diffusers/commit/0fad780a534b6463e45facd96134c9f345acfa5b) `0fad780a534b6463e45facd96134c9f345acfa5b`. One 480 × 832 clip, 81 frames in presentation order at 15 fps. BF16 transformer, FP32 VAE and latent, guidance 5, 50 updates with [order-two UniPC](https://huggingface.co/Wan-AI/Wan2.1-T2V-1.3B-Diffusers/blob/main/scheduler/scheduler_config.json). | 82 frames. The [reference path](https://github.com/huggingface/diffusers/blob/a83cd629b88fae29b533e7eb52909a3a669ae506/src/diffusers/pipelines/wan/pipeline_wan.py#L494-L499) can round a frame count. Reject that change at intake. |

For the first test use the same fixed short prompt such as “A red paper boat floats past a stone bridge” and an empty negative prompt where applicable. Record the exact UTF-8 bytes. Require all tokenizer outputs including special tokens to fit their own limits without truncation. Freeze the rendered conditioning, schedule, initial noise tensor with dtype and axis order, sampler options and output conversion. Disable prompt rewriting, dynamic adapters, approximate reuse, previews, solver callbacks and elastic placement. Bind approved hashes for every component and dependency before running either case. A public model card alone cannot satisfy that gate.

## File boundaries and request trace

| Proposed owner | What crosses its boundary |
| --- | --- |
| `sr_model_flux`, `sr_model_wan`, `sr_model_qwen_image` and `sr_model_minimax_h3` | Via the offline reader, emit the numerical recipe, conditioning inputs, packing and normalization, solver dependencies and VAE visibility. Keep class checks here. A worker-only adapter may initially use an externally inspected recipe. |
| `tasks/visual/profile.cpp` and `solver_state.cpp` | Interpret `TaskSpec`, validate the numerical position and propose a finite successor action. Keep tensor math in `sr_math` and its executor. Only bounded descriptors, version IDs and demand reach `sr_work`. |
| `tasks/visual/assemble.cpp` | Validate output identities, ordered coverage, bounds, format and terminal predicate. Submit expensive blending and pixel conversion as work. The parent loop only checks the receipt and updates slots. |
| [Parent](../../lib/flow/parent.md), [replica](../../lib/replica/issue-protocol.md) and rank | Respectively own public outcome, local issuance and physical bindings. Wire them at service composition. A task transition never imports a vendor SDK or the scheduler. |

1. **Open.** Validate the shape and component signatures. Precharge the response and one legal completion path through the VAE decoder. Acquire bounded conditioning and initial state slots. Install a stable owner before submitting. If no provider work escaped, unwind in reverse order. Release remote preparations only after the group resolves them.
2. **Condition.** Freeze tokenizer IDs, masks, pooled and per-token conditioning as applicable. Preserve distinct negative and positive branches for V01. A same-width embedding from a retrieval task is inadmissible.
3. **Advance once.** Read state version `k`. Resolve both classifier-free guidance branches when required, combine them in the declared order and apply exactly one solver update. Validate the private successor and all required rank results. Commit `k+1` once. The service scheduling position is an increasing ordinal even when numerical timesteps decrease or repeat. Keep at most one update outstanding per request in the first experiment.
4. **Yield or continue.** A yield stops new permissions at a committed boundary. Charge all retained bytes until retirement. The next update uses the same device group and numerical profile. If the worker can return only after a complete forward, schedule it as one indivisible operation. A timeout cannot manufacture a checkpoint.
5. **Decode and finalize.** Apply the pinned inverse latent transform and decoder. Check every frame, tile and channel. Reject nonfinite output before clamping. The [pinned tiled decoder](https://github.com/huggingface/diffusers/blob/a83cd629b88fae29b533e7eb52909a3a669ae506/src/diffusers/models/autoencoders/autoencoder_kl_wan.py#L1402-L1408) clamps internally. Instrument the producer just before that clamp and inject positive infinity. A check on its returned RGB alone could observe a finite 1. Without equivalent producer evidence, this strict profile is unavailable. For this raw output contract map normalized RGB values in [−1, 1] to unsigned bytes using clamp, scaling by 255/2 after adding one and rounding to nearest with ties to even. Compare this same transform on reference and candidate. Store contiguous row-major RGB8. I01 needs 3,145,728 bytes, V01 needs 97,044,480. Frame `i` has time `i/15` seconds for `0 ≤ i < 81`. A single terminal success requires the complete owned result in precharged storage. Container encoding and delivery acknowledgements are separate contracts.

## The smallest resumption test that distinguishes two histories

A pause record binds the active parent, child, input revision, attempt, source state version, verified component identities, schedule digest, next ordinal, placement, dtype and reproducibility profile. Retain the current latent, conditioning, nontrivial masks, prior solver outputs and timesteps, previous sample, warmup count, effective order and any stochastic generator state. Only omit a field if a frozen recipe proves it unused or exactly reconstructible. Store leases with checked offsets into stable allocations, never borrowed host slices captured by an asynchronous callback. A resident pause has no automatic restart or migration guarantee.

V01’s [reference step](https://github.com/huggingface/diffusers/blob/a83cd629b88fae29b533e7eb52909a3a669ae506/src/diffusers/schedulers/scheduling_unipc_multistep.py#L1185-L1228) uses the prior sample for correction and shifts model and timestep history. Dropping that sample can skip the correction. Here is a scalar check derived from the [predictor](https://github.com/huggingface/diffusers/blob/a83cd629b88fae29b533e7eb52909a3a669ae506/src/diffusers/schedulers/scheduling_unipc_multistep.py#L944-L950) and [corrector](https://github.com/huggingface/diffusers/blob/a83cd629b88fae29b533e7eb52909a3a669ae506/src/diffusers/schedulers/scheduling_unipc_multistep.py#L1074-L1087). Use a synthetic first-order warmup interval with flow sigmas 1/2 then 1/4, predicted clean sample, `bh2`, and converted model outputs `m₀` and `m₁`. With `α = 1 − σ`, the log-amplitude ratio increment is `ln 3`. Its exponential coefficient is `−2/3`. The predictor becomes `P = x/2 + m₀/2` and the corrected sample becomes `C = P + (m₁ − m₀)/4`.

| Prior sample x | Prior output m₀ | Current output m₁ | Saved P | Required C |
| --- | --- | --- | --- | --- |
| 2 | 0 | 0 | 1 | 1 |
| 0 | 2 | 0 | 1 | 1/2 |

The saved latent and step agree. An implementation restoring just those fields must return the same answer for both rows and fail at least one. This is a mathematical witness, independent of the model weights. On an actual deterministic lane pause after every legal cut in separate runs. Require byte-identical next state and final bytes against uninterrupted execution on the same pinned stack. Test interleaving with another request, duplicate receipts, missing history and the last transition into decoding. A stack without deterministic reproduction cannot advertise that exact mode. Compare vendors under a separate preregistered numerical and perceptual contract.

## Reserve memory through the last frame

The [Wan VAE configuration](https://huggingface.co/Wan-AI/Wan2.1-T2V-1.3B-Diffusers/blob/main/vae/config.json) and [pipeline](https://github.com/huggingface/diffusers/blob/a83cd629b88fae29b533e7eb52909a3a669ae506/src/diffusers/pipelines/wan/pipeline_wan.py#L557-L613) give a concrete V01 budget check. With temporal compression four and spatial compression eight, one FP32 latent of shape [1, 16, 21, 60, 104] occupies 8,386,560 bytes. This path also creates a same-size all-ones FP32 mask. Its use depends on the timestep expansion mode. Account for the actual resident allocation until released. A proven reconstruction may avoid storing it through a pause. Add distinct live history, condition buffers and workspace. Count aliases once for capacity and independently for outstanding consumers.

For a separate 720p example, one hypothetical 128-channel BF16 activation costs `81 × 720 × 1280 × 128 × 2 = 19,110,297,600` bytes, about 17.80 GiB. One 17 × 256 × 256 tile at that width costs 285,212,672 bytes or 272 MiB. Their ratio is **67.004** to three decimals. The assumed channels, temporal cut and overlap require verification for each VAE. This arithmetic cannot predict peak device occupancy.

For each pool and rank, require capacity for the maximum over legal concurrent phases of distinct live ranges plus reserved future obligations, allocator slack and recovery space. Include decoder weights, latent and causal history, output conversion, codec buffers when enabled, graph storage, transfers and stalled delivery. Protect at least one completion route from intervening grants by reservation or an enforced admission limit. For example, two jobs each retain 3 units in a free pool of 10. Either needs another 5 to finish. Admitting both strands them with only 4 free if no offload or abort is legal. Limit admission to one unless another complete route is proved.

## Can we keep only seam strips?

This is a candidate optimization **within one fixed tiled profile**. Untiled decoding remains the quality control. The pinned [Diffusers Wan decoder](https://github.com/huggingface/diffusers/blob/a83cd629b88fae29b533e7eb52909a3a669ae506/src/diffusers/models/autoencoders/autoencoder_kl_wan.py#L1370-L1407) clears the causal feature cache for each spatial tile, advances time within that tile, materializes tile rows, then blends above before left. Preserve the special first temporal chunk and subsequent feature history. Serially bind each mutable decoder cache to its owner or isolate caches before interleaving jobs.

Choose V01 spatial tiles of 256² decoded pixels with stride 192, no patch reshaping and all 81 frames. This is an experimental setting. The row heights are 256, 256, 96. The column widths are 256, 256, 256, 256, 64. Write each retained core directly to disjoint coordinates of one final buffer after blending. Keep a copied bottom strip of 64 rows per column for the successor row, plus a copied right strip of 64 columns for the next tile. Use already blended values. Replace each old strip only after its last read. A view into an old tile pins its entire backing allocation.

| Analytical FP32 RGB assembly subtotal | Formula in pixels per frame before multiplying by 81 × 3 × 4 | Bytes |
| --- | --- | --- |
| Materialized tiles plus row copies and final concatenation | 608 × 1088 + 2 × 480 × 832 | 1,419,337,728 |
| One preallocated tile, top strips, left strip and final buffer | 256² + 64 × 1088 + 64 × 256 + 480 × 832 | 535,486,464 |

These estimates exclude temporal concatenation, VAE internals, clamp temporaries, concurrent jobs and allocator effects. The second case assumes strict single-tile processing and writes into preallocated storage. Measure the live timeline, allocation count, copy traffic, peak allocator reservation, latency and output equivalence. Disable the change if the peak occurs elsewhere or the extra copying costs more service capacity than it saves.

**Seam witness.** Arrange four constant 4 × 4 scalar tiles in a 2 × 2 grid. Stride and overlap are both 2. At overlap position `j = 0, 1` the [blend](https://github.com/huggingface/diffusers/blob/a83cd629b88fae29b533e7eb52909a3a669ae506/src/diffusers/models/autoencoders/autoencoder_kl_wan.py#L1247-L1262) takes `1 − j/2` of the predecessor and `j/2` of the current value. Process row-major and keep the first 2 × 2 of each result. Raw constants (top left, top right, bottom left, bottom right) = (0, 1, 0, 0) produce 1/8 at coordinate (3, 3). Reversing the blend order gives 1/4. An exact-rational host enumeration of all 16 binary assignments agreed with strip retention for every assignment. Reversing the order changed 12. This tests assembly on fixed tiles. Equivalence of tiled and full neural decoding requires a separate study.

## Failure and qualification

| Injected event | Expected ledger |
| --- | --- |
| I01 update 2 returns twice, then an old receipt for update 1 arrives | Accept the matching successor once. Preserve the current ordinal and noise state. A conflicting duplicate faults the protocol. |
| V01 cancels after a successor may have launched | Close future grants. Suppress uncommitted output. Keep previous and private state charged until all applicable compute, transfer, peer and replay uses end. Isolate an uncertain worker before physical reuse. |
| One tile is missing, a right strip copy is delayed or another parent reuses a cache | Refuse success with incomplete coverage. Keep the source tile until the strip copy and all other reads end. Reject mismatched cache identity. Do not retry an uncertain issue in place. |
| A slow consumer stops after result transfer begins | The GPU range can retire after its own copy and other last uses. The host result remains charged through its last consumer. A lost delivery acknowledgement leaves delivery uncertain. |

Run the [qualification sequence](../../../bench/tasks.md) separately on B300 and MI355X. Verify every discrete identity, schedule and frame count, the latent trajectory, seams and the terminal payload. For approximate profiles freeze tolerances by slice on development data, then evaluate held-out prompt and seed pairs, blinded preference, prompt fidelity, motion consistency and near-seam error separately. Pair independent [trial blocks](../../../bench/statistics.md). Report deadline-qualified outputs per allocated GPU-hour for images and clips separately, refusals, frame defects, stalled transfers, full memory peaks and protected task tails. Keep the specialist route when the [competitive experiment](../../../research/engines/visual.md) fails. Both device lanes are open.
