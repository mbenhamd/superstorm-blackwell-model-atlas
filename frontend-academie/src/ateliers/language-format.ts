import type { CaseState, CaseStudy, Cell, Tone, Visual } from "./types"
import { source } from "../content/langage-schema"

export { source }
export const real = (title: string, detail: string, key: string, passage: string) => ({
  title, detail, source: source(key, passage),
})
export const state = (label: string, visual: Visual, operation: string, result: string): CaseState => ({
  label, visual, operation, result,
})
export const test = (question: string, answer: string) => ({ question, answer })
export const python = (title: string, snippet: string, expected: string, why: string): CaseStudy["code"] => ({
  title, language: "Python 3", snippet, expected, why,
})
export const mark = (text: string, tone: Tone = "accent"): Cell => ({ text, tone })
type Row = [string, ...Cell[]]
export const matrix = (title: string, columns: string[], rows: Row[]): Visual => ({
  kind: "matrix", title, columns, rows: rows.map(([label, ...cells]) => ({ label, cells })),
})
export const tokens = (title: string, rows: Row[]): Visual => ({
  kind: "tokens", title, lanes: rows.map(([label, ...cells]) => ({ label, cells })),
})
export const bars = (title: string, unit: string, max: number, rows: [string, number, Tone?][]): Visual => ({
  kind: "bars", title, unit, max, bars: rows.map(([label, value, tone]) => ({ label, value, tone })),
})
type Interval = [number, number, string, Tone?]
export const time = (title: string, unit: string, end: number, rows: [string, Interval[]][]): Visual => ({
  kind: "timeline", title, unit, end,
  lanes: rows.map(([label, intervals]) => ({
    label, spans: intervals.map(([start, stop, text, tone]) => ({ start, end: stop, label: text, tone })),
  })),
})
