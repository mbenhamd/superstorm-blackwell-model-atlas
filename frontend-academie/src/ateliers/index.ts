import { cases as basics } from "./basics"
import { cases as speculation } from "./speculation"
import { cases as architecture } from "./architecture"
import { cases as vision } from "./vision"
import { cases as language } from "./language"
import { cases as serving } from "./serving"
import { cases as hardware } from "./hardware"
import { cases as ibmCloud } from "./ibm-cloud"
import { cases as thesisVision } from "./these-vision"
import { cases as thesisMethods } from "./these-mesure"
import { cases as thesisFederated } from "./these-federe"
import { cases as thesisProtection } from "./these-protection"
import { lesson as attenuation, study as attenuationStudy } from "../content/these-attenuation"
import type { CaseStudy } from "./types"
import { runtimeModules } from "../content/runtime-curriculum"
import { cases as engramPaper } from "../readings/engram"
import { cases as freehandPaper } from "../readings/freehand"
import { cases as selfSupervisedPapers } from "../readings/self-supervised"
import { cases as kernelKvPapers } from "../readings/kernels-kv"

export const caseStudies: Record<string, CaseStudy> = {}
for (const collection of [basics, speculation, architecture, vision, language, serving, hardware, ibmCloud,
  thesisVision, thesisMethods, thesisFederated, thesisProtection, engramPaper, freehandPaper, ...runtimeModules.map(domain => domain.cases),
  { [attenuation.id]: attenuationStudy }, selfSupervisedPapers, kernelKvPapers]) {
  for (const [id, study] of Object.entries(collection)) {
    if (Object.hasOwn(caseStudies, id)) throw new Error("Atelier en double : " + id)
    caseStudies[id] = study
  }
}
