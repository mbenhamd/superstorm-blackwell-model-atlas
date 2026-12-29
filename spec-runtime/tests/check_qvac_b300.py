#!/usr/bin/env python3
"""Offline arithmetic checks and optional pinned-source CPU reproductions for QVAC on B300.

No GPU, CUDA toolkit, production weights or serving binary is required.
"""

from __future__ import annotations

import argparse
import hashlib
import re
import subprocess
import tempfile
from pathlib import Path

# Pinned file digests from tetherto/qvac commit 4c2e7dc041e9a83523053a25ddb36e3e97149256.
PINNED_SHA256 = {
    "packages/llm-llamacpp/addon/src/model-interface/MultiRequestBatcher.cpp": (
        "bb45846724d96798841d428cd48a42d4daeef6b664db6b3b6a07b5856901cf9a"
    ),
    "packages/llm-llamacpp/addon/src/model-interface/MultiRequestBatcher.hpp": (
        "af4215688d3391f25ff788f1f74fd1d9651170b175dff8bd7bcd05bc65c66985"
    ),
    "packages/llm-llamacpp/addon/src/model-interface/ContinuousBatchScheduler.cpp": (
        "fe60afec185a39024b77fb3e49ffebca4bb41bfad76dde0797883392fc5f83e1"
    ),
    "packages/llm-llamacpp/examples/multiGpuBenchmark.js": (
        "bed8cc3d8b75209a9886bd80d3abbd656e67a3045a2d535f1572569d1fefaf65"
    ),
}


def check(ok: bool, label: str) -> None:
    if not ok:
        raise ValueError(label)


def water_fill(wants: list[int], capacity: int, max_chunk: int) -> list[int]:
    """Mirror MultiRequestBatcher::planChunksForActiveSeqs water-filling."""
    n = len(wants)
    if n == 0 or capacity < n:
        return [0] * n
    grants = [0] * n
    unbudgeted = list(range(n))
    remaining = capacity
    while unbudgeted:
        share = remaining // len(unbudgeted)
        granted_any = False
        i = 0
        while i < len(unbudgeted):
            idx = unbudgeted[i]
            want = min(max_chunk, wants[idx])
            if want > share:
                i += 1
                continue
            grants[idx] = want
            remaining -= want
            unbudgeted[i] = unbudgeted[-1]
            unbudgeted.pop()
            granted_any = True
        if not granted_any:
            for idx in unbudgeted:
                grants[idx] = share
                remaining -= share
            unbudgeted.clear()
    return grants


def check_offline() -> None:
    # 1. Mixed-step water filling: 31 decoding slots (want=1) + 1 arriving 4,096-token prompt.
    expected_rows = [
        (512, 512, 31, 481, 512),
        (512, 128, 31, 128, 159),
        (2048, 512, 31, 512, 543),
    ]
    for cap, ubatch, exp_dec, exp_pre, exp_tot in expected_rows:
        grants = water_fill([1] * 31 + [4096], cap, ubatch)
        dec, pre = sum(grants[:31]), grants[31]
        check(
            (dec, pre, dec + pre) == (exp_dec, exp_pre, exp_tot),
            f"water-fill mismatch for cap={cap}, ubatch={ubatch}",
        )

    # 2. Fixed per-sequence KV ceiling: C_seq = C_total // N_parallel.
    ctx_total = 131_072
    prompt = 6_000
    c8 = ctx_total // 8
    c32 = ctx_total // 32
    check(c8 == 16_384 and prompt <= c8, "8-slot ceiling should accept 6,000 tokens")
    check(c32 == 4_096 and prompt > c32, "32-slot ceiling should reject 6,000 tokens")
    # M-RoPE media check: text positions fit, physical KV cells overflow.
    check(3_000 <= c32 and 3_000 + 1_200 > c32, "media KV cells exceed per-seq cap")

    # 3. Attention FP16 scratch conversion (fattn-common.cuh):
    # 32,768 positions x 8 KV heads x 128 elements x 2 bytes x 2 non-aliased tensors = 128 MiB.
    scratch_k = 32_768 * 8 * 128 * 2
    scratch_kv = 2 * scratch_k
    check(scratch_k == 64 * 1024 * 1024, "K-only FP16 scratch is 64 MiB")
    check(scratch_kv == 128 * 1024 * 1024, "non-aliased K+V FP16 scratch is 128 MiB")

    # 4. Experimental FP8 Flash Attention selector thresholds (fattn-mma-f8.cu).
    fattn_f8_nw = 8
    fattn_f8_bq = 16 * fattn_f8_nw
    fattn_f8_bk = 64
    check(fattn_f8_bq == 128 and fattn_f8_bk == 64, "FP8 FA tile thresholds")

    # 5. Speculative whole-draft budget constraint (SpeculativeRuntime.cpp).
    def spec_max_draft(n_batch: int, n_ubatch: int, n_parallel: int) -> int:
        per_seq = min(n_ubatch, n_batch, n_batch // max(1, n_parallel))
        return per_seq - 1

    check(spec_max_draft(512, 512, 32) == 15, "32 slots at 512 batch allow 15 drafts")
    check(spec_max_draft(512, 512, 256) == 1, "256 slots at 512 batch clamp drafts to 1")
    check(spec_max_draft(2048, 512, 256) == 7, "256 slots at 2048 batch allow 7 drafts")

    # 6. SDK permit head-of-line blocking under A/A/A/A/B with 4 permits and exclusive per-key lock.
    permits = 4
    arrivals = ["A", "A", "A", "A", "B"]
    admitted = arrivals[:permits]
    runnable = set(admitted)
    check(
        len(admitted) == 4 and len(runnable) == 1 and "B" not in admitted,
        "A/A/A/A/B permit head-of-line blocking",
    )

    # 7. Token-prorated mixed-step wall-time attribution (ContinuousBatchScheduler.cpp).
    check(round(100 * 481 / 512, 2) == 93.95, "token-prorated prefill share")

    # 8. Multi-GPU benchmark summary baseline mislabeling when single-GPU mode fails.
    surviving = ["Layer parallelism", "Tensor parallelism (tensor, meta device)"]
    check(surviving[0] != "Single GPU (none)", "missing single-GPU baseline shifts index 0")


def extract_per_seq_ceiling(cbs_text: str) -> str:
    m = re.search(r"unsigned\s+perSeqCeiling\s*\([^)]*\)\s*\{.*?\n\}", cbs_text, flags=re.S)
    check(m is not None, "could not locate perSeqCeiling in ContinuousBatchScheduler.cpp")
    return m.group(0)


def extract_print_summary(js_text: str) -> str:
    m = re.search(r"function\s+printSummary\s*\(", js_text)
    check(m is not None, "could not locate printSummary in multiGpuBenchmark.js")
    start = m.start()
    depth = 0
    end = start
    in_body = False
    for idx in range(start, len(js_text)):
        ch = js_text[idx]
        if ch == "{":
            depth += 1
            in_body = True
        elif ch == "}":
            depth -= 1
            if in_body and depth == 0:
                end = idx + 1
                break
    check(end > start, "could not parse printSummary body")
    return js_text[start:end]


def check_checkout(qvac_root: Path) -> None:
    for rel, expected_sha in PINNED_SHA256.items():
        path = qvac_root / rel
        check(path.is_file(), f"missing file: {path}")
        actual_sha = hashlib.sha256(path.read_bytes()).hexdigest()
        check(actual_sha == expected_sha, f"SHA-256 mismatch for {rel}: {actual_sha}")

    mrb_cpp = qvac_root / "packages/llm-llamacpp/addon/src/model-interface/MultiRequestBatcher.cpp"
    mrb_hpp = qvac_root / "packages/llm-llamacpp/addon/src/model-interface/MultiRequestBatcher.hpp"
    cbs_cpp = qvac_root / "packages/llm-llamacpp/addon/src/model-interface/ContinuousBatchScheduler.cpp"
    bench_js = qvac_root / "packages/llm-llamacpp/examples/multiGpuBenchmark.js"

    per_seq_src = extract_per_seq_ceiling(cbs_cpp.read_text(encoding="utf-8"))
    print_summary_src = extract_print_summary(bench_js.read_text(encoding="utf-8"))

    with tempfile.TemporaryDirectory(prefix="qvac-b300-recheck-") as tmp:
        td = Path(tmp)
        (td / "llama.h").write_text(
            """#pragma once
#include <cstdint>
typedef int32_t llama_token;
typedef int32_t llama_pos;
typedef int32_t llama_seq_id;
static constexpr llama_token LLAMA_TOKEN_NULL = -1;
struct llama_batch {
    int32_t n_tokens = 0;
    llama_token * token = nullptr;
    float * embd = nullptr;
    llama_pos * pos = nullptr;
    int32_t * n_seq_id = nullptr;
    llama_seq_id ** seq_id = nullptr;
    int8_t * logits = nullptr;
};
inline llama_batch llama_batch_init(int32_t n_tokens, int32_t, int32_t n_seq_max) {
    llama_batch b{};
    b.token = new llama_token[n_tokens]{};
    b.pos = new llama_pos[n_tokens]{};
    b.n_seq_id = new int32_t[n_tokens]{};
    b.seq_id = new llama_seq_id*[n_tokens]{};
    for (int32_t i = 0; i < n_tokens; ++i) b.seq_id[i] = new llama_seq_id[n_seq_max]{};
    b.logits = new int8_t[n_tokens]{};
    return b;
}
inline void llama_batch_free(llama_batch & b) {
    delete[] b.token;
    delete[] b.pos;
    delete[] b.n_seq_id;
    delete[] b.seq_id;
    delete[] b.logits;
    b = {};
}
""",
            encoding="utf-8",
        )
        (td / "LlmContext.hpp").write_text(
            """#pragma once
#include <cstdint>
#include <llama.h>
namespace qvac_lib_inference_addon_llama {
class LlamaBatch {
    llama_batch batch_{};
    bool initialized_ = false;
    int32_t capacity_ = 0;
public:
    LlamaBatch() noexcept = default;
    LlamaBatch(int32_t nTokens, int32_t embd, int32_t nSeqMax)
        : batch_(llama_batch_init(nTokens, embd, nSeqMax)), initialized_(true), capacity_(nTokens) {}
    ~LlamaBatch() { if (initialized_) llama_batch_free(batch_); }
    LlamaBatch(const LlamaBatch&) = delete;
    LlamaBatch& operator=(const LlamaBatch&) = delete;
    llama_batch* get() noexcept { return &batch_; }
    const llama_batch* get() const noexcept { return &batch_; }
    llama_batch& operator*() noexcept { return batch_; }
    const llama_batch& operator*() const noexcept { return batch_; }
    llama_batch* operator->() noexcept { return &batch_; }
    const llama_batch* operator->() const noexcept { return &batch_; }
    int32_t capacity() const noexcept { return capacity_; }
};
} // namespace qvac_lib_inference_addon_llama
""",
            encoding="utf-8",
        )
        (td / "SequenceDriver.hpp").write_text(
            """#pragma once
#include <cstddef>
#include <cstdint>
#include <numeric>
#include <optional>
#include <vector>
#include <llama.h>
namespace qvac_lib_inference_addon_llama {
enum class GenerationStopReason : uint8_t {
    None, Eos, Antiprompt, PredictionLimit, SequenceLimit, ContextOverflow
};
struct SequenceStepResult {
    llama_token token = LLAMA_TOKEN_NULL;
    bool finished = false;
    bool contextOverflow = false;
    GenerationStopReason stopReason = GenerationStopReason::None;
};
struct MediaBarrier {
    size_t afterTextTokens = 0;
    size_t mediaIndex = 0;
    llama_pos nPos = 0;
    llama_pos nKvTokens = 0;
};
struct PrefillPlan {
    std::vector<llama_token> tokens;
    std::vector<MediaBarrier> mediaBarriers;
    std::optional<size_t> checkpointAtTextTokens;
    llama_pos totalPositions() const {
        return std::accumulate(mediaBarriers.begin(), mediaBarriers.end(),
            static_cast<llama_pos>(tokens.size()),
            [](llama_pos acc, const MediaBarrier& b) { return acc + b.nPos; });
    }
    llama_pos totalKvTokens() const {
        return std::accumulate(mediaBarriers.begin(), mediaBarriers.end(),
            static_cast<llama_pos>(tokens.size()),
            [](llama_pos acc, const MediaBarrier& b) { return acc + b.nKvTokens; });
    }
};
} // namespace qvac_lib_inference_addon_llama
""",
            encoding="utf-8",
        )
        (td / "MultiRequestBatcher.hpp").write_text(mrb_hpp.read_text(encoding="utf-8"), encoding="utf-8")
        (td / "MultiRequestBatcher.cpp").write_text(mrb_cpp.read_text(encoding="utf-8"), encoding="utf-8")
        (td / "harness.cpp").write_text(
            f"""#include <iostream>
#include <stdexcept>
#include <vector>
#include "MultiRequestBatcher.hpp"

using namespace qvac_lib_inference_addon_llama;
using namespace qvac_lib_inference_addon_llama::batching;

{per_seq_src}

int main() {{
    struct Case {{ int32_t cap; unsigned ubatch; unsigned expDec; unsigned expPre; unsigned expTot; }};
    Case cases[] = {{
        {{512, 512, 31, 481, 512}},
        {{512, 128, 31, 128, 159}},
        {{2048, 512, 31, 512, 543}},
    }};
    for (const auto& c : cases) {{
        MultiRequestBatcher batcher(c.ubatch, 8192, 32);
        LlamaBatch batch(c.cap, 0, 32);
        for (uint32_t s = 0; s < 31; ++s) {{
            uint32_t outId = 0;
            if (batcher.addRequest(std::vector<llama_token>{{1}}, outId) != MultiRequestBatcher::AddStatus::Ok) return 10;
        }}
        (void)batcher.fillBatch(batch);
        batcher.advance();
        batcher.sampleAndAppendIdle([](uint32_t, int) -> llama_token {{ return 42; }});
        uint32_t promptSlot = 0;
        if (batcher.addRequest(std::vector<llama_token>(4096, 7), promptSlot) != MultiRequestBatcher::AddStatus::Ok) return 11;
        auto res = batcher.fillBatch(batch);
        std::cout << "PLAN cap=" << c.cap << " ubatch=" << c.ubatch
                  << " dec=" << res.decodeTokens << " pre=" << res.prefillTokens
                  << " tot=" << res.totalTokens << "\\n";
        if (res.decodeTokens != c.expDec || res.prefillTokens != c.expPre || res.totalTokens != c.expTot) return 12;
    }}

    const unsigned ceil8 = perSeqCeiling(131072, 8);
    const unsigned ceil32 = perSeqCeiling(131072, 32);
    MultiRequestBatcher b8(512, ceil8, 8);
    MultiRequestBatcher b32(512, ceil32, 32);
    uint32_t id8 = 0, id32 = 0;
    auto st8 = b8.addRequest(std::vector<llama_token>(6000, 1), id8);
    auto st32 = b32.addRequest(std::vector<llama_token>(6000, 1), id32);
    std::cout << "CEIL ceil8=" << ceil8 << " ok8=" << (st8 == MultiRequestBatcher::AddStatus::Ok)
              << " ceil32=" << ceil32 << " tooLarge32=" << (st32 == MultiRequestBatcher::AddStatus::ErrTokensTooLarge)
              << "\\n";
    if (ceil8 != 16384 || st8 != MultiRequestBatcher::AddStatus::Ok) return 20;
    if (ceil32 != 4096 || st32 != MultiRequestBatcher::AddStatus::ErrTokensTooLarge) return 21;
    return 0;
}}
""",
            encoding="utf-8",
        )
        exe = td / "harness"
        subprocess.run(
            ["g++", "-std=c++20", "-O2", f"-I{td}", str(td / "MultiRequestBatcher.cpp"), str(td / "harness.cpp"), "-o", str(exe)],
            check=True,
        )
        print(subprocess.check_output([str(exe)], text=True).strip())

        js_harness = td / "check_summary.mjs"
        js_harness.write_text(
            f"""const fmt = (n, d = 1) => Number.isFinite(n) ? n.toFixed(d) : 'N/A'
{print_summary_src}
printSummary([
  {{ label: 'Layer parallelism', loadTime: 1000, runs: 3, ttftMedian: 200, ttftMean: 200, tpsMedian: 40, tpsMean: 40, avgTokens: 128 }},
  {{ label: 'Tensor parallelism (tensor, meta device)', loadTime: 1100, runs: 3, ttftMedian: 150, ttftMean: 150, tpsMedian: 60, tpsMean: 60, avgTokens: 128 }}
])
""",
            encoding="utf-8",
        )
        js_out = subprocess.check_output(["node", str(js_harness)], text=True)
        check("Relative to single GPU:" in js_out, "expected mislabeled baseline header")
        check(
            "Tensor parallelism (tensor, meta device): TTFT -25.0%, TPS +50.0%" in js_out,
            "expected relative delta against layer-parallel entry",
        )
        print("JS_SUMMARY_CHECK  confirmed mislabeled 'Relative to single GPU:' on layer+tensor subset")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--qvac",
        type=Path,
        help="Optional tetherto/qvac checkout pinned to 4c2e7dc041e9a83523053a25ddb36e3e97149256",
    )
    args = parser.parse_args()
    check_offline()
    print("PASS  offline QVAC B300 arithmetic, planner and scratch checks")
    if args.qvac:
        check_checkout(args.qvac)
        print("PASS  pinned C++20 MultiRequestBatcher and Node printSummary reproductions")


if __name__ == "__main__":
    main()
