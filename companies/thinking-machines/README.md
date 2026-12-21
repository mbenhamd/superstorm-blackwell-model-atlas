# Thinking Machines Lab

## [Inkling · LightSeek MXFP4](inkling/README.md)

The full model has separate attention and expert settings. See the LightSeek export for the MI355X comparison.


## [Inkling 2 Mini](inkling-2-mini/README.md)
Multimodal looped MoE; 26.4B total / 3.4B active (~5.4B effective active across 3 core passes); 24 physical layers (6 prelude + 12 looped core × 3 + 6 coda = 48 logical layer visits); 20 sliding-window (1,024) + 4 global layers; 128 routed experts (top-8, 0 shared); mixed NVFP4/MXFP8 native checkpoint with bundled 3-layer DSpark draft.

Canonical repository: `thinkingmachines/Inkling-2-Mini`. Publisher card, configuration, quantization map and file tree were verified at immutable revision `fcd43a4241eb71e9f56f5f4d4bb125438cc613d9` on 2026-12-09 UTC; see the [source record](inkling-2-mini/sources.md).
