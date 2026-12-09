import type { CaseStudy } from "./types"
import { compute } from "./hardware-compute"
import { measurement } from "./hardware-measurement"
import { memory } from "./hardware-memory"
import { precision } from "./hardware-precision"

export const cases: Record<string, CaseStudy> = { ...memory, ...precision, ...compute, ...measurement }
