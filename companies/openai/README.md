# OpenAI

## [gpt-oss-120b](gpt-oss-120b/README.md)

Mixture-of-Experts decoder with 116.83B total and 5.13B active parameters (arXiv 2508.10925, Table 1; the header census reproduces both). It has 36 layers that alternate a 128-token sliding window and full attention, with learned attention sinks. Attention is GQA with 64 query and 8 KV heads and head_dim 64. Each layer routes to 4 of 128 experts. The checkpoint holds 60.77 GiB of tensor data: native MXFP4 routed-expert weights (56.73 GiB including their UE8M0 scales) and BF16 for every other tensor. Context extends to 131,072 tokens with YaRN. Prompts must use the Harmony format.

Canonical repository: `openai/gpt-oss-120b`, pinned at `b5c939de8f754692c1647ca79fbf85e8c1e70f8a` on 2026-12-11. `RedHatAI/gpt-oss-120b` (`252afde33cb4`) is recorded as variant `redhat`: every file except `README.md` has the same Git/LFS object ID as the OpenAI pin. Three EAGLE3 drafters are recorded as additional artifacts. See the [source record](gpt-oss-120b/sources.md).

The family was reviewed by source inspection of vLLM v0.35.0 and SGLang v1.0.0 under the required KServe deployment layer. Nothing was loaded or measured on B300.
