import { guides as visionSuite } from "./vision-suite"
import { guides as ibmCloud } from "./ibm-cloud"
import { guides as vision } from "./vision"
import { guides as langage } from "./langage"
import { guides as architecture } from "./architecture"
import { guides as materiel } from "./materiel"
import { guides as plateforme } from "./plateforme"
import { guides as fondamentaux } from "./fondamentaux"
import { guides as thesisVision } from "./these-vision"
import { guides as thesisMethods } from "./these-mesure"
import { guides as thesisFederated } from "./these-federe"
import { guides as thesisProtection } from "./these-protection"
import { lesson as attenuation, guide as attenuationGuide } from "../content/these-attenuation"
import type { VisualGuide } from "./types"
import { runtimeModules } from "../content/runtime-curriculum"
import { guides as engramPaper } from "../readings/engram"
import { guides as freehandPaper } from "../readings/freehand"
import { guides as selfSupervisedPapers } from "../readings/self-supervised"
import { guides as kernelKvPapers } from "../readings/kernels-kv"

export const visualGuides: Record<string, VisualGuide> = {}
for (const collection of [fondamentaux, vision, visionSuite, langage, architecture, materiel, plateforme, ibmCloud,
  thesisVision, thesisMethods, thesisFederated, thesisProtection, engramPaper, freehandPaper, ...runtimeModules.map(domain => domain.guides),
  { [attenuation.id]: attenuationGuide }, selfSupervisedPapers, kernelKvPapers]) {
  for (const [id, guide] of Object.entries(collection)) {
    if (Object.hasOwn(visualGuides, id)) throw new Error("Pas à pas en double : " + id)
    visualGuides[id] = guide
  }
}
