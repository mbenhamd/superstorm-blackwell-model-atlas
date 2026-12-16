# Make ownership survive a move

**Bug to design out.** Suppose a lease stores a pool pointer, a page index and a generation. A defaulted move constructor on this class moves each member. For these scalar members, the source can retain the same values. Deleting the copy constructor can suppress an implicit move. Explicitly defaulting the move of these owning scalars reintroduces the duplicate release obligation. [C15](https://timsong-cpp.github.io/cppwp/n4950/class.copy.ctor)

## One owner per release obligation

A copyable `PageKey` names a storage generation. A distinct `LeaseId` identifies each obligation in the ledger. A move-only `StateLease` owns one release obligation. A shared prefix acquires a distinct read lease for each consumer. A writer must first establish exclusivity over the physical range or acquire a private replacement.

| Operation | Required postcondition |
| --- | --- |
| Construct | Only the state manager issues a live lease after charging capacity. Bind the lease ID to a page key, byte range, owner and rights. |
| Move construct | Transfer one obligation without throwing. Explicitly leave the source empty. No change in the pool count. |
| Move assign | Delete initially. Replacing a live destination would require a separately proved retirement path. |
| Drop | An empty lease does nothing. Before any remote prepare a local reservation can roll back. After prepare the group abort protocol applies. After handoff the in-flight record retains the lease through completion or quarantine. |

## A successful result can hold an empty lease

The move constructor of `std::expected` preserves the source's value-or-error discriminator. After moving a successful result, the source can still report success while its contained lease is empty. Check ownership independently and prohibit reuse after extraction. [C16](https://timsong-cpp.github.io/cppwp/n4950/expected)

A clean group refusal requires proof that no permission escaped, no work was submitted for this issue on any rank and all remote provisional bindings were released. Once submission is possible, install a preallocated owner record first. Represent uncertain submission with a retained record and a recovery obligation. Unwinding a local success wrapper must never free borrowed device inputs.

**Review oracle.** Move a lease twice, destroy its sources, cancel the request, then deliver a late completion twice. The original slot stays charged through final use. Exactly one retirement occurs, even after the slot is reissued with a new generation.
