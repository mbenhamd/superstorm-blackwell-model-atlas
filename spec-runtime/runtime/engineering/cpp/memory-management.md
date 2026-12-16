[Home](../../../README.md) · [Agent instructions](../../../AGENTS.md) · [Host profile](production-profile.md) · [Run the checks](../../../tests/conformance/memory.md)

# Who can still read this buffer?

**A C++23 engineering guide to Patrice Roy’s interview**
15 December 2026 · 11 min 17 s of source material · Includes a reproducible host experiment

[Deep Engineering interviewed Patrice Roy](https://youtu.be/uLaLLJ4HDYI) about C++ memory management on 9 September 2025. The first section follows the timestamped transcript. The examples below apply those ideas to the C++23 host design in [the runtime concepts](../../../architecture/concepts.md). The experiments below use standalone code.

**The decision that matters most for an inference worker is when the next writer may reuse the same bytes.** RAII gives a resource a reliable cleanup path. When work leaves the caller, transfer responsibility to an object whose lifetime covers the work. A request can end while the transfer engine, another rank or a host callback still needs its input.

## 1. What to take from the interview

| Jump to the source | Roy’s point, paraphrased | Decision for an agent |
| --- | --- | --- |
| [00:00](https://youtu.be/uLaLLJ4HDYI?t=0) | Language changes can make certain mistakes easier to diagnose. | Initialize every field before use. Check the target language version before relying on changed semantics. |
| [01:14](https://youtu.be/uLaLLJ4HDYI?t=74) | Most resources can be managed through existing types. | Start with a value, container or existing owner. Explain what new semantics justify a custom wrapper. |
| [01:47](https://youtu.be/uLaLLJ4HDYI?t=107) | Put the responsibility for release in the type. | Distinguish an exclusive transfer from a temporary borrow at the API boundary. |
| [02:07](https://youtu.be/uLaLLJ4HDYI?t=127) | Sometimes several parties can independently be the last user. | State who may keep the allocation alive, how cycles break and where destruction runs. |
| [02:44](https://youtu.be/uLaLLJ4HDYI?t=164) | A high-quality growing container already solves difficult problems. | Reuse the container. Account for reallocation, allocator choice and its peak footprint. |
| [03:32](https://youtu.be/uLaLLJ4HDYI?t=212) | Alternative release strategies can still use typed owners. | Match the provider, cleanup operation and calling context. Measure custom deleter cost if it matters. |
| [04:25](https://youtu.be/uLaLLJ4HDYI?t=265) | Exception safety runs through every acquisition. | Inject failure after each acquisition. State whether prior externally visible state survives unchanged. |
| [05:59](https://youtu.be/uLaLLJ4HDYI?t=359) | A dangling reference can persist after the object dies. | Find the earliest invalidating event and the latest possible dereference. |
| [06:26](https://youtu.be/uLaLLJ4HDYI?t=386) | Scope exit performs useful cleanup through RAII. | Select the correct scope. A queued command often outlives the function that created it. |
| [06:56](https://youtu.be/uLaLLJ4HDYI?t=416) | Temporaries, copies, moves and assignments change lifetime assumptions. | Exercise short inline data, heap-backed data and relocation through the real carrier. |
| [08:01](https://youtu.be/uLaLLJ4HDYI?t=481) | Compiler diagnostics and lifetime proposals are improving. | Test the chosen compiler. Make transfer explicit even when the compiler accepts a repeated move. |
| [08:48](https://youtu.be/uLaLLJ4HDYI?t=528) | Instrumentation can catch misuse on exercised paths. | Choose a check that can actually observe the suspected failure. |
| [09:13](https://youtu.be/uLaLLJ4HDYI?t=553) | Standard library checks can be affordable at scale. | Benchmark the real service with its production library and allocator. |
| [10:03](https://youtu.be/uLaLLJ4HDYI?t=603) and [10:26](https://youtu.be/uLaLLJ4HDYI?t=626) | Profiles and contracts express expectations more directly. | Keep necessary admission checks in normal control flow and qualify optional language features independently. |

### Three details worth checking against the sources

**Uninitialized values.** The opening can sound as if C++23 already introduced erroneous behavior. For an ordinary automatic `int x;` used in `x + 1` before assignment, the [C++23 draft](https://timsong-cpp.github.io/cppwp/n4950/basic.indet) specifies undefined behavior. [WG21 P2795R5](https://www.open-std.org/jtc1/sc22/wg21/docs/papers/2024/p2795r5.html) introduced the newer treatment for C++26. The [draft wording](https://eel.is/c++draft/basic.indet) distinguishes automatic storage from dynamic storage and other cases. A guaranteed diagnostic or immediate trap would be too strong a promise. Initialize the value or model absence explicitly.

**Profiles and contracts.** [The WG21 plan for profiles](https://www.open-std.org/jtc1/sc22/wg21/docs/papers/2026/p4186r0.html) describes prospective work. C++26 [contract evaluation](https://eel.is/c++draft/basic.contract.eval) permits different evaluation policies. Keep range rejection, capacity checks and generation validation executable even if assertions disappear. Keep side effects out of contract expressions.

**The 0.30% figure.** [Google’s libc++ rollout](https://security.googleblog.com/2024/11/retrofitting-spatial-safety-to-hundreds.html) reported that average performance impact across its services. The number gives no bound on a scheduler’s p99. For a useful local comparison, replay the same arrivals and token distributions, keep allocation policy and device work fixed, alternate builds, and record CPU time per scheduled row, host p99, GPU idle time and useful tokens per second.

## 2. A move can break two independent promises

Consider a queued command with an integer ticket, an inline array and a span into the last two elements. A [memberwise move](https://timsong-cpp.github.io/cppwp/n4950/class.copy.ctor) may copy the ticket value and the span address. The moved-to object then has its own array, a view into its predecessor and a second apparent right to release the same ticket. Deleting the copy constructor alone cannot fix an explicitly defaulted move of these members.

The [host fixture](../../../tests/conformance/memory_contracts.cpp) uses two independent fixes.

| Concern | Representation | Observable check |
| --- | --- | --- |
| Who returns the handle? | Transfer the scalar with `std::exchange(rhs.id_, -1)`. Zero is valid in this example. Delete assignment until replacement has a defined policy. | Reject a second enqueue of the empty ticket. Count one return for each successful acquisition. |
| What does the consumer read? | Rebuild the tail from the destination array in a `const &` accessor. Delete the rvalue overload. | Destroy the producer and remove the queue entry. Confirm that the view points into the final object and reads 3 and 4. |

One subtle point is that moving a successful [`std::expected`](https://timsong-cpp.github.io/cppwp/n4950/expected.object.cons) leaves the source's discriminator unchanged. The source can still contain an empty ticket. The queue checks the ticket's live state at consumption.

For a pointer-shaped provider handle, a `unique_ptr` with the correct deleter often supplies the whole transfer policy. For a scalar handle, confirm the invalid sentinel in the provider contract. When close can fail, offer a checked close operation and define what a failed close leaves behind. Destructors must remain safe on every unwind path. See the [C++ Core Guidelines resource rules](https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#S-resource).

## 3. A valid slice can still expire

C++23 [permits some spans of const elements](https://timsong-cpp.github.io/cppwp/n4950/span.cons) to be constructed from temporary containers. The call `inspect(std::vector<int>{1,2})` can work if the parameter is a span of const elements and inspection finishes synchronously. A queue that saves the span loses its backing vector at the end of the full expression. Even a surviving vector can [reallocate](https://timsong-cpp.github.io/cppwp/n4950/vector.capacity) and invalidate a previous view.

For a deferred operation, give the command an owned payload or a retained immutable allocation and checked offsets. Reconstruct the view when consuming. Check the [subspan preconditions](https://timsong-cpp.github.io/cppwp/n4950/span.sub) using one unit throughout.

```cpp
if (offset > input.size() || count > input.size() - offset)
    return std::nullopt;
return input.subspan(offset, count);
```

With unsigned sizes, the first check protects subtraction and the second avoids overflowing an end position. An empty slice at the end is valid. For tensor mappings, also validate stride products, physical footprint, alignment and aliasing. For example, a 3 × 5 FP16 view with strides (8,1) reaches element 20 and needs 42 bytes. With strides (4,1), positions (0,4) and (1,0) coincide. A successful bounds check alone cannot justify independent writes.

**Arena lifetime.** A [monotonic resource](https://timsong-cpp.github.io/cppwp/n4950/mem.res.monotonic.buffer) can grow beyond its initial buffer. In a bounded, exception-enabled host path, [`null_memory_resource()`](https://timsong-cpp.github.io/cppwp/n4950/mem.res.global) supplies a failing upstream. The example requests 4,096 integers from a 256-byte arena, handles refusal, verifies the original row, destroys the vector and then resets the arena. It repeats the sequence to verify recovery. In a no-exception target, choose a capacity-checked mechanism with its own refusal path.

## 4. A cancellation experiment for spec-runtime

The interview covers C++ lifetimes. This section extends the idea to an inference runtime. The reference material includes `runtime/lib/state/last-use.md`, `bench/evidence/last-use.csv`, `runtime/lib/state/lease.md`, `runtime/engineering/cpp/borrow-rules.md` and `tests/conformance/cancel-restart.md`. The four-event control matched all 24 rows in the supplied evidence.

Consider a single physical range. Assume all existing readers have already been authorized and that each event arrives exactly once. In the first model, X closes the cancelled request to new work, G ends the last compute read, D ends a transfer and P ends a peer read. In the second model, H ends a host callback’s access and B revokes a separate binding that still permits replay. B covers the right to initiate future use. Any already launched replay also needs a completion proof.

The shortest useful example is **X → G → D → P**. Recycling at G lets a new writer change bytes still needed by the copy and peer. Ignoring stale callbacks later cannot undo the earlier overwrite.

| Required observations | Candidate waits for | Premature orders | Interpretation |
| --- | --- | ---: | --- |
| X G D P | X G | 12 / 24 | Copy or peer can still read. |
| X G D P | X G D P | 0 / 24 | Covers the original four observations. |
| X G D P H B | X G | 480 / 720 | Four kinds of use can remain. |
| X G D P H B | X G D P | 240 / 720 | A callback or replay right can survive the old rule. |
| X G D P H B | All six | 0 / 720 | Covers this expanded model. |
| All six with D guaranteed before G | X G P H B | 0 / 360 | A proven dependency makes a separate check for D redundant. |

**Why 240?** With six independent observations, the old rule releases early exactly when H or B is last. Either choice leaves 5! orders for the rest. The result is 2 × 120. These counts describe the enumerated orders. Real executions have dependencies and unequal frequencies.

**What to implement.** Give each allocation its own set of consumers. Close new rights, then require evidence that every conflicting access has ended or will be ordered before the next write. Prefer a proven dependency over a global synchronization. If the staging buffer's last use really is the copy, its lifetime can be shorter than the output's lifetime. Avoid a six-way wait for unrelated storage.

| Transition | Required action |
| --- | --- |
| Local refusal before any external use | Release guarded local resources. If peers prepared bindings, wait for their abort acknowledgements. |
| Partial or uncertain submission | Keep the stable record and its capacity charged. Resolve status or isolate old work before reuse. |
| Cancellation before commit | Suppress publication while keeping any outstanding read obligations. |
| Duplicate completion | Match the generation, issue, individual lease and consumer. Consume each obligation once. |
| Restart with a recycled slot number | Reject stale messages and independently prove old accesses cannot touch the new bytes. |

The companion test includes a serial slot with two readers. It injects a duplicate, a late receipt from an old generation and cancellation both before and after the readers finish. The order counter and this slot test answer different questions. One checks a predicate over permutations. The other exercises a small state transition implementation.

### Which evidence counts on each device?

- **CUDA** — A query on an event before its first recording can succeed. A later recording can change what future queries observe. Track the successful recording, generation and producing stream. Check the [CUDA event API](https://docs.nvidia.com/cuda/cuda-runtime-api/group__CUDART__EVENT.html).
- **HIP** — Re-recording an event while its earlier recording is in progress has undefined results. Check the [HIP event API](https://rocm.docs.amd.com/projects/HIP/en/latest/reference/hip_runtime_api/modules/event_management.html) and prevent premature event-pool reuse.
- **Both** — Verify cancellation with delayed transfers and a blocked consumer on the actual backend. Exercise a replay binding that remains cached, partial submission and shutdown. Host tests establish no device performance or ordering guarantee.

## 5. Reproduce the checks

Start at the project root with `python3 tests/check_memory.py`. For manual builds, run the following from `tests/conformance/`. The Bash commands were exercised with GCC 14.2.0 and libstdc++ on Linux x86-64. The test checks remain active under `NDEBUG`.

```bash
out=$(mktemp -d) || exit 1
flags=(-std=c++23 -Wall -Wextra -Wpedantic -Wconversion -Werror -D_GLIBCXX_ASSERTIONS)
g++ "${flags[@]}" -O3 -DNDEBUG memory_contracts.cpp -o "$out/release" &&
    "$out/release"
g++ "${flags[@]}" -O1 -g -fno-omit-frame-pointer -fno-elide-constructors \
    -fsanitize=address,undefined -fno-sanitize-recover=all \
    memory_contracts.cpp -o "$out/checked" && "$out/checked"
```

| Evidence from this run | Outcome |
| --- | --- |
| Optimized build and explicit checks | Passed. The harness rejected four separate altered controls that accepted an empty ticket, returned the wrong slice, rejected the valid end-empty slice or ignored a stale generation. |
| ASan and UBSan | Passed with `ASAN_OPTIONS=detect_leaks=0` on the checked executable. Output matched the optimized run. The default run could not complete its LeakSanitizer phase under tracing. |
| Cleanup check | Both acquired tickets were returned exactly once. General leak detection remains unverified. |
| Python order checker in the async skill | Passed 15 CLI cases covering counts, constrained orders, strict status and invalid input. The C++ permutation loop independently reproduced the main counts. |
| Outside the experiment | No runtime implementation, real multithreaded execution, weak-memory proof, native B300 or MI355X execution, latency measurements or production qualification. |

Keep leak checking enabled on a supported host. The extra sanitizer run here used `ASAN_OPTIONS=detect_leaks=0 "$out/checked"` only because the environment prevented that phase. Run [TSan](https://clang.llvm.org/docs/ThreadSanitizer.html) separately for threaded host code. For uninitialized reads, use a supported [MSan](https://clang.llvm.org/docs/MemorySanitizer.html) build with instrumented dependencies. Neither ordinary [ASan](https://clang.llvm.org/docs/AddressSanitizer.html) nor [UBSan](https://clang.llvm.org/docs/UndefinedBehaviorSanitizer.html) can prove all lifetimes inside a live pool. See [GCC instrumentation](https://gcc.gnu.org/onlinedocs/gcc/Instrumentation-Options.html), [libstdc++ checks](https://gcc.gnu.org/onlinedocs/libstdc++/manual/using_macros.html) and [libc++ hardening](https://libcxx.llvm.org/Hardening.html) for the corresponding build options.

## 6. Put the skills to work

The [root guide](../../../AGENTS.md) routes changes to four project skills in `.agents/skills/`. Their instructions, source references and tools travel with this checkout. Try these requests against the relevant code or design.

- **[C++ Resource Ownership](../../../.agents/skills/sr-cpp-resource-ownership/SKILL.md)** — “Use $sr-cpp-resource-ownership to review our provider handle. What happens if registration succeeds but event creation fails? Add a counting fake.”
- **[C++ Borrowed Views](../../../.agents/skills/sr-cpp-borrowed-views/SKILL.md)** — “Use $sr-cpp-borrowed-views to trace token spans from parsing to the worker. Exercise queue relocation and delayed consumption.”
- **[C++ Async Retirement](../../../.agents/skills/sr-cpp-async-retirement/SKILL.md)** — “Use $sr-cpp-async-retirement to review KV page reuse after cancellation. Find the shortest failing order and show which waits can be removed with proven dependencies.”
- **[C++ Memory Checks](../../../.agents/skills/sr-cpp-memory-checks/SKILL.md)** — “Use $sr-cpp-memory-checks to verify the fix under optimization and sanitizers. Report the exact flags, results and proof still needed on each accelerator.”
