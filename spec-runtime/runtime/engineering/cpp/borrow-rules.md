# Prevent views escaping their owners

Consider parsing a tool response into a temporary vector, then placing a view of its token IDs in a queue. C++23 permits a `span<const T>` to bind a suitable temporary contiguous container. The view can outlive that container as soon as the full expression ends. A later vector reallocation also invalidates existing pointers even if the vector object itself remains alive. [C08](https://timsong-cpp.github.io/cppwp/n4950/containers)

## Choose one of three interfaces

| Interface | Rule on return |
| --- | --- |
| Synchronous inspection | Accept a span or string view. The callee retains no elements, iterators, callbacks or derived views. |
| Deferred processing | Move owned storage into the command, or acquire a retained immutable owner and store a validated offset and count. Reconstruct views inside the consumer. |
| Device submission | Stabilize the backing allocation, metadata and transfer rights first. A host queue acknowledgement ends only the queue's obligation. GPU completion governs the device's last use. |

**A second trap.** A command containing both an inline array and a span into that array may be correct immediately after construction. A memberwise move copies the view's pointer while the destination now owns a different inline array. Even an owning outer type can contain a dangling self-reference. Store indices relative to the destination and rebuild the view on demand. Test moves through the actual queue and any small-buffer optimization. [C15](https://timsong-cpp.github.io/cppwp/n4950/class.copy.ctor)

## Make the restriction visible to reviewers

Reject borrowed members in deferred command schemas, including captures reached through lambdas or nested wrappers, unless a documented owner path is checked. Restrict view-returning accessors to lvalue owners and delete their rvalue overloads. A named owner can still expire after the call.

Where supported, annotate dependent returns with `[[clang::lifetimebound]]` and run the permissive lifetime analysis on first-party host code. Clang describes intraprocedural tracking that can miss effects across unannotated calls. Add negative examples for temporary storage, queue relocation and delayed device reads. Diagnose the last case with a delayed completion fixture even when the compiler emits no warning. [C06](https://clang.llvm.org/docs/LifetimeSafety.html)
