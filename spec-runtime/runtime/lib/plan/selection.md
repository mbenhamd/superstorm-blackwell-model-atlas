[Home](../../../README.md) · [Three representations](../../../architecture/concepts.md) · [State reservation](../state/reservation.md)

# Select a legal plan before ranking performance

The unit of optimization is a region with named effects. Keep planning separate from request scheduling. A valid plan can expose multiple shape buckets whose performance order changes with load.

## Plan construction

1. Normalize the semantic graph. Resolve tensor roles, state groups, position semantics, update order, distributed reductions, sampling barriers and external reads. Reject missing or unrecognized semantics.
2. Enumerate providers for contiguous regions. Each candidate states required native layout, supported shape predicate, alignment, math policy, sharding, output layout, implementation identity, scratch function and graph restrictions. Record a precise rejection reason for each failed predicate.
3. Introduce explicit conversion, send, receive and visibility edges. Select sharding and fusion together where they change communication. Prove coverage of each logical effect exactly once.
4. Select candidate plans against a memory cap and step-time objective. Keep a conservative eager fallback with known bounds. Bind all ranks to an ordered group digest. Validate actual pointer alignment, stored formats and capacity again when binding.
5. Cache decisions under semantic, numerical, compiler, driver, device, topology, placement and layout fingerprints. Include calibration version. A compiled template may survive rebinding only if its declared dependencies do. Never reuse weight-derived values or old graph pointers after a revision change.

## Why a cost frontier needs layout identity

Illustrative two-region plan with equivalent mathematics. Each input is still live while a conversion writes the output.

| Producer | Output | Producer time | Conversion to consumer layout Y | Consumer | Total |
| --- | --- | --- | --- | --- | --- |
| P | X | 12 µs | 8 µs | 20 µs | 40 µs |
| Q | Y | 16 µs | 0 µs | 20 µs | 36 µs |

A local choice of P loses four microseconds. If conversion simultaneously holds two 48 MiB buffers and 8 MiB scratch, it needs 104 MiB at that point. With 96 MiB headroom it is also infeasible. A candidate may dominate another only within the same outgoing layout, numerical class, memory space, device and compatible live values. Check branches at joins and account for overlap. A scalar path sum is valid only for serial work.

## Bound the online cost

Use an offline search for supported shape families. Online selection filters a short list using actual lengths, rank ledgers and deadlines. Reject a switch unless measured savings exceed uncertainty, conversion, migration and communication overhead. Log the runner-up and exclusion reasons on sampled steps. Compare against exhaustive planning on small graphs and a clairvoyant trace replay as an upper bound. Revert to fixed choices when predictor error or decision time consumes the opportunity.

A new operation needs a [semantic contract](../schema/catalog.md). A new implementation of an existing operation should change the provider registry and tests only.
