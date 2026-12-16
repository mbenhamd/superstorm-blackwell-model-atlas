[Design decision](../adr/0001-formal-evidence.md) · [Model scope](../specifications/README.md) · [Verification guide](../tools/verify/README.md) · [Primary sources](../evidence/sources/lean.md)

# Rebuild the Lean project

Use Lean 4.24.0 and its bundled Lake. The [version pin](lean-toolchain), [build definition](lakefile.toml) and [empty dependency manifest](lake-manifest.json) fix the starting environment. The project imports the shipped standard library. No extra mathematical library is required. The [generated build tree](.gitignore) is disposable.

From the repository root, with the pinned binaries on PATH, run the full check first. It also needs Python 3.10+ and a C++23 compiler compatible with the GCC 14 host fixtures.

```sh
python3 tools/verify/check.py
```

For interactive statement inspection, run the following separately from the repository root.

```sh
cd formal
lake build
lake env lean -DwarningAsError=true --stdin <<'END'
import SpecRuntime
#check SpecRuntime.Memory.retirement_safe
#check SpecRuntime.Lifecycle.refund_safe
#print axioms SpecRuntime.Lifecycle.refund_safe
#check SpecRuntime.Speculation.exactDistribution
END
```

## What the library imports

The [aggregate module](SpecRuntime.lean) imports each file explicitly. [Memory](SpecRuntime/Memory/Retirement.lean), [scheduler](SpecRuntime/Scheduler/Capacity.lean), [issue](SpecRuntime/Distributed/Issue.lean), [KV](SpecRuntime/KVCache/Prefix.lean), [sampling](SpecRuntime/Speculation/Correction.lean), [quantization](SpecRuntime/Numerics/Quantization.lean), [MoE routing](SpecRuntime/Numerics/MoeRouting.lean) and [greedy CTC](SpecRuntime/Numerics/CtcFold.lean) have no project dependencies. [Adaptive speculation](SpecRuntime/Speculation/Adaptive.lean) imports [sampling](SpecRuntime/Speculation/Correction.lean). [Release](SpecRuntime/Lifecycle/Release.lean) imports the first three to examine their common boundary, and [Joint release](SpecRuntime/Lifecycle/JointRelease.lean) extends it to a closed multi-range, multi-rank owner-bound transition system. See [Numerics notes](SpecRuntime/Numerics/README.md) for hardware and numerical work that remains outside Lean.

Every theorem concerns Lean values and the specified transitions or experiment. The [review](../reviews/formal-statements.md) checks statement intent separately. The [replay driver](../tools/verify/Replay.lean) runs in another Lean process and checks logical declarations against the pinned standard environment using the same Lean kernel. It is not a second implementation of that kernel.

Keep the production dependency direction unchanged. No runtime target imports Lean, reads the evidence register or waits for proof checks while serving.

## Candidate qualification model

[Qualification/Screen.lean](SpecRuntime/Qualification/Screen.lean) is an additional arithmetic model over supplied observations. The [statement review](../reviews/serving-screen.md) gives its scope. The decision hypothesis remains separate from the existing registered proofs. The Lake package version identifies the original formal project. The design proposal version appears in the [root overview](../README.md).

## KV-03 and the offered withdrawal menu

[Retention.lean](SpecRuntime/KVCache/Retention.lean) imports the existing prefix definitions. It leaves the original eligibility and byte partition theorems unchanged. Inspect the [statement and controls](../specifications/retention.md) and [independent review](../reviews/retention.md). The [bounded driver](../tests/conformance/changes/retention/README.md) runs the executable definitions against a separate C++23 implementation and a direct mask calculation.
