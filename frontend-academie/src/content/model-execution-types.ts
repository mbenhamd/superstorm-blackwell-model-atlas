import type { Citation } from "../types"

/** One text-only, non-speculative generation step, with a model-specific verification question. */
export interface ModelExecution {
  question: string
  prefill: string
  decode: string
  check: string
  related: string
  source: Citation
}
