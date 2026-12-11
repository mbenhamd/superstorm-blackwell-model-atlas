# Artificial Analysis Intelligence Index v5.0, v5.0.1 and v5.0.2

**December 9, 2026 (UTC).** Artificial Analysis now serves **Intelligence Index v5.0.2** (rolled out **2026-11-24** per AA changelog), which upgrades `Terminal-Bench 4.0` to **`Terminal-Bench 4.1`** (same 66 tasks with updated verifiers, 10% weight unchanged) and regrades **`FrontierCode-AA 2.0`** with Cognition's updated trajectory scanner and LLM judge review (15% weight unchanged). All **26 tracked releases** (**14 catalog families** and **12 frontier reference releases**, **76 effort variants**) were captured live on December 9 under **v5.0.2**, while historical November 20 **v5.0.1** and archived **v5.0** values remain preserved in separate columns without mixing denominators. Thirteen of the fourteen catalog families have a published v5.0.2 composite (**DeepSeek V4 Flash 0731** still lacks one). **Kimi K3.1 Pro (Max)** leads catalog variants at **46.554** (`+0.101` vs v5.0.1), followed by **DeepSeek V4.1 Flash 1017 (Max)** at **32.404** and **GLM-5.3 (Max)** at **31.552**. The two new December 9 catalog families score **24.715** for **Qwen4 35B A3B (Xhigh)** and **20.132** for **Inkling 2 Mini**. Among the selected proprietary references, **Claude Fable 5.2 (Max, Default Fallback)** leads at **64.766**. [AA methodology](https://artificialanalysis.ai/methodology/intelligence-benchmarking) · [AA changelog](https://artificialanalysis.ai/changelog) · [AA leaderboard](https://artificialanalysis.ai/evaluations/artificial-analysis-intelligence-index)

**December 11, 2026 (UTC).** Live captures of the methodology page (`D11-AA-METHOD`), changelog (`D11-AA-CHANGELOG`) and leaderboard (`D11-AA-LEADERBOARD`) show that v5.0.2 is still current, with unchanged weights. Four catalog releases are added: [Nemotron 3 Super 120B A12B](../companies/nvidia/nemotron-3-super-120b-a12b/README.md) (no composite in v5.0, v5.0.1 or v5.0.2; AA marks it deprecated to `nemotron-3-5-super-vl`, which is not a catalog family), [Nemotron 3 Ultra 550B A55B](../companies/nvidia/nemotron-3-ultra-550b-a55b/README.md) (`11.759`), [gpt-oss-120b](../companies/openai/gpt-oss-120b/README.md) (High `3.820`; Low unscored) and [Mistral Small 4](../companies/mistral-ai/mistral-small-4/README.md) (Reasoning `4.297`; Non-reasoning unscored). On 2026-12-10 AA added three [Qwen4 35B A3B](../companies/alibaba-qwen/qwen4-35b-a3b/README.md) variants: High `22.938`, Low `22.826` and Non-reasoning `13.695`; Xhigh stays `24.715`. Coverage is now **30 releases** (18 catalog, 12 frontier reference) and **85 effort variants**, of which 79 have a published composite. The four new releases predate November 20, so their v5.0 and v5.0.1 values come from Internet Archive captures named in the [index catalog](../catalog/aa-intelligence-index.json).

The **85 effort variants** (76 on December 9) below describe AA's evaluated endpoints. Use the [index catalog](../catalog/aa-intelligence-index.json) for all ten component scores, reconstruction residuals, and source IDs of each variant. Each entry in the [model catalog](../catalog/models.json) carries its applicable effort variants and highest published v5.0.2 composite. AA does not identify the evaluated weight revision, precision or KServe deployment.

## Definition (v5.0.2)

The AA Intelligence Index is a 0–100 weighted average of nine evaluations in four equally weighted categories (25% each). AA runs each effort setting (Low, Medium, High, Xhigh, Max, or non-reasoning) as a separate entry. All **73** variants with a December 9 v5.0.2 composite have all ten component scores; the **3** incomplete variants (`kimi-k3`, `deepseek-v4-flash`, `gemma-4-31b-non-reasoning`) have a null composite. [D09-AA-METHOD](https://artificialanalysis.ai/methodology/intelligence-benchmarking)

| Category (25% each) | Evaluation | Index weight | Scoring used in v5.0.2 |
| --- | --- | ---: | --- |
| Knowledge Work | AA-Briefcase v1.1 | 15% | Combined Elo; index uses clamp((Elo - 500) / 2000) on the Elo frozen at model addition |
| Knowledge Work | AutomationBench-AA | 5% | Objective completion; zero credit on guardrail violation |
| Knowledge Work | GDP.pdf | 5% | All-pass over 100 tasks x 5 repeats |
| Coding | FrontierCode-AA 2.0 | 15% | AA runs Cognition's 132 tasks three times with Stirrup and a GPT-6 Luna (medium) judge; regraded in v5.0.2 with Cognition's updated trajectory scanner and LLM judge review. A failed blocking check or a flagged solution lookup scores zero. |
| Coding | Terminal-Bench 4.1 | 10% | Test-suite pass@1, 66 tasks x 3; updated verifiers replacing Terminal-Bench 4.0 in v5.0.2 |
| Science | Terminal-Bench-Science 0.1 | 15% | Test-suite pass@1, 70 tasks x 3 |
| Science | CritPt v2 (Hard Subset) | 10% | Official grading server, pass@1, 40 problems x 5; regraded in v5.0.1 |
| General | AA-Omniscience v1.1 accuracy | 10% | Proportion correct |
| General | AA-Omniscience v1.1 non-hallucination | 5% | Index uses 1 - hallucination rate |
| General | HLE-Diamond | 10% | Equality-checker LLM, pass@1, 1,000 questions |

### Version boundary

| Version | Effective | Change | Evidence |
| --- | --- | --- | --- |
| v4.3.2 | Until late October 2026 | Prior composition (GDPval-AA, SciCode, AA-LCR, HLE and others) | Leaderboard capture 2026-10-28T01:03:49Z still labelled v4.3.2. [AA-WB-II-20261028](https://web.archive.org/web/20261028010349id_/https://artificialanalysis.ai/evaluations/artificial-analysis-intelligence-index) |
| v5.0 | 27 Oct 2026 → 3 Nov 2026 | Added HLE-Diamond, Terminal-Bench-Science and FrontierCode-AA 2.0; GDP.pdf to 5%; CritPt → CritPt v2 Hard; removed GDPval-AA, SciCode, AA-LCR and HLE; AA-Omniscience v1.1; 4 × 25% categories | AA changelog dates v5.0 to 27 Oct; archived captures 2026-10-29T01:01:15Z through 2026-11-03T19:33:41Z. [AA-HOME](https://artificialanalysis.ai/#intelligence-category-tabs) [AA-WB-II-20261029](https://web.archive.org/web/20261029010115id_/https://artificialanalysis.ai/evaluations/artificial-analysis-intelligence-index) |
| v5.0.1 | 3 Nov 2026 → 24 Nov 2026 | CritPt v2 regraded for all models with grading-robustness improvements from the CritPt authors; weights unchanged | November 6 and November 20 captures report v5.0.1; superseded by v5.0.2 on 24 Nov. [AA-II-METHOD](https://artificialanalysis.ai/methodology/intelligence-benchmarking) |
| **v5.0.2** | **24 Nov 2026 → current (Dec 9 capture)** | **Terminal-Bench 4.1 replaces Terminal-Bench 4.0 (same 66 tasks, updated verifiers); FrontierCode-AA 2.0 regraded with Cognition's updated trajectory scanner and LLM judge review; weights unchanged** | Live methodology, changelog (`dateLa: 2026-11-24`), leaderboard and all 26 release pages captured 2026-12-09 UTC. [D09-AA-METHOD](https://artificialanalysis.ai/methodology/intelligence-benchmarking) · [D09-AA-CHANGELOG](https://artificialanalysis.ai/changelog) · [D09-AA-LEADERBOARD](https://artificialanalysis.ai/evaluations/artificial-analysis-intelligence-index) |

Never compare a v5.0.2 composite directly against a historical v5.0.1 or v5.0 number as if on an identical denominator. The tables below place all three versions side-by-side for transparency.

## December 9 additions: full v5.0.2 component breakdown

| Component (weight) | [Inkling 2 Mini](../companies/thinking-machines/inkling-2-mini/README.md) (`inkling-2-mini`) | [Qwen4 35B A3B](../companies/alibaba-qwen/qwen4-35b-a3b/README.md) (`qwen4-35b-a3b`, Xhigh) |
| --- | ---: | ---: |
| **Published AA v5.0.2 composite** | **20.132** (`20.1315214698783`) | **24.715** (`24.714610711491`) |
| AA-Briefcase v1.1 (15%) | Elo `1263.39` (`38.17%`) | Elo `1485.08` (`49.25%`) |
| AutomationBench-AA (5%) | `41.80%` (`0.4180`) | `57.89%` (`0.5789`) |
| GDP.pdf (5%) | `16.80%` (`0.1680`) | `15.60%` (`0.1560`) |
| FrontierCode-AA 2.0 (15%) | `15.10%` (`0.1510`) | `16.06%` (`0.1606`) |
| Terminal-Bench 4.1 (10%) | `5.56%` (`0.0556`) | `21.21%` (`0.2121`) |
| Terminal-Bench-Science 0.1 (15%) | `1.43%` (`0.0143`) | `5.24%` (`0.0524`) |
| CritPt v2 (Hard Subset) (10%) | `17.00%` (`0.1700`) | `13.50%` (`0.1350`) |
| AA-Omniscience v1.1 accuracy (10%) | `20.53%` (`0.2053`) | `18.93%` (`0.1893`) |
| AA-Omniscience v1.1 non-hallucination (5%) | `63.38%` (`0.6338`) | `79.56%` (`0.7956`) |
| HLE-Diamond (10%) | `15.20%` (`0.1520`) | `11.10%` (`0.1110`) |
| Reconstructed composite / residual | `20.133` (`-0.002`) | `24.709` (`+0.005`) |

Note the complementary profile: **Qwen4 35B A3B (Xhigh)** leads on agentic/terminal and enterprise automation tasks (`Terminal-Bench 4.1` `21.21%` vs `5.56%`, `AutomationBench-AA` `57.89%` vs `41.80%`, `AA-Briefcase` Elo `1485.08` vs `1263.39`, and non-hallucination `79.56%` vs `63.38%`), while **Inkling 2 Mini** leads on reasoning-dense `HLE-Diamond` (`15.20%` vs `11.10%`), `CritPt v2 Hard` (`17.00%` vs `13.50%`), `GDP.pdf` (`16.80%` vs `15.60%`), and `AA-Omniscience` raw accuracy (`20.53%` vs `18.93%`). Both pages carry a single evaluated variant as of December 9 (`inkling-2-mini-AA-V502`, `qwen4-35b-a3b-AA-V502`).

## Catalog families (18 families · 32 effort variants)

| Release | AA variant | Effort | v5.0 | v5.0.1 | **v5.0.2** | Coverage note | Current score source |
| --- | --- | --- | ---: | ---: | ---: | --- | --- |
| [Kimi K3](../companies/moonshot-ai/kimi-k3/README.md) | `kimi-k3-low` | low | 17.419 | 17.419 | **17.419** |  | [AA model page](https://artificialanalysis.ai/models/kimi-k3-low) |
| [Kimi K3](../companies/moonshot-ai/kimi-k3/README.md) | `kimi-k3` | max | null | null | **null** | Missing FrontierCode-AA 2.0, AA-Omniscience v1.1 accuracy, AA-Omniscience v1.1 non-hallucination | [AA model page](https://artificialanalysis.ai/models/kimi-k3) |
| [Kimi K3.1 Pro](../companies/moonshot-ai/kimi-k3.1-pro/README.md) | `kimi-k3-1-pro` | max | 46.003 | 46.453 | **46.554** |  | [AA model page](https://artificialanalysis.ai/models/kimi-k3-1-pro) |
| [GLM-5.3](../companies/z-ai/glm-5.3/README.md) | `glm-5-3` | max | 31.653 | 31.653 | **31.552** | AA marks deprecated → `glm-5-4` | [AA model page](https://artificialanalysis.ai/models/glm-5-3) |
| [GLM-5.3](../companies/z-ai/glm-5.3/README.md) | `glm-5-3-low` | low | 23.058 | 23.108 | **23.108** | AA marks deprecated → `glm-5-4` | [AA model page](https://artificialanalysis.ai/models/glm-5-3-low) |
| [GLM-5.3-Flash](../companies/z-ai/glm-5.3-flash/README.md) | `glm-5-3-flash` | max (`GLM-5.3-Flash (Max)`) | 27.754 | 27.804 | **27.743** |  | [AA model page](https://artificialanalysis.ai/models/glm-5-3-flash) |
| [DeepSeek V4 Flash 0731](../companies/deepseek/deepseek-v4-flash-0731/README.md) | `deepseek-v4-flash` | max | null | null | **null** | Missing FrontierCode-AA 2.0, Terminal-Bench-Science 0.1, CritPt v2 (Hard Subset), AA-Omniscience v1.1 accuracy, AA-Omniscience v1.1 non-hallucination, HLE-Diamond | [AA model page](https://artificialanalysis.ai/models/deepseek-v4-flash) |
| [DeepSeek V4.1 Flash 1017](../companies/deepseek/deepseek-v4.1-flash-1017/README.md) | `deepseek-v4-1-flash-1017` | max | 32.490 | 32.590 | **32.404** |  | [AA model page](https://artificialanalysis.ai/models/deepseek-v4-1-flash-1017) |
| [DeepSeek V4.1 Flash 1017](../companies/deepseek/deepseek-v4.1-flash-1017/README.md) | `deepseek-v4-1-flash-1017-high` | high | 28.544 | 28.644 | **28.745** |  | [AA model page](https://artificialanalysis.ai/models/deepseek-v4-1-flash-1017-high) |
| [DeepSeek V4.1 Flash 1017](../companies/deepseek/deepseek-v4.1-flash-1017/README.md) | `deepseek-v4-1-flash-1017-non-reasoning` | non-reasoning | 18.513 | 18.513 | **18.513** |  | [AA model page](https://artificialanalysis.ai/models/deepseek-v4-1-flash-1017-non-reasoning) |
| [Qwen3.8 27B](../companies/alibaba-qwen/qwen3.8-27b/README.md) | `qwen3-8-27b` | xhigh | 20.107 | 20.107 | **20.107** | AA marks deprecated → `qwen4-35b-a3b` | [AA model page](https://artificialanalysis.ai/models/qwen3-8-27b) |
| [Qwen3.8 27B](../companies/alibaba-qwen/qwen3.8-27b/README.md) | `qwen3-8-27b-medium` | medium | 17.483 | 17.483 | **17.502** |  | [AA model page](https://artificialanalysis.ai/models/qwen3-8-27b-medium) |
| [Qwen3.8 27B](../companies/alibaba-qwen/qwen3.8-27b/README.md) | `qwen3-8-27b-low` | low | 15.685 | 15.685 | **15.685** |  | [AA model page](https://artificialanalysis.ai/models/qwen3-8-27b-low) |
| [Qwen3.8 27B](../companies/alibaba-qwen/qwen3.8-27b/README.md) | `qwen3-8-27b-non-reasoning` | non-reasoning | 10.032 | 10.032 | **10.032** |  | [AA model page](https://artificialanalysis.ai/models/qwen3-8-27b-non-reasoning) |
| [Qwen3.8-Flash-Next](../companies/alibaba-qwen/qwen3.8-flash-next/README.md) | `qwen3-8-flash-next` | reasoning, no effort setting | null | 28.575 | **28.474** |  | [AA model page](https://artificialanalysis.ai/models/qwen3-8-flash-next) |
| [Gemma 4 31B](../companies/google/gemma-4-31b-it/README.md) | `gemma-4-31b` | reasoning, no effort setting | null | 4.384 | **4.384** |  | [AA model page](https://artificialanalysis.ai/models/gemma-4-31b) |
| [Gemma 4 31B](../companies/google/gemma-4-31b-it/README.md) | `gemma-4-31b-non-reasoning` | non-reasoning | null | null | **null** | Missing AA-Briefcase v1.1, AutomationBench-AA, GDP.pdf, FrontierCode-AA 2.0, Terminal-Bench 4.1, Terminal-Bench-Science 0.1, CritPt v2 (Hard Subset), AA-Omniscience v1.1 accuracy, AA-Omniscience v1.1 non-hallucination, HLE-Diamond | [AA model page](https://artificialanalysis.ai/models/gemma-4-31b-non-reasoning) |
| [Mistral Medium 3.5](../companies/mistral-ai/mistral-medium-3.5/README.md) | `mistral-medium-3-5` | high | null | 4.645 | **4.645** |  | [AA model page](https://artificialanalysis.ai/models/mistral-medium-3-5) |
| [Mistral Large 4](../companies/mistral-ai/mistral-large-4/README.md) | `mistral-large-4` | high | 26.025 | 26.125 | **26.125** |  | [AA model page](https://artificialanalysis.ai/models/mistral-large-4) |
| [Mistral Large 4](../companies/mistral-ai/mistral-large-4/README.md) | `mistral-large-4-medium` | medium | 23.078 | 23.128 | **23.077** |  | [AA model page](https://artificialanalysis.ai/models/mistral-large-4-medium) |
| [Muse Glimmer](../companies/meta/muse-glimmer-30b/README.md) | `muse-glimmer` | high | 6.341 | 6.341 | **6.310** |  | [AA model page](https://artificialanalysis.ai/models/muse-glimmer) |
| [Inkling 2 Mini](../companies/thinking-machines/inkling-2-mini/README.md) | `inkling-2-mini` | reasoning, no effort setting | — | — | **20.132** | Post-Nov-20 release (v5.0.2 only) | [AA model page](https://artificialanalysis.ai/models/inkling-2-mini) |
| [Qwen4 35B A3B](../companies/alibaba-qwen/qwen4-35b-a3b/README.md) | `qwen4-35b-a3b` | xhigh | — | — | **24.715** | Post-Nov-20 release (v5.0.2 only) | [AA model page](https://artificialanalysis.ai/models/qwen4-35b-a3b) |
| [Qwen4 35B A3B](../companies/alibaba-qwen/qwen4-35b-a3b/README.md) | `qwen4-35b-a3b-high` | high | — | — | **22.938** | Post-Nov-20 release (v5.0.2 only) | [AA release page](https://artificialanalysis.ai/models/qwen4-35b-a3b) |
| [Qwen4 35B A3B](../companies/alibaba-qwen/qwen4-35b-a3b/README.md) | `qwen4-35b-a3b-low` | low | — | — | **22.826** | Post-Nov-20 release (v5.0.2 only) | [AA release page](https://artificialanalysis.ai/models/qwen4-35b-a3b) |
| [Qwen4 35B A3B](../companies/alibaba-qwen/qwen4-35b-a3b/README.md) | `qwen4-35b-a3b-non-reasoning` | non-reasoning | — | — | **13.695** | Post-Nov-20 release (v5.0.2 only) | [AA release page](https://artificialanalysis.ai/models/qwen4-35b-a3b) |
| [Nemotron 3 Super 120B A12B](../companies/nvidia/nemotron-3-super-120b-a12b/README.md) | `nvidia-nemotron-3-super-120b-a12b` | reasoning, no effort setting | null | null | **null** | Missing FrontierCode-AA 2.0, Terminal-Bench-Science 0.1, CritPt v2 (Hard Subset), AA-Omniscience v1.1 accuracy, AA-Omniscience v1.1 non-hallucination; AA marks deprecated → `nemotron-3-5-super-vl` | [AA model page](https://artificialanalysis.ai/models/nvidia-nemotron-3-super-120b-a12b) |
| [Nemotron 3 Ultra 550B A55B](../companies/nvidia/nemotron-3-ultra-550b-a55b/README.md) | `nvidia-nemotron-3-ultra-550b-a55b` | reasoning, no effort setting | 11.759 | 11.759 | **11.759** |  | [AA release page](https://artificialanalysis.ai/models/nemotron-3-ultra-550b-a55b) |
| [gpt-oss-120b](../companies/openai/gpt-oss-120b/README.md) | `gpt-oss-120b` | high | null | 3.820 | **3.820** |  | [AA model page](https://artificialanalysis.ai/models/gpt-oss-120b) |
| [gpt-oss-120b](../companies/openai/gpt-oss-120b/README.md) | `gpt-oss-120b-low` | low | null | null | **null** | Missing AA-Briefcase v1.1, AutomationBench-AA, GDP.pdf, FrontierCode-AA 2.0, Terminal-Bench 4.1, Terminal-Bench-Science 0.1, CritPt v2 (Hard Subset), AA-Omniscience v1.1 accuracy, AA-Omniscience v1.1 non-hallucination, HLE-Diamond | [AA release page](https://artificialanalysis.ai/models/gpt-oss-120b) |
| [Mistral Small 4](../companies/mistral-ai/mistral-small-4/README.md) | `mistral-small-4` | reasoning, no effort setting | 4.297 | 4.297 | **4.297** |  | [AA model page](https://artificialanalysis.ai/models/mistral-small-4) |
| [Mistral Small 4](../companies/mistral-ai/mistral-small-4/README.md) | `mistral-small-4-non-reasoning` | non-reasoning | null | null | **null** | Missing AA-Briefcase v1.1, AutomationBench-AA, GDP.pdf, FrontierCode-AA 2.0, Terminal-Bench 4.1, Terminal-Bench-Science 0.1, CritPt v2 (Hard Subset), AA-Omniscience v1.1 accuracy, AA-Omniscience v1.1 non-hallucination, HLE-Diamond | [AA release page](https://artificialanalysis.ai/models/mistral-small-4) |

## Frontier reference releases (12 releases · 53 effort variants)

All twelve proprietary reference releases retain their historical v5.0 / v5.0.1 values alongside live December 9 **v5.0.2** captures. The three highest distinct releases under v5.0.2 remain **Claude Fable 5.2 (Max, Default Fallback)** at **64.766**, **GPT-6.2 Astra (Max)** at **62.189**, and **Gemini 4 Neon (Xhigh)** at **61.550**. All Claude rows use AA's **Default Fallback** setting.

| Release | AA variant | Effort | v5.0 | v5.0.1 | **v5.0.2** | Current score source |
| --- | --- | --- | ---: | ---: | ---: | --- |
| Claude Opus 5.5 | `claude-opus-5-5` | max | 58.406 | 59.106 | **59.125** | [AA model page](https://artificialanalysis.ai/models/claude-opus-5-5) |
| Claude Opus 5.5 | `claude-opus-5-5-xhigh` | xhigh | 56.995 | 57.445 | **57.515** | [AA model page](https://artificialanalysis.ai/models/claude-opus-5-5-xhigh) |
| Claude Opus 5.5 | `claude-opus-5-5-high` | high | 51.686 | 51.836 | **51.785** | [AA model page](https://artificialanalysis.ai/models/claude-opus-5-5-high) |
| Claude Opus 5.5 | `claude-opus-5-5-medium` | medium | 48.058 | 48.208 | **48.259** | [AA model page](https://artificialanalysis.ai/models/claude-opus-5-5-medium) |
| Claude Opus 5.5 | `claude-opus-5-5-low` | low | 34.503 | 34.753 | **34.753** | [AA model page](https://artificialanalysis.ai/models/claude-opus-5-5-low) |
| Claude Fable 5.1 | `claude-fable-5-1-xhigh` | xhigh | 49.672 | 50.022 | **50.041** | [AA model page](https://artificialanalysis.ai/models/claude-fable-5-1-xhigh) |
| Claude Fable 5.1 | `claude-fable-5-1` | max | 49.010 | 49.160 | **49.278** | [AA model page](https://artificialanalysis.ai/models/claude-fable-5-1) |
| Claude Fable 5.1 | `claude-fable-5-1-high` | high | 47.025 | 47.175 | **47.175** | [AA model page](https://artificialanalysis.ai/models/claude-fable-5-1-high) |
| Claude Fable 5.1 | `claude-fable-5-1-medium` | medium | 42.972 | 43.172 | **43.222** | [AA model page](https://artificialanalysis.ai/models/claude-fable-5-1-medium) |
| Claude Fable 5.1 | `claude-fable-5-1-low` | low | 38.484 | 38.684 | **38.684** | [AA model page](https://artificialanalysis.ai/models/claude-fable-5-1-low) |
| Claude Sonnet 5.5 | `claude-sonnet-5-5` | max | 54.241 | 54.541 | **54.728** | [AA model page](https://artificialanalysis.ai/models/claude-sonnet-5-5) |
| Claude Sonnet 5.5 | `claude-sonnet-5-5-xhigh` | xhigh | 49.574 | 49.924 | **49.874** | [AA model page](https://artificialanalysis.ai/models/claude-sonnet-5-5-xhigh) |
| Claude Sonnet 5.5 | `claude-sonnet-5-5-high` | high | 41.115 | 41.515 | **41.484** | [AA model page](https://artificialanalysis.ai/models/claude-sonnet-5-5-high) |
| Claude Sonnet 5.5 | `claude-sonnet-5-5-medium` | medium | 30.320 | 30.820 | **30.870** | [AA model page](https://artificialanalysis.ai/models/claude-sonnet-5-5-medium) |
| Claude Sonnet 5.5 | `claude-sonnet-5-5-low` | low | 25.300 | 25.650 | **25.599** | [AA model page](https://artificialanalysis.ai/models/claude-sonnet-5-5-low) |
| GPT-6 Astra | `gpt-6-astra` | max | 56.854 | 56.854 | **56.854** | [AA model page](https://artificialanalysis.ai/models/gpt-6-astra) |
| GPT-6 Astra | `gpt-6-astra-xhigh` | xhigh | 55.256 | 55.306 | **55.356** | [AA model page](https://artificialanalysis.ai/models/gpt-6-astra-xhigh) |
| GPT-6 Astra | `gpt-6-astra-high` | high | 54.850 | 54.850 | **54.900** | [AA model page](https://artificialanalysis.ai/models/gpt-6-astra-high) |
| GPT-6 Astra | `gpt-6-astra-medium` | medium | 51.455 | 51.555 | **51.706** | [AA model page](https://artificialanalysis.ai/models/gpt-6-astra-medium) |
| GPT-6 Astra | `gpt-6-astra-low` | low | 43.035 | 43.335 | **43.486** | [AA model page](https://artificialanalysis.ai/models/gpt-6-astra-low) |
| GPT-6.1 Sol | `gpt-6-1-sol` | max | 54.509 | 54.609 | **54.659** | [AA model page](https://artificialanalysis.ai/models/gpt-6-1-sol) |
| GPT-6.1 Sol | `gpt-6-1-sol-xhigh` | xhigh | 52.308 | 52.458 | **52.408** | [AA model page](https://artificialanalysis.ai/models/gpt-6-1-sol-xhigh) |
| GPT-6.1 Sol | `gpt-6-1-sol-high` | high | 50.229 | 50.329 | **50.279** | [AA model page](https://artificialanalysis.ai/models/gpt-6-1-sol-high) |
| GPT-6.1 Sol | `gpt-6-1-sol-medium` | medium | 46.147 | 46.347 | **46.347** | [AA model page](https://artificialanalysis.ai/models/gpt-6-1-sol-medium) |
| GPT-6.1 Sol | `gpt-6-1-sol-low` | low | 34.503 | 34.803 | **34.803** | [AA model page](https://artificialanalysis.ai/models/gpt-6-1-sol-low) |
| Gemini 4 Carbon | `gemini-4-carbon` | high | 59.426 | 60.026 | **60.127** | [AA model page](https://artificialanalysis.ai/models/gemini-4-carbon) |
| Gemini 4 Carbon | `gemini-4-carbon-medium` | medium | 57.709 | 58.259 | **58.360** | [AA model page](https://artificialanalysis.ai/models/gemini-4-carbon-medium) |
| Gemini 4 Carbon | `gemini-4-carbon-low` | low | 53.721 | 54.221 | **54.170** | [AA model page](https://artificialanalysis.ai/models/gemini-4-carbon-low) |
| Gemini 4 Argon | `gemini-4-argon` | high | 50.412 | 50.412 | **50.513** | [AA model page](https://artificialanalysis.ai/models/gemini-4-argon) |
| Gemini 4 Argon | `gemini-4-argon-medium` | medium | null | 47.604 | **47.705** | [AA model page](https://artificialanalysis.ai/models/gemini-4-argon-medium) |
| Claude Fable 5.2 | `claude-fable-5-2` | max | null | 64.564 | **64.766** | [AA model page](https://artificialanalysis.ai/models/claude-fable-5-2) |
| Claude Fable 5.2 | `claude-fable-5-2-xhigh` | xhigh | null | 62.217 | **62.217** | [AA model page](https://artificialanalysis.ai/models/claude-fable-5-2-xhigh) |
| Claude Fable 5.2 | `claude-fable-5-2-high` | high | null | 61.822 | **61.872** | [AA model page](https://artificialanalysis.ai/models/claude-fable-5-2-high) |
| Claude Fable 5.2 | `claude-fable-5-2-medium` | medium | null | 56.408 | **56.322** | [AA model page](https://artificialanalysis.ai/models/claude-fable-5-2-medium) |
| Claude Fable 5.2 | `claude-fable-5-2-low` | low | null | 53.925 | **53.892** | [AA model page](https://artificialanalysis.ai/models/claude-fable-5-2-low) |
| GPT-6.2 Astra | `gpt-6-2-astra` | max | null | 62.139 | **62.189** | [AA model page](https://artificialanalysis.ai/models/gpt-6-2-astra) |
| GPT-6.2 Astra | `gpt-6-2-astra-xhigh` | xhigh | null | 61.560 | **61.762** | [AA model page](https://artificialanalysis.ai/models/gpt-6-2-astra-xhigh) |
| GPT-6.2 Astra | `gpt-6-2-astra-high` | high | null | 60.088 | **60.290** | [AA model page](https://artificialanalysis.ai/models/gpt-6-2-astra-high) |
| GPT-6.2 Astra | `gpt-6-2-astra-medium` | medium | null | 56.999 | **57.049** | [AA model page](https://artificialanalysis.ai/models/gpt-6-2-astra-medium) |
| GPT-6.2 Astra | `gpt-6-2-astra-low` | low | null | 45.650 | **45.650** | [AA model page](https://artificialanalysis.ai/models/gpt-6-2-astra-low) |
| GPT-6.2 Sol | `gpt-6-2-sol` | max | null | 57.258 | **57.258** | [AA model page](https://artificialanalysis.ai/models/gpt-6-2-sol) |
| GPT-6.2 Sol | `gpt-6-2-sol-xhigh` | xhigh | null | 55.735 | **55.634** | [AA model page](https://artificialanalysis.ai/models/gpt-6-2-sol-xhigh) |
| GPT-6.2 Sol | `gpt-6-2-sol-high` | high | null | 54.890 | **54.839** | [AA model page](https://artificialanalysis.ai/models/gpt-6-2-sol-high) |
| GPT-6.2 Sol | `gpt-6-2-sol-medium` | medium | null | 52.678 | **52.425** | [AA model page](https://artificialanalysis.ai/models/gpt-6-2-sol-medium) |
| GPT-6.2 Sol | `gpt-6-2-sol-low` | low | null | 40.553 | **40.553** | [AA model page](https://artificialanalysis.ai/models/gpt-6-2-sol-low) |
| Gemini 4 Hydrogen | `gemini-4-hydrogen` | xhigh | null | 53.919 | **54.071** | [AA model page](https://artificialanalysis.ai/models/gemini-4-hydrogen) |
| Gemini 4 Hydrogen | `gemini-4-hydrogen-high` | high | null | 50.787 | **50.989** | [AA model page](https://artificialanalysis.ai/models/gemini-4-hydrogen-high) |
| Gemini 4 Hydrogen | `gemini-4-hydrogen-medium` | medium | null | 41.233 | **41.132** | [AA model page](https://artificialanalysis.ai/models/gemini-4-hydrogen-medium) |
| Gemini 4 Hydrogen | `gemini-4-hydrogen-low` | low | null | 26.894 | **26.894** | [AA model page](https://artificialanalysis.ai/models/gemini-4-hydrogen-low) |
| Gemini 4 Neon | `gemini-4-neon` | xhigh | null | 61.398 | **61.550** | [AA model page](https://artificialanalysis.ai/models/gemini-4-neon) |
| Gemini 4 Neon | `gemini-4-neon-high` | high | null | 59.619 | **59.821** | [AA model page](https://artificialanalysis.ai/models/gemini-4-neon-high) |
| Gemini 4 Neon | `gemini-4-neon-medium` | medium | null | 54.862 | **54.913** | [AA model page](https://artificialanalysis.ai/models/gemini-4-neon-medium) |
| Gemini 4 Neon | `gemini-4-neon-low` | low | null | 44.083 | **44.083** | [AA model page](https://artificialanalysis.ai/models/gemini-4-neon-low) |

## AA category classifications (all 30 releases)

AA groups releases by weight availability, input modality and creator country. Its labels describe the release represented on the page; pinned repository licenses and engine integrations require separate verification.

| Release | AA open-weights category | AA licence name | AA input modalities | Creator country |
| --- | --- | --- | --- | --- |
| Kimi K3 | Open Weights (Commercial Use Restricted) | Kimi K3 License | text, image | CN |
| Kimi K3.1 Pro | Open Weights (Commercial Use Restricted) | Kimi K3.1-Pro Licence | text, image | CN |
| GLM-5.3 | Open Weights (Commercial Use Restricted) | GLM-5.3 License | text | CN |
| GLM-5.3-Flash | Open Weights | MIT | text, image | CN |
| DeepSeek V4 Flash 0731 | Open Weights | MIT | text | CN |
| DeepSeek V4.1 Flash 1017 | Open Weights | MIT | text, image | CN |
| Qwen3.8 27B | Open Weights | Apache 2.0 | text, image, video | CN |
| Qwen3.8-Flash-Next | Open Weights (Commercial Use Restricted) | Qwen Community License 1.0 | text, image, video | CN |
| Gemma 4 31B | Open Weights | Apache 2.0 | text, image, video | US |
| Mistral Medium 3.5 | Open Weights (Commercial Use Restricted) | Modified MIT License | text, image | FR |
| Mistral Large 4 | Open Weights (Commercial Use Restricted) | Mistral Ecosystem Open-Weight License | text, image | FR |
| Muse Glimmer | Open Weights | Apache 2.0 | text, image | US |
| Inkling 2 Mini | Open Weights | Apache 2.0 | text, image | US |
| Qwen4 35B A3B | Open Weights | Apache 2.0 | text, image, video | CN |
| Nemotron 3 Super 120B A12B | Open Weights | Nvidia Nemotron Open Model License | text | US |
| Nemotron 3 Ultra 550B A55B | Open Weights | OpenMDW | text | US |
| gpt-oss-120b | Open Weights | Apache 2.0 | text | US |
| Mistral Small 4 | Open Weights | Apache 2.0 | text, image | FR |
| Claude Opus 5.5 | Proprietary | — | text, image | US |
| Claude Fable 5.1 | Proprietary | — | text, image | US |
| Claude Sonnet 5.5 | Proprietary | — | text, image | US |
| GPT-6 Astra | Proprietary | — | text, image | US |
| GPT-6.1 Sol | Proprietary | — | text, image | US |
| Gemini 4 Carbon | Proprietary | — | text, image, video, speech | US |
| Gemini 4 Argon | Proprietary | — | text, image | US |
| Claude Fable 5.2 | Proprietary | — | text, image | US |
| GPT-6.2 Astra | Proprietary | — | text, image | US |
| GPT-6.2 Sol | Proprietary | — | text, image | US |
| Gemini 4 Hydrogen | Proprietary | — | text, image, video, speech | US |
| Gemini 4 Neon | Proprietary | — | text, image, video, speech | US |

## Lineage and interpretation

- **Compare effort within each release.** GLM-5.3 scores `23.108` at Low and `31.552` at Max under v5.0.2. Claude Fable 5.1 scores higher at Xhigh (`50.041`) than at Max (`49.278`). AA's effort names describe provider settings and do not establish a common token budget.
- **Kimi K3's headline describes Low effort.** Its `17.419` is the maximum over published variants; Max still lacks FrontierCode-AA 2.0 and both AA-Omniscience terms. Successor **Kimi K3.1 Pro** has its own separate Max record (`46.554` in v5.0.2).
- **AA deprecation links:** Kimi K3 → Kimi K3.1 Pro; DeepSeek V4 Flash 0731 → DeepSeek V4.1 Flash → DeepSeek V4.1 Flash 1017; Fable 5.1 → Fable 5.2; GPT-6 Astra → GPT-6.2 Astra; GPT-6.1 Sol → GPT-6.2 Sol.
- **Briefcase uses a frozen Elo.** Because AA freezes Briefcase Elo at model addition while model pages display live Elo, reconstructing published composites from displayed page fields leaves small residuals (up to `0.241` points on `qwen3-8-flash-next`, `-0.002` on `inkling-2-mini`, and `+0.005` on `qwen4-35b-a3b`).

## Two-pass review (December 9 v5.0.2 refresh)

**Source support.** All 26 live release pages, the v5.0.2 methodology page, the changelog, and the leaderboard were fetched directly from `artificialanalysis.ai` on 2026-12-09 UTC with SHA-256 digests and response byte lengths registered in [`evidence/sources.json`](../evidence/sources.json) (`D09-AA-*`, `inkling-2-mini-AA-V502`, `qwen4-35b-a3b-AA-V502`). Probe requests for additional effort suffixes on Inkling 2 Mini and Qwen4 35B A3B (`-high`, `-medium`, `-low`, `-non-reasoning`) all returned HTTP 404, confirming each currently publishes a single variant.

**Cross-checks.** Reconstructing all **73** published v5.0.2 composites from full-precision page fields using AA's exact weights yields a largest absolute residual of **`0.241`** points (`qwen3-8-flash-next`: published `28.474`, reconstructed `28.233`), explained by live vs frozen Briefcase Elo; `deepseek-v4-1-flash-1017` reconstructs to `0.000` residual (`32.404177` exact), `inkling-2-mini` to `-0.002` (`20.132` vs `20.133`), and `qwen4-35b-a3b` to `+0.005` (`24.715` vs `24.709`). All three null variants (`kimi-k3`, `deepseek-v4-flash`, `gemma-4-31b-non-reasoning`) remain incomplete and uncomputed. These are same-publisher arithmetic checks; the atlas has no independent execution of AA's suite.

## Applicability to the B300 / KServe target

Under v5.0.2, **Kimi K3.1 Pro (Max)** leads the open-weights catalog at **46.554**, followed by **DeepSeek V4.1 Flash 1017 (Max)** (**32.404**), **GLM-5.3 (Max)** (**31.552**), **Qwen3.8-Flash-Next** (**28.474**), **GLM-5.3-Flash (Max)** (**27.743**), **Mistral Large 4 (High)** (**26.125**), and **Qwen4 35B A3B (Xhigh)** (**24.715**), with **Inkling 2 Mini** (**20.132**) matching **Qwen3.8 27B (Xhigh)** (**20.107**) in the ~30B/TP1 tier. These scores inform model selection only: evaluating an exact FP8/NVFP4/MXFP4 export through KServe on B300 still requires pinned revision, precision, chat template, reasoning effort, and engine-level measurements in the execution repository.
