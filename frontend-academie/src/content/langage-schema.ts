import type { Citation, DiagramStep, Figure } from "../types"

export function etape(label: string, detail: string, lesson?: string): DiagramStep {
  return lesson ? { label, detail, lesson } : { label, detail }
}

export function source(key: string, at: string): Citation {
  return { id: `ACA-LNG-${key}`, at }
}

export function schema(file: string, alt: string, caption: string): Figure {
  return { file: "figures/" + file + ".svg", alt, caption, credit: "Schéma original de Superstorm Académie, exemple calculé." }
}
