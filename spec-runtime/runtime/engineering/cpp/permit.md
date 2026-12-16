[Build boundaries](../../../architecture/skeleton.md) · [Issue protocol](../../lib/replica/issue-protocol.md) · [C++23 profile](production-profile.md)

# A move-only permit still needs a ledger

The design asks one owner to mark an issue potentially launched before dispatch. C++ can distinguish a prepared proposal from a local right to call the dispatch routine. A type alone cannot enforce exactly-once protocol behavior. The same issue exists across an IPC boundary regardless of host language.

## Host type probe

This is a deliberately incomplete interface. The probe tests the caller's type constraints. `Ledger` has no implementation here. In this example zero denotes an invalid local slot ID. It does not impose a numbering convention on the wire.

```cpp
#include <cstdint>
#include <type_traits>
#include <utility>
namespace sr {
class Ledger;
class Permit final {
    friend class Ledger;
    explicit Permit(std::uint64_t id) noexcept : id_(id) {}
    std::uint64_t id_;
public:
    Permit(const Permit&) = delete;
    Permit& operator=(const Permit&) = delete;
    Permit(Permit&& rhs) noexcept : id_(std::exchange(rhs.id_, 0)) {}
    Permit& operator=(Permit&&) = delete;
    [[nodiscard]] bool live() const noexcept { return id_ != 0; }
};
struct Prepared final { std::uint64_t issue; };
struct ResultReady final { std::uint64_t issue; };
struct LastUse final { std::uint64_t lease; };
void enqueue(Permit);
void record_use_ended(LastUse);
static_assert(!std::is_constructible_v<Permit, std::uint64_t>);
static_assert(!std::is_default_constructible_v<Permit>);
static_assert(!std::is_copy_constructible_v<Permit>);
static_assert(std::is_nothrow_move_constructible_v<Permit>);
static_assert(!std::is_move_assignable_v<Permit>);
static_assert(!std::is_trivially_copyable_v<Permit>);
void positive(Permit p) { enqueue(std::move(p)); }
void compiles_twice(Permit p) {
    enqueue(std::move(p));
    enqueue(std::move(p));
}
}
```

**What was checked.** GCC 14.2.0 accepted this exact translation unit with `-std=c++23 -Wall -Wextra -Werror -pedantic-errors -x c++ -fsyntax-only`. Six additional independent compilations each appended one line inside namespace `sr`. Each failed at the intended boundary.

| Added line | Reason |
| --- | --- |
| `Permit p{};` | No default constructor |
| `Permit p{9};` | Only the ledger has direct access to the constructor |
| `void f(Permit x){ enqueue(x); }` | Deleted copy constructor |
| `void f(Permit x, Permit y){ x=std::move(y); }` | Deleted move assignment prevents replacing an existing capability |
| `void f(Prepared p){enqueue(p);}` | A preparation has no authorization |
| `void f(ResultReady r){record_use_ended(r);}` | A ready result does not certify retirement |

The important finding is the **accepted** `compiles_twice` function. [The C++ move utility](https://timsong-cpp.github.io/cppwp/n4950/forward) changes the value category. Our constructor exchanges the slot ID with zero. Moving the object again is still well-formed and forwards an empty permit. A defaulted move of a scalar member would even leave the old value intact. A check only in debug builds is inadequate.

## Contract behind a production call

* The ledger owns the reservation and immutable group plan. The permit only indexes that ledger. A production permit must identify the owner incarnation and slot generation or carry a unique nonreused key that resolves to both. Compare it to the live entry on consumption and refuse exhaustion before rollover. A bare recyclable index permits an old message to authorize a new occupant. Install the owner before any fallible action. A dropped permit cannot prove no other work escaped.
* The single mutation owner validates a nonempty ID, slot generation, exact epoch, plan fingerprint, phase, complete prepared set and reserved channel credits. Consume authorization and mark the group potentially issued in one ordered transition before the first send. Never use a check and a later independent write as the authorization decision.
* Keep the sending cursor and per-rank receipts in the ledger. An identical delivery can be acknowledged idempotently. A differing envelope for the same key is a protocol failure. A partially delivered ticket or crashed sender needs coordinated recovery. An empty permit does nothing except produce a bounded diagnostic.
* The two receipt structs illustrate type separation only. They are publicly constructible. Real messages require checked decoding, source and phase checks, lease identity and proof of every consumer. Never deserialize into a trusted permit, rely on layout or use a destructor to infer device completion.
* Preallocate the bounded flight table at startup, separate owner-only writes from worker notification lines and use [transport ownership](../../lib/transport/topology.md) for handoff. Measure enqueue contention, completion lag and the penalty of a stalled consumer before introducing lock-free queues. Repeat the [ordering tests](../../../tests/conformance/issue-orders.md) when changing the channel.

The exercise checks a small host interface. No linking, actual enqueue, device synchronization, cross-process memory ordering or GPU correctness is implied.
