# Attention, GEMM and low-precision plans

## Budget split attention by row

Use a concrete decode case to test the plan. With 32 query heads, eight KV heads, width 128 and 131,072 visible positions, a single layer holds 512 MiB of BF16 K and V. Reading each element once per step while sharing KV across grouped queries gives about 2.15 GFLOP of score and value products, just four FLOP per byte of KV. Rereading KV separately for each query head can multiply that operand traffic by four before cache effects.

### Choose splits before allocating workspace

One workgroup per KV head launches only eight groups for that request. Splitting each range 32 ways yields 256. That count is a search point. Occupancy still depends on registers, shared storage and live work from other rows. FlashInfer analyzes partial-output storage and AMD's ATOM bounds MLA split count by sequence length. [K11](https://arxiv.org/html/2501.01005v1) [K17](https://rocm.blogs.amd.com/software-tools-optimization/atom-high-interactivity-mi355/README.html)

For the proposed unnormalized FP32 merge, each split and query head stores 128 weighted values, a maximum and a denominator. At 32 splits the intermediate is 32 × 32 × 130 × 4 bytes, or 520 KiB. Writing and rereading adds 1,040 KiB of logical traffic. That is about 0.20% of the long row's KV volume, but 50.8% at 512 positions. Merge launch time is additional. Cap splitting separately for each length class. Charge partial storage to the rank before admitting the row, including any padding required by graph replay.

### A reduction law with an empty case

Let each partial carry maximum m, exponential sum z and unnormalized weighted vector u. For two nonempty partials take M as the greater maximum. Multiply each partial's z and u by exp(m minus M) using its own m, add corresponding terms, carry M forward, then divide the final vector by the final sum.

An empty partial is an explicit identity. Avoid subtracting two negative infinities. For an entirely masked row follow the model's declared behavior. Compare against unsplit FP64 attention on small ragged cases, including empty interior splits and near-tied scores. Fix partitioning and merge order for any mode promising batch-invariant results.

## Select GEMM by shape and reuse

Consider a BF16 projection with 4,096 input channels, 32 query and eight key/value heads of width 128. Concatenating Q, K and V gives 6,144 outputs. Let M count scheduled positions, K the input width and N the output width. The same weights drive one-position decode and large prefill batches.

### Bound the useful work first

For a cold, isolated matrix multiply, count one read of weights and inputs, one output write, no previous output and two operations per multiply-add. The minimum operand traffic is 2 × (KN + MK + MN) bytes. Useful arithmetic is 2MNK. Exclude padding and scratch. This bound applies at the memory level supplying those operands.

| Positions M | Useful GFLOP | Minimum traffic and intensity |
| --- | --- | --- |
| 1 | 0.0503 | 48.02 MiB at 1.00 FLOP/B |
| 16 | 0.8053 | 48.31 MiB at 15.90 FLOP/B |
| 128 | 6.4425 | 50.50 MiB at 121.66 FLOP/B |
| 2,048 | 103.0792 | 88.00 MiB at 1,117.09 FLOP/B |

For each device, compare intensity with sustained compute divided by sustained bandwidth for the selected precision and memory level. The ideal time floor uses the larger of work divided by applicable peak throughput and traffic divided by peak bandwidth. Repeat with rotating weights. Continually reusing one resident tensor may hide cold HBM reads.

### Two distinct searches

A 128-by-128 output tile yields only 48 tiles at M=1. Compare a narrow matrix-vector kernel and partitioning K into independent reductions against the tuned library. Include partial accumulation, determinism and extra scratch. For large M compare a deeper tiled pipeline and fused output stages. AMD describes splitting K for small-M BF16 projections in ATOM. [K17](https://rocm.blogs.amd.com/software-tools-optimization/atom-high-interactivity-mi355/README.html)

Check alignment after slicing. A BF16 subview offset by one element can reduce guaranteed 256-byte alignment to two. cuBLASLt's alignment preferences default to 256 bytes. Pass actual guarantees and recheck workspace and strides before choosing a variant. [K07](https://docs.nvidia.com/cuda/cublas/index.html)

## FP4 is a layout and a numerical contract

Two FP4 tensors can have identical payload bytes and decode to different values because their scale groups differ. Make `ModelSpec` describe the stored mathematical values. Make `ExecutionPlan` record physical packing, scale stride, swizzle, shard origin, padding and the activation quantizer separately.

### Account for scales on the contraction axis

For one 4,096-element weight row, both paths need 2,048 bytes of E2M1 payload. The following counts exclude alignment, tiling and tensor-wide metadata. [K08](https://developer.nvidia.com/blog/introducing-nvfp4-for-efficient-and-accurate-low-precision-inference/) [K09](https://rocm.blogs.amd.com/software-tools-optimization/kimi-k25-mxfp4-atom/README.html)

| Encoding | Local scales per row | Total over 6,144 rows |
| --- | --- | --- |
| NVFP4 | 256 E4M3 bytes per row, plus tensor-wide scaling | 13.5 MiB before the global scale |
| MXFP4 | 128 E8M0 bytes per row | 12.75 MiB |

For B300, the documented cuBLASLt FP4 path requires TN operands, compatible 16-byte alignment, FP32 compute, FP32 alpha and beta types and the supported scale mode. Allocate complete scale tiles and zero out-of-range scales for this path. A 128-by-4 tile of local scales covers 128 by 64 elements with 16-wide groups. Inside the tile, outer row 32 and inner group zero map to offset 4, while row-major indexing inside the same four-column tile gives 128. For a completely unswizzled tensor with 256 groups per row, the corresponding global row-major index is 8,192. Both offsets are in bounds. A bounds checker cannot detect the wrong layout. [K07](https://docs.nvidia.com/cuda/cublas/index.html)

The hipBLASLt 1.5 reference lists the 16-wide UE4M3 enum as unsupported. This applies to that library path. AMD documents a distinct MI355X implementation with static MXFP4 weight scales and dynamic activation quantization. Treat any requantization as a separately scored artifact. [K09](https://rocm.blogs.amd.com/software-tools-optimization/kimi-k25-mxfp4-atom/README.html) [K10](https://rocm.docs.amd.com/projects/hipBLASLt/en/latest/reference/datatypes.html)

For FlashInfer’s batch-invariant packed NVFP4 KV path, K scales stay linear while V scales can be linear or four-token interleaved. Include `v_sf_swizzled`, scale stride and packing revision in plan and cache identity. Check with distinct scales straddling a four-position boundary. A graph bound to the wrong scale convention can replay valid addresses and wrong values. [K13](https://docs.flashinfer.ai/api/attention.html)

### Three tests before measuring speed

Decode a scale ramp with one nonzero lane at each group edge. Repeat across tile row 31/32 and shard boundaries. A shard starting partway through a group must preserve the original scale and lane offset or refuse the direct path.

Invert every claimed lossless transformation and compare all logical payloads and scales. Then compare a projection against FP32 accumulation of the decoded operands. Finally score the changed precision against the approved model. This separates packing mistakes, arithmetic drift and model-quality loss.
