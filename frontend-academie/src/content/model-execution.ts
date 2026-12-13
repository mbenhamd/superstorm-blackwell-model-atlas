import { attentionExecution } from "./model-execution-attention"
import { hybridExecution } from "./model-execution-hybrid"
import { indexedExecution } from "./model-execution-indexed"
import type { ModelExecution } from "./model-execution-types"

export const executionSection = "execution"
export const executionTitle = "Du modèle au moteur"
export const defaultExecutionModel = "modele-gpt-oss-120b"

export const modelExecution: Record<string, ModelExecution> = {
  ...attentionExecution,
  ...hybridExecution,
  ...indexedExecution,
}
