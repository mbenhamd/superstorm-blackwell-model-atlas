# spec-runtime

Read [the design overview](README.md), [contribution rules](CONTRIBUTING.md) and the affected chapter in [the index](INDEX.md). Keep contract changes beside their owners. Component documentation lives under [runtime](runtime/README.md). Paths in the proposed source module manifest remain relative to the future implementation root. Use the module manifest for the active version when adding imports. Preserve the checkpoint and device records unless new qualification evidence justifies a change.

## Formal evidence is mandatory for material claims

For any SPEC, RFC or ADR change, read the [decision](adr/0001-formal-evidence.md), [workflow](rfc/0001-verification.md) and [claim policy](evidence/README.md). Locate the contract in the [scope map](specifications/README.md). Record the ID, status, assumptions, counterexample, gap and reversal condition. Never infer a stronger status from the author's intent, previous prose or a passing build.

Use the [Lean author guide](.agents/skills/sr-lean-spec/SKILL.md) when formalizing claims. Assign [independent statement review](.agents/skills/sr-lean-review/SKILL.md) to a different reviewer. State the expected property before reading the proof. Require a nontrivial reachable example and a failing alternative. Check definitions and imported contracts even when the theorem name is unchanged.

Run `python3 tools/verify/check.py` from the repository root. The [offline runner](tools/check.py) also checks documentation, metadata, bindings and ABI fixtures. Follow the [change procedure](tools/verify/README.md) if the reviewed baseline changes. Do not approve your own promotion, silently regenerate the lock, introduce axioms, weaken statements, erase a counterexample or convert a hypothesis into an observation. Record blockers and unresolved hardware or implementation assumptions explicitly. Keep Lean outside production targets. Preserve correctness on both vendors and separate performance qualification.

## Working alongside other contributors

Check the current branch, working tree and staged diff before editing. Preserve parallel edits. Isolate overlapping changes in a separate branch or worktree. Stage only the intended paths. Respect the existing design tags. Keep host experiments under tests and out of the proposed production dependency graph.

## C++ memory and lifetime rules

Apply these instructions to C++ design, implementation and review. For every resource, be able to answer **who owns it, who may still use it, and what permits its next use**.

## Start with the local contract

Read the affected component, its callers, the nearest build and test configuration, and any narrower instructions. Preserve the target's language mode, public ABI, error policy and allocator conventions. Use C++23 for new host examples. Verify device dialects separately. In a design-only tree, supply an example, counterexample and expected state transitions. Label proposed behavior and measured results separately.

Use these project skills directly or open their instructions by path. Prefer the `sr-` names when a personal skill covers the same topic.

| Change | Skill | Evidence to return |
| --- | --- | --- |
| New owner, API handle, deleter, arena or move operation | [`$sr-cpp-resource-ownership`](.agents/skills/sr-cpp-resource-ownership/SKILL.md) | Acquisition, transfer and release on each exit |
| Reference, view, iterator, capture or slice | [`$sr-cpp-borrowed-views`](.agents/skills/sr-cpp-borrowed-views/SKILL.md) | Backing storage, first invalidator and last use |
| Pool, asynchronous queue, cache page, DMA or device event | [`$sr-cpp-async-retirement`](.agents/skills/sr-cpp-async-retirement/SKILL.md) | Earliest safe reuse and an event order that challenges it |
| Memory regression, hardening or performance claim | [`$sr-cpp-memory-checks`](.agents/skills/sr-cpp-memory-checks/SKILL.md) | Reproducible checks and coverage limits |

## Choose the owner first

1. Prefer values, standard containers and the Rule of Zero. Initialize before reading. Represent an absent value explicitly when zero is meaningful.
2. Use a reference for a required borrow and a pointer for an optional borrow. Express exclusive transfer by value with a move-only owner. Use a matching deleter for a foreign pointer and a value wrapper for a scalar handle. Keep the provider and release context alive through cleanup.
3. Introduce shared ownership only for independent last owners. Define the finalizer context, break cycles and synchronize mutable state separately. A shared pointer to a vector does not stabilize its elements.
4. Guard each acquisition immediately. Declare dependencies before their dependents. Specify rollback on partial construction, early return and exception. Keep destructors nonthrowing. Provide explicit close or commit when failure matters. Keep exceptions and C++ library types inside the C++ side of a C ABI.
5. For owning scalars, transfer the obligation and empty the source. Define or delete move assignment for a live destination. Check the actual right at consumption. A moved-from `std::expected` may still report success.

## Make borrows local

- For each view, trace every return, callback, suspension and queue boundary. A synchronous borrow must remain valid through its last read. A deferred command should own the payload or retain stable storage with checked offsets. Build its view at the destination. Avoid storing a pointer into a movable object's own inline buffer.
- Validate units and conversions before pointer arithmetic. For unsigned slices check `offset <= size && count <= size - offset`. Use the live size. Check shape products, alignment, permitted overlap and zero extents before constructing typed mappings. Keep input rejection effective in optimized builds.
- Size arenas by concurrent lifetime. Track upstream allocations and nested containers. Destroy dependents before resetting storage. Keep recovery possible when the budget is exhausted.

## Separate cancellation from reuse

For deferred work, install a stable owner before submission can escape. On a proven local refusal, unwind locally. After remote preparation, resolve provisional claims. If submission may have occurred, retain the charge until final use is proved or recovery isolates the old work.

For each physical range, close permission for future conflicting access. Prove completion or ordering before the next conflicting access for every relevant host reader, copy, kernel, peer, cache hold and replay binding. Accept each receipt once for its matching issue, generation and consumer. A timeout, stale-message filter or completed result alone cannot authorize recycling. Keep publication and retirement decisions separate.

Consult the [host profile](runtime/engineering/cpp/production-profile.md), [borrow rules](runtime/engineering/cpp/borrow-rules.md), [leases](runtime/lib/state/lease.md), [last-use proof](runtime/lib/state/last-use.md) and [restart trace](tests/conformance/cancel-restart.md). Keep the design's single decision owner and explicit per-consumer leases intact unless the task changes that contract.

## Follow the active task boundary

Use the [current module manifest](architecture/modules.csv) and [task contract](runtime/lib/schema/task-contracts.md). Trace the [parent ledger](runtime/lib/flow/parent.md) separately from each rank's last-use evidence. Check the [task-specific lifetime cases](tests/conformance/memory.md) whenever the change queues media, scores, transcript revisions, OCR results or speculative tokens. Keep task interpretation out of the scheduler.

## Verify the change

Run `python3 tests/check_memory.py` from the root for affected lifetime changes. Add `--sanitizers` for the instrumented build. The [test guide](tests/conformance/memory.md) describes required tools, evidence limits and failure cases. Read the [worked examples](runtime/engineering/cpp/memory-management.md) for the reasoning.

- Start with a minimal regression. Select relevant cases from partial acquisition, repeated move, source destruction, relocation, oversized slice, exhausted arena, paused consumer, duplicate receipt and stale generation. Verify ordinary success too.
- Use the existing focused target. Exercise optimized behavior with checks that survive `NDEBUG`. Run ASan and selected UBSan checks where supported. Use a separate TSan build for host concurrency. Distinguish tool startup failures from test outcomes. Run native backend checks for device claims.
- For optimization, compare equivalent inputs and builds. Report allocation count, peak live bytes and the relevant latency or throughput metric. Preserve a correct fallback. Keep unsupported C++26 features optional.
- Finish with the changed invariant, the shortest failing sequence or control, commands actually run, observed results and untested paths. For review findings, give the precise location, impact and smallest corrective change.
