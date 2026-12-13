import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import {
  ArrowDownRight,
  ArrowUpRight,
  BookOpenText,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  CornerDownLeft,
  Maximize2,
  Minus,
  Plus,
  Terminal,
} from "lucide-react"
import type { CaseStudy, Visual } from "./ateliers/types"
import { CaseVisual } from "./case-visual"
import { comparisonPoints as safeComparisonPoints } from "./comparison-rail"
import { visualGuides } from "./parcours-visuels"
import type { VisualGuide } from "./parcours-visuels/types"
import type { Citation } from "./types"
import { CloseButton, Modal } from "./navigation"
import { Formatted, Passage, type ReaderSection } from "./reader-layout"
import { useMediaQuery } from "./use-media-query"
import "./case-explorer.css"

export function CaseHeader({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) {
  return (
    <header className="reader-header">
      {children}
      <h1>{title}</h1>
    </header>
  )
}

function PublishedCase({ study }: { study: CaseStudy }) {
  const wide = !useMediaQuery("(max-width: 700px)")
  return (
    <details className="case-published" open={wide}>
      <summary>
        <span className="case-eyebrow">
          <BookOpenText size={14} /> Cas documenté
        </span>
        <span className="case-published-title">{study.real.title}</span>
        <ChevronDown className="case-published-chevron" size={15} />
      </summary>
      <p>
        <Formatted text={study.real.detail} />
      </p>
      <Passage citation={study.real.source ?? study.source} />
    </details>
  )
}

interface IllustrationProps {
  visual: Visual
  highlight?: Set<string>
  explanation: string
  result?: string
  label?: string
  showLabel?: boolean
  stateRole?: "depart" | "variante"
  origin: "de l’atelier" | "du pas à pas"
}

function figureName(visual: Visual, label?: string) {
  return label ? label + ". " + visual.title : visual.title
}

function FigureFrame({
  visual, highlight, explanation, result, label, showLabel = true, stateRole, origin, expanded = false, zoom = 1, onOpen,
}: IllustrationProps & { expanded?: boolean; zoom?: number; onOpen?: () => void }) {
  const titleId = useId()
  const name = figureName(visual, label)
  return (
    <figure className="case-figure" data-state-role={stateRole} aria-labelledby={titleId}>
      <div className="case-figure-head">
        <div>
          {showLabel && label && <p className="case-figure-state">{label}</p>}
          <h3 id={titleId} aria-label={name} tabIndex={stateRole === "variante" && !expanded ? -1 : undefined}>{visual.title}</h3>
        </div>
        {!expanded && (
          <button
            className="case-expand"
            type="button"
            aria-label={"Agrandir le schéma " + origin + ". " + name}
            aria-haspopup="dialog"
            title="Agrandir le schéma"
            onClick={(event) => {
              event.currentTarget.focus({ preventScroll: true })
              onOpen?.()
            }}
          >
            <Maximize2 size={16} />
          </button>
        )}
      </div>
      <div
        className="case-plot-window"
        role={expanded ? "region" : undefined}
        aria-label={expanded ? "Schéma à parcourir" : undefined}
        tabIndex={expanded ? 0 : undefined}
      >
        <div
          className="case-plot"
          data-visual={visual.kind}
          style={zoom === 1 ? undefined : { zoom, width: zoom * 100 + "%" }}
        >
          <CaseVisual visual={visual} highlight={highlight} />
        </div>
      </div>
      <figcaption className="case-reading">
        <p>
          <Formatted text={explanation} />
        </p>
        {result && <p className="case-result">
          <ArrowDownRight size={17} aria-label="Résultat" />
          <span>
            <Formatted text={result} />
          </span>
        </p>}
      </figcaption>
    </figure>
  )
}

function FigureInspector({ figure, close }: { figure: IllustrationProps; close: () => void }) {
  const [zoom, setZoom] = useState(1)
  return (
    <Modal
      className="figure-dialog case-dialog"
      label={"Schéma agrandi. " + figureName(figure.visual, figure.label)}
      onClose={close}
    >
      <div className="case-dialog-bar">
        <span>Schéma agrandi</span>
        <div className="inspector-zoom" role="group" aria-label="Grossissement du schéma">
          <button
            type="button"
            aria-label="Réduire le schéma"
            disabled={zoom === 1}
            onClick={() => setZoom(zoom - 0.5)}
          >
            <Minus size={15} />
          </button>
          <output aria-live="polite">{zoom * 100} %</output>
          <button
            type="button"
            aria-label="Grossir le schéma"
            disabled={zoom === 3}
            onClick={() => setZoom(zoom + 0.5)}
          >
            <Plus size={15} />
          </button>
        </div>
        <CloseButton onClick={close} />
      </div>
      <FigureFrame {...figure} expanded zoom={zoom} />
    </Modal>
  )
}

function Illustration(props: IllustrationProps) {
  const [expanded, setExpanded] = useState(false)
  return <>
    <FigureFrame {...props} onOpen={() => setExpanded(true)} />
    {expanded && <FigureInspector figure={props} close={() => setExpanded(false)} />}
  </>
}

function ComparisonRail({ base, variant }: { base: Visual; variant: Visual }) {
  const comparison = safeComparisonPoints(base, variant)
  if (!comparison.compatible) return null
  return (
    <aside className="case-comparison" aria-label="Ce qui change entre les deux figures">
      <div className="case-comparison-head">
        <span className="case-eyebrow">Lecture visuelle</span>
        <strong>Départ <span aria-hidden="true">→</span> variante</strong>
      </div>
      <div className="case-comparison-figures" aria-label="Titres des figures comparées">
        <span><b>Départ</b>{base.title}</span>
        <span aria-hidden="true">→</span>
        <span><b>Variante</b>{variant.title}</span>
      </div>
      {comparison.points.length > 0 && (
        <ul className="case-diff-list">
          {comparison.points.slice(0, 8).map(point => (
            <li key={point.label} data-diff={point.tone ?? "change"}>
              <span>{point.label}</span>
              <b>{point.before}</b><span aria-hidden="true">→</span><b>{point.after}</b>
              {point.delta && <small>Δ {point.delta}</small>}
            </li>
          ))}
        </ul>
      )}
      <p>{comparison.note}{comparison.points.length > 8 ? ` ${comparison.points.length - 8} autres changements sont visibles dans les figures.` : ""}</p>
    </aside>
  )
}

function navigateTabs(event: KeyboardEvent<HTMLButtonElement>, index: number, count: number, select: (next: number) => void) {
  const next = new Map([
    ["ArrowLeft", (index + count - 1) % count], ["ArrowRight", (index + 1) % count],
    ["Home", 0], ["End", count - 1],
  ]).get(event.key)
  if (next === undefined) return
  event.preventDefault()
  select(next)
  event.currentTarget.closest('[role="tablist"]')?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()
}

function CaseExplorer({ study, href }: { study: CaseStudy; href: string }) {
  const hasVariant = study.states.length > 1
  const [selected, select] = useState(hasVariant ? 1 : 0)
  const [compare, setCompare] = useState(hasVariant)
  const comparing = compare && selected !== 0
  const rootId = useId()
  const state = study.states[selected]
  const states = useRef<HTMLDivElement>(null)
  const comparison = comparing ? safeComparisonPoints(study.states[0].visual, state.visual) : undefined
  const changedFigureLabels = comparison?.compatible ? new Set(comparison.points.map(point => point.label)) : undefined
  const realSource = study.real.source ?? study.source
  const alternateSource =
    realSource.id !== study.source.id ||
    realSource.page !== study.source.page ||
    realSource.at !== study.source.at

  return (
    <div className="case-explorer">
      <p className="case-setup">
        <Formatted text={study.setup} />
      </p>
      <div className="case-control-row">
        <div className="case-tabs" role="tablist" aria-label="États de l’exemple">
          {study.states.map((item, index) => (
            <button
              type="button"
              role="tab"
              id={rootId + "-tab-" + index}
              aria-selected={selected === index}
              aria-controls={rootId + "-view"}
              tabIndex={selected === index ? 0 : -1}
              onKeyDown={(e) => navigateTabs(e, index, study.states.length, select)}
              onClick={() => select(index)}
              key={index}
            >
              <span className="case-tab-index" aria-hidden="true">
                {index + 1}
              </span>{" "}
              {item.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="case-compare"
          aria-label="Comparer au départ"
          title="Comparer au départ"
          disabled={!hasVariant}
          aria-pressed={compare}
          onClick={() => {
            if (!compare && selected === 0) select(1)
            setCompare(!compare)
          }}
        >
          <span className="case-compare-indicator" aria-hidden="true">{compare && <Check size={12} />}</span>
          Comparer au départ
        </button>
        {comparing && (
          <button type="button" className="case-jump" onClick={() => {
            const heading = states.current?.querySelector<HTMLElement>('[data-state-role="variante"] h3')
            heading?.focus({ preventScroll: true })
            heading?.closest("figure")?.scrollIntoView({ block: "start" })
          }}>Voir la variante <ArrowDownRight size={15} /></button>
        )}
      </div>
      {comparing && <ComparisonRail base={study.states[0].visual} variant={state.visual} />}
      <div
        id={rootId + "-view"}
        role="tabpanel"
        aria-labelledby={rootId + "-tab-" + selected}
        tabIndex={0}
        className={"case-states" + (comparing ? " comparing" : "")}
        ref={states}
      >
        {comparing && (
          <Illustration visual={study.states[0].visual} highlight={changedFigureLabels} explanation={study.states[0].operation} result={study.states[0].result}
            label={"Départ · " + study.states[0].label} stateRole="depart" origin="de l’atelier" />
        )}
        <Illustration visual={state.visual} highlight={changedFigureLabels} explanation={state.operation} result={state.result}
          label={(selected === 0 ? "Départ · " : "Variante · ") + state.label} showLabel={compare}
          stateRole={selected === 0 ? "depart" : "variante"} origin="de l’atelier" />
      </div>
      <div className="case-interpretation">
        <h3>Ce que montre l’exemple</h3>
        <p>
          <Formatted text={study.insight} />
        </p>
        {alternateSource && <Passage citation={study.source} />}
      </div>
      <div className="case-challenge">
        <p className="case-eyebrow">À vous de prévoir</p>
        <h3>
          <Formatted text={study.challenge.question} />
        </h3>
        <details>
          <summary>
            <ChevronDown size={16} />
            <span className="check-show">Voir la réponse expliquée</span>
            <span className="check-hide">Masquer la réponse expliquée</span>
          </summary>
          <p>
            <Formatted text={study.challenge.answer} />
          </p>
        </details>
      </div>
      {study.code && (
        <a className="case-code-link" href={href + "?section=code"}>
          <Terminal size={15} /> Accéder à l’exemple de code <ArrowUpRight size={14} />
        </a>
      )}
    </div>
  )
}

function GuideReader({ guide, source }: { guide: VisualGuide; source: Citation }) {
  const [active, select] = useState(0)
  const rootId = useId()
  const { steps } = guide
  const { visual, explanation } = steps[active]
  return (
    <div className="visual-guide">
      <div className="guide-tabs" role="tablist" aria-label="Étapes du pas à pas">
        {steps.map((step, index) => (
          <button type="button" role="tab" key={index} id={rootId + "-tab-" + index}
            aria-selected={active === index} aria-controls={rootId + "-step"}
            tabIndex={active === index ? 0 : -1}
            onKeyDown={event => navigateTabs(event, index, steps.length, select)}
            onClick={() => select(index)}>
            <span className="guide-tab-number" aria-hidden="true">{index + 1}</span>
            <span>{step.label}</span>
          </button>
        ))}
      </div>
      <div id={rootId + "-step"} role="tabpanel" aria-labelledby={rootId + "-tab-" + active} tabIndex={0}>
        <Illustration visual={visual} explanation={explanation} origin="du pas à pas" />
      </div>
      <div className="guide-controls">
        <p role="status" aria-atomic="true">
          Étape <b>{active + 1}</b> sur {steps.length}<span className="sr-only"> · {steps[active].label}</span>
        </p>
        <div className="guide-arrows">
          <button type="button" aria-label="Étape précédente" aria-controls={rootId + "-step"}
            aria-disabled={active === 0} onClick={() => select(Math.max(0, active - 1))}>
            <ChevronLeft size={16} /> Précédente
          </button>
          <button type="button" aria-label="Étape suivante" aria-controls={rootId + "-step"}
            aria-disabled={active === steps.length - 1} onClick={() => select(Math.min(steps.length - 1, active + 1))}>
            Suivante <ChevronRight size={16} />
          </button>
        </div>
      </div>
      <div className="guide-source">
        <span>Source</span>
        <Passage citation={guide.source ?? source} />
      </div>
    </div>
  )
}

function CodeExample({ sample, id }: { sample: NonNullable<CaseStudy["code"]>; id: string }) {
  const code = useRef<HTMLElement>(null)
  const [wrap, setWrap] = useState(false)
  const [status, setStatus] = useState<"idle" | "copied" | "selected">("idle")
  const filename = id + ".py"
  async function copy() {
    try {
      await navigator.clipboard.writeText(sample.snippet)
      setStatus("copied")
    } catch {
      const selection = window.getSelection()
      if (!selection || !code.current) return
      const range = document.createRange()
      range.selectNodeContents(code.current)
      selection.removeAllRanges()
      selection.addRange(range)
      let copied = false
      try {
        copied = document.execCommand("copy")
      } catch {
        /* The selected text also supports native copy. */
      }
      if (copied) selection.removeAllRanges()
      else code.current.parentElement?.focus({ preventScroll: true })
      setStatus(copied ? "copied" : "selected")
    }
  }
  return (
    <div className="case-code">
      {sample.asset && (
        <a className="case-data-link" href={sample.asset.downloadUrl} download={sample.asset.file.split("/").at(-1)}>
          <Download size={15} />
          {sample.asset.label}
        </a>
      )}
      <div className="case-snippet">
        <div className="case-code-bar">
          <span>
            <Terminal size={16} /> {sample.language}
          </span>
          <button type="button" className="case-wrap" aria-label="Retour à la ligne" aria-pressed={wrap}
            onClick={() => setWrap(!wrap)}><CornerDownLeft size={14} /> Retour à la ligne</button>
          <button type="button" onClick={copy} aria-label="Copier l’extrait">
            {status === "copied" ? <Check size={14} /> : <Copy size={14} />}
            {status === "copied" ? "Copié" : "Copier"}
          </button>
        </div>
        <pre data-wrap={wrap} tabIndex={0} aria-label={"Extrait " + sample.language}>
          <code ref={code}>{sample.snippet}</code>
        </pre>
      </div>
      {sample.language.startsWith("Python") && (
        <div className="case-run-info">
          <a className="case-data-link" download={filename} href={"data:text/plain;charset=utf-8," + encodeURIComponent(sample.snippet + "\n")}>
            <Download size={15} /> Télécharger le script
          </a>
          <span>Commande locale <code>python3 {filename}</code></span>
        </div>
      )}
      <p className={status === "selected" ? "case-copy-help" : "sr-only"} role="status">
        {status === "copied"
          ? "Extrait copié."
          : status === "selected"
            ? "Extrait sélectionné. Utilisez Copier dans le menu de sélection, ou Ctrl+C ou ⌘C au clavier."
            : ""}
      </p>
      <div className="case-expected">
        <h3>Résultat attendu</h3>
        <pre>{sample.expected}</pre>
      </div>
      <p className="case-code-why">
        <Formatted text={sample.why} />
      </p>
      {sample.source && <Passage citation={sample.source} />}
    </div>
  )
}

export function caseSections(study: CaseStudy, href: string): ReaderSection[] {
  const sections: ReaderSection[] = [
    {
      id: "atelier",
      navTitle: "Atelier illustré",
      kind: "Atelier illustré · Exemple construit",
      title: study.title,
      content: <>
        <div className="workshop-context">
          <p><Formatted text={study.simple} /></p>
          <PublishedCase study={study} />
        </div>
        <CaseExplorer study={study} href={href} />
      </>,
    },
  ]
  const id = decodeURIComponent(href.slice(href.lastIndexOf("/") + 1))
  const guide = visualGuides[id]
  if (guide)
    sections.push({
      id: "pas-a-pas",
      navTitle: "Pas à pas",
      kind: "Pas à pas",
      title: guide.title,
      content: <GuideReader guide={guide} source={study.source} />,
    })
  if (study.code)
    sections.push({
      id: "code",
      navTitle: "Code et commandes",
      kind: "Code et commandes",
      title: study.code.title,
      content: <CodeExample sample={study.code} id={id} />,
    })
  if (study.terminal)
    sections.push({
      id: "terminal",
      navTitle: study.terminal.navTitle ?? "Requête au service",
      kind: "Terminal",
      title: study.terminal.title,
      content: <CodeExample sample={study.terminal} id="terminal" />,
    })
  return sections
}
