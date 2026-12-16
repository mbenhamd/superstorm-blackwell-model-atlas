[Obligation map](../../../specifications/README.md) · [Model fleet](../../../models/fleet/README.md) · [Task profiles](../../../bench/task-profiles.csv)

# Next proof obligations

All three base P1 mathematical contracts are now formalized and checked in [Quantization.lean](Quantization.lean) (`NUM-01`), [MoeRouting.lean](MoeRouting.lean) (`MOE-01`) and [CtcFold.lean](CtcFold.lean) (`CTC-01`) ([specification](../../../specifications/numerics.md)). No result here changes a device or checkpoint status. Keep the mathematical statement independent from the backend under test; the fourth column below lists what remains open beyond Lean.

| Topic | First precise target | Counterexample to preserve | Evidence beyond Lean |
| --- | --- | --- | --- |
| Quantization | For finite values in one unsaturated block with a positive exact scale and nearest rounding, bound the absolute error by half the local adjacent-level spacing times the scale. Add scale-storage error separately. | Saturate beyond the largest finite level. A uniform half-step bound fails. | Freeze packing, scale granularity, tie policy, subnormals, overflow and accumulation per tensor. Compare decoded blocks on both vendors. |
| MoE routing | Each accepted token and expert pair occupies a distinct valid slot. Occupancy stays within each expert's capacity. Account separately for dropped, padded, replayed and rerouted pairs. | Two ranks independently allocate the last slot of the same expert. Aggregate spare space elsewhere cannot help. | Bind routing tie rules, global offsets, collective order and the actual fallback. Measure imbalance separately. |
| Speech and OCR | For greedy CTC over identical ordered frames, folding two chunks with the carried previous raw label equals folding the concatenation. Preserve the blank as state. | Split A then A, and A blank then A. Carrying the last emitted label conflates these cases. | Verify overlap trimming, absolute time, chunk boundaries and flush. Beam decoding, encoder drift and autoregressive OCR need different statements. |

Use the [checkpoint audit](../../../models/fleet/task-audit.md) to decide which premises a model actually supplies. Never infer a quantization proof from a publisher tag or choose a CTC theorem for a non-CTC decoder.
