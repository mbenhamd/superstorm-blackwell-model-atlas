# Fusion must preserve effects and replay

AMD's ATOM combines a tensor-parallel reduction, residual update, normalization and quantization. It removes the original reduction and produces the scale layout required by the consumer. AMD also reports correcting token coverage and terminal synchronization in a replay path. These are design constraints for any provider attempting the same fusion. [K17](https://rocm.blogs.amd.com/software-tools-optimization/atom-high-interactivity-mi355/README.html)

## Validate a rewrite before admitting it

Assign each collective a stable logical ID. A fused region consumes that ID once and produces every externally observed value, including any residual required later. Preserve accumulator and rounding rules, normalization order, scale axes and alias restrictions. If an observer still needs the old residual, retain its storage or reject the rewrite. Compare the effective collective sequence on all participants.

Run a two-rank fixture with deliberately unequal partial values and a nonzero residual. Inspect the residual before normalization. A duplicate all-reduce can be hard to detect after normalization largely removes a common magnitude error. ATOM describes a 128 KiB one-stage threshold. At BF16 width 4,096, 15, 16 and 17 rows carry 120, 128 and 136 KiB respectively before padding. Test all three and record the actual route. [K17](https://rocm.blogs.amd.com/software-tools-optimization/atom-high-interactivity-mi355/README.html)

## A graph needs more than a batch key

Use the [capture decision](segmented-graphs.md) to compare eager, segmented and full execution after checking these invariants.

FlashInfer 0.7.7 documents that even a fixed FA2 split size can yield varying launch counts as KV lengths change. In its XQA path, queries per request and block-table capacity constrain replay. CUDA requires captured side streams to rejoin the origin. HIP bans implicitly synchronizing default-stream operations during capture. [K13](https://docs.flashinfer.ai/api/attention.html) [K14](https://docs.nvidia.com/cuda/cuda-programming-guide/04-special-topics/cuda-graphs.html) [K15](https://rocm.docs.amd.com/projects/HIP/en/latest/how-to/hip_runtime_api/hipgraph.html)

Bind a graph instance to a plan revision, topology, shape envelope, split schedule, pointer bindings and collective sequence. Within that envelope, copy row descriptors to a free graph slot and order replay after the copy. A slot remains busy until all consumers, including result copies, retire. Padded rows cannot write live state, sample or issue extra collectives. When mixing heterogeneous SLO classes under speculation, keep uniform draft width inside captured draft graphs and apply per-row verification selection only within pre-captured verification buckets ([AdaServe](https://arxiv.org/abs/2501.12162) [F11](https://arxiv.org/abs/2501.12162)) rather than emitting dynamic per-step tensor shapes that break capture.

**Falsification case.** Keep batch size fixed, grow a row one token beyond page-table capacity and change the verifier length, then supply heterogeneous accepted draft counts across concurrent rows (`(0, 3, 1, 2)` as in [check_speculation_policy.py](../../tests/check_speculation_policy.py) [F10](https://arxiv.org/abs/2510.22876)). Select a compatible prevalidated instance or switch the entire affected group to eager execution before group authorization. For a changed plan, close any prepared issue and obtain the release proof before spending its credits under a fresh issue. Reject if either path changes outputs, advances ragged row offsets uniformly, writes a stale slot or exceeds its declared workspace.
