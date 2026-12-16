[Design](../../../architecture/concepts.md) · [Control evidence](../../../research/engines/control-plane.md) · [Issue contract](../replica/issue-protocol.md) · [504 cases](../../../bench/evidence/row-traffic.csv)

# Use stable rows without trusting stale deltas

Preserve a stable logical slot during residency. Separate its generation from the order in a batch and the physical device address. Always send explicit active ordering for the issue. Support a bounded replacement frame for rebuilding the table. Consider delta compression only when the worker proves the source version and expected result.

The [reviewed vLLM 0.35 path](../../../research/engines/control-plane.md) already combines stable rows with gathered device inputs. The design opportunity is the ability to replace a worker or change a binding without replaying a stale index list. A row is a materialized projection of coordinator decisions. Workers never derive new admission decisions from it.

## Three different records

| Record | Lifetime | Required contents |
| --- | --- | --- |
| Row binding | One resident sequence generation | Epoch, slot, generation, request key, binding revision, trust and semantic identity, rank-local state-table handle, committed frontier and pending predecessor if any |
| Active list | One issue | Ordered row keys, generation, effective valid counts, input and output offsets, mask class, optional dependency on the preceding sampled token |
| Patch or replacement | One candidate base → successor | Epoch, rank, base and successor revisions, unique patch identity, checked byte bounds, ordered insert/replace/remove records, expected digest of logical bindings, active list and plan fingerprint |

Do not include device addresses or volatile data in a cross-rank equality test. Hash a fixed serialization of projected logical records. An owner knows each expected local digest. Per-rank physical handles can differ. Independently validate the handles, layouts and leases. Acknowledging a hash of the received patch without checking the applied table would prove very little.

1. Accept a patch only for its intended epoch and exact base. A duplicate with the same identity and bytes reports its prior result. A conflicting duplicate, gap or stale generation triggers reconciliation. Keep a versioned candidate separate from the last authorized view. The proposal does not require copying the entire table every step.
2. Check references against the candidate and verify the resulting version. A metadata acknowledgement proves the logical view. A device update needs its own ordered completion dependency before gather. If an asynchronous upload is needed before issue, give it independent ownership and fences. Otherwise include it in the authorized work.
3. Group authorization binds the same logical step and exact rank-specific revisions. A mismatch before authorization closes the candidate for every rank sent prepare, including pending replies. Wait for release or isolation. Repair the outlier under an explicit base, re-evaluate all bindings and issue a new ticket. After authorization, never change the table in place under a running gather.
4. Gather data in the requested order. Padded lanes are inactive for writes, history, RNG and output. A sampling result can feed a later device gather only through a proven dependency and a provisional version. A rejected or cancelled predecessor invalidates every unpublished dependent output.
5. Advance the accepted frontier once. Retire the obsolete row only after the [last reader](../state/last-use.md), including delayed staging, peer reads and graph replay. ABA protection requires both epoch and slot generation. Rebuild under a new epoch before counters wrap.

### Failure that an ordered list misses

Start at base 14 with slot 7 holding A, generation 9, on two ranks. Replacement 15 installs B at generation 10. Rank 1 misses it. A later frame orders slots [7, 2] with no binding updates. A slot-only gather reads A on rank 1 and B on rank 0. A base mismatch must fail even before content validation. If the base counter advanced incorrectly, active generation and expected applied digest must still fail. If all metadata checks pass but the device copy is late, the gather must wait. Test each failure independently, as one guard can otherwise conceal the absence of another.

## Quantify the case for compression

[The table](../../../bench/evidence/row-traffic.csv) is an analytical exercise with **assumed** compact record sizes. It prices only the changing descriptors. Wide identities and table ownership stay in an already transferred dictionary. Slot and generation references must be checked and fit this profile. Payload tensors, scale data, output, checksums beyond the fixed allowance, acknowledgement and transport framing are excluded. This is a proposed test vector, not a wire specification.

Let B be active rows, c the count of changed **binding records**, P the reset period and R the recipients. For this fixture a replacement of one active slot is one record, with fixed active cardinality. A moving context length belongs in the shared active-list cost. Charge a common 64-byte envelope and 16 bytes per active row. A compact full view adds 32 bytes per row. A delta adds 16 bytes plus 40 per changed record.

- Full F = 64 + 48B. Delta D = 80 + 16B + 40c.
- Rebase all recipients on the first frame of P. The remaining P−1 choose the smaller, preferring full on ties. The cycle costs R × [F + (P−1) min(F,D)] in logical recipient bytes.
- D is strictly smaller when 5c + 2 < 4B. This bound depends on the specified representation. It cannot determine a performance crossover without time for encoding, synchronization, validation, missed bases and device assembly.

For B=128, c=7, P=32 and R=8, F=6,208 and D=2,408. The adaptive cycle costs **646,848 bytes**, versus **1,589,248** always full. At c=96 the saving shrinks to 59,520 bytes per cycle. At c=102 prefer full. Across the 504 combinations, 240 select a delta on non-reset frames. The other 264 use full, including P=1. Use B ∈ {1,8,32,128,512,1024}, c = ceil(Bq/1000) with q ∈ {0,10,50,250,500,750,1000}, P ∈ {1,8,32} and R ∈ {1,2,4,8}. These are deliberately selected cases. Shared pages may be written once even though multiple ranks consume them.

**Experiment.** Compare full compact packets, full shared views and patches with the same worker, active order and gather implementation. Vary churn, NUMA placement, rank skew and missed updates. Report exposed ready-to-gather time, CPU per party, physical traffic, version-repair stalls and visible gaps. Keep full as the default until compression improves the whole step. A bounded transport also needs the [separate progress credits](../transport/queues.md).
