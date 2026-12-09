import type { Citation } from "../types"
import type { CaseState, CaseStudy, Cell, Tone, Visual } from "./types"

export const ref = (id: string, at: string): Citation => ({ id, at })
export const real = (title: string, detail: string, source: Citation) => ({ title, detail, source })
export const ask = (question: string, answer: string) => ({ question, answer })
export const state = (label: string, visual: Visual, operation: string, result: string): CaseState => ({
  label,
  visual,
  operation,
  result,
})
export const cell = (text: string, tone: Tone): Cell => ({ text, tone })
export const bars = (
  title: string,
  unit: string,
  max: number,
  ...items: [string, number, Tone?][]
): Visual => ({
  kind: "bars",
  title,
  unit,
  max,
  bars: items.map(([label, value, tone]) => ({ label, value, tone })),
})
export const matrix = (title: string, columns: string[], ...rows: [string, ...Cell[]][]): Visual => ({
  kind: "matrix",
  title,
  columns,
  rows: rows.map(([label, ...cells]) => ({ label, cells })),
})
export const lanes = (title: string, ...rows: [string, ...Cell[]][]): Visual => ({
  kind: "tokens",
  title,
  lanes: rows.map(([label, ...cells]) => ({ label, cells })),
})
type Span = [number, number, string, Tone?]
export const time = (
  title: string,
  unit: string,
  end: number,
  ...rows: [string, ...Span[]][]
): Visual => ({
  kind: "timeline",
  title,
  unit,
  end,
  lanes: rows.map(([label, ...spans]) => ({
    label,
    spans: spans.map(([start, stop, text, tone]) => ({ start, end: stop, label: text, tone })),
  })),
})
export const drawing = (name: string, title: string, alt: string): Visual => ({
  kind: "image",
  title,
  alt,
  file: "figures/ateliers/" + name + ".svg",
})
export const python = (
  title: string,
  snippet: string,
  expected: string,
  why: string,
): NonNullable<CaseStudy["code"]> => ({ title, language: "Python 3", snippet, expected, why })
