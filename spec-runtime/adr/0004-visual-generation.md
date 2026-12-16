[Home](../README.md) · [API](0002-public-api.md) · [Service policy](0003-service-policy.md) · [Job lifecycle](../rfc/0004-media-jobs.md) · [Evaluation](../bench/visual-serving.md)

# ADR 0004 · Generate pictures and audiovisual clips

**Proposed for 0.9.3 · VIS-01 · UNKNOWN.** Sillage should accept text to produce a complete image or a clip with sound. The existing multimodal operation consumes an image or video to produce a text answer. These requests have different output contracts, resource budgets and success measures. Whether the exact revisions below can satisfy the proposed local contracts remains open.

## Decision

Keep a common version prefix, discovery authority and admission policy. Give generation a separate queue and a specialist executor first. Use the same candidate record, explicit acceptance tests, model publication gate and per-vendor evidence as for other tasks. Publish no alias until the proposed binding works through the installed client path. Do not fetch a remote service when a component is missing.

| Profile | Purpose and first local case | Condition that blocks publication |
| --- | --- | --- |
| I02, [Qwen-Image](https://huggingface.co/Qwen/Qwen-Image) | One text prompt to one PNG. Test the 1 328 × 1 328 option with a frozen prompt transformation, 50 denoising updates and true guidance scale 4. | Wrong text encoder, shape change, incomplete image, unbounded serialization or a gateway timeout. Image editing needs its own revision and tests. |
| V02, [MiniMax H3](https://huggingface.co/MiniMaxAI/MiniMax-H3) | Local H3-Base, `FL2VA` component, text-only `t2va` mode. Target an eight-second MP4 at 1 344 × 768 and 24 frames/s with stereo audio at 32 kHz. | Hidden hosted preprocessing, any unapproved component, a substituted variant, missing audio, an edited timeline or incomplete download. |
| I01 and V01 | Retain FLUX.1-schnell and Wan2.1 as independent controls for solver state and frame assembly. | Neither control has a client route. A Wan clip without audio cannot qualify H3. |

The [four visual revisions](../models/fleet/visual-revisions.csv) are distinct from the 23 initial weight entries. There are 28 [core profiles](../bench/task-profiles.csv) and four [visual profiles](../bench/visual-profiles.csv). Of the 32 cases, 26 are service candidates and six have no public binding. No candidate is qualified. A revision records a reference, never a right to use the files. Validate every weight, processor, tokenizer, decoder, codec, implementation and license dependency under the [catalog rules](../specifications/catalog.md). The publisher describes the H3 community agreement separately from Apache 2.0. All four decisions remain pending.

## Why start with separate executors?

The decoder can need more memory after the last denoising step. A backlog of clips can raise interactive latency long before average GPU use appears high. Start on distinct KServe services and bounded GPU allocations. Compare against both a conventional specialist pipeline and eligible implementations in vLLM-Omni and SGLang Diffusion. Include idle reservations in the comparison. Keep the existing worker when it satisfies service objectives. Consider shared execution only after restoring the same next update and final result, bounding waiting for each class and showing a reproducible net benefit.

A C++23 coordinator can own budgets, job identity and single publication without embedding Python model logic in the request loop. The initial specialist may run in its own process. The optional [native readers](../architecture/visual-modules.csv) describe model preparation. The [visual task](../runtime/tasks/visual/README.md) owns the numerical schedule and output assembly. The provider owns device-specific kernels and transfers. Compare the same operation before attributing a gain to a language, a scheduler or a kernel.

## Limits and reversal

The selected H3 revision describes hosted H3-Context-IR and a separate 2K regeneration workflow. The local contract excludes both. Inspect every dependency before a trial with network access disabled. Freeze the local prompt representation and disclose the quality difference from the hosted path. Test first-frame, last-frame and mixed-reference conditioning separately before expanding. MiniMax-H3-Image, Qwen-Image-Edit and subsequent exports are separate candidates.

An image may remain synchronous only if the bound on time, encoded bytes, process memory and proxy capacity holds. If it fails, withdraw that binding and separately qualify an asynchronous image contract. If a durable video owner cannot survive a restart and an ambiguous acknowledgement, keep V02 offline. A successful [metadata check](../tests/check_visual_profiles.py) or a [synthetic codec test](../tests/check_media_files.py) cannot establish correctness, quality, latency or availability of either model.
