import type { Citation, Lesson } from "../types"

export interface ReadingSection {
  title: string
  paragraphs: string[]
  source: Citation
}
export interface FigureRegion {
  label: string
  explanation: string
  /** x, y, width, height in percent of the full SVG viewBox, top left origin. */
  box: [number, number, number, number]
}
export interface PaperStudy {
  vocabulary: { term: string; meaning: string; lesson?: string }[]
  mechanism: ReadingSection[]
  diagram: {
    file: string
    title: string
    alt: string
    caption: string
    regions: FigureRegion[]
    /** The artwork marks each non-overlapping region as a panel that can be opened. */
    clickablePanels?: boolean
    source: Citation
  }
  worked: { title: string; assumptions: string; steps: { label: string; detail: string }[]; conclusion: string }
  experiment: {
    title: string
    protocol: string
    columns: string[]
    rows: string[][]
    interpretation: string
    boundary: string
    source: Citation
  }
  check: { question: string; answer: string }
  demo?: NonNullable<Lesson["demo"]>
  demoSource?: Citation
}
