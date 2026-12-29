[Research priorities](../SOTA.md) · [B300 KV decisions](b300-kv.md) · [Adaptive speculation](verification.md) · [B300 CUDA qualification](../../runtime/providers/cuda/b300.md) · [CPU reference checks](../../tests/check_scaleshift_verify.py)

# ScaleShift NVFP4 KV decode and fused speculative verification on B300

**29 December 2026 · Source-verified Sillage assessment of [ScaleShift](https://arxiv.org/abs/2612.20134v1) (`bosungan/ScaleShift@7bae98d8`) and proposed fused multi-token verification on NVIDIA B300 (`sm_103a`) under mandatory KServe + vLLM (`v0.36.0`). No B300 GPU execution or deployment qualification.**

The full six-phase engineering plan, compatibility matrix and deployment acceptance gates live in `reports/scaleshift-b300-speculative-decoding.md` (with the complete section-by-section paper decomposition of `arXiv:2612.20134v1` in `reports/scaleshift-paper-2612.20134.md`), backed by 52 primary-source entries (`SS29-*`) in `evidence/sources.json` and pinned artifact metadata (`scaleshift_b300_2026_12_29`) in `evidence/upstreams.lock.json`. This note maps ScaleShift's CUDA mechanisms and proposed fused verification path directly onto Sillage's formal contracts (`DEC-01`–`DEC-04`, `POL-01`, `CAP-01`, `RET-*`) and B300 provider obligations.

## 1. What ScaleShift changes and where upstream stops

In [arXiv:2612.20134v1](https://arxiv.org/abs/2612.20134v1) and [bosungan/ScaleShift](https://github.com/bosungan/ScaleShift/tree/7bae98d8a7c114766a1f0fb8e6c2c7aa218e0e3c), the authors diagnose why `trtllm-gen` NVFP4 KV decode on B200 stalls below memory bandwidth: register-mediated K/V dequantization and cross-warp running-maximum softmax reductions. ScaleShift eliminates both by feeding raw E2M1 `K` and transposed `V^T` (stored in 16-token slabs with two consecutive token nibbles packed per byte) directly into Blackwell `tcgen05` mixed-precision MMAs (`kind::f8f6f4` for `QK^T`, `kind::mxf8f6f4.block_scale` for `PV`), post-scaling `QK^T` partials, fixing the softmax maximum once over the sink and recent tiles, and raising a power-of-two probability scale `s_P = 2^r` (`r <= 64`, saturation threshold `log2(E5M2_max) - log2(448/6) ~= 9.585`) only when a tile would overflow E5M2 after folding V scales.

Four upstream boundaries prevent dropping `7bae98d8` directly into a speculative B300 serving stack:

1. **B200-only evidence and zero speculation.** All published numbers (up to `1.50x` kernel decode, `1.23x`/`1.20x` Qwen3-8B 64K/1K decode steps at B=16/32, `1.15x` AIME25 throughput) come from one B200 (`7.67 TB/s`, locked `1,965 MHz`). Upstream `vllm_backend.py` explicitly refuses `speculative_config` and `kv_transfer_config` at initialization and binds to vLLM `0.31.0` (`CUDA 13.0`) by mutating `AttentionBackendEnum._member_map_`.
2. **One block-table row per query.** `csrc/bindings.cpp` treats `query.size(0)` as `batch` and indexes one `block_tables` row and one `seq_lens` entry per query. Unmodified multi-token verification would alias multiple draft positions onto a single page-table row.
3. **Out-of-order tile walk.** `Walk::tile` (`csrc/decode/roles/contracts/walk.cuh`) visits sink tile `0`, then recent tiles descending, then middle tiles. Fusing multiple speculative query positions into one CTA work item without masking `key >= visible_len[row]` **before** `fix_max`, `exp2` and `p_range` votes allows future speculative tokens (or poisoned/stale tail values) to corrupt earlier positions' fixed maxima and probabilities.
4. **Packed `V^T` nibbles, unbudgeted prefill scratch and process-wide SM state.** `kv_writer.cu` packs adjacent token positions `(2m, 2m+1)` into shared bytes in `V^T`, `vllm_backend.py` allocates the FP8 prefill `gather` workspace outside vLLM memory accounting alongside a module-global `_WORKSPACES` dict, `runner.cu` caches a single process-wide `static int s_sms`, and `p_range.cuh` assumes `s_V <= 448 / 6 ~= 74.67` without a runtime check.

## 2. Mapping the fused verifier to Sillage contracts

| Sillage contract | ScaleShift verification obligation | Failure mode if violated |
| --- | --- | --- |
| `DEC-01` / `DEC-02` ([correction](../../specifications/correction.md)) | Keep draft sampling, rejection sampling, correction and bonus tokens authoritative in vLLM; target ScaleShift owns causal attention logits only. | Mixing relaxed or altered sampler logic hides numerical divergence from target verification. |
| `DEC-03` ([adaptive speculation](../../specifications/adaptive-speculation.md)) | Gate any Phase 6 adaptive verification width strictly on `F_{t-1}` committed history; keep `K = 0` selectable when acceptance collapses or concurrency saturates. | Conditioning depth on current sampled tokens biases output distributions (`107/150` pairs in [check_speculation_policy.py](../../tests/check_speculation_policy.py)). |
| `DEC-04` ([adaptive speculation](../../specifications/adaptive-speculation.md)) | Expand or pack per-request ragged `(q_b, prefix_b, visible_{b,j})` from live GPU `query_start_loc` / `seq_lens`; advance computed KV by `q - rejected` per row independently. | Batch-max advancement corrupts shorter-draft rows; stale rejected keys leak into the next correction step. |
| `CAP-01` / `RET-*` ([capacity](../../specifications/capacity.md), [retirement](../../specifications/retirement.md)) | Account for verification metadata, expanded block tables, FP8 prefill `gather` workspace, Q/O packing buffers and split-KV workspace in per-rank HBM admission; isolate scratch by stream/graph slot and delay reuse on cancellation until last reader retirement. | Silent OOM spikes on mixed prefill+verify steps or cross-stream scratch corruption under CUDA graph replay. |
| `POL-01` ([adaptive speculation](../../specifications/adaptive-speculation.md)) & [serving-under-load](serving-under-load/README.md) | Score complete-step throughput over discrete measured graph/tile buckets (`UNIFORM_BATCH`, `S * items <= min(SMs, 256)`) and report client inter-chunk pauses alongside engine token timestamps. | Higher mean token rate masks `> 19 ms` client burst pauses when a single verification cycle exceeds the HBM read floor. |

## 3. Arithmetic bounds and two-pass checks on Qwen3.8-27B

On `Qwen/Qwen3.8-27B` (`16` full-attention layers, `Hkv = 4`, `Hq = 24`, `G = 6`, `D = 256`; the other `48` GDN layers stay on native linear-attention kernels), each NVFP4 token costs `16 * 4 * 2 * 256 * (9 / 16) = 18,432` bytes (`18 KiB`). At `B = 32` and `65,536` cached tokens, one full logical KV scan across the 16 full layers is exactly **36 GiB** (`38.65 GB`):

- **Expanded reference (`q = 8`, `K = 7` DSpark):** `8` scans = **288 GiB** (`38.65 ms` floor at B300's `8 TB/s` reference bandwidth).
- **Whole-position 16-row packing (`C = floor(16/6) = 2`):** `4` scans when page-aligned = **144 GiB** (`-50.0%`, `19.33 ms` floor); `5` scans across a 32-token page crossing (`180 GiB`, `24.16 ms` floor).
- **Flattened 16-row packing (`u = j * 6 + h`, `48 / 16 = 3`):** `3` scans when page-aligned = **108 GiB** (`-62.5%`, `14.50 ms` floor); `4` scans across a page crossing (`144 GiB`, `19.33 ms` floor).

**Key B300 planning implication.** Even with `-62.5%` flattened logical KV reduction, the raw KV bandwidth floor of a single verification cycle (`14.50 ms` page-aligned, `19.33 ms` on the `21.875%` of steps crossing a 32-token page) leaves almost no budget for 48 GDN layers, 27B weights, drafting or KServe overhead if the `< 19 ms` p95 ITL objective is enforced as a client-visible inter-chunk gap at `TP = 1`. Measure `TP = 1` vs `TP = 2` / `TP = 4` (where `G = 6` is preserved: `12/2`, `6/1`) and `TP = 8` (where KV-head replication shifts local geometry to `Hq = 3, Hkv = 1, G = 3`, raising whole-position packing from `C = 2` to `C = 5`).

**Pass-2 model-compatibility catches to carry into trials:**
- `RedHatAI/Qwen3.8-27B-speculator.dspark` (`a6d39edc`) uses `5` `sliding_attention` layers (`sliding_window = 2048`) and shows a card-vs-config width mismatch (`7` in card CLI vs `8` in `config.json` / MRCR eval), confirming that ScaleShift must stay strictly target-only with an independent native draft backend.
- `vllm/EAGLE-LLaMA3-Instruct-8B` (`631ff903`) declares `max_position_embeddings: 2048`, so `4K + 512` trials require confirming target-context override before attributing any failure to ScaleShift.
- `XiaomiMiMo/MiMo-7B-RL` (`732bc55e`) sets `sliding_window: 32768` alongside `use_sliding_window: false`; verify `window_left == -1` in the resolved backend spec.

## 4. Reproducible offline CPU checks

Run from the atlas root with Python 3 standard library only:

```sh
python3 -B spec-runtime/tests/check_scaleshift_verify.py
python3 -B spec-runtime/tests/check_scaleshift_verify.py --example --prefix 30 --draft 3 --page 32 --group 4
python3 -B spec-runtime/tests/check_scaleshift_verify.py --example --prefix 65536 --draft 7 --page 32 --group 6
```

The checker in [check_scaleshift_verify.py](../../tests/check_scaleshift_verify.py) executes all six deterministic verification tests (ragged expansion/padding, exact head/tile coverage, `Walk::geom`/`Walk::tile` page geometry and `+1` page-crossing upper bounds, causal attention with poisoned future values under fixed-max + `s_P = 2^r` range raising, partial rejection over shared packed `V^T` nibbles, and tile-count / NVFP4 traffic / TP-geometry / invalid-input checks) plus optional `--scaleshift <pinned-7bae98d-tree>` SHA-256 verification. It certifies indexing and scalar arithmetic only; CUDA execution, `Q16H256` 484-column TMEM pressure, B300 `MUFU.EX2` tuning and KServe serving remain open hardware qualifications.
