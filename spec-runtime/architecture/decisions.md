[Home](../README.md) · [Requirements](requirements.md) · [Review record](../tests/conformance/failures.md)

# Architecture decisions and reversal criteria

[ADR 0005](../adr/0005-local-retention.md) proposes testing complete withdrawals in one replica. The [comparison of alternatives](../research/frontier/premix.md) and the [benchmark design](../bench/restore-study.md) separate local loss from tier and routing effects.

These are proposed defaults for design review. The binding requirements are the four P0 outcomes and dual-device correctness. A replacement component has to earn its ongoing maintenance cost.

## D1 · How much of the engine to own

Retain serving, experiment and deployment infrastructure. Own the semantics of state, admission, scheduling and issue in the design. Compare real alternatives at each boundary before building a whole new worker.

| Alternative | Best test | What would favor it |
| --- | --- | --- |
| Tune the fleet | Independently tune vLLM and SGLang under equal time, hardware and quality constraints. | The residual opportunity is below the success margin, or gains come from existing flags and routing. |
| Scheduler or backend extension | Reproduce the proposed selection rule with the incumbent's actual retention and allocation authority. Swap one backend independently. | A supported extension gets the gains while preserving retirement, failure and onboarding behavior. |
| Native worker | Compare an identical arrival stream, kernels and numerical mode while changing only ownership of resource accounting and launch order. | An existing boundary prevents a necessary state or lifetime guarantee, and the controlled experiment attributes a material gain to crossing that boundary. |

Document exactly which hook cannot express which invariant. An unavailable hook in a single release is weak evidence for maintaining an entire runtime. See the [competing experiments](../research/SOTA.md).

## D2 · One writer, process-isolated ranks

A coordinator serializes decision transitions for one replica. Rank processes own device resources. This limits mutable aliases and makes a poisoned group replaceable. It adds IPC, rank skew and an extra failure boundary. Use one issue slot as control. Measure an in-process build, reserved envelopes and two genuinely independent slots using [equal CPU budgets](../bench/process-topology.md). Reverse the process split if its exposed cost erases the gain and the alternative demonstrates equivalent fault containment.

## D3 · Compile semantic regions and bind step data

Preserve operation semantics in a typed model specification. Specialize layouts, communication cuts and scratch outside the token loop. Dynamic work binds validated records. Reject a universal device tensor with arbitrary method calls per op. It obscures aliases and transfer costs. Also reject a model-specific scheduler branch as the normal extension mechanism. Reopen the plan granularity when measured shape misses or compile and warmup costs exceed the time saved.

## D4 · Shared correctness, distinct lowerings

Adopt the [C++23 host profile](../runtime/engineering/cpp/toolchain.md) with a C-compatible independent-provider boundary. CUDA and HIP retain their own dialects and tuned dependencies. Start with a qualified eager implementation for every shared operation. A vendor-only accelerator path can sit above that baseline if its fallback and numerics are explicit. Reconsider the host dialect if the approved image cannot satisfy the required probes. Keep all ownership and ordering guarantees under any substitute.

## D5 · Earn each optimization separately

Start with contiguous replay, one issue, explicit ownership, robust fixed collective choices and measured library kernels. Test branch retention before gap repair, eager before graph capture, fixed before adaptive exchange, intrinsics before assembly. These are control conditions. They do not sequence or demote the four outcomes. [Parallel work packages](../ROADMAP.md) exercise all four from the first evidence cycle.
