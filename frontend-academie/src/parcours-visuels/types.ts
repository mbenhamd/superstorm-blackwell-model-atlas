import type { Visual } from "../ateliers/types"
import type { Citation } from "../types"

export interface VisualGuide {
  title: string
  steps: {
    label: string
    visual: Visual
    explanation: string
  }[]
  source?: Citation
}
