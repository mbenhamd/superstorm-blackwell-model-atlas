# ScaleShift on NVIDIA B300 with Speculative Decoding

**29 December 2026 · Source-verified B300 optimization and fused speculative verification plan for vLLM `v0.36.0` under mandatory KServe.** **No B300 GPU execution, CUDA profiling, model quality evaluation, or KServe deployment qualification.**

**Platform boundary.** KServe is mandatory in the target infrastructure, with vLLM (`v0.36.0`) or SGLang (`v1.0.1`) as the production execution engine ([DECISION](../frameworks/DECISION.md), [KServe architecture](../frameworks/kserve/ARCHITECTURE.md)). The installed cluster KServe version, resource kind (`InferenceService` vs `LLMInferenceService`), and runtime templates remain unknown; upstream reference versions in this atlas do not identify the cluster. Upstream `bosungan/ScaleShift` (`7bae98d8`) is an out-of-tree vLLM CUDA attention plugin targeting B200/B300 NVFP4 KV caches that **currently refuses speculative decoding and KV connectors at startup** (`[SS29-SS-VLLM-BACKEND]`). Treat every extension below as an opt-in custom-image vLLM candidate to qualify behind KServe against stock vLLM (`v0.36.0`) and SGLang (`v1.0.1`) controls.

**Executive decision.** Build a single fused causal verifier for the target model's full-attention layers while keeping DSpark, EAGLE, EAGLE-3 and native multi-token prediction (MTP) drafting, scheduling, rejection sampling and prefix publication inside vLLM. Start with `Qwen/Qwen3-8B` and `RedHatAI/Qwen3-8B-speculator.eagle3` at `K = 3` draft tokens (`q = 4` target positions × `G = 4` query heads per KV head = 16 rows, filling one existing 16-row ScaleShift tile without padding when all four positions end on the same page). Advance to `Qwen/Qwen3.8-27B` hybrid full-attention verification (`G = 6`, `D = 256`, 16 full-attention + 48 GDN linear-attention layers) only after eager differential, packed-nibble rollback and hybrid recurrent-state replay checks pass.

**Release criterion.** Enable a `(model revision, speculation method, KV format, TP size, context, concurrency, engine image)` cell only when it beats both the strongest supported stock configuration (with or without speculation) and ScaleShift alone at matched quality and latency requirements. The first production target is `Qwen/Qwen3.8-27B`, 65,536 input tokens, 32 concurrent requests, and p95 inter-token latency below **19 ms** on B300; treat that threshold as a hypothesis to measure end-to-end (and distinguish mean per-token decode time from client-observed inter-chunk gaps across speculative bursts).

**Primary evidence boundary.** All published measurements in the [ScaleShift paper](https://arxiv.org/abs/2612.20134v1) (`arXiv:2612.20134v1`, 12 December 2026) and [repository](https://github.com/bosungan/ScaleShift/blob/7bae98d8a7c114766a1f0fb8e6c2c7aa218e0e3c/README.md) (`7bae98d8`, 18 December 2026) were taken on **one NVIDIA B200** (`7.67 TB/s` stated peak memory bandwidth, SM clock locked at `1,965 MHz`) with **no speculative decoding** (`[SS29-PAPER-ABS]`, `[SS29-PAPER-HTML]`, `[SS29-SS-README]`). The authors report up to **1.50×** kernel decode speedup over `trtllm-gen` NVFP4 (up to 93% of peak memory bandwidth), **1.02× / 1.10× / 1.23× / 1.20×** decode-step speedups for `Qwen3-8B` (64K input / 1K output, prefix-cached `vllm bench latency`) at batch 1 / 4 / 16 / 32 (where BF16 OOMs at batch 32 and FP8 runs at `0.84×`), and **1.15×** end-to-end output throughput (`8,508` vs `7,407` output tok/s) on a separate 480-request AIME25 workload (`[SS29-SS-README]`, `[SS29-SS-EVAL-LAT]`, `[SS29-SS-EVAL-THR]`). These measurements do not establish B300 speed, tail latency, hybrid-model behavior, or speculative verification gains. All source identities, SHA-256 digests and retrieval timestamps are registered under `SS29-*` in [evidence/sources.json](../evidence/sources.json) and `scaleshift_b300_2026_12_29` in [evidence/upstreams.lock.json](../evidence/upstreams.lock.json). The Sillage formal-runtime analysis lives in [spec-runtime/research/frontier/scaleshift.md](../spec-runtime/research/frontier/scaleshift.md), the section-by-section [complete paper decomposition (arXiv:2612.20134v1)](scaleshift-paper-2612.20134.md) captures Equations 1–2, Tables 1–4 and Figures 1–12, and the executable CPU reference + six-test suite lives in [spec-runtime/tests/check_scaleshift_verify.py](../spec-runtime/tests/check_scaleshift_verify.py).

## Proposed support matrix

These are implementation targets, not verified capabilities. Upstream `bosungan/ScaleShift@7bae98d8` rejects speculative decoding at backend initialization (`[SS29-SS-VLLM-BACKEND]`).

| Feature | Target status | Upstream `7bae98d8` baseline |
| --- | --- | --- |
| B300 native `sm_103a` | Phase 1 (verify executed cubin) | `setup.py` already emits `sm_100a` and `sm_103a` (`[SS29-SS-SETUP]`); only B200 measured |
| NVFP4 KV cache (`inpage=True`) | Phase 1 (v0.36.0 port) | Implemented for vLLM 0.31.0 single-token decode + FP8 prefill gather (`[SS29-SS-VLLM-BACKEND]`) |
| DSpark verification | Phase 2 (expanded) → Phase 3/5 (fused) | Rejected (`[SS29-SS-VLLM-BACKEND]`) |
| EAGLE / EAGLE-3 verification | Phase 2 (expanded) → Phase 3 (fused) | Rejected (`[SS29-SS-VLLM-BACKEND]`) |
| Native MTP verification | Phase 2 (expanded) → Phase 3/5 (fused) | Rejected (`[SS29-SS-VLLM-BACKEND]`) |
| CUDA Graphs (`UNIFORM_BATCH`) | Phase 4 | `UNIFORM_SINGLE_TOKEN_DECODE` only (`[SS29-SS-VLLM-BACKEND]`) |
| Hybrid GDN rollback & Tensor Parallelism | Phase 5 | Unqualified; `runner.cu` caches a single process-wide SM count (`[SS29-SS-RUNNER-CU]`) |
| Adaptive speculation | Phase 6 | Requires full varlen decode CUDA graphs (`[SS29-V036-VLLM-CFG]`) |
| MLA / DSA / Qwen4 QSA sparse indexer | Separate development (out of scope) | Excluded; paper §6 notes softmax scaling limits on large MLA groups (`[SS29-PAPER-HTML]`) |

### First engineering milestone

On one B300, run identical 8K `Qwen/Qwen3-8B` prompts with three `RedHatAI/Qwen3-8B-speculator.eagle3` proposals on stock vLLM `v0.36.0` and on the expanded reference verifier. Force acceptance of `0, 1, 2` and `3` drafts. For each outcome, verify visible KV positions, computed length and next-step logits against a clean replay. Once exact state parity passes, time the 16-row fused verifier against both controls to separate the cost of rereading the prefix from the benefit of sharing KV loads.

## Two-pass primary-source audit (29 December 2026)

All 23 cited files in `bosungan/ScaleShift@7bae98d8`, all 14 cited files in `vllm-project/vllm@v0.36.0` (`770a0d5eab`), `arXiv:2612.20134v1`, the NVIDIA Blackwell Ultra softmax article, and all 9 candidate/boundary Hugging Face repositories were fetched and verified directly on 29 December 2026 UTC. Pass 2 surfaced four concrete technical catches that govern qualification:

| Check | Primary source verified | Pass-2 finding and operational impact |
| --- | --- | --- |
| Paper vs repo model naming & scope | `[SS29-PAPER-HTML]`, `[SS29-SS-README]`, `[SS29-SS-EVAL-README]` | `README.md` labels accuracy row 2 `Llama-3.1-8B`, whereas `eval/README.md` identifies the evaluated thinking checkpoint as `DeepSeek-R1-Distill-Llama-8B`. The paper contains zero mentions of speculative decoding and evaluates B200 only (`7.67 TB/s`, `1,965 MHz`). |
| `vllm/EAGLE-LLaMA3-Instruct-8B` context ceiling | `[SS29-HF-EAGLE-LLAMA3-CFG]`, `[SS29-HF-LLAMA3-8B-API]` | `Meta-Llama-3-8B-Instruct` (`8afb486c`) is manually gated, and `vllm/EAGLE-LLaMA3-Instruct-8B` (`631ff903`) declares **`max_position_embeddings: 2048`** (`float16`, no `rope_scaling`). Running a `4K + 512` test exceeds the draft checkpoint's declared limit unless vLLM overrides it with the target's 8K window — start at `<= 1,536 + 512` or confirm resolved draft `max_model_len` first. |
| `RedHatAI/Qwen3.8-27B-speculator.dspark` width & sliding window | `[SS29-HF-QWEN38-27B-DSPARK-CFG]`, `[SS29-HF-QWEN38-27B-DSPARK-CARD]` | Two distinct constraints: (1) the card's deployment CLI passes `num_speculative_tokens: 7` while `config.json` (`speculators_config.proposal_methods[0].speculative_tokens`) and the MRCR table use **8** (`sample_from_anchor: true`); (2) all 5 draft layers are **`sliding_attention` with `sliding_window: 2048`** (`20 Q / 4 KV heads, D = 256`), reinforcing that ScaleShift (which rejects sliding windows) must stay target-only while the draft runs on a native sliding-window backend (`FLASH_ATTN` / `FLASHINFER`, `kv_cache_dtype="auto"`). |
| B300 8 TB/s KV bandwidth floor vs 19 ms p95 ITL | `[SS29-HF-QWEN38-27B-CFG]`, `[SS29-SS-EVAL-KERNEL]`, `[FP8H-B300-GUIDE]` | At `Qwen3.8-27B` (16 full layers, 4 KV heads, `D = 256`), one NVFP4 logical scan of `32 × 65,536` tokens is **36 GiB** (`38.65 GB`). Three / four / eight scans read **108 / 144 / 288 GiB** (`115.96 / 154.62 / 309.24 GB`). Against B300's 8 TB/s reference peak, the KV reads alone impose hard floors of **14.50 ms / 19.33 ms / 38.65 ms per verification step** before 48 GDN layers, 27B weights, drafting or KServe overhead. A burst emitting `~4.3` tokens can show mean TPOT below `19 ms` while client-observed **inter-chunk gaps** exceed `19 ms` at TP=1 — evaluate TP=2/4 and report engine token timestamps alongside client inter-chunk gaps ([serving-under-load](../spec-runtime/research/frontier/serving-under-load/README.md)). |

## 1. Freeze two environments

| Purpose | Frozen stack | What to establish |
| --- | --- | --- |
| Reproduce the paper's implementation | `bosungan/ScaleShift@7bae98d8` (`[SS29-SS-REQS]`), `vLLM 0.31.0`, Torch `2.13`, `FlashInfer 0.7.0.post1`, CUDA `13.0` | Run the unmodified kernel, latency and throughput scripts on B300. Keep this environment unchanged as a control. |
| Build and qualify the extension | `vLLM v0.36.0` (`770a0d5eab`, `[QVAC29-UP-VLLM]`), `torch==2.14.0`, `flashinfer-python==0.7.6.post1`, `nvidia-cutlass-dsl[cu13]==4.8.0` (`[SS29-V036-CUDA-TXT]`), release CUDA `13.2` stack | Port ordinary ScaleShift first. Run every speculative comparison and mandatory KServe serving run on this same stack. Freeze container digest, GPU driver (`>= R580`), dependency lock, model and tokenizer revisions. |

Start with one B300 GPU, one process, `TP = 1` and 32-token kernel pages. Build inside a matching CUDA development image. `setup.py` already emits `-gencode=arch=compute_100a,code=sm_100a` and `-gencode=arch=compute_103a,code=sm_103a`, pins submodules CUTLASS `4.8.1` and CCCL `3.4.3`, and intentionally separates compiler flags between `scaleshift._C` (`-ftz=true -prec-div=false` for single-MUFU `exp2f` / reciprocal) and `scaleshift._cache` (`-O2 -std=c++17` without fast-math to keep bitwise parity with vLLM's NVFP4 quantizer) (`[SS29-SS-SETUP]`). Preserve that flag separation. Inspect the installed `.so` binaries with `cuobjdump --list-elf` and profile execution to confirm native `sm_103a` cubins execute rather than PTX JIT. Record B300 clock, power and thermal telemetry; the paper's `sudo nvidia-smi -lgc 1965` lock was specific to B200 (`[SS29-PAPER-HTML]`, `[SS29-SS-EVAL-README]`).

### Unmodified B300 control commands

Run on a B300 with CUDA 13.0, matching driver (`>= R580`), compatible Python wheels and pinned Hugging Face access:

```bash
git clone https://github.com/bosungan/ScaleShift.git
cd ScaleShift
git checkout --detach 7bae98d8a7c114766a1f0fb8e6c2c7aa218e0e3c
git submodule update --init --recursive
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
CUDA_HOME=/usr/local/cuda python -m pip install . --no-build-isolation
python eval/kernel_eval.py --bs 1,4,16,32 --ctx 8192,32768,65536 --page 32 --csv b300-control.csv
python eval/e2e_latency.py --arms ours,nvfp4 --batches 1,4,16,32 --input-len 65536 --output-len 1024
python eval/e2e_throughput.py --arms ours,nvfp4
```

`eval/e2e_latency.py` warms the prefix cache on random-token prompts, applies YaRN factor 4 when `input_len + output_len` exceeds Qwen3's native 40,960 range, and divides `avg_latency` by `output_len` (decode-step proxy only) (`[SS29-SS-EVAL-LAT]`). `eval/e2e_throughput.py` dispatches 480 AIME25 requests (`30 × 16`) at `--request-rate inf` (`[SS29-SS-EVAL-THR]`). Neither measures streaming p95 ITL, inter-chunk gaps, or natural speculative acceptance. Do not mix `requirements.txt` into the vLLM `v0.36.0` environment.

## 2. Establish the compatibility matrix

Verify every candidate pair on stock vLLM `v0.36.0` before enabling the ScaleShift fork. Pin exact Hugging Face revisions and confirm resolved attention backends, draft lengths and tokenizer identity from startup logs.

| Order | Target (pinned rev on 2026-12-29) | Proposer (pinned rev on 2026-12-29) | Target attention geometry | Initial test and verified caveat |
| --- | --- | --- | --- | --- |
| 1 | `Qwen/Qwen3-8B` (`b968826d`, `[SS29-HF-QWEN3-8B-CFG]`) | `RedHatAI/Qwen3-8B-speculator.eagle3` (`1bd6def5`, `[SS29-HF-QWEN3-8B-EAGLE3-CFG]`) | 36L full, `Hq=32, Hkv=8 (G=4), D=128`, 40,960 ctx | `K = 3` (`q = 4` target rows → exact 16-row tile). Start at 8K then 32K input, 1K output, thinking off. |
| 2 | `XiaomiMiMo/MiMo-7B-RL` (`732bc55e`, `[SS29-HF-MIMO-7B-CFG]`) | Built-in MTP layer (`num_nextn_predict_layers=1`) | 36L full, `Hq=32, Hkv=8 (G=4), D=128`, 32,768 ctx | `K = 1` (`q = 2`). Test 8K and 24K input (total `< 32,768`). Config sets `sliding_window=32768` with `use_sliding_window=false`; assert `window_left == -1`. |
| 3 | `Qwen/Qwen3-8B` (`b968826d`) | `deepseek-ai/dspark_qwen3_8b_block7` (`03326e50`, `[SS29-HF-DSPARK-Q3-8B-CFG]`) | Same target; 5L full-attn draft, `block_size=7` | `K = 7` (`q = 8`). Exercises multi-tile packing and sequential Markov sampling on identical EAGLE-3 prompts. |
| 4 | `meta-llama/Meta-Llama-3-8B-Instruct` (`8afb486c`, gated, `[SS29-HF-LLAMA3-8B-API]`) | `vllm/EAGLE-LLaMA3-Instruct-8B` (`631ff903`, `[SS29-HF-EAGLE-LLAMA3-CFG]`) | 32L full, `Hq=32, Hkv=8 (G=4), D=128` | `K = 1` then `3`. Draft `config.json` declares **`max_position_embeddings: 2048`** (`float16`); start within `2,048` total tokens first, then verify whether vLLM safely overrides draft context before testing `4K + 512`. |
| 5 | `Qwen/Qwen3.8-27B` (`37561816` head / `1d4bf0f2` atlas pin, `[SS29-HF-QWEN38-27B-CFG]`, `[SS29-HF-QWEN38-27B-IDX]`) | Native MTP (`15 mtp.*` keys) or `RedHatAI/Qwen3.8-27B-speculator.dspark` (`a6d39edc`, `[SS29-HF-QWEN38-27B-DSPARK-CFG]`, `[SS29-HF-QWEN38-27B-DSPARK-CARD]`) | 64L hybrid: **16 full (`Hq=24, Hkv=4, G=6, D=256`) + 48 GDN**, 262,144 ctx | Separate runs: MTP `K = 1`, then DSpark `K = 7` (card command) and `K = 8` (`config.json` / MRCR eval) once confirmed. Draft has 5 `sliding_attention` layers (`window=2048`), requiring native draft backend. Qualify 64K only after hybrid-state rollback tests. |

`K` counts proposed tokens. A full linear target verification pass normally processes `q = K + 1` positions (anchor + `K` proposals), but the verifier must always read live device offsets rather than assuming draft width equals target shape: in vLLM `v0.36.0`, DSpark supports both **anchor-as-first-prediction** (`sample_from_anchor`, emitting `N = num_speculative_tokens` draft queries) and Speculators-format **`1 + N` fill-in** layouts (`[SS29-V036-DSPARK-SPEC]`). Both `Qwen3-8B` and its EAGLE-3 / DSpark drafts declare `40,960` positions; a 64K run on `Qwen3-8B` requires validated position scaling on both target and draft or a native long-context pair (`Qwen3.8-27B`).

**Scope exclusions.** Restrict ScaleShift to linear causal target verification over ordinary full-attention layers, leaving hybrid linear-attention layers on their native kernels. Keep out of scope:

- **EAGLE tree verification** (requires ancestor masks, branch-specific RoPE positions and path commit — disable until built and verified separately).
- **MLA / DSA** (DeepSeek V4/V4.1, GLM-5.3, Kimi K3/K3.1): paper §6 identifies query-group softmax scaling as the core limitation for MLA's single latent KV head (`[SS29-PAPER-HTML]`).
- **Qwen4 sparse indexer (QSA)**: `Qwen/Qwen4-35B-A3B` (`c93e56b8`) declares `indexer_n_heads=4, indexer_kv_heads=1, indexer_head_dim=128, indexer_budget=2048` (`[SS29-HF-QWEN4-35B-CFG]`), incompatible with dense GQA NVFP4 pages.
- **Shared draft/target KV, sliding windows, attention sinks, custom/noncausal masks, context parallelism (DCP/PCP), and KV connectors/transfer**: keep on validated native backends.

## 3. Port the adapter to vLLM `v0.36.0` before enabling speculation

Upstream `python/scaleshift/vllm_backend.py` rejects `vllm_config.speculative_config` and `vllm_config.kv_transfer_config` at startup (`[SS29-SS-VLLM-BACKEND]`). Because `csrc/bindings.cpp` expects one `block_tables` row and one `seq_lens` entry per query row (`[batch, qo_heads, head_dim]`) (`[SS29-SS-BINDINGS]`), simply deleting the startup guard can feed four target query rows a single block-table row. Keep the speculation guard enabled until all single-token port checks pass:

1. **String registration and strict capability overrides.** Replace `AttentionBackendEnum._member_map_` mutation with `v0.36.0`'s dynamic string registration `register_backend("SCALESHIFT", class_path)` (`[SS29-V036-REGISTRY]`). Port the `v0.36.0` `FlashInferBackend` / `FlashInferImpl` interface (`[SS29-V036-FLASHINFER]`): handle `unquantized_query`, cache-group dtype resolution, both `get_supported_kernel_block_sizes` and `get_supported_kernel_block_sizes_for_layers`, `supports_kv_cache_dtype`, `get_supported_head_sizes`, `supports_non_causal` (override parent's `True` to `False`), and `supports_device_cpu_query_lens_mismatch` (keep `False` until Phase 6). **Explicitly set `supports_kv_cache_update_bypass = False`** (parent sets `True` at line 712 of `flashinfer.py`) until any fused writer respects ScaleShift's transposed `V^T` slabs. Start with causal GQA, `D = 128`, `G = 4`, `P = 32`, `nvfp4` KV; expand only after qualifying `D = 256`, `P in {16, 64}`, integer `G in 1..16` and `Hkv_local <= 32`. Fail closed before allocating pages.
2. **Protect the in-page `V^T` cache layout.** Derive K/V data and scale views from the resolved `NVFP4AttentionSpec`. Assert HND layout, pointer alignment (16 B for Q / K scales, 32 B for K data / V slot), 32-B stride multiples, `v_head_stride == page * head_dim / 2`, `v_sf - k_sf == sf_page_stride / 2` (`[SS29-SS-RUNNER-CU]`), and actual `kernel_block_size` after `vllm/v1/worker/utils.py` virtual block splitting (`[SS29-V036-WORKER-UTILS]`). Keep `scaleshift.write_kv(inpage=True)` (`[SS29-SS-KV-WRITER]`) and `scaleshift.gather` (`[SS29-SS-PREFILL-GATHER]`) paired. Compute `bmm1_scale = softmax_scale * q_scale * k_scale` for E4M3 Q and apply `bmm2_scale = v_scale / output_scale` once during output conversion (`[SS29-SS-CSRC-README]`). Attach a distinct layout tag to any prefix-cache reuse key and never pass live ScaleShift pages directly to stock `trtllm-gen` NVFP4 readers.
3. **Keep drafting independent.** Configure draft `attention_backend` and `kv_cache_dtype` explicitly via `SpeculativeConfig` (`[SS29-V036-SPEC-CFG]`), starting with `attention_backend="FLASH_ATTN"` and `kv_cache_dtype="auto"` for BF16 drafters (or another validated native backend if unsupported). Inspect resolved per-layer backend/dtype/layout selections separately for EAGLE/EAGLE-3 (`[SS29-V036-EAGLE-UTILS]`), MTP (`[SS29-V036-MTP-SPEC]`) and DSpark (`[SS29-V036-DSPARK-UTILS]`) on the first draft pass and subsequent steps. Keep NVFP4 model weight quantization independent of NVFP4 KV cache storage.
4. **Preserve vLLM's scheduling and sampling authority.** vLLM owns token positions, slots, draft distributions, rejection sampling, correction/bonus tokens, stopping, hidden-state taps, vocabulary remapping and prefix-cache publication (`[SS29-V036-REJ-SAMPLER]`, `[SS29-V036-INPUT-BATCH]`, `[SS29-V036-KV-MGR]`). Reject attaching ScaleShift to any noncausal draft layer. Leave `CommonAttentionMetadata` unchanged and attach private verification metadata to the target group only. Start in eager mode with fixed `K` and `enable_adaptive_verification = False`.

**Port exit gate.** Reproduce ordinary single-token decode and prefill on `v0.36.0` with speculation off; verify writer byte parity after normalizing `V^T` orientation, attention output parity on identical tensors, and mixed target/draft KV group allocation.

## 4. Reference expanded verifier on the existing CUDA kernel

Implement a correctness-first expanded verifier behind a default-off fork flag before touching CUDA kernels. Because `FlashInferMetadataBuilder` can classify short multi-token extensions into decode partitions, inspect `num_decode_tokens`, `num_decodes`, and actual GPU `query_start_loc` / `seq_lens` from `vllm/v1/worker/gpu/attn_utils.py` (`[SS29-V036-ATTN-UTILS]`).

For each active target request `b` with a contiguous causal suffix of `q` real input rows and final logical KV length `L = seq_lens[b]` (linear chain, no tree):

```text
q       = query_start_loc[b + 1] - query_start_loc[b]
prefix  = seq_lens[b] - q
visible = prefix + j + 1                  (0 <= j < q)
out_row = query_start_loc[b] + j
```

Example: with `prefix = 30` computed tokens, one anchor and `K = 3` draft proposals (`q = 4`, `L = 34`), target rows `j = 0, 1, 2, 3` see `visible = 31, 32, 33, 34` keys respectively. If only 1 proposal is accepted (`rejected = 2`), the next committed KV length is `30 + (4 - 2) = 32`; logical position 32 receives the correction token on the next step and must never observe the stale rejected key left in slot 32.

1. **GPU-side metadata expansion.** Build `row_to_req`, `visible_len`, output scatter offsets and expanded `block_tables` once per compatible target layer group per step directly from device offsets (CPU upper bounds govern buffer allocation only). For each row `j`, copy only `ceil(visible / P)` valid physical page IDs preserving request page order, and pad remaining columns with a safe null page ID.
2. **Single KV write and packed-nibble rollback safety.** Run `scaleshift.write_kv(inpage=True)` **once per target layer** over the original packed `(key, value, slot_mapping)` (never per expanded verification row), using `-1` for skipped/padded slots (`[SS29-SS-KV-WRITER]`). Reserve `seq_len == 0`, a valid null block-table row, and zero outputs (`epilogue.cuh` line 40, `[SS29-SS-EPILOGUE]`) for graph padding. Because `kv_writer.cu` packs two consecutive token `V^T` E2M1 nibbles into one byte (`VtPart::Pair` when `slot % 2 == 0 && s_next == s + 1`, `VtPart::Nibble` otherwise), **rollback must never zero an entire page or clobber the adjacent accepted nibble** in a shared byte.
3. **Dispatch.** Execute a single `scaleshift.decode` call over contiguous E4M3 queries `[sum(q), Hq, D]` with one `visible_len` and one expanded `block_tables` row per query, reusing the physical NVFP4 KV pages. Keep single-token decode batches on the unchanged fast path.
4. **Mixed-batch partitioning.** Separate genuine prefill (existing `gather` → FP8 context path with workspace memory accounted under admission), ordinary 1-token decode, and multi-token verification using runner role metadata and actual offsets with an explicit gather/scatter index back to token order. Start with homogeneous verify batches; reject unsupported mixed suffixes before scheduling until bounded end-aligned causal gather is verified.
5. **Unchanged rejection & prefix publication.** Keep vLLM's `rejection_sampler.py`, `input_batch.py` and `kv_cache_manager.py` authoritative (`[SS29-V036-REJ-SAMPLER]`, `[SS29-V036-INPUT-BATCH]`, `[SS29-V036-KV-MGR]`). A linear step advances computed KV by `q - rejected`; freshly sampled correction or bonus tokens have no written KV until the next step. Only finalized prefixes may enter prefix-cache indices.

**Exit gate.** All four fixed-width methods (EAGLE-3, MTP, DSpark, original EAGLE) pass eager differential tests including forced partial rejections `0..K`. This reference scans the prefix up to `q` times and provides an exact same-cache baseline for the fused kernel.

## 5. Fused multi-token verification on Blackwell Ultra (SM103a)

### Tile packing geometry and logical KV traffic model

In upstream ScaleShift, one CTA work item covers `(request, kv_head)` using an `R`-row query tile (`R in {8, 16}`). For fused verification, map each tile row to `(local_position, local_query_head)` via `row = local_position * G + h` where `G = Hq_local / Hkv_local`. Whole-position packing fits `C = floor(R / G)` positions into one `R`-row tile so all packed rows share one HBM KV stream. Split work items whenever the last touched page `floor((visible - 1) / P)` changes so every item preserves upstream `Walk::geom` first/recent/leftover tile geometry (`[SS29-SS-WALK]`).

| Target shape (`TP = 1`) | Target rows `q` | Whole-position tile packing (`R = 8` or `16`) | Page-aligned prefix scans / KV head | Worst-case page-crossing scans (`q <= P`) |
| --- | ---: | --- | ---: | ---: |
| MiMo-7B-RL MTP (`G = 4, D = 128`) | 2 | 1 × 8-row tile (`8/8` active) | 1 | 2 |
| Qwen3-8B EAGLE-3 (`G = 4, D = 128`) | 4 | 1 × 16-row tile (`16/16` active) | 1 | 2 |
| Qwen3-8B DSpark (`G = 4, D = 128`) | 8 | 2 × 16-row tiles (`16/16` active each) | 2 | 3 |
| Qwen3.8-27B MTP (`G = 6, D = 256`) | 2 | 1 × 16-row tile (`12/16` active) | 1 | 2 |
| Qwen3.8-27B DSpark (`G = 6, D = 256`) | 8 | 4 × 16-row tiles (`2` pos = `12/16` active each) | 4 | 5 |
| Qwen3.8-27B DSpark (flattened experiment) | 8 | 3 × 16-row tiles (`u = j * 6 + h`, `48/48` active) | 3 | 4 |

**Flattened head-straddling option (`G = 6, q = 8`).** Because each output head depends only on its own query row and the shared KV head, flattening `u = j * G + h` (`48` rows) into three 16-row tiles cuts logical KV scans from `4` to `3` when page-aligned (and from `5` to `4` across a 32-token page boundary, which occurs for `7/32 = 21.875%` of random prefix lengths). Maintain a per-row validity bit for partial tiles and assert each live `(j, h)` has exactly one scatter writer. Measure packing/register overhead against whole-position packing before keeping it. At `G = 16`, a 16-row tile holds only 1 position (`C = 1`), so fall back to the expanded path when packing provides zero reuse.

**Analytical KV traffic & B300 HBM bandwidth floor (`Qwen3.8-27B`, 64K context, batch 32, `K = 7` DSpark → `q = 8`).** Per token per KV head, NVFP4 K + V codes plus one FP8 scale per 16 elements consume `2 * D * (0.5 + 1/16) = 1.125 * D` bytes (`[SS29-SS-EVAL-KERNEL]`). Across Qwen3.8-27B's 16 full-attention layers (`Hkv = 4, D = 256`), one token costs `16 * 4 * 1.125 * 256 = 18,432` bytes (`18 KiB`), so one full logical scan of `32 * 65,536 = 2,097,152` tokens is exactly **36 GiB** (`38.65 GB` decimal):

| Verification path (`q = 8`, page-aligned) | Logical scans | Logical KV read / step | Reduction vs expanded | Idealized B300 8 TB/s KV-read floor |
| --- | ---: | ---: | ---: | ---: |
| Expanded reference verifier (Run D) | 8 | **288 GiB** (`309.24 GB`) | baseline | 38.65 ms |
| Whole-position 16-row packing (`C = 2`) | 4 | **144 GiB** (`154.62 GB`) | −50.0% | 19.33 ms |
| Flattened 16-row packing (`48 / 16 = 3`) | 3 | **108 GiB** (`115.96 GB`) | **−62.5%** | 14.50 ms |

*(Across a 32-token page crossing, whole-position rises to 5 scans / 180 GiB / 24.16 ms floor, and flattened rises to 4 scans / 144 GiB / 19.33 ms floor.)* This analytical model excludes L2 hits, page rounding, split-KV overhead, 48 GDN linear-attention layers, 27B weight reads, drafting, sampling and new tokens; compare against Nsight Compute DRAM counters on B300.

### Kernel modifications in execution order

| Source file in `bosungan/ScaleShift@7bae98d8` | Required modification | Safety invariant |
| --- | --- | --- |
| `python/scaleshift/__init__.py` (`[SS29-SS-INIT]`), `csrc/bindings.cpp` (`[SS29-SS-BINDINGS]`), `csrc/runner.h` (`[SS29-SS-RUNNER-H]`), `csrc/params.h` (`[SS29-SS-PARAMS-H]`) | Add a separate `verify` entry point accepting device arrays for item → request, packed row → `(pos, head)`, per-row `visible_len`, active-row bitmask, scatter offsets and workspace capacity. | Keep existing `decode` ABI and 36 single-token kernels untouched. Validate shapes, alignment, strides, device and scratch size. |
| `csrc/decode/runner.cu` (`[SS29-SS-RUNNER-CU]`), `csrc/decode/config.cuh` (`[SS29-SS-CONFIG]`), `setup.py` (`[SS29-SS-SETUP]`) | Start with `S = 1`, `G = 4`, `D = 128`, `P = 32` and fixed `q in {2, 4, 8}`. Compile only needed verification specializations; pack separate Q/output scratch tensors initially. | Zero inactive Q rows; size scratch including worst-case padding; scatter outputs once to original token order. |
| `csrc/decode/roles/contracts/walk.cuh` (`[SS29-SS-WALK]`), `csrc/decode/roles/softmax/softmax.cuh` (`[SS29-SS-SOFTMAX]`) | Compute each key's logical position from `Walk::geom` / `Walk::tile`. Mask future (`key >= row_visible`) and dead keys per row **before** `fix_max`, `exp2` and P-range votes. | `Walk::tile` visits sink tile 0, then recent tiles descending, then middle tiles; no future score or stale V scale may influence an earlier row or propagate NaNs. |
| `csrc/decode/roles/softmax/p_range.cuh` (`[SS29-SS-PRANGE]`), `csrc/decode/split.cuh` (`[SS29-SS-SPLIT]`) | Preserve raw FP4 K/V, post-scaled QK partials, E5M2 `P / 2^r * s_V` flavors, per-row `r` raises (`kRMax = 64`, `kLog2Sat ~= 9.585`) and FP32 accumulation; add split-KV second. | All splits share the exact same per-row fixed maximum before merging partials. Masked rows still join warp/CTA barriers; inactive rows emit `0.0f` without division by zero (`[SS29-SS-EPILOGUE]`). |
| `csrc/decode/roles/issuer.cuh` (`[SS29-SS-ISSUER]`), `csrc/decode/roles/softmax/epilogue.cuh` (`[SS29-SS-EPILOGUE]`) | Fuse Q packing and output scatter only if Nsight profiling justifies it; cover both ordinary and split epilogues. | Every live `(pos, head)` has exactly one final writer across partial tiles and page crossings. |

**Unchecked numerical precondition.** `csrc/README.md` and `p_range.cuh` line 25 assume `s_V <= 448 / 6 ~= 74.67` (`kLog2SvMax = 6.2223924f`) without checking it at runtime (`[SS29-SS-CSRC-README]`, `[SS29-SS-PRANGE]`). In debug qualification runs, log max V block scale, nonfinite counts, range-raise frequency and `r > 64` clamp counts; fail qualification on unexplained violations, and test recycled pages on single-token decode as well.

### B300 microarchitecture tuning, residency and CUDA graph staging

- **SM103a exponential throughput & TMEM limits.** Blackwell Ultra doubles `MUFU.EX2` SFU throughput versus B200 (`~2×` exp2 FLOPs, `[SS29-NV-SOFTMAX-B300]`). Tune `D = 128` 8-row vs 16-row tiles on B300 starting from `config.cuh`'s `qk_dist`, `skew` and `reg_softmax`/`reg_other` budgets (`[SS29-SS-CONFIG]`), changing one parameter at a time while monitoring register spills, TMEM occupancy, stalls, TMA overlap, L2 hit rate and DRAM bytes. Note that **`Q16H256` already consumes 484 of 512 TMEM columns** across four 64-column QK pieces (`[SS29-SS-CSRC-README]`); a 32-row tile would require a new TMEM allocation layout.
- **Split-KV residency & per-device SM lookup.** Count packed work items × `Hkv_local` (including graph padding) in residency checks, keeping `S * items <= min(device_SMs, kSkvMaxParts)` (`kSkvMaxParts = 256`, `kClusterCap <= 16` in `split.cuh`, `[SS29-SS-SPLIT]`). Replace `runner.cu` lines 273–282's **process-wide `static int s_sms`** (`[SS29-SS-RUNNER-CU]`) with a per-device SM table before multi-GPU/TP testing. Preserve the safe `S = 1` fallback.
- **Engine-owned scratch pool.** Replace `vllm_backend.py`'s module-global `_WORKSPACES` dict (`[SS29-SS-VLLM-BACKEND]`) with an engine-owned pool scoped by stream, device and graph slot. Account for verification metadata, expanded page tables, FP8 prefill gather workspace (currently unbudgeted in upstream `vllm_backend.py`), Q/O packing and split-KV workspace inside vLLM memory admission. Delay buffer recycling on cancellation until all readers complete.
- **Staged CUDA graphs and adaptive widths.** Retain `UNIFORM_SINGLE_TOKEN_DECODE` in Phases 1–3. In Phase 4, advertise `UNIFORM_BATCH` only for qualified shapes and override `get_varlen_cudagraph_max_query_len` conservatively (`[SS29-V036-FLASHINFER]`). Keep captured tensor sizes and addresses invariant across page-offset shifts by reserving worst-case item capacity: for `q <= P`, `+1` item beyond `ceil(q / C)` (whole-position) or `ceil(q * G / R)` (flattened) covers any single page crossing. Leave `supports_device_cpu_query_lens_mismatch = False` until all verification routing uses live GPU offsets; enable vLLM `enable_adaptive_verification` (`[SS29-V036-VLLM-CFG]`) only in Phase 6 after full decode graphs and discrete NFP/bucket cost curves are measured ([verification.md](../spec-runtime/research/frontier/verification.md)).

## 6. Verification ladder before measuring speed

### Executable CPU reference included in this atlas

Run from the repository root using Python 3 standard library only (`[check_scaleshift_verify.py](../spec-runtime/tests/check_scaleshift_verify.py)`):

```bash
python3 -B spec-runtime/tests/check_scaleshift_verify.py
python3 -B spec-runtime/tests/check_scaleshift_verify.py --example --prefix 30 --draft 3 --page 32 --group 4
python3 -B spec-runtime/tests/check_scaleshift_verify.py --example --prefix 65536 --draft 7 --page 32 --group 6
python3 -B spec-runtime/tests/check_scaleshift_verify.py --scaleshift /path/to/ScaleShift-7bae98d
```

The six deterministic CPU tests cover ragged expansion and padding, exact head/tile coverage (whole-position and flattened), `Walk::geom`/`Walk::tile` out-of-order page geometry and `+1` page-crossing item bounds, causal visibility with poisoned future scores/NaNs under fixed-max + `s_P = 2^r` scaling, partial rejection with adjacent packed `V^T` E2M1 nibbles, and tile-count / 36–288 GiB traffic / TP GQA arithmetic plus invalid-input rejection. They validate indexing and scalar math only; GPU synchronization, NVFP4 arithmetic and vLLM scheduling require the five GPU suites below.

### Required GPU and engine test suites

| Suite to add in the fork | Procedure | Pass condition |
| --- | --- | --- |
| `tests/test_verify_layout.py` | Replay live runner metadata and permuted physical pages across `q in {1,2,3,4,5,8,9}`, scheduler-trimmed widths, all page offsets for `P in {16,32,64}`, and lengths around 16, 128 and 256 (with padding, shared read-only prefixes and stale pages). | Every live `(pos, head)` written exactly once; zero invalid addresses, divergent barriers or cross-request corruption; Compute Sanitizer clean on small cases. |
| `tests/test_verify_attention.py` | Compare FP32 causal attention on dequantized identical NVFP4 KV + E4M3 Q against sequential ScaleShift, expanded verify, packed verify and stock NVFP4 across `S = 1` and all legal split forms; poison masked future keys with dominating scores and mutate masked tokens only. | Exact visibility and finite outputs; masked mutations produce zero change at fixed launch geometry; retain `eval/kernel_eval.py` screen (`cosine >= 0.99`, `rel_l2 <= 2.0 * stock_nvfp4_rel_l2`, `[SS29-SS-EVAL-KERNEL]`); verify zero-length padding separately. |
| `tests/test_verify_state.py` | Force `0..K` accepted, full acceptance, EOS, cancellation, preemption, prefix reuse, page reclamation and slot reuse by a new request; compare next two steps against clean replay. | Identical committed token IDs under forced draws, computed lengths, accessible slots and aligned states; zero rejected tails published to prefix cache; zero premature slot reuse. |
| `tests/test_spec_methods.py` | Replay identical logits and PRNG streams through unchanged `rejection_sampler.py` across greedy and sampled decoding, DSpark both anchor conventions, EAGLE hidden-state selection and MTP position offsets. | Identical acceptance decisions for identical logits/draws; inspect first divergent logits and top-2 margin under changed kernel arithmetic; exclude synthetic acceptance from performance claims. |
| `tests/test_verify_graphs.py` | Capture uniform then ragged verification shapes; vary lengths, block IDs, page crossings and acceptance patterns during replay across concurrent streams with disjoint scratch. | Graph replay equals eager for identical launch geometry and reduction order; zero stale metadata, host sync, hidden reallocation or memory leak. |

**Hybrid model gate (`Qwen/Qwen3.8-27B`) and TP scaling.** Apply ScaleShift strictly to the 16 full-attention layers, leaving the 48 Gated DeltaNet (`linear_attention`) layers on native kernels ([architecture](../companies/alibaba-qwen/qwen3.8-27b/architecture.md), [serving](../companies/alibaba-qwen/qwen3.8-27b/serving.md)). For every forced rejection depth, compare GDN recurrent and convolution states against clean suffix replay and confirm next-token logits. Verify both KV-manager and kernel page sizes, target vs draft cache groups, hidden-state taps (`4, 12, 20, 28, 36, 44, 52, 60` for Red Hat DSpark), and local GQA ratios under TP: for `Qwen3.8-27B` (`Hq = 24, Hkv = 4`), `G = 6` remains constant across `TP = 1, 2, 4` (`24/4`, `12/2`, `6/1`), whereas `TP = 8` replicates KV heads to `1` local KV head with `3` local query heads (**`G = 3`**), changing the optimal tile packing (`C = floor(16/3) = 5` whole positions per 16-row tile).

## 7. Deployment qualification under mandatory KServe

### Controlled comparison matrix (Runs A–F)

Hold engine image digest, GPU count, TP size, model/draft revisions, weight dtype, KV scales, prompts, sampling, output caps, prefix-hit rate and arrival pattern identical within each comparison. Record draft weight and KV allocations, and test both matched target-KV budget and matched total GPU-memory cap. Report direct vLLM measurements first, then replay the identical request stream through the cluster's mandatory KServe `InferenceService` / `LLMInferenceService` route (plus matched SGLang `v1.0.1` controls where supported).

| Run | Attention backend & KV format | Speculation | Isolates |
| --- | --- | --- | --- |
| A | Stock FlashInfer / `trtllm-gen`, NVFP4 KV | Off | Same-format target control |
| B | Ported ScaleShift (`v0.36.0`), NVFP4 KV | Off | Cost of port and ordinary decode delta |
| C | Stock supported attention (NVFP4 KV where supported) | On | Incremental drafter value on stock kernel |
| D | Expanded ScaleShift verification (Phase 2) | On | Cost of repeated prefix scans |
| E | Fused ScaleShift verification (Phase 3/5) | On | Value of shared KV reads across draft rows |
| F | Strongest supported FP8 or BF16 configuration (vLLM `v0.36.0` / SGLang `v1.0.1`) | Off and On | Quality floor and deployable production alternative |

Mark any unsupported Run C combination explicitly and compare against Run F separately; never attribute a KV-precision change to the verifier alone. Log resolved backends, actual proposed widths, verification path counts, page geometry, CUDA graph hits, fallback reasons, clocks and power traces for every run.

- **Kernel grid.** `B in {1, 4, 16, 32}`, context `8K / 32K / 64K`, `(G=4, D=128)` and `(G=6, D=256)`, `q in {1, 2, 4, 8}` plus odd widths and page crossings. Include planning, packing, attention, split merge and scatter in timing alongside effective DRAM bytes per committed token.
- **Serving grid.** `8K` and `32K` within model limits; for `Qwen3.8-27B` add `64K` and `128K`, concurrency `1 / 4 / 16 / 32 / 64` (as memory permits), `256` and `1,024` output caps across coding, tool calls, chat, reasoning and long retrieval. Separate cold prefill from prefix hits and include open-loop arrivals near saturation through KServe.
- **End-user streaming metrics.** Record p50/p95/p99 TTFT, inter-chunk gap, tokens per chunk, per-request TPOT, E2E latency, SLA-qualified output tok/s/GPU, RPS meeting SLO, peak HBM, evictions, error rate and cost per 1M output tokens. Capture timestamps at both engine and client; **never divide a speculative inter-chunk pause by burst token count and report it as p95 ITL** ([serving-under-load](../spec-runtime/research/frontier/serving-under-load/README.md)).
- **Acceptance & break-even.** Log proposed and accepted counts per depth, survival probabilities, emitted tokens per step, draft time, verification time and sampling overhead. At equal batch size, a speculative cycle taking `r×` longer than a 1-token cycle must emit more than `r` tokens per request on average (`E[emitted] = 1 + sum_{i=1..K} Pr(first i accepted)` in the simple no-EOS linear case) to win. Measure complete-step throughput (`POL-01`, [adaptive-speculation.md](../spec-runtime/specifications/adaptive-speculation.md)).
- **Quality.** Run the authors' NeMo-Skills reasoning and RULER 4K–64K suite (`[SS29-SS-EVAL-README]`) plus paired tool-argument, JSON-validity and executable coding suites with paired seeds and confidence intervals, separating NVFP4 KV error from speculative changes.

### Acceptance thresholds and 6-phase delivery sequence

Engineering gates for an opt-in release (only the `19 ms` latency objective comes from the workload target):

1. **Zero unresolved correctness failures:** all CPU and GPU suites pass; no cache corruption, nonfinite outputs, silent fallback or hybrid-state mismatch.
2. **Quality floor:** 95% CI lower bound on paired primary-task score change `> -0.5` percentage points vs same-precision control (report FP8/BF16 deltas separately; treat underpowered runs as inconclusive).
3. **Throughput & regression gate:** `>= +5%` SLA-qualified output tok/s/GPU (positive lower 95% CI bound across `>= 5` interleaved repetitions, resampling independent runs/requests rather than correlated tokens) over the stronger of stock (off/on) and ScaleShift alone, with `< 2%` regression on ordinary 1-token decode vs Run B.
4. **Tail latency gate:** at `64K`, concurrency `32`, require p95 ITL `< 19 ms` and report p95 client inter-chunk gap alongside it (leaving token ITL unverified if only chunk timestamps exist); keep `K = 0` selectable whenever speculation reduces goodput.

| Phase | Deliverable | Exit evidence |
| --- | --- | --- |
| 1 | Environment locks, B300 control runs and vLLM `v0.36.0` single-token adapter | B300 controls (`kernel_eval` / `e2e_*`), `cuobjdump` SM103a check, logged cache views and prefill parity |
| 2 | Target-only speculative config, expanded verifier and CPU/GPU differential tests | EAGLE-3, MTP, DSpark and original EAGLE traces with forced `0..K` rejections |
| 3 | `D = 128, P = 32` fused verification kernel (`S = 1`, then legal split modes) | Causal/numerical suites plus Run D vs Run E traces |
| 4 | Fixed `UNIFORM_BATCH` CUDA graphs, mixed batches and engine-owned scratch pool | Graph replay, cancellation and memory-bound stress evidence |
| 5 | `D = 256` Qwen3.8-27B hybrid gate, `G = 6` flattened packing test and TP sweep (`TP=1/2/4/8`) | GDN recurrent-state replay and 64K / 32-concurrency direct + KServe results |
| 6 | Adaptive verification (only if fixed-depth B300 measurements justify it) | Per-workload KServe deployment matrix with stock fallback and raw benchmark records |

**Rollback discipline.** Keep the custom ScaleShift backend opt-in behind a separate KServe `InferenceService` / `ServingRuntime` revision while retaining a warm stock vLLM/SGLang pool. Switching from fused verification (Run E) back to expanded verification (Run D) is safe only when the physical page layout is unchanged; changing page layout or reverting to stock FlashInfer requires draining or recomputing requests from committed tokens on fresh pages. Never transfer live ScaleShift `V^T` pages to a stock worker.
