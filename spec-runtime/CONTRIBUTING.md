[Home](README.md) · [Design index](INDEX.md) · [Resolved findings](tests/conformance/failures.md)

# Working on the design

Every new specification, RFC or ADR must follow the [claim policy](evidence/README.md) and [independent review procedure](rfc/0001-verification.md). Classify revised guarantees in older notes at the time of change. Run the [verification gate](tools/verify/README.md) before proposing acceptance. Keep approval and authorship separate.

Keep the source of truth beside the component it constrains. Link to it from the index. Update the previous design decision when an experiment changes the recommendation. A review snapshot records what a critic saw at that point. Keep the resolution and remaining validation obligation separate.

When proposing a new import, edit the [target table](architecture/modules.csv), check the [affected closures](architecture/skeleton.md) and name the public header that crosses the boundary. For a new operation include a negative example like the [GLM group crossing](runtime/lib/schema/regions.md). For new measurements preserve the [architecture controls](bench/architecture-duel.md).

A new task proposal must show an existing executor control, one source-to-output trace, the first invalid input, the largest admitted shape, revision or terminal behavior, a failure after issue and a [dual-device qualification profile](bench/tasks.md). Distinguish model, task, transform and backend changes using the [author contract](runtime/lib/schema/task-contracts.md).

## A change proposal should answer six questions

1. **User outcome.** Which P0 improves, under which workload, and which other outcome could get worse?
2. **Control.** Which pinned implementation, configuration and source path already solve part of the problem? What is the lowest-cost competing change?
3. **Contract.** Which record owns the new field? What are its units, validity, bounds, version, numerical meaning and last consumer? Does a legal fallback exist?
4. **Failure.** What happens on cancellation, stale input, partial submission, out-of-memory, missing progress or restart? Supply a minimal counterexample and expected ledger.
5. **Evidence.** Specify the reference, two-device cases, performance denominator, independent repetitions, counterfactual and result that would reverse the decision.
6. **Maintenance.** Identify the owner, dependencies, invalidation triggers and path to remove or disable the optimization.

## Reproduce an observation before changing a decision

Run `python3 tools/check.py quick` for the Python-only controls and `python3 tools/check.py` for the complete offline gate. For a service change, update the [wire contract](runtime/adapters/http/task-api.md), [task mapping](runtime/adapters/http/profiles.csv) and [negative cases](tests/check_serving.py) together. The [benchmark RFC](rfc/0002-benchmark-admission.md) describes the optional pinned integration test. A new endpoint cannot promote a model profile.

## Split work so criticism is useful

| Author's area | Independent challenge | Deliverable |
| --- | --- | --- |
| Model, state or policy | Systems critic traces all aliases and tries an impossible admission. Research reviewer checks the comparator and workload. | State example, versioned transition, adversarial test and measured cost hypothesis |
| Host or ABI | C++ reviewer checks language rules, actual libraries, linkage, ownership and unwind. | Object lifetime and synchronization proof, refusal and release behavior |
| CUDA, HIP or collective | Device reviewer checks target, instruction eligibility, traffic, numerical mode and exposed rank cost. | Capability predicate, reference, fallback and native measurement plan |
| Platform or measurement | Independent operator checks actual service versions, dimensions, failure denominator and rollback. | Acceptance trace, reproducible configuration, known unknowns and release impact |

Use distinct contributors for new design and independent fact-checking where available. Label a self-review as such. A source audit should name the exact release, commit, file, symbol, branch and counterexample. A vendor speedup must retain the hardware, workload, denominator, control and test boundary.

## Changing C++ memory behavior

Follow the [root instructions](AGENTS.md) and the project skills linked there. Run [the host fixture](tests/conformance/memory.md) and report which paths and devices still need checking. Preserve the distinction between an executable design example and a runtime implementation.

When changing local review instructions, keep the corresponding assistant metadata aligned for [ownership](.agents/skills/sr-cpp-resource-ownership/agents/openai.yaml), [borrows](.agents/skills/sr-cpp-borrowed-views/agents/openai.yaml), [retirement](.agents/skills/sr-cpp-async-retirement/agents/openai.yaml) and [checks](.agents/skills/sr-cpp-memory-checks/agents/openai.yaml). For a handoff, module or optional profile change, run the [extension checks](tests/conformance/extensions.md) alongside the existing host suite.

## Repository conventions

Use relative links, UTF-8 Markdown, stable file paths and descriptive headings. Keep recorded claims separate from proposals and illustrative arithmetic. Preserve disconfirming results. Add evidence beside a technical claim and update [the register](research/SOURCES.md) when adding a keyed source. Avoid private prompts, credentials, internal endpoint addresses and raw deployment exports. The current scope is documentation and bounded analytical evidence.
