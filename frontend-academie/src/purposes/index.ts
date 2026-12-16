import { caseStudies } from "../ateliers"
import { readingForLesson } from "../model-readings"
import type { Citation, Lesson, Paper, Purpose } from "../types"
import { purposes as architecture } from "./architecture"
import { purposes as inference } from "./inference"
import { purposes as langage } from "./langage"
import { purposes as materiel } from "./materiel"
import { purposes as plateforme } from "./plateforme"
import { purposes as vision } from "./vision"
import { edgeModules } from "../content/edge-curriculum"
import { purposes as engramPaper } from "../readings/engram"
import { purposes as freehandPaper } from "../readings/freehand"
import { purposes as selfSupervisedPaper } from "../readings/self-supervised"
import { purposes as kernelKvPaper } from "../readings/kernels-kv"

export const purposes: Record<string, Purpose> = {}
for (const group of [architecture, inference, langage, materiel, plateforme, vision, ...edgeModules.map(module => module.purposes), engramPaper, freehandPaper, selfSupervisedPaper, kernelKvPaper]) {
  for (const [id, purpose] of Object.entries(group)) {
    if (Object.hasOwn(purposes, id)) throw new Error("Deux introductions pour " + id)
    purposes[id] = purpose
  }
}

export const purposeNavTitle = "Rôle et usage"

export function purposeCitation(page: Lesson | Paper): Citation | undefined {
  const source = purposes[page.id]?.source
  if ("method" in page) return page.source.id === source ? page.source : undefined
  const study = caseStudies[page.id]
  const model = readingForLesson(page.id)
  return [...page.sources, study?.real.source, study?.source, model?.diagram.source, ...(model?.sources ?? [])]
    .find(citation => citation?.id === source)
}
