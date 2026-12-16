[Engine review](../SOTA.md) · [Deep research audit](../frontier/deep-research-2026.md) · [Formal checkers](../../runtime/engineering/cpp/formal-checkers.md) · [Verification policy](../../tools/verify/README.md)

# CI pipelines, agentic rules and safeguards in vLLM and SGLang

**Primary-source audit · 16 December 2026.** Direct inspection of `main` on [`vllm-project/vllm`](https://github.com/vllm-project/vllm) and [`sgl-project/sglang`](https://github.com/sgl-project/sglang) alongside automated Deep Research synthesis (`06-vllm-sglang-ci-agentic-rules`). Every file path, pre-commit hook and skill name below was checked directly against the live GitHub trees.

## 1. CI topology and hardware-matrix gating

| Dimension | vLLM (`vllm-project/vllm`) | SGLang (`sgl-project/sglang`) | Sillage (`spec-runtime`) |
| --- | --- | --- | --- |
| Primary orchestration | Hybrid GitHub Actions (lint, pre-commit, `/ci` commands, `mergify.yml`) + Buildkite (`.buildkite/` dynamic pipelines via `.pipeline_gen_v2` / `ci_config*.yaml`) | Pure GitHub Actions (138 workflows) + self-hosted GPU runners gated by `.github/CI_PERMISSIONS.json` & `.github/audit_permission.py` | GitHub Actions (`verify.yml`) running offline deterministic Lean 4.24.0 replay, C++23 sanitizers and base-branch independent review |
| Selective / sharded execution | Diff-aware dynamic Buildkite YAML upload skipping unaffected GPU suites; conversational `/ci`, `/amd-ci`, `/intel-ci` triggers (`run-ci-command.yml`) | Longest-Processing-Time (LPT) auto-partitioning (`sglang-ci-stats` duration model), `dorny/paths-filter`, 4-layer fail-fast (method → file → job → stage) | Fast single-stage gate (`< 20 min` CPU); needs diff-aware dispatch + LPT sharding once real GPU/kernel suites land |
| AMD ROCm & multi-vendor CI | `.buildkite/ci_config_rocm.yaml`, `test-amd.yaml`, `amd-disagg/`, `rocm-image-cache.yml`, `ci_config_intel.yaml`, `hardware_tests/` | `amd-aiter-scout.yml`, `amd-ci-job-monitor.yml`, `_npu-pr-test-stage.yml`, `_diffusion-pr-test-stage.yml` | Dual-vendor correctness required by contract (`bench/QUALIFICATION.md`), no live GPU runner attached yet |
| Regression & ABI guards | `.buildkite/check-torch-abi.py`, `check-wheel-size.py`, `pip-compile-drift.yml`, `VLLM_BATCH_INVARIANT=1` determinism suite, `lm-eval-harness/`, `performance-benchmarks/` | `ci-auto-bisect.yml`, `ci-failure-monitor.yml`, `ci-coverage-overview.yml`, `_pr-test-rust-ext-build.yml`, `_pr-test-sgl-router-build.yml`, `NON_RETRIABLE_PATTERNS` blocking retry on OOM/segfault/syntax | `evidence/baseline.json` SHA-256 lock, `tools/verify/mutations.py` (27 Lean mutations), 10 decision-drift controls, C11/C++23 ABI probes |

## 2. Agentic coding rules, skills and anti-slop safeguards

Both engines converged on **canonical `.agents/skills/`** (symlinked or imported from `.claude/`) plus **machine-checked pre-commit gates** rather than relying on prose alone:

- **vLLM (`AGENTS.md`, `CLAUDE.md` → `@AGENTS.md`, 12 skills under `.agents/skills/`):**
  - Explicitly designates protected **Core Files** (`vllm/v1/engine/core.py`, `v1/core/sched/scheduler.py`, `async_scheduler.py`, `v1/worker/gpu/model_runner.py`, `input_batch.py`, `async_utils.py`, `block_table.py`, `buffer_utils.py`, `sample/`) where uncommon features may not be "bolted on".
  - Twelve scoped skills: `pr-checklist`, `review-vllm-security`, `check-api-compat` (explicitly forbidding guessing API semantics from vLLM's own code instead of upstream OpenAI/Anthropic specs), `add-cli-arg`, `add-config-field`, `ci-fails-buildkite`, `debug-ima`, `kernel-microbenchmark`, `model-microbenchmark`, `model-recipes`, `transformers-upgrade`, `triton-kernel-writing`.
  - Enforces zero CPU-GPU sync on steady-state inference (`VLLM_GPU_SYNC_CHECK=error`) and requires AI-assisted PRs to keep humans in the loop with reproducible test commands.
- **SGLang (`.claude/rules/` with path-scoped YAML frontmatter + 32 skills under `.agents/skills/` symlinked to `.claude/skills`):**
  - Eleven targeted **path-scoped `.claude/rules/*.md`** files loaded automatically only when editing matching paths, directly attacking recurring AI-agent failure modes:
    - `no-getattr-defensive.md`: bans defensive `getattr(obj, "field", default)` / `hasattr` masking renamed or missing attributes.
    - `schedule-batch-out-of-place-mutation.md`: bans in-place mutation (`.extend()`, `+=`, `.add_()`) of `ScheduleBatch` fields because overlap snapshots rely on frozen prior objects.
    - `forward-batch-init-new-purity.md` and `no-dataclasses.md`: protect hot-path purity and allocation overhead.
    - `modify-component-must-read.md`: requires reading component owner docs before editing.
    - `unit-test-admission.md`: *"Every test case must have a concrete answer to: 'what future diff would turn this case red?' If the only answer is 'editing the test itself', delete it."* Requires deterministic concurrency interleavings instead of probabilistic stress loops.
  - Thirty-two operational skills covering `ci-test-audit`, `sglang-bisect-ci-regression`, `hybrid-cache-checkpoints`, `compute-mamba-ratio`, `kl-consistency-test`, `mechanical-refactor-verify`, `debug-cuda-crash`, `debug-distributed-hang`, `sglang-multi-graph-check`, and `write-sglang-test`.

## 3. High-signal custom pre-commit & security safeguards verified in source

| Engine | Custom pre-commit / repo safeguard | Failure mode it prevents |
| --- | --- | --- |
| **vLLM** | `check-github-actions-pins` | Unpinned mutable GitHub Action tags (supply-chain hijack) |
| **vLLM** | `check-agent-files` | Drift between `AGENTS.md`, `.agents/` and `.claude/` instructions |
| **vLLM** | `check-kv-connector-lock` | Unreviewed breaking drift on KV connector interfaces |
| **vLLM** | `check-test-tethering` & `check-buildkite-step-keys` | Orphaned or silently unexecuted tests |
| **vLLM** | `check-trust-remote-code` & `test-nonroot-entrypoint` | Unsafe remote code execution and root container regressions |
| **vLLM** | `ty`, `ruff`, `clang-format`, `actionlint`, `shellcheck`, `check-dead-code`, `rust-cargo-fmt` | Type drift, workflow bugs, dead code, Rust workspace drift |
| **SGLang** | `check-test-constructor-bypass` | AI-written tests bypassing real constructors with hollow mocks |
| **SGLang** | `check-registered-tests` & `check-no-bare-pytest-main` | Tests that exist on disk but never run in CI |
| **SGLang** | `check-indirect-imports` & `check-srt-utils-imports` | Architectural import-layering leaks |
| **SGLang** | `sort-ci-permissions` + `.github/CI_PERMISSIONS.json` + `audit_permission.py` | Unauthorized self-hosted GPU runner triggers |
| **SGLang** | `clippy-rust-workspace`, `rustfmt-sgl-router`, `lychee` | Rust data-plane safety regressions and broken links |

**Security lesson — intra-cluster deserialization epidemic (2025–2026).** Both vLLM (`CVE-2024-9053`, `CVE-2025-32444`, `CVE-2026-115912`) and SGLang (`CVE-2026-3059`, `CVE-2026-3060`, `CVE-2026-15976`, `CVE-2026-5760`) suffered critical RCE vulnerabilities from `pickle`/`cloudpickle` deserialization over intra-cluster ZeroMQ/SHM transports and model templates. Sillage's design — C++23 with zero Python `pickle` on worker transports, fixed-width binary framing (`runtime/lib/transport/queues.md`) and explicit salt preservation across continuations (`CVE-2026-105752`, [repair.md](../../runtime/lib/state/repair.md)) — eliminates that entire vulnerability class by construction, provided every IPC/ABI parser enforces bounds checks and fuzz testing.

## 4. What Sillage should adopt vs where Sillage already leads

- **Adopt from vLLM & SGLang:**
  1. **Path-scoped `.claude/rules/` / `.agents/` invariants** (e.g., banning silent defensive defaults, enforcing out-of-place snapshot immutability, requiring every unit test to name the exact diff that turns it red, and forbidding constructor-bypass mocks).
  2. **Pre-commit structural hooks** mirroring vLLM's `check-github-actions-pins`, `check-agent-files`, `check-kv-connector-lock`, `actionlint` and SGLang's `check-test-constructor-bypass`, `check-registered-tests`, and `check-indirect-imports` (see our host implementation in [check_code_safeguards.py](../../tests/check_code_safeguards.py)).
  3. **Diff-aware GPU CI + LPT sharding + automated bisect** (`ci-auto-bisect.yml`, `NON_RETRIABLE_PATTERNS`) once real B300 and MI355X runners are attached.
- **Where `spec-runtime` already leads (preserve and extend):**
  1. **Base-branch-pinned independent review** (`.github/workflows/verify.yml` loads `tools/verify/review.py` from `$BASE`, defeating self-modification of acceptance criteria).
  2. **Kernel-replayed Lean 4.24.0 proofs + 27 mutation probes + SHA-256 lock** (`evidence/baseline.json`) catching subtly weakened definitions that pass ordinary unit tests.
  3. **Zero-pickle C++23 transport + hermetic C ABI (`sr_abi`)** avoiding the entire Python deserialization CVE surface.
