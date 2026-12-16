[Home](../README.md) · [Checkpoints](../models/fleet/checkpoints.csv) · [Card snapshot](../models/fleet/card-licenses.csv) · [Profile bindings](../runtime/adapters/http/profiles.csv) · [Serving](serving.md)

# From a public repository to a publishable alias

**FLEET-01 · UNKNOWN.** No row in this inventory establishes permission to serve a model, compatibility with its processor, correct device behavior or a working client. This proposal assigns separate owners to each decision. A single unresolved prerequisite keeps that use closed.

## Reproduce the inventory

The [card snapshot](../models/fleet/card-licenses.csv) records the publisher’s `cardData.license` field at the pinned revision of each of the 23 checkpoints. The 16 December 2026 review found eight `apache-2.0` values, seven `mit` values, seven `other` values and one absent value. “Absent” refers only to the API field. The [Hub metadata format](https://huggingface.co/docs/hub/model-cards) also allows custom terms. Every review is pending. A derived export may name terms different from those of its base weights or processor.

Run `python3 -B tests/check_catalog.py` offline to check the join and fictional decision examples. Use `--online` to compare each label to the exact public Hub revision. Run the separate [configuration](../tests/check_configs.py) and [weight inventory](../tests/check_weights.py) checks for file evidence. A public response, a digest of a configuration, an index or a sampled header cannot establish the payload integrity of every shard.

| Object | How to count it | Decision owner |
| --- | --- | --- |
| Checkpoint | A repository and immutable commit. [23 rows](../models/fleet/README.md) map to 11 candidate text recipes. | The importer enumerates all necessary artifacts. |
| Export | One weights manifest for a checkpoint. Rows 16 and 17 each have two inventory records, for 25 in total. | The importer verifies each full shard digest, index and reader before load. |
| Task | A contract for input, processing, quality and result. The [28 core profiles](../bench/task-profiles.csv) also include specialists outside the 23 rows. | The task owner chooses a precise profile. |
| Publication | An authenticated alias and current deployment generation, scoped by operation, caller and path. | The platform owner applies [admission](serving.md) and can withdraw the alias. |

## Four visual revisions outside the initial fleet

The [visual table](../models/fleet/visual-revisions.csv) pins I02 Qwen-Image, V02 MiniMax H3 and the I01 and V01 controls. A Qwen text or vision-language reader cannot establish Qwen-Image eligibility. H3 requires the exact FL2VA partition and local encoders, both decoders and an authorized output codec. The [profile checks](../tests/check_visual_profiles.py) join public metadata to [the five proposed bindings](../runtime/adapters/http/generation.csv). The MiniMax card declares `other` and names a community agreement. I01 is gated. All four reviews are pending. Even a public configuration does not establish access to a complete or licensed deployment.

Combine 28 core and four visual cases only when counting test profiles. The 23 initial exports and four additional visual revisions are separate inventories. Do not mistake their sum for the number of models served or the number of profiles.

## Restrict one exact use

1. **Rights review.** Require a current affirmative decision for a digest of the weights and export, processor and tokenizer assets, lineage including the base model and adapters, profile revision, authorized domain and intended use. Keep the decision issuer, source documents, validity interval and revocation generation with that evidence. An absent, conflicting, expired or out-of-scope decision fails. Keep restrictions on storage, reuse and outputs with the deployment policy.
2. **Artifact review.** Verify every required shard, precision, scale, name, shape and format against the selected reader. Pin the chat template, processor parameters and output interpretation. Refuse an unsupported operator, unknown mandatory tensor or unresolved difference. Do not repair an export by silently borrowing a tensor from another revision.
3. **Trial and activation.** Qualify each task on its device and installed path with a known control and a negative result. Confirm the [client result](../runtime/adapters/http/acceptance.md) and [reuse policy](../runtime/adapters/http/cache-policy.md). Apply the shared-release and isolated-pilot rules in [serving](serving.md). Recheck current rights at publication and admission. An alias alone cannot authorize a download or a cache hit.

**Worked distinction.** With an invented grant valid up to time 10, a matching use at 9 passes only the rights check. A new processor at 9 fails. The original at 10 also fails. With a matching grant at 9 and an import hold, the artifact remains unusable. The [fixture](../tests/check_catalog.py) changes every component of the use independently.

**Counterexample.** Rows 20 and 21 both declare `apache-2.0` and are associated with G09 and M01. For row 21, the [inventory](../models/fleet/weight-inventory.csv) reports 1,598 header keys and 1,188 index keys. The unmatched 410 weight-scale keys keep that export on hold. The clean index of row 20 gives no information about row 21’s scales. Both rights decisions remain pending.

**Gap and reversal.** The fixture assumes an authoritative current record and a reliable clock. No legal analysis, full-weight attestation, publication store, processor implementation or installed qualification is supplied here. On any withdrawal or mismatch, remove the affected alias, prevent new use, invalidate derived reuse and follow the existing in-flight drain or isolation procedure. Record one fresh evidence chain before republishing.
