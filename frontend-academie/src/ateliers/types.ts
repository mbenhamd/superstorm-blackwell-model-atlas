import type { Citation } from "../types"

export type Tone = "accent" | "green" | "amber" | "muted" | "red"
export interface MatrixScale { min: number; max: number; label: string }
export interface VisualCell { text: string; tone?: Tone }
export type Cell = string | VisualCell
export type Visual =
  | { kind: "matrix"; title: string; scale?: MatrixScale; columns: string[]; rows: { label: string; cells: Cell[] }[] }
  | { kind: "tokens"; title: string; lanes: { label: string; cells: Cell[] }[] }
  | { kind: "bars"; title: string; unit: string; min?: number; max: number; bars: { label: string; value: number; tone?: Tone }[] }
  | { kind: "timeline"; title: string; unit: string; end: number; lanes: { label: string; spans: { start: number; end: number; label: string; tone?: Tone }[] }[] }
  | { kind: "graph"; title: string; nodes: { id: string; label: string; column: number; row: number; tone?: Tone }[]; edges: { from: string; to: string; label?: string; tone?: Tone }[] }
  | { kind: "image"; title: string; file: string; alt: string }
export interface CaseState {
  label: string
  visual: Visual
  operation: string
  result: string
}
export interface CodeSample {
  title: string
  language: string
  snippet: string
  expected: string
  why: string
  asset?: { file: string; label: string; downloadUrl: string }
  source?: Citation
}
export interface CaseStudy {
  simple: string
  real: { title: string; detail: string; source?: Citation }
  title: string
  setup: string
  states: CaseState[]
  insight: string
  challenge: { question: string; answer: string }
  source: Citation
  code?: CodeSample
  terminal?: CodeSample & { navTitle?: string }
}
