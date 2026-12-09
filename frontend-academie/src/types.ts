export type Chapter =
  | "fondamentaux"
  | "vision"
  | "langage"
  | "architecture"
  | "apprentissage"
  | "generation"
  | "inference"
  | "materiel"
  | "plateforme"
  | "mesure"
  | "modeles"
  | "these"
export interface Citation {
  id: string
  at: string
  /** One-based physical PDF page of the cited passage, when checked. */
  page?: number
}
export interface Purpose {
  why: string
  use: string
  /** Source ID of the mechanism illustrated by this example. */
  source: string
}
export interface Figure {
  file: string
  alt: string
  caption: string
  credit: string
}
export interface DiagramStep {
  label: string
  detail: string
  lesson?: string
}
export interface Lesson {
  id: string
  chapter: Chapter
  title: string
  question: string
  definition: string
  stepLayout?: "facets"
  steps: DiagramStep[]
  example: string
  caveat: string
  sources: Citation[]
  aliases?: string[]
  related?: string[]
  figures?: Figure[]
  demo?:
    | "tokens"
    | "prefix"
    | "speculation"
    | "platform"
    | "tensor"
    | "timeline"
    | "gqa"
    | "vision"
    | "mtp-cibles"
    | "kv-budget"
    | "quantification"
    | "experts"
    | "retrieval"
    | "pagination"
    | "probabilite-spec"
    | "arbre-draft"
    | "blocs-brouillon"
    | "tuiles-softmax"
    | "grille-fp8"
  layers?: { label: string; kind: string; lesson?: string }[]
  layerNote?: string
}
export interface Paper {
  id: string
  title: string
  year: string
  question: string
  method: string
  result: string
  limit: string
  source: Citation
  related: string[]
}
export interface Reference {
  url?: string
  localFilename?: string
  title: string
  revision?: string
  retrieved_at?: string
}
