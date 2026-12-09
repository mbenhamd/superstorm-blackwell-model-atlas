import type { Citation } from "../types"
import type { CaseState, CaseStudy, Cell, Tone, Visual } from "./types"

export const ref = (id: string, at: string): Citation => ({ id, at })
export const hi = (text: string, tone: Tone = "accent"): Cell => ({ text, tone })
export const state = (label: string, visual: Visual, operation: string, result: string): CaseState => ({ label, visual, operation, result })

export function matrix(title: string, columns: string[], rows: [string, ...Cell[]][]): Visual {
  return { kind: "matrix", title, columns, rows: rows.map(([label, ...cells]) => ({ label, cells })) }
}

export function lanes(title: string, rows: [string, ...Cell[]][]): Visual {
  return { kind: "tokens", title, lanes: rows.map(([label, ...cells]) => ({ label, cells })) }
}

export function bars(title: string, unit: string, max: number, rows: [string, number, Tone?][]): Visual {
  return { kind: "bars", title, unit, max, bars: rows.map(([label, value, tone]) => ({ label, value, tone })) }
}

type Details = Omit<CaseStudy, "real" | "source" | "challenge"> & {
  application: [string, string]
  realSource?: Citation
  transfer: [string, string]
}

export function caseFrom(source: Citation, details: Details): CaseStudy {
  const { application: [name, detail], realSource, transfer: [question, answer], ...content } = details
  return { ...content, real: { title: name, detail, source: realSource ?? source }, source, challenge: { question, answer } }
}

export function python(title: string, snippet: string, expected: string, why: string): CaseStudy["code"] {
  return { title, language: "Python 3", snippet, expected, why }
}

export function plate(file: string, title: string, alt: string): Visual {
  return { kind: "image", title, alt, file: "figures/ateliers/arch-" + file + ".svg" }
}

export function pytorch(title: string, snippet: string, expected: string, why: string): CaseStudy["code"] {
  return { title, language: "Python 3 · PyTorch CPU", snippet, expected, why }
}
