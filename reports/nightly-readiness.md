# Stable, main and nightly: what the differences mean

**December 29, 2026 (72-hour `main`-vs-stable delta audit).** Diff-verified inspection of `upstreams/vllm` (`06d3f1292b`, `+1,083` commits ahead of `v0.36.0` merge-base `86057816a9`) and `upstreams/sglang` (`c7e9d28236`, `+1,341` commits ahead of `v1.0.1` merge-base `40fa10022c`) over `2026-12-26T15:45Z`–`2026-12-29T15:45Z` confirms that **0 / 193** vLLM commits and **0 / 343** SGLang commits from the last 72 hours exist in either stable tag. Any KServe evaluation of these SM103 kernels, bugfixes (e.g., vLLM MLA+DCP RoPE `#64520`, SGLang KDA `mb_tma` `#62155`), or new models (`MiniCPMO5_5`, `Magi2BasePipeline`) requires a pinned `main`/nightly image digest paired against a pinned stable `v0.36.0` / `v1.0.1` control — accounting for breaking `main` shifts such as SGLang's CUDA ≥ 13.0 floor and SM10x `cutlass` MoE removal (`#61563`), DSA CLI rename (`#61564`), vLLM's Kimi K3 MXFP4 specialized-decode default flip (`#68731`), and Mistral 5 Flash's Rust frontend refusal (`#77178`/`#78712`). See the [72-hour B300 & recent-models audit](dec-29-72h-b300-engine-optimizations.md) and `b300_72h_optimizations_2026_12_29` in the [upstream lock](../evidence/upstreams.lock.json).

**December 28, 2026.** The [serving review](../spec-runtime/research/frontier/serving-under-load/evidence.md#what-to-pin-for-a-rerun) compares vLLM v0.36.0, SGLang v1.0.1 and KServe v0.21.0 with their development channels. See `serving_under_load_2026_12_28` in the [upstream lock](../evidence/upstreams.lock.json). Older launch references keep their original scope.

## December 9 release and channel observation (re-verified 17:51Z)

| Project | Upstream stable release and source | Development branch / PR observed December 9, 17:51 UTC | Published container / prerelease observation |
| --- | --- | --- | --- |
| vLLM | [v0.35.0](https://github.com/vllm-project/vllm/releases/tag/v0.35.0), December 8, `4cc0dd4cb9` (Python 3.14, CUDA 13.2.1, FlashInfer 0.7.6.post1) | `main` observed at [`090fad9329`](https://github.com/vllm-project/vllm/commit/090fad9329) (`2026-12-09T17:41:39Z`); includes merged PR [`#71659`](https://github.com/vllm-project/vllm/pull/71659) (`937ab3837e`, Qwen4 MoE; expected in the next minor release, milestone unset) | `vllm/vllm-openai:v0.35.0` & `:latest` index `sha256:626d4b15...` (pushed `2026-12-09T09:36Z`, OCI `ai.vllm.build.commit=e16080dbff`, 3 commits ahead of tag for CUDA 13.2 Docker rebuild); day-0 `vllm/vllm-openai:qwen4` index `sha256:63a160da...` (`2026-12-04T02:03Z`). |
| SGLang | [v1.0.0](https://github.com/sgl-project/sglang/releases/tag/v1.0.0), December 4, `168f85b3a1` (annotated tag `c7703591` Dec 1; strict 0.5.x flag/env rejection, `--admin-api-key`, `sgl-router 0.1.0`, `flash-attn-4` opt-in) | `main` observed at [`f0707d2d2e`](https://github.com/sgl-project/sglang/commit/f0707d2d2e) (`2026-12-09T13:14:40Z`, includes merged PR [`#51926`](https://github.com/sgl-project/sglang/pull/51926) for Inkling 2 Mini and merged PR [`#47271`](https://github.com/sgl-project/sglang/pull/47271) `1a44597600` for Mistral Large 4); Qwen4 day-0 PR [`#55182`](https://github.com/sgl-project/sglang/pull/55182) remains **open** (head `0603a611f8`, updated `2026-12-09T15:56:53Z`) | `lmsysorg/sglang:v1.0.0` & `:latest` index `sha256:02dea624...` (`2026-12-01T05:11Z`, OCI `ai.sglang.build.commit=168f85b3a1` = exact tag; `v1.0.0-runtime` `sha256:3770a68e...`, `2026-12-04T01:02Z`, built from `ab0e3e13a6`); day-0 `:inkling-2-mini` (`sha256:efac853b...`, Nov 20 nightly `03fde9cc39`) and `:qwen4` (`sha256:a574b8c4...`). |
| KServe | [v0.21.0](https://github.com/kserve/kserve/releases/tag/v0.21.0), September 25, `d1482554fc` | Prerelease [`v0.22.0-rc0`](https://github.com/kserve/kserve/releases/tag/v0.22.0-rc0) published `2026-11-28T01:16:36Z` | Cluster-installed KServe version, resource kind, and runtime integration remain unknown until inspected. |
| NVIDIA Dynamo | [v1.7.1](https://github.com/ai-dynamo/dynamo/releases/tag/v1.7.1), December 4, `c3420db285` | `main` observed at [`32dd630fe4`](https://github.com/ai-dynamo/dynamo/commit/32dd630fe4) (`2026-12-09T17:34:46Z`) | Prereleases `v1.7.1.post1`, `v1.8.0-ergo-dev.1`, and `v1.8.0-qwen4-35B-dev.1` (`2026-12-04T22:43:58Z`). |

**Material stable-channel shifts since November 20:**
- **Kimi K3.1 Pro graduated into both stable releases:** `KimiK31ForConditionalGeneration` is registered in vLLM `v0.35.0` (`#66037`, `#66532`, `#65685`, `#66027`, `#68701`) and defined with DSA indexer support in SGLang `v1.0.0` (`kimi_k3.py`).
- **Inkling 2 Mini** is native in stable vLLM `v0.35.0` (`Inkling2LoopForConditionalGeneration`, `Inkling2DSparkModel`), but absent from SGLang `v1.0.0` (merged on SGLang `main` PR `#51926`).
- **Qwen4 35B A3B** (`Qwen4MoeForConditionalGeneration`) is absent from **both** stable tags; day-0 support lives on vLLM `main` (PR `#71659`, expected in the next minor release, milestone unset) and open SGLang PR `#55182` (`0603a611f8`).
- **Mistral Large 4** remains supported in vLLM `v0.35.0` (`MistralLarge4ForCausalLM`, `MistralLarge4DSparkModel`), is still absent from stable SGLang `v1.0.0` (`srt/models/` contains only `mistral.py` and `mistral_large_3.py`), and is **merged on SGLang `main`** via PR `#47271` (`1a44597600`, `2026-12-07`, `mistral_large_4.py`).
- **SGLang `v1.0.0` breaking audit against existing catalog recipes:** **one** historical catalog recipe fails fast on `v1.0.0` unless updated — `qwen3.8-flash-next.nvfp4.sglang.agentx-tp1-c12` (`SGLANG_Q35MF_EDGE_SPARSE_VERIFY_SAMPLING` → `SGLANG_OPT_SPEC_COMPACT_VERIFY_SAMPLING`, `#47804`/`#51074`). `glm-5.3.fp8.sglang.baseline` uses `--reasoning-parser glm45 --tool-call-parser glm47`, both of which remain valid on `v1.0.0` (only legacy `--tool-call-parser glm45` was removed for external manifests). See [December 9 refresh](dec-2026-engine-and-model-refresh.md) and [upstream lock](../evidence/upstreams.lock.json).

## November 20 release and channel observation

| Project | Upstream stable release and source | Development branch observed November 20 UTC | Published development artifact |
| --- | --- | --- | --- |
| vLLM | [v0.34.0](https://github.com/vllm-project/vllm/releases/tag/v0.34.0), November 16, `62d4bc3c` | Model-source review at `0aa2bb19`. At 19:26 UTC the branch pointed to `b492a09c`. [Later commit](https://github.com/vllm-project/vllm/commit/b492a09c10118f43bfaf5ff75f17fa10fe86e0a6). | The default index moved from `0.34.0rc1.dev1079+g664dfcd4f` at 19:06 UTC to `0.34.0rc1.dev1080+gc78f57f74` at 19:26. The explicit cu130 index still advertised `0.34.0rc1.dev156+g4e3463c87`. The nightly amd64 image labels `8586ccbc` and CUDA 13.2.1. [Default index](https://wheels.vllm.ai/nightly/vllm/) · [cu130 index](https://wheels.vllm.ai/nightly/cu130/vllm/) · [release and image identities](vllm-v034-upgrade.md). |
| SGLang | [v0.5.23](https://github.com/sgl-project/sglang/releases/tag/v0.5.23), November 2, `297e54fd` | [`9fc0e2a6`](https://github.com/sgl-project/sglang/commit/9fc0e2a6ba197f19f00165327adbb7c48cdf8281) | CUDA 13.0 wheel `0.5.24.dev20261120+g08f10090c7`. The [channel review](sglang-2026-11-20.md) identifies the dated development container independently. |
| KServe | [v0.21.0](https://github.com/kserve/kserve/releases/tag/v0.21.0), September 25, `d1482554` | [`30da28a7`](https://github.com/kserve/kserve/commit/30da28a7b26041f396736276f4e66d7a97009c60) on master | The master publisher’s push log records `kserve/llmisvc-controller:latest` at index `sha256:27a036ea5646166b76c3639a26c6ae68cf3819dc9f2888b035cfc4b61d23e52c` for this commit. A separate nightly controller tag remains unverified. [Publisher push log](https://github.com/kserve/kserve/actions/runs/44712346263/job/136209669074). [Registry metadata](https://hub.docker.com/v2/repositories/kserve/llmisvc-controller/tags/latest). |

The [upstream lock](../evidence/upstreams.lock.json) records observed identities and retrieval times. A main commit, wheel version and container digest can each identify a different build. For example, vLLM v0.34.0 explicitly excludes Kimi K3.1 Pro even though it contains some of the architecture code. For Mistral Large 4, the release includes FP8 and NVFP4 support. Historical publisher-image measurements retain their original model and image identities. [vLLM release notes](https://github.com/vllm-project/vllm/releases/tag/v0.34.0).

Of the 50 checkpoint and draft repositories already pinned on November 6, 38 Hub heads still equal the retained revision and 12 have moved. Changes include chat serialization in the four Qwen publisher repositories and the Muse base model. DeepSeek 1017 gained a chat template. Keep the served revision and rendered input IDs alongside benchmark results. A comparison using one pinned model and a moving tokenizer can change the workload before the engine sees it. [Model artifact identities](../evidence/upstreams.lock.json).

## November 6: release and channel observation

New stable releases of both engines were published on 2026-11-02; KServe is unchanged. Responses report `prerelease=false`. Publication dates are not installation dates in the required KServe cluster.

| Project | Latest stable | Published (UTC) | Release source commit |
| --- | --- | --- | --- |
| vLLM | [v0.33.0](https://github.com/vllm-project/vllm/releases/tag/v0.33.0rc3) (release object tag name `v0.33.0rc3`; annotated tag `v0.33.0` resolves to the same commit) | 2026-11-02 | `4ba787ec9959e566d3b587a796dff07673324da5` |
| SGLang | [v0.5.23](https://github.com/sgl-project/sglang/releases/tag/v0.5.23) | 2026-11-02 | `297e54fd105e974cdf401e5b4d20253a22c16f90` |
| KServe | [v0.21.0](https://github.com/kserve/kserve/releases/tag/v0.21.0) | 2026-09-25 | `d1482554fc4f66dd41aee70e01f5174e24f265bd` |

Evidence: [V033-RELEASE](https://api.github.com/repos/vllm-project/vllm/releases/tags/v0.33.0rc3), [V033-TAG](https://api.github.com/repos/vllm-project/vllm/git/tags/3a4d82f569a9f57054ba81633e9b6c73b34b51fe), [S0523-RELEASE](https://api.github.com/repos/sgl-project/sglang/releases/tags/v0.5.23), [S0523-TAG](https://api.github.com/repos/sgl-project/sglang/git/tags/7df5dd09bc2f0e7e1509a1f7c2a40dff00ad8a01), [KS-LATEST-20261106](https://api.github.com/repos/kserve/kserve/releases/latest). Release-level analysis: [vLLM v0.33.0](vllm-v033-upgrade.md), [SGLang v0.5.23](sglang-v0523-upgrade.md).

Development channels, registry and branch metadata only (not inspected as source, not qualified):

| Project | Main tip observed November 6 | Nightly artifact |
| --- | --- | --- |
| vLLM | `6c15c6cc5380b7d2d6052144f96889bf6c5d2e7c` (2026-11-06T08:12Z) | wheel `0.33.0rc1.dev922+g8af2080e7`; image `nightly` index `sha256:48c0a41e8268faf50317ab83dc12c54fe6549b1131b38d06abe5ed15e3009700` |
| SGLang | `ed61eca15fa026b2d2358cda9f671b20b926dd13` (2026-11-06T08:22Z) | image `nightly-dev-20261106-858073e4`, index `sha256:034f4c6122b50785ef939f26488a696d823048925176bafcf090b0de0ff97a5a` |

Model identity: Hub heads of the 23 pinned concrete variants of the eight October families were rechecked ([O06-HF-HEADS](../evidence/sources.json)). Twenty equal their pins. The hypothetical Kimi K3 all-FP8 target has no Hub artifact or pin and is not counted. `Qwen/Qwen3.8-27B` and `Qwen/Qwen3.8-Flash-Next` moved by a README-only commit (model-card colours, 2026-11-05) and `RedHatAI/GLM-5.3-Flash-NVFP4` by a LICENSE-only commit (MIT, Z.AI text, 2026-10-27); file-oid comparison shows weights, configuration and tokenizer unchanged ([O06-HEAD-TREE-DIFF](../evidence/sources.json)). The retained pins remain the serving identities. Four new families (DeepSeek V4.1 Flash 1017, Kimi K3.1 Pro, Mistral Large 4, Muse Glimmer 30B) were pinned on this date, and Kimi K3.1 Pro and Mistral Large 4 are served only by development images or unmerged PRs.

## October 26: catalog-wide recheck

Official release pages and latest-release APIs still identify the following stable versions; each response reports `prerelease=false` and `draft=false`. Tag references were rechecked separately. The dates below are release publication dates, not dates of installation in the required KServe cluster.

| Project | Latest stable | Published (UTC) | Release source commit |
| --- | --- | --- | --- |
| vLLM | [v0.32.0](https://github.com/vllm-project/vllm/releases/tag/v0.32.0) | 2026-10-18 | `5df63a7203cdb9328d824a27b682e77c7b9928be` |
| SGLang | [v0.5.22](https://github.com/sgl-project/sglang/releases/tag/v0.5.22) | 2026-10-19 | `baa9befa381511cd4d56f83980951e5a45fffc6d` |
| KServe | [v0.21.0](https://github.com/kserve/kserve/releases/tag/v0.21.0) | 2026-09-25 | `d1482554fc4f66dd41aee70e01f5174e24f265bd` |

Latest-release evidence: [RR-GM-VLLM-RELEASE](https://api.github.com/repos/vllm-project/vllm/releases/latest), [RR-GM-SGLANG-RELEASE](https://api.github.com/repos/sgl-project/sglang/releases/latest), [ATTR-K-RELEASE](https://api.github.com/repos/kserve/kserve/releases/latest). SGLang's annotated tag still resolves through [S0522-TAG-PEELED](https://api.github.com/repos/sgl-project/sglang/git/tags/35ce313293052f8362e0829e7512bc9bc3d336c9).

The refresh covers all **eight families / 23 concrete catalog variants**, plus **11 previously recorded additional exports or drafts**. All 34 current Hub heads match their retained immutable pins. Their README files and available configuration metadata were retrieved at those pins; the family overviews now link **34 byte-identical README snapshots**. No hypothetical all-FP8 Kimi artifact was filled in from another model. Card benchmarks and examples remain publisher evidence, including references to older releases or mutable development images. The [catalog](../catalog/models.json) records each card's source ID, local path, revision and SHA-256.

Nineteen selected engine files were reread and match the bytes of their earlier immutable captures. This preserves the scope of the October 18–19 detailed comparisons rather than treating every historical claim as newly reviewed. At that date each model's `latest_stable_review` identified the exact reread sources, and all 40 configuration records then present received applicability notes without changing historical argument arrays; those October 26 records are now in `prior_stable_reviews` and `prior_release_rechecks`. Two live issue/PR records and one release-ancestry comparison were also rechecked:

- **GLM flagship:** FlashInfer's B300 FP8/64-query-head corruption issue remains open. Retain the FP8/DCP8 exclusion until the selected kernel artifact has a verified correction; no local failure or fix is claimed. [S0522-S-FI6389](https://github.com/flashinfer-ai/flashinfer/issues/6389)
- **Qwen Flash Next:** the complete prefill-CP merge is still outside v0.5.22 ancestry. The comparison is diverged, with the release behind that merge by 27 commits and ahead by two; mere merge status on main is insufficient. [S0522-Q-CP-ANCESTRY](https://api.github.com/repos/sgl-project/sglang/compare/0d130f191574c3dbb7d402caf344084e91ded585...baa9befa381511cd4d56f83980951e5a45fffc6d?per_page=1)
- **Gemma:** FA4 PR 42019 explicitly targets SM90 and reports H200 results, so it does not establish B300 FA4 compatibility. [S0522-Q-GEMMA-FA4-PR](https://github.com/sgl-project/sglang/pull/42019)

### Development channels observed separately

| Project | Branch tip observed October 26 | Advertised CUDA 13 development wheel |
| --- | --- | --- |
| vLLM | `ffcabb8c7ab3e066e1c77b55d7673e5d08cf26cc` | `0.32.1rc1.dev524+gffcabb8c7` |
| SGLang | `ef11eb3b76354ffbabd9f17a2343e79522e41cf2` | `0.5.23.dev20261026+g66cac6b79c` |
| KServe | `57d2e8e83a5d42f1c70eb75051c363e348fd6f8c` (`master`) | Not inspected in this refresh |

During the optimization follow-up, SGLang main advanced to the non-EP DeepSeek overlap fix and the vLLM index advanced from dev523 to dev524. Earlier same-day observations remain in the lock. The latest advertised vLLM source label now matches the observed main tip; SGLang's does not. Both differ from stable. Branch metadata and matching labels do not qualify wheel contents. The vLLM index advertises aarch64/x86_64 `cp38-abi3` wheel filenames; the newest SGLang entry is `cp312-cp312-manylinux_2_39_x86_64`. These are literal publication labels, not independently established interpreter/platform compatibility. [RR-GM-VLLM-MAIN](https://api.github.com/repos/vllm-project/vllm/commits/main), [RR-GM-SGLANG-MAIN](https://api.github.com/repos/sgl-project/sglang/commits/main), [RR-GM-KSERVE-MAIN](https://api.github.com/repos/kserve/kserve/commits/master), [VNIGHTLY-INDEX](https://wheels.vllm.ai/nightly/cu130/vllm/), [GNIGHTLY-INDEX](https://sgl-project.github.io/whl/cu130/sglang/).

The [October 26 optimization priorities](optimization.md#october-26-priorities) distinguish merged development changes from unmerged PR-head experiments. GLM template preprocessing, DeepSeek non-EP overlap, the Mistral wrapper and selected KServe changes have explicit stable-ancestry exclusions. Kimi small-batch cleanup, Gemma H512 NVFP4-cache integration and Mistral processor lifecycle remain unmerged proposals; no published-nightly inclusion is asserted for them.

Docker Hub metadata still reports the retained stable index digests for `vllm/vllm-openai:v0.32.0` and `lmsysorg/sglang:v0.5.22`. This refresh read tag/platform metadata, not registry manifest bytes or image layers; the earlier manifest-hash checks retain their original dates. The SGLang nightly listing separately advertises `nightly-cu134` and EFA-tagged development images, which must not be treated as the CUDA 13.0 stable image or the cu130 wheel. [vLLM stable tag metadata](https://hub.docker.com/v2/repositories/vllm/vllm-openai/tags/v0.32.0), [SGLang stable tag metadata](https://hub.docker.com/v2/repositories/lmsysorg/sglang/tags/v0.5.22), [SGLang nightly tags](https://hub.docker.com/v2/repositories/lmsysorg/sglang/tags?page_size=3&name=nightly&ordering=last_updated).

### October 26 benchmark-insights follow-up

The later [benchmark-insights source review](benchmark-insights.md) rechecked release and development metadata separately at approximately 18:00 UTC. Stable references remain vLLM v0.32.0, SGLang v0.5.22 and KServe v0.21.0; GuideLLM v0.8.1 resolves to `597bc014ef78daeb11312374022430939b611f11`. GuideLLM is a benchmark client, not another execution engine. The selected metric inspection remains pinned to the stable GuideLLM/vLLM commits. [BI-G-RELEASE](https://api.github.com/repos/vllm-project/guidellm/releases/latest) [BI-G-TAG](https://api.github.com/repos/vllm-project/guidellm/git/ref/tags/v0.8.1) [RR-GM-VLLM-RELEASE](https://api.github.com/repos/vllm-project/vllm/releases/latest) [RR-GM-SGLANG-RELEASE](https://api.github.com/repos/sgl-project/sglang/releases/latest) [ATTR-K-RELEASE](https://api.github.com/repos/kserve/kserve/releases/latest)

Observed development heads are vLLM `4135590ffe0119dab806d78a7eee6dff3be2618e`, SGLang `911693e3f816b32c40ee1cd8a98f390da3a18297`, KServe `ca395ed7580acb63558a5e840acefe5a1a9c153b` and GuideLLM `808d5957d2f779570e4062528a2d7c6fdb5bb896`. These are metadata observations, not a review of their implementations. The vLLM CUDA13 wheel index advertises `0.32.1rc1.dev555+geca54bd1d`; the SGLang CUDA13 index still advertises `0.5.23.dev20261026+g66cac6b79c`. Wheel identities differ from branch heads and do not change the report's stable capability contract. Exact retrieval times and prior observations remain in the existing registry and lock; no wheel/image payload was inspected or executed. [RR-GM-VLLM-MAIN](https://api.github.com/repos/vllm-project/vllm/commits/main) [RR-GM-SGLANG-MAIN](https://api.github.com/repos/sgl-project/sglang/commits/main) [RR-GM-KSERVE-MAIN](https://api.github.com/repos/kserve/kserve/commits/master) [BI-G-MAIN](https://api.github.com/repos/vllm-project/guidellm/commits/main) [VNIGHTLY-INDEX](https://wheels.vllm.ai/nightly/cu130/vllm/) [GNIGHTLY-INDEX](https://sgl-project.github.io/whl/cu130/sglang/)

## October 19: SGLang v0.5.22 release

SGLang **v0.5.22** was released at 02:55:19 UTC. Annotated tag object `35ce313293052f8362e0829e7512bc9bc3d336c9` resolves to source commit `baa9befa381511cd4d56f83980951e5a45fffc6d`. Fresh metadata also reports vLLM **v0.32.0** and KServe **v0.21.0**. These are upstream identities, not cluster inventory. [S0522-RELEASE](https://api.github.com/repos/sgl-project/sglang/releases/tags/v0.5.22) [S0522-TAG-PEELED](https://api.github.com/repos/sgl-project/sglang/git/tags/35ce313293052f8362e0829e7512bc9bc3d336c9) [RR-GM-VLLM-RELEASE](https://api.github.com/repos/vllm-project/vllm/releases/latest) [ATTR-K-RELEASE](https://api.github.com/repos/kserve/kserve/releases/latest)

Read the [SGLang B300 argument and experiment guide](sglang-v0522-upgrade.md) for selected release diffs versus v0.5.21. It documents the default CUDA13 image index and both CPU-platform digests; no image layers or executable contents were inspected. Release source, registry identity and runtime qualification remain separate.

Main metadata at 18:54 UTC reports `678913a0f029394ad1f4ee64d1439421e9ea56ef`; the wheel index advertises `0.5.23.dev20261019+g7f96dc6874`. The latter does not match the main observation or stable release. Wheel contents/hash were not verified. [RR-GM-SGLANG-MAIN](https://api.github.com/repos/sgl-project/sglang/commits/main) [GNIGHTLY-INDEX](https://sgl-project.github.io/whl/cu130/sglang/)

A concrete release-branch exclusion: Flash Next's complete prefill-CP model port (#39724) is merged on main but absent from the release ancestry and selected release implementation. QSA kernel availability alone does not establish an executable release configuration. [S0522-Q-CP-ANCESTRY](https://api.github.com/repos/sgl-project/sglang/compare/0d130f191574c3dbb7d402caf344084e91ded585...baa9befa381511cd4d56f83980951e5a45fffc6d?per_page=1)

## October 18: v0.32.0 release and B300 comparison

vLLM **v0.32.0** was published at 06:50:48 UTC and resolves to `5df63a7203cdb9328d824a27b682e77c7b9928be`. SGLang remains **v0.5.21** and KServe **v0.21.0** in the fresh latest-release responses. These identify upstream releases, not installed cluster versions. [V032-RELEASE](https://api.github.com/repos/vllm-project/vllm/releases/tags/v0.32.0), [V032-TAG](https://api.github.com/repos/vllm-project/vllm/git/ref/tags/v0.32.0), [TOPR-S-RELEASE](https://api.github.com/repos/sgl-project/sglang/releases/latest), [TOPR-K-RELEASE](https://api.github.com/repos/kserve/kserve/releases/latest).

The [v0.32 B300 analysis](vllm-v032-upgrade.md) compares selected release paths against v0.31 for all eight families. It distinguishes new automatic behavior, explicit experiments, unchanged restrictions and changelog entries whose hardware/model paths do not apply. The previous v0.31 model reviews and configuration records remain valid historical controls; no image is automatically qualified by the release announcement.

Around 14:03 UTC, branch metadata reported vLLM `371745ebd6c12f314402c6c319de2e7ef82c2981`, SGLang `57db5089c207ae4ce189cc092a89a2027c8aea29` and KServe `5d738906d22e003166d09ae28733366420e30d8d`. The cu130 indexes advertised vLLM `0.32.1rc1.dev7+g371745ebd` and SGLang `0.5.23.dev20261018+g14ad64c411`. The vLLM label matches that branch observation; SGLang's does not. Neither label verifies the wheel's contents or compatibility. [TOPR-V-HEAD](https://api.github.com/repos/vllm-project/vllm/commits/main), [TOPR-S-HEAD](https://api.github.com/repos/sgl-project/sglang/commits/main), [TOPR-K-HEAD](https://api.github.com/repos/kserve/kserve/commits/master), [TOPR-V-WHEELS](https://wheels.vllm.ai/nightly/cu130/vllm/), [TOPR-S-WHEELS](https://sgl-project.github.io/whl/cu130/sglang/).

Kimi's `latency_specialized` path is a concrete boundary: it exists in the separately inspected main tree but remains absent from the v0.32 release tree. The released packed speculative KDA path is a different optimization. Use separate image identities and comparisons for these candidates. [V032-KM-MAIN-SPECIALIZED](https://raw.githubusercontent.com/vllm-project/vllm/371745ebd6c12f314402c6c319de2e7ef82c2981/vllm/models/kimi_k3/nvidia/specialized_decode/runtime/__init__.py), [V032-KM-KDA](https://raw.githubusercontent.com/vllm-project/vllm/5df63a7203cdb9328d824a27b682e77c7b9928be/vllm/models/kimi_k3/nvidia/kda.py).

### v0.32 image metadata

The default `vllm/vllm-openai:v0.32.0` tag was inspected at **14:41 UTC on October 18**. Docker Hub metadata and the registry manifest agree on index digest `sha256:befccf0e7e4089aa23926bb6f887a85c0d46c2a99e6de5c5ffdf5cb7957c5b34`; the manifest bytes independently hash to that value.

| Platform | Platform manifest digest |
| --- | --- |
| Linux amd64 | `sha256:6ee133356d49ed24cee03dd0cda3d3980279a11c107ce3e752c89e76540f41c9` |
| Linux arm64 | `sha256:6ff5ff0ddf3658d2c2d677dac5ca2d4726ce0156b4371166d918181b210bd4bc` |

Select the platform matching the actual host CPU. These are registry identities for a candidate KServe engine image, not runtime qualification or a source-provenance attestation. No image layers or configuration blob were inspected. [V032-R-IMAGE-METADATA](https://hub.docker.com/v2/repositories/vllm/vllm-openai/tags/v0.32.0), [V032-R-IMAGE-INDEX](https://registry-1.docker.io/v2/vllm/vllm-openai/manifests/v0.32.0).

## October 17: v0.31 remains the release baseline

At the October 17 retrieval, release APIs identified vLLM **0.31.0**, SGLang **0.5.21** and KServe **0.21.0**. The latest observed branch heads were vLLM `026f6ab2689397e64c1f53a5ac57d37c4dc46b67`, SGLang `a126e8d640c707f855e8da31f906035883f4ff70` and KServe `5d738906d22e003166d09ae28733366420e30d8d` around 09:46 UTC. These are timestamped metadata observations, not whole-tree reviews. [TOPR-V-RELEASE](https://api.github.com/repos/vllm-project/vllm/releases/latest) [TOPR-S-RELEASE](https://api.github.com/repos/sgl-project/sglang/releases/latest) [TOPR-K-RELEASE](https://api.github.com/repos/kserve/kserve/releases/latest) [TOPR-V-HEAD](https://api.github.com/repos/vllm-project/vllm/commits/main) [TOPR-S-HEAD](https://api.github.com/repos/sgl-project/sglang/commits/main) [TOPR-K-HEAD](https://api.github.com/repos/kserve/kserve/commits/master)

The CUDA13 indexes advertised vLLM `0.32.0rc1.dev341+g2067297b2` and SGLang `0.5.23.dev20261017+g2d3dd3168d`. Neither identity equals the observed branch tip; no wheel was downloaded or executed. The lock preserves earlier observations. [TOPR-V-WHEELS](https://wheels.vllm.ai/nightly/cu130/vllm/) [TOPR-S-WHEELS](https://sgl-project.github.io/whl/cu130/sglang/)

The new [Qwen27 review](../companies/alibaba-qwen/qwen3.8-27b/serving.md) is explicitly against vLLM **0.31.0**. NVIDIA's mutable nightly example does not itself require abandoning this release: selected stable source contains its mixed loader and native MTP path. Main's GDN mid-prefill checkpoint addition is a separate optimization lead, while the hd256 FA4/FP8 restriction remains. A selected source path is still not an image qualification. [Q31-M-GDN](https://raw.githubusercontent.com/vllm-project/vllm/026f6ab2689397e64c1f53a5ac57d37c4dc46b67/vllm/model_executor/layers/mamba/gdn/qwen_gdn_linear_attn.py) [Q31-M-FA-UTIL](https://raw.githubusercontent.com/vllm-project/vllm/026f6ab2689397e64c1f53a5ac57d37c4dc46b67/vllm/v1/attention/backends/fa_utils.py)

## October 16 release and development snapshots

| Project | Latest stable observed | Selected source inspected in this review | Development artifact observation |
| --- | --- | --- | --- |
| vLLM | **0.31.0**, October 5; `db9527a46873454610df6dbedf79a36d6bf1a7f6` | `07f3857fb93772fed64e06642cdb0b8c03e0b249` for attention/quantization; earlier cache review at `fa75d345…` | CUDA 13 wheel index now advertises `0.32.0rc1.dev285+g07f3857fb` |
| SGLang | **0.5.21**, October 2; `e00930c5489053f26d86b179cee0d087f846acbb` | `baf451fcd6f54962c7db7dc30c636cb534ba1f2a` for FP8/FA4; earlier cache review at `56a3c4…` | CUDA 13 wheel index advertises `0.5.23.dev20261016+gf9df33494a` |
| KServe | **0.21.0**, September 25; `d1482554fc4f66dd41aee70e01f5174e24f265bd` | Current master metadata/template checks at `0f3f1b0e8c88f78e2966e5e73be70224bb7c20dd`; broader comparison retains October 15 source | Development controller publishing uses `latest`; a separate qualified nightly stack is not established |

[vLLM release](https://github.com/vllm-project/vllm/releases/tag/v0.31.0), [SGLang release](https://github.com/sgl-project/sglang/releases/tag/v0.5.21), [KServe release](https://github.com/kserve/kserve/releases/tag/v0.21.0), [vLLM wheel index](https://wheels.vllm.ai/nightly/cu130/vllm/), [SGLang wheel index](https://sgl-project.github.io/whl/cu130/sglang/).

The submitted report's SGLang 0.5.20 baseline is stale: 0.5.21 predates its October 16 cutoff. Its vLLM and SGLang main SHAs were real snapshots; later movement does not make the earlier observations false. The table identifies selected inspected source, not an assertion that a moving branch still points there.

The retained [configuration references](configuration-reference.md) preserve earlier source-inspection commits. New observations do not silently requalify those arguments against a different binary.

The FP8/FA4 recheck at **09:47 UTC** confirmed the same three stable releases and advertised wheel versions. vLLM main remained at `07f3857fb93772fed64e06642cdb0b8c03e0b249`; SGLang main advanced to `baf451fcd6f54962c7db7dc30c636cb534ba1f2a`. The selected SGLang cache review remains at `56a3c4…`; the newer FP8/FA4 review compares release 0.5.21 with `baf451…`. The lock preserves earlier observations and their narrower review scopes. [FP8R-V-HEAD](https://api.github.com/repos/vllm-project/vllm/commits/main), [FP8R-S-HEAD](https://api.github.com/repos/sgl-project/sglang/commits/main), [FP8R-K-HEAD](https://api.github.com/repos/kserve/kserve/commits/master).

The model/topology recheck at **10:02 UTC** again found the same stable releases. It observed vLLM main `9a16d43ef0413b0a2a222e7f5baa4498c291ae5b`, SGLang main `2adc76ad61a9c036304716a4548093b1b27b10fb`, and unchanged KServe master. The vLLM wheel index advanced to `0.32.0rc1.dev285+g07f3857fb`; SGLang's advertised wheel remained `0.5.23.dev20261016+gf9df33494a`. Selected model-source additions name their own revisions; this observation does not requalify earlier attention results against these newer main commits. [TOPR-V-HEAD](https://api.github.com/repos/vllm-project/vllm/commits/main), [TOPR-S-HEAD](https://api.github.com/repos/sgl-project/sglang/commits/main), [TOPR-K-HEAD](https://api.github.com/repos/kserve/kserve/commits/master), [TOPR-V-WHEELS](https://wheels.vllm.ai/nightly/cu130/vllm/), [TOPR-S-WHEELS](https://sgl-project.github.io/whl/cu130/sglang/).

## A concrete main-versus-nightly gap

SGLang commit `fad7d95a7f1a942e039f74eb2d319da29311b8cb` addresses draft sliding-window state in a **DeepSeek V4.1 DSpark** path. The source review traced its model/backend/cache applicability. The advertised October 16 wheel's source reference does **not** contain it. A date in a wheel name therefore does not establish inclusion of every fix merged that day. It also does not establish a bug or fix in DeepSeek V4 Flash **0731**. [DSpark fix](https://github.com/sgl-project/sglang/commit/fad7d95a7f1a942e039f74eb2d319da29311b8cb), [SGLang source review](../frameworks/sglang/SOURCE_REVIEW.md)

The October 16 KServe tip changes port handling in the v1beta1 InferenceService reconciler. It is not evidence for LLMInferenceService SGLang readiness. The SGLang runtime template on master is a separate feature absent from the inspected 0.21.0 release. [KServe source review](../frameworks/kserve/ARCHITECTURE.md)

## Changes with a plausible optimization consequence

| Area | Why the implementation matters | Applicability boundary |
| --- | --- | --- |
| Speculative sampling and stop accounting | Acceptance, rollback and stop trimming affect correctness and wasted work | Exact draft method and target implementation; no generic transfer from DSpark to MTP or EAGLE |
| Hybrid state and prefix caching | Reuse needs recurrent snapshots as well as token KV | Cache backend, state dtype, model architecture and cancellation path |
| Quantized target/draft loading | Mixed exports can use different scales and operator paths in the draft | Exporter and module map, not the NVFP4 label alone |
| CUDA graphs and scheduling | Reduce host overhead or improve replay paths | Graph shape, backend, model and speculative path; source existence does not establish end-to-end speedup |
| Sparse attention and MoE communication | Indexer/layout/routing changes can alter memory traffic and rank balance | Exact sparse architecture, GPU target and topology |
| KServe routing and state transfer | Controller configuration selects the engine, gateway, scheduler and connector | Release-matched composition; healthy pods do not prove cache-aware routing or working P/D |

The [vLLM](../frameworks/vllm/SOURCE_REVIEW.md) and [SGLang](../frameworks/sglang/SOURCE_REVIEW.md) pages retain specific PRs, source links, relevant functions and exclusions. They explain why each change might matter without assigning an unmeasured speedup.

## Attention-specific stable/main differences

The [vLLM attention section](../frameworks/vllm/SOURCE_REVIEW.md) distinguishes released FA4 integration from newer sparse-MLA and NVFP4-cache paths. An ordinary dense FA4 option does not select every newer sparse implementation. The [attention explanation](attention-and-fa4.md) also separates the FA4 paper, later low-precision research and the engine's packaged implementation. The newly advertised vLLM wheel identifies `07f3857fb`, matching the earlier attention-source snapshot by source label; its contents and dependencies were not executed, and the newer `9a16d43…` tip is a separate observation.

## What makes an upgrade justified

Choose a development build for an identified capability or correction relevant to the exact model/export/workload. Establish that the published artifact contains it and matches the host CPU architecture, CUDA/driver requirements and kernel dependencies. A main SHA, container tag and wheel source label can all differ on the same day.

Then compare the effective configuration and quality in the execution repository. Keep stable when the required path already works and the newer build adds no demonstrated value. A merged PR can be absent from a release branch; a model-specific container can carry patches absent from generic main. Inspect inclusion and the call path instead of assuming chronology establishes support.
