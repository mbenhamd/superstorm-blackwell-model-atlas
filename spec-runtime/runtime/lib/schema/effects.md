# Effects are part of every primitive

Each operation definition specifies shape and numerical semantics, observable reads and writes, legal aliases, temporary storage, execution dependencies and error behavior. The planner can fuse a region only if its replacement preserves these properties. MLIR bufferization explicitly analyzes read-after-write conflicts. IREE models joined availability through timepoints. Both ideas apply before choosing an intermediate representation library. [A06](https://mlir.llvm.org/docs/Bufferization/) [A07](https://iree.dev/reference/mlir-dialects/Stream/)

| Operation | Logical behavior | Effects and counterexample |
| --- | --- | --- |
| Norm and projection | Axes, epsilon placement, accumulation, scale and bias order, output encoding. | Reusing the residual buffer too early destroys an input for the skip connection. |
| Rotary transform | Position origin, paired-axis convention, transformed width, frequency and scaling law. | A fused writer can store already rotated keys. A later reader must not rotate them again. |
| Append and attend | Absolute query positions, key interval, inclusive diagonal, window and grouping. | Append writes a private tail. Shared full pages are read-only. Verify a two-token append after a three-token prefix sees four and five keys. [A08](https://github.com/Dao-AILab/flash-attention) |
| Recurrent update | Initial-state identity, convolution history, decay precision, valid lengths and final-state boundary. | Reading old state while overwriting it breaks rollback when the accepted length is shorter than the proposal. |
| Route and combine | Top-k, score transform, normalization, shared expert contribution, permutation and combine order. | Padding occupies storage but adds no real token contribution. Duplicated transport records must not double a routing weight. |

## Legal fusion test

Given a residual consumed by two operations, a norm kernel may overwrite it only when the second consumer has finished or reads an independent copy. Graph order on a host list is insufficient when the consumer runs on a different stream. Require an actual dependency or disjoint storage.

Every implementation declares its maximum temporary extent and supported masks. A faster kernel that approximates normalization, changes logits processing or uses a different accumulation rule is a separate numerical variant. It must pass independent quality review before being compared as a tuned option.
