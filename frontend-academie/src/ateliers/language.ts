import type { CaseStudy } from "./types"
import { textCases } from "./language-text"
import { learningCases } from "./language-learning"
import { generationCases } from "./language-generation"
import { readingCases } from "./language-readings"

export const cases: Record<string, CaseStudy> = {
  ...textCases, ...learningCases, ...generationCases, ...readingCases,
}
