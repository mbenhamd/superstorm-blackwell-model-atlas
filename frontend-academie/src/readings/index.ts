import { studies as archvision } from "./archvision"
import { studies as drafts } from "./drafts"
import { studies as hardware } from "./hardware"
import { studies as nlp } from "./nlp"
import { studies as systems } from "./systems"
import { paper as engramPaper, study as engramStudy } from "./engram"
import { paper as freehandPaper, study as freehandStudy } from "./freehand"
import type { PaperStudy } from "./types"
import { studies as selfSupervisedStudies } from "./self-supervised"
import { studies as kernelKvStudies } from "./kernels-kv"

export const paperStudies: Record<string, PaperStudy> = {}
for (const collection of [archvision, drafts, hardware, nlp, systems, { [engramPaper.id]: engramStudy, [freehandPaper.id]: freehandStudy }, selfSupervisedStudies, kernelKvStudies]) {
  for (const [id, study] of Object.entries(collection)) {
    if (Object.hasOwn(paperStudies, id)) throw new Error("Dossier d’article en double : " + id)
    paperStudies[id] = study
  }
}
