# Z.ai

## [GLM-5.4](glm-5.4/README.md)

The [native MXFP8 checkpoint](glm-5.4/README.md#parameters-and-storage) contains a 744.033B target including vision and a 9.953B NextN module. A shared middle block expands 78 stored layers into 106 target slots. Keep active estimates separate by counting convention.

[Compare all three GLM releases on MI355X](glm-5.4/serving.md) under KServe. The 22 references added on December 23 distinguish the dedicated GLM-5.4 images, GLM 5.3 expert quantization and Flash hybrid attention.

## [GLM 5.3](glm-5.3/README.md)
Approximately 743B main / 39B active; 753.33B including serialized MTP; MLA with DSA; native FP8 packaging

Publisher repository: `zai-org/GLM-5.3`, pinned at `ba32f8c19c8738e2c57c71798c601d477a7bf844`. The [architecture report](glm-5.3/architecture.md) explains the main/MTP accounting.

## [GLM 5.3 Flash](glm-5.3-flash/README.md)
Publisher headline 320B total / 18B active; metadata reports 321.32B; KDA + NoPE sparse MLA + mHC; multimodal

Publisher repository: `zai-org/GLM-5.3-Flash`, pinned at `46a050bec13002ad29ee795c16e61cf4fa3c4a9c`. See the [architecture report](glm-5.3-flash/architecture.md) for the rounded headline and checkpoint metadata scopes.

Quantized exports remain under the architecture’s original company. NVIDIA and RedHat are checkpoint exporters, not a second invented model family.
