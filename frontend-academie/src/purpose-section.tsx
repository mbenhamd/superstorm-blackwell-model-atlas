import { ArrowDownRight, ArrowRight, ChevronDown, ScanLine } from "lucide-react"
import { useState } from "react"
import { caseStudies } from "./ateliers"
import { CaseVisual } from "./case-visual"
import { visualGuides } from "./parcours-visuels"
import type { Visual } from "./ateliers/types"
import { purposeCitation, purposeNavTitle, purposes } from "./purposes"
import { Formatted, Passage, type ReaderSection } from "./reader-layout"
import type { Lesson, Paper } from "./types"

type PurposeFigure =
  | { kind: "visual"; visual: Visual; title: string; explanation: string }
  | { kind: "image"; file: string; alt: string; title: string; explanation: string }

function purposeFigure(page: Lesson | Paper, illustration: ReaderSection): { figure: PurposeFigure; sectionId: string } | undefined {
  if ("method" in page || (illustration.id !== "atelier" && illustration.id !== "pas-a-pas")) return undefined
  const guide = visualGuides[page.id]
  const nextStep = guide?.steps[1]
  if (nextStep) {
    return {
      figure: { kind: "visual", visual: nextStep.visual, title: `Étape 2 · ${nextStep.label}`, explanation: nextStep.explanation },
      sectionId: "pas-a-pas",
    }
  }
  const study = caseStudies[page.id]
  const state = study?.states[0]
  if (!state) return undefined
  return {
    figure: { kind: "visual", visual: state.visual, title: state.label, explanation: state.operation },
    sectionId: illustration.id,
  }
}

function PurposeFigurePreview({ figure, href, sectionId }: { figure: PurposeFigure; href: string; sectionId: string }) {
  return (
    <figure className="purpose-figure">
      <div className="purpose-figure-head">
        <div>
          <p className="purpose-figure-kicker"><ScanLine size={13} /> Extrait de l’explication</p>
          <h3>{figure.title}</h3>
        </div>
        <a className="purpose-figure-link" href={href + "?section=" + sectionId}>
          {sectionId === "pas-a-pas" ? "Voir le pas à pas" : "Voir l’atelier"} <ArrowRight size={14} />
        </a>
      </div>
      <div className="purpose-figure-stage">
        {figure.kind === "image" ? (
          <img src={figure.file} alt={figure.alt} loading="eager" />
        ) : (
          <div className="case-plot purpose-figure-case"><CaseVisual visual={figure.visual} /></div>
        )}
      </div>
      <figcaption><Formatted text={figure.explanation} /></figcaption>
    </figure>
  )
}

function PurposeUse({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="purpose-use">
      <button type="button" aria-expanded={open} onClick={() => setOpen(value => !value)}>
        <span>À quoi ça sert en pratique ?</span><ChevronDown size={15} aria-hidden="true" />
      </button>
      <p hidden={!open}><Formatted text={text} /></p>
    </div>
  )
}

function PurposeWhy({ text, compact }: { text: string; compact: boolean }) {
  const [open, setOpen] = useState(!compact)
  if (!compact) return <p className="purpose-why"><Formatted text={text} /></p>
  return (
    <div className="purpose-why-collapsible">
      <button type="button" aria-expanded={open} onClick={() => setOpen(value => !value)}>
        <span>Pourquoi en a-t-on besoin ?</span><ChevronDown size={15} aria-hidden="true" />
      </button>
      <p className="purpose-why" hidden={!open}><Formatted text={text} /></p>
    </div>
  )
}

export function purposeSection(page: Lesson | Paper, href: string, illustration: ReaderSection): ReaderSection {
  const purpose = purposes[page.id]
  const citation = purposeCitation(page)
  const preview = purposeFigure(page, illustration)
  const compact = ["laboratoire", "trace", "experience", "table"].includes(illustration.id)
  return {
    id: "utilite", navTitle: purposeNavTitle,
    title: "method" in page ? "Quel problème l’article cherche-t-il à résoudre ?" : "Pourquoi en a-t-on besoin ?",
    content: <>
      <PurposeWhy text={purpose.why} compact={compact} />
      {preview && <PurposeFigurePreview figure={preview.figure} href={href} sectionId={preview.sectionId} />}
      <PurposeUse text={purpose.use} />
      <div className="purpose-links">
        <a className="text-link" href={href + "?section=" + illustration.id}>
          <ArrowDownRight size={15} />{illustration.navTitle ?? illustration.title}
        </a>
        {citation && <details>
          <summary>Source du mécanisme</summary>
          <Passage citation={citation} />
        </details>}
      </div>
    </>,
  }
}
