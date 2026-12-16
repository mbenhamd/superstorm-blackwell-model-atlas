[Evidence](../README.md) · [Decision](../../adr/0001-formal-evidence.md) · [Replay implementation](../../tools/verify/Replay.lean)

# Lean trust boundary and source record

**SRC-01 · SOURCED.** The [Lean 4.24.0 release](https://github.com/leanprover/lean4/releases/tag/v4.24.0) is pinned at `797c613eb9b6d4ec95db23e3e00af9ac6657f24b`. The distribution used for this review reports that hash with `lean --githash`. Source locators below are pinned to this revision. The SHA-256 values are for the source files inspected in the Linux distribution.

| Source inspected | Relevant behavior | SHA-256 |
| --- | --- | --- |
| [Lean/Replay.lean, lines 160–175](https://github.com/leanprover/lean4/blob/797c613eb9b6d4ec95db23e3e00af9ac6657f24b/src/Lean/Replay.lean#L160-L175) | The replay work set skips unsafe and partial constants. The project driver must account for exclusions explicitly. | `4ea0dbe6884cd61e84635e260d04247d01dbe002094868a13e9ffbeb865e1987` |
| [Lean/Util/CollectAxioms.lean, lines 20–54](https://github.com/leanprover/lean4/blob/797c613eb9b6d4ec95db23e3e00af9ac6657f24b/src/Lean/Util/CollectAxioms.lean#L20-L54) | Traversal uses checked constants and follows types, definitions and proof values. The driver applies this to each replayed declaration. | `0e436a0383804a70af43b131c3aa9034a8f3a6ff595fbd276c41abaac70a85b3` |

The [Linux x86-64 archive](https://github.com/leanprover/lean4/releases/download/v4.24.0/lean-4.24.0-linux.tar.zst) has SHA-256 `b14f5e5159219dd1a1956c3b806813319f5e94ccd5bdfd56f54520609a5bb5ec`, checked against the [release metadata](https://api.github.com/repos/leanprover/lean4/releases/tags/v4.24.0). Use the same hash before extraction. No binaries ship with this repository. A checksum against a release record establishes file identity within that trust relationship. It does not independently establish a correct compiler.

The [validation guide](https://lean-lang.org/doc/reference/latest/ValidatingProofs/) motivates separate review of elaborated statements and dependency closure. Use the [versioned reference](https://lean-lang.org/doc/reference/4.24.0/) for the chosen toolchain. The moving guide is context only. For each upgrade compare the actual source, repeat the negative fixtures, inspect every execution-only exclusion and issue a new reviewed lock.
