[Home](../README.md) · [Decision](../adr/0004-visual-generation.md) · [Protocol](../rfc/0004-media-jobs.md) · [Source comparisons](../bench/visual-serving.md) · [Review policy](../tools/verify/README.md)

# Counterexamples for the 0.9.3 visual proposal

16 December 2026. The supplied 0.9.2 snapshot has no Git history. Its prior proposed lock has SHA-256 `dd275888a33a478fa742ca4d06f652b72c47f8ef1320d774670d39edb4f2f97e`. The proposed change adds two open questions and preserves the 33 prior claim records. No mathematical statement, proof, hardware status or approval is promoted. The review lock is a proposed change pending independent human approval.

## Questions posed before qualification

Do the exact Qwen-Image and MiniMax H3 components work locally under an authorized deployment? Can a service preserve a single terminal outcome and every outstanding physical use through cancellation, expiry and restart? Both remain unknown.

| Challenge | Treatment | Still missing |
| --- | --- | --- |
| The audio or the last image disappears even though the file opens. | Assert the decoded presentation timeline on both tracks and compare channel-specific sample data in the [local file test](../tests/check_media_files.py). | Real model output, selected production codecs, trim, synchronization, browser and gateway tests. |
| A planner changes the requested clip length. | The pinned planner maps 96 frames to 107. Start with eight seconds, which maps 192 to 192. Check [both examples](../tests/check_visual_jobs.py). | Exact emitted timeline and quality under the installed executor. |
| A PNG larger than its raw pixels passes a naive size check. | Use high-entropy input. Bound encoded bytes, JSON overhead, base64 and concurrent staging separately. | Peak process memory, transport limits and latency through the installed gateway. |
| A key discloses a previous request or launches it again. | Check authority before key lookup, scope by tenant, subject and operation, reject conflicting reuse, preserve eligible jobs across alias rotation and distinguish withdrawal. | Durable transaction, bounded key retirement, lost acknowledgements and recovery across owners. |
| A cancelled attempt releases a new attempt’s storage. | Fence each execution. Separate lease deadline from expiry. Exercise all six orders of success, failure and cancellation. Hold storage for existing readers. | Device events, crash recovery, orphan reconciliation, concurrent deletion and reader fencing. |

Three AGY Neon xhigh reviews challenged the design, a serialized example and its revision. They identified size limits, the scope of idempotency, revocation during reads, execution leases and incomplete media. The last review also prompted an explicit rule for a failure arriving after lease expiry. A stale worker cannot decide a running job. An independent reviewer exercised intermediate PTS drift, a compensated audio gap and malformed container endings. The resulting tests separate semantic examples from real synthetic files. The [metadata test](../tests/check_visual_profiles.py) also rejects a substituted H3 partition, an invented approval and a cancellation method change.

The public metadata check succeeded for all four pinned revisions and both candidate component lists. An initial direct read of the gated FLUX file returned HTTP 401. Only the public metadata is used for that control. A file-access grant remains outstanding.

## Interpretation

The job example trusts a record of validation and uses illustrative bytes. The local file test checks real, temporary synthetic bytes using a deliberately small video and a lossless audio fixture. Neither establishes that the deployed object and the validator receipt are bound end to end. Bind the exact immutable object, digest, decoder revision, producer and attempt before any client exposure. A paired output demands both tracks. It does not imply a general text-to-speech or audio-generation service.

Use the [normal change procedure](../tools/verify/README.md) to compare the proposed lock against the prior snapshot, including all referenced definitions. Reproduce the [off-device tests](../tests/verification-plan.md) independently. Withhold the new bindings until every installed-path obligation is met.
