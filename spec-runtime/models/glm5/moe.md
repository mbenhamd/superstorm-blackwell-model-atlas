# Place experts without changing the model

Use the public GLM-5.3 revision `7cda819` as a design probe. Its 78 backbone layers include 75 sparse MLPs. Each routes to eight of 256 experts and adds one shared expert. Its width is 6,144 and each routed expert has intermediate width 2,048. Verify the approved checkpoint independently. [D01](https://huggingface.co/zai-org/GLM-5.3/blob/7cda81930d6e4cef42f48555de830aa32ecdde28/config.json)

## Separate expert selection from contribution

The Transformers reference scores router logits in FP32, applies sigmoid and uses a correction bias when selecting experts. It gathers the contribution weights from the original scores. For this configuration it normalizes those eight scores and scales by 2.5. The shared path consumes the same MLP input and contributes once. [D01](https://huggingface.co/zai-org/GLM-5.3/blob/7cda81930d6e4cef42f48555de830aa32ecdde28/config.json) [D02](https://github.com/huggingface/transformers/blob/main/src/transformers/models/glm_moe_dsa/modeling_glm_moe_dsa.py)

An exact fixture can expose a subtle error. Let seven scores equal 0.9 and two contenders score 0.6 and 0.5. Give only the latter a selection bias of 0.2. Lower all other scores. Match by expert ID, since returned order need not be sorted. The last winner must contribute approximately 2.5 × 0.5 / 6.8, or 0.184, before multiplying its expert output. Normalizing the biased scores gives 0.250 with the same winning set. Counting correct expert IDs alone misses the defect.

## Keep three maps in the plan

| Map | Ownership rule |
| --- | --- |
| Logical router | `ModelSpec` fixes global expert IDs, score transforms, normalization, ties and the shared branch. |
| Physical placement | `ExecutionPlan` assigns each logical expert to one or more ranks. The dispatcher selects exactly one replica per assignment. |
| Return path | Keep original row, top-k slot, logical ID and weight through permutation. A local reduction must preserve all contributions before the source combines partials. |

**Replication cost.** The public configuration declares BF16. For a hypothetical packed variant with three one-byte dense weight matrices, one expert consumes 3 × 6,144 × 2,048 bytes, or 36 MiB. Equal EP8 placement needs 32 × 75 × 36 MiB per rank, or 84.375 GiB. One extra replica per rank per sparse layer adds 2.64 GiB. These estimates exclude scales, padding, shared experts, attention, prediction heads and migration scratch. Charge both old and new copies during migration.
