import type { PaperStudy } from "./readings/types"
import type { Citation } from "./types"
import kimiK3 from "../../companies/moonshot-ai/kimi-k3/architecture-reading.json"
import kimiK31Pro from "../../companies/moonshot-ai/kimi-k3.1-pro/architecture-reading.json"
import glm53 from "../../companies/z-ai/glm-5.3/architecture-reading.json"
import glm53Flash from "../../companies/z-ai/glm-5.3-flash/architecture-reading.json"
import deepseekV4Flash0731 from "../../companies/deepseek/deepseek-v4-flash-0731/architecture-reading.json"
import deepseekV41Flash1017 from "../../companies/deepseek/deepseek-v4.1-flash-1017/architecture-reading.json"
import qwen3827b from "../../companies/alibaba-qwen/qwen3.8-27b/architecture-reading.json"
import qwen38FlashNext from "../../companies/alibaba-qwen/qwen3.8-flash-next/architecture-reading.json"
import gemma431bIt from "../../companies/google/gemma-4-31b-it/architecture-reading.json"
import mistralMedium35 from "../../companies/mistral-ai/mistral-medium-3.5/architecture-reading.json"
import mistralLarge4 from "../../companies/mistral-ai/mistral-large-4/architecture-reading.json"
import museGlimmer30b from "../../companies/meta/muse-glimmer-30b/architecture-reading.json"
import inkling2Mini from "../../companies/thinking-machines/inkling-2-mini/architecture-reading.json"
import qwen435bA3b from "../../companies/alibaba-qwen/qwen4-35b-a3b/architecture-reading.json"
import mistralSmall4 from "../../companies/mistral-ai/mistral-small-4/architecture-reading.json"
import gptOss120b from "../../companies/openai/gpt-oss-120b/architecture-reading.json"
import nemotron3Super from "../../companies/nvidia/nemotron-3-super-120b-a12b/architecture-reading.json"
import nemotron3Ultra from "../../companies/nvidia/nemotron-3-ultra-550b-a55b/architecture-reading.json"

export type ModelReading = Pick<PaperStudy, "diagram" | "worked" | "check"> & { sources: Citation[] }

const files = {
  "kimi-k3": kimiK3,
  "kimi-k3.1-pro": kimiK31Pro,
  "glm-5.3": glm53,
  "glm-5.3-flash": glm53Flash,
  "deepseek-v4-flash-0731": deepseekV4Flash0731,
  "deepseek-v4.1-flash-1017": deepseekV41Flash1017,
  "qwen3.8-27b": qwen3827b,
  "qwen3.8-flash-next": qwen38FlashNext,
  "gemma-4-31b-it": gemma431bIt,
  "mistral-medium-3.5": mistralMedium35,
  "mistral-large-4": mistralLarge4,
  "muse-glimmer-30b": museGlimmer30b,
  "inkling-2-mini": inkling2Mini,
  "qwen4-35b-a3b": qwen435bA3b,
  "mistral-small-4": mistralSmall4,
  "gpt-oss-120b": gptOss120b,
  "nemotron-3-super-120b-a12b": nemotron3Super,
  "nemotron-3-ultra-550b-a55b": nemotron3Ultra,
}

function rectangle(values: number[]): [number, number, number, number] {
  if (values.length !== 4) throw new Error("Un repère de figure exige quatre coordonnées.")
  return [values[0], values[1], values[2], values[3]]
}

export const modelReadings: Record<string, ModelReading> = Object.fromEntries(
  Object.entries(files).map(([key, reading]): [string, ModelReading] => [key, {
    ...reading,
    diagram: {
      ...reading.diagram,
      regions: reading.diagram.regions.map(region => ({ ...region, box: rectangle(region.box) })),
    },
  }]),
)

const byLesson = new Map(Object.entries(modelReadings).map(([key, reading]) => [
  "modele-" + key.replaceAll(".", "-"), reading,
]))

export function readingForLesson(id: string): ModelReading | undefined {
  return byLesson.get(id)
}
