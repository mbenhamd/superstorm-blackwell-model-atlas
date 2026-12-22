import { Fragment, useRef, useState } from "react"
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpenText,
  ExternalLink,
  Info,
  Layers3,
  ListTree,
  Minus,
  Plus,
  Route as RouteIcon,
  ZoomIn,
} from "lucide-react"
import { caseStudies } from "./ateliers"
import { CaseHeader, caseSections } from "./case-explorer"
import { journeys, papers } from "./data"
import { Demo } from "./demos"
import { EmbeddingExplorer } from "./atlas-graphics"
import {
  chapterLink,
  getChapter,
  getLesson,
  journeyLink,
  lessonLink,
  paperLessonIds,
  prerequisites,
} from "./library"
import { CloseButton, Modal } from "./navigation"
import { readingForLesson } from "./model-readings"
import { termsForModel } from "./model-terms"
import { Kicker } from "./overview"
import { GuidedFigure } from "./paper-figure"
import { Formatted, LinkedLessons, Passage, ReaderLayout, References, type ReaderSection } from "./reader-layout"
import { RequestTrace } from "./request-trace"
import { purposeSection } from "./purpose-section"
import { traceSection } from "./content/runtime-trace"
import { engramSection } from "./content/engram-example"
import { loraLabSection } from "./content/lora-deep"
import { harnessLabSection } from "./content/harnais"
import { EngramTable } from "./engram-table"
import { LoRALab } from "./lora-lab"
import { HarnessLab } from "./harness-lab"
import { SslLab } from "./ssl-lab"
import { InferenceRouteLab } from "./inference-route-lab"
import { MechanismLab } from "./mechanism-lab"
import { KernelLab } from "./kernel-lab"
import { FlashInferLab } from "./flashinfer-lab"
import { lessonLabSection } from "./lab-sections"
import { ReadingCheck, RelatedPaperFigures, Terms, WorkedExample } from "./paper-reader"
import { ModelExecutionSection } from "./model-execution"
import { executionSection, executionTitle } from "./content/model-execution"
export { PaperPage } from "./paper-reader"
import type { Citation, Figure, Lesson } from "./types"
import { useMediaQuery } from "./use-media-query"
import "./reader-mobile.css"

function Diagrams({ steps, facets }: { steps: Lesson["steps"]; facets: boolean }) {
  const [selected, setSelected] = useState(0)
  const current = steps[selected]
  if (!current) return null
  const List = facets ? "ul" : "ol"
  return (
    <div className="mechanism">
      <div className={"mechanism-flow" + (facets ? " mechanism-facets" : "")} role="group"
        aria-label={facets ? "Repères de lecture" : "Explorer les étapes du mécanisme"}>
        {steps.map((step, index) => (
          <Fragment key={index}>
            {!facets && index > 0 && <ArrowRight className="mechanism-arrow" size={15} aria-hidden="true" />}
            <button
              type="button"
              className="mechanism-node"
              aria-pressed={selected === index}
              onClick={() => setSelected(index)}
            >
              <span>{facets ? "Repère" : "Étape"} {String(index + 1).padStart(2, "0")}</span>
              <strong>{step.label}</strong>
            </button>
          </Fragment>
        ))}
      </div>
      <div className="mechanism-detail" aria-live="polite" aria-atomic="true">
        <h3>{current.label}</h3>
        <p>
          <Formatted text={current.detail} />
        </p>
        {current.lesson && (
          <a className="text-link" href={lessonLink(current.lesson)}>
            {getLesson(current.lesson)?.title ?? current.label} <ArrowUpRight size={13} />
          </a>
        )}
      </div>
      <details className="mechanism-transcript">
        <summary>{facets ? "Lire tous les repères" : "Lire toutes les étapes"}</summary>
        <List className="diagram-steps">
          {steps.map((step, index) => (
            <li key={index}>
              <span className="step-marker">{String(index + 1).padStart(2, "0")}</span>
              <div>
                <h3>
                  {step.lesson ? (
                    <a href={lessonLink(step.lesson)}>
                      {step.label} <ArrowUpRight size={14} />
                    </a>
                  ) : (
                    step.label
                  )}
                </h3>
                <p>
                  <Formatted text={step.detail} />
                </p>
              </div>
            </li>
          ))}
        </List>
      </details>
    </div>
  )
}

function FigureView({ figure }: { figure: Figure }) {
  const [zoom, setZoom] = useState(false)
  const [original, setOriginal] = useState(false)
  return (
    <>
      <figure className="reading-figure">
        <button
          className="figure-image"
          type="button"
          onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true })
            setOriginal(false)
            setZoom(true)
          }}
          aria-haspopup="dialog"
          aria-label={"Agrandir la figure. " + figure.alt}
        >
          <img loading="lazy" src={figure.file} alt={figure.alt} />
          <span>
            <ZoomIn size={15} /> Agrandir
          </span>
        </button>
        <figcaption>
          <Formatted text={figure.caption} />
          <small>{figure.credit}</small>
        </figcaption>
      </figure>
      {zoom && (
        <Modal
          label={"Figure agrandie. " + figure.alt}
          className="figure-dialog"
          onClose={() => setZoom(false)}
        >
          <div className="figure-toolbar">
            <b>Figure agrandie</b>
            <button
              className="secondary-button"
              onClick={() => setOriginal((value) => !value)}
              aria-pressed={original}
            >
              {original ? <Minus size={15} /> : <Plus size={15} />}{" "}
              {original ? "Ajuster" : "Taille originale"}
            </button>
            <a
              className="icon-btn"
              href={figure.file}
              target="_blank"
              rel="noreferrer"
              aria-label="Ouvrir l’image originale dans un nouvel onglet"
            >
              <ExternalLink size={16} />
            </a>
            <CloseButton onClick={() => setZoom(false)} />
          </div>
          <div
            key={original ? "original" : "fit"}
            className={"zoom-stage" + (original ? " actual-size" : "")}
            tabIndex={0}
            role="region"
            aria-label="Image agrandie, défilement disponible à la taille originale"
          >
            <img src={figure.file} alt={figure.alt} />
          </div>
          <div className="zoom-caption">
            <Formatted text={figure.caption} />
            <small>{figure.credit}</small>
          </div>
        </Modal>
      )}
    </>
  )
}

function layerTone(kind: string) {
  if (/kda/i.test(kind)) return "map-tone-4"
  if (/deltanet|gdn/i.test(kind)) return "map-tone-5"
  if (/fenêtre|sliding/i.test(kind)) return "map-tone-1"
  if (/comprim|compressed/i.test(kind)) return "map-tone-3"
  if (/index|éparse|sparse|dsa|qsa/i.test(kind)) return "map-tone-2"
  return "map-tone-0"
}
function layerMarks(label: string) {
  return [
    label.includes("sélection réutilisée") ? "reused-selection" : "",
    label.includes("KV du bloc d’indice") ? "shared-kv" : "",
  ]
    .filter(Boolean)
    .join(" ")
}

function ModelMap({ lesson }: { lesson: Lesson }) {
  const layers = lesson.layers ?? []
  const [chosen, setChosen] = useState(0)
  const compact = useMediaQuery("(max-width: 700px), (pointer: coarse)")
  const grid = useRef<HTMLDivElement>(null)
  const layer = layers[chosen]
  if (!layer) return null
  const kinds = [...new Set(layers.map((item) => item.kind))]
  const detail = (
    <div className="map-detail">
      <label className="map-picker">
        Couche
        <select
          aria-label="Examiner une couche"
          value={chosen}
          onChange={(event) => setChosen(Number(event.target.value))}
        >
          {layers.map((_, index) => (
            <option value={index} key={index}>
              {index}
            </option>
          ))}
        </select>
      </label>
      <strong>{layer.label}</strong>
      {layer.lesson && (
        <a className="text-link" href={lessonLink(layer.lesson)}>
          Lire la notion <ArrowRight size={13} />
        </a>
      )}
    </div>
  )
  return (
    <div className="model-map">
      <div className="map-top">
        <strong>
          <Layers3 size={15} /> Mélangeurs par couche
        </strong>
        <span>{layers.length} couches</span>
      </div>
      {compact && detail}
      <div
        className="map-grid"
        aria-label="Couches du modèle"
        ref={grid}
        onKeyDown={(event) => {
          const colCount = grid.current
            ? getComputedStyle(grid.current).gridTemplateColumns.split(" ").length
            : 1
          const delta: Record<string, number> = {
            ArrowRight: 1,
            ArrowLeft: -1,
            ArrowUp: -colCount,
            ArrowDown: colCount,
          }
          const next =
            event.key === "Home"
              ? 0
              : event.key === "End"
                ? layers.length - 1
                : event.key in delta
                  ? Math.max(0, Math.min(layers.length - 1, chosen + delta[event.key]))
                  : -1
          if (next >= 0) {
            event.preventDefault()
            setChosen(next)
            ;(grid.current?.children[next] as HTMLElement)?.focus()
          }
        }}
      >
        {layers.map((cell, index) => {
          const shared = {
            className: [
              "map-cell",
              layerTone(cell.kind),
              layerMarks(cell.label),
              chosen === index ? "selected" : "",
            ].join(" "),
            title: cell.label,
            "aria-label": "Indice " + index + " · " + cell.label,
            tabIndex: chosen === index ? 0 : -1,
            onFocus: () => setChosen(index),
            onMouseEnter: () => setChosen(index),
          }
          return cell.lesson ? (
            <a key={index} {...shared} href={lessonLink(cell.lesson)}>
              {index}
            </a>
          ) : (
            <button key={index} {...shared} type="button" onClick={() => setChosen(index)}>
              {index}
            </button>
          )
        })}
      </div>
      <div className="map-legend">
        {kinds.map((kind) => (
          <span key={kind}>
            <i className={layerTone(kind)} />
            {kind}
          </span>
        ))}
        {layers.some((cell) => cell.label.includes("sélection réutilisée")) && (
          <span>
            <i className="map-mark reused-selection" /> Sélection réutilisée
          </span>
        )}
        {layers.some((cell) => cell.label.includes("KV du bloc d’indice")) && (
          <span>
            <i className="map-mark shared-kv" /> KV d’un autre bloc
          </span>
        )}
      </div>
      {!compact && detail}
      {lesson.layerNote && (
        <p className="map-note">
          <Formatted text={lesson.layerNote} />
        </p>
      )}
    </div>
  )
}

function JourneyContext({ lesson }: { lesson: Lesson }) {
  const matching = journeys.filter((journey) => journey.lessons.includes(lesson.id))
  return matching.length ? (
    <div className="reading-journeys">
      {matching.map((journey) => {
        const index = journey.lessons.indexOf(lesson.id)
        const previous = getLesson(journey.lessons[index - 1] ?? "")
        const next = getLesson(journey.lessons[index + 1] ?? "")
        return (
          <div className="reading-journey" key={journey.id}>
            <div className="reading-journey-head">
              <a href={journeyLink(journey.id)}>
                <RouteIcon size={15} />
                {journey.title}
              </a>
              <span>
                Étape {index + 1} / {journey.lessons.length}
              </span>
            </div>
            <div className="journey-pagination">
              {previous && (
                <a href={lessonLink(previous.id)}>
                  <ArrowLeft size={15} />
                  <span>
                    <small>Étape précédente</small>
                    {previous.title}
                  </span>
                </a>
              )}
              {next && (
                <a href={lessonLink(next.id)}>
                  <span>
                    <small>Étape suivante</small>
                    {next.title}
                  </span>
                  <ArrowRight size={15} />
                </a>
              )}
            </div>
          </div>
        )
      })}
    </div>
  ) : null
}

function combinePassages(citations: Citation[]): Citation[] {
  const grouped = new Map<string, { citation: Citation; passages: Set<string> }>()
  for (const citation of citations) {
    const key = citation.id + "@" + (citation.page ?? "")
    const existing = grouped.get(key)
    if (existing) existing.passages.add(citation.at)
    else grouped.set(key, { citation, passages: new Set([citation.at]) })
  }
  return [...grouped.values()].map(({ citation, passages }) => ({ ...citation, at: [...passages].join("\n") }))
}

export function LessonPage({ lesson }: { lesson: Lesson }) {
  const chapter = getChapter(lesson.chapter)
  const before = prerequisites(lesson)
  const relatedPapers = papers.filter((paper) => paperLessonIds(paper).includes(lesson.id))
  const study = caseStudies[lesson.id]
  const href = lessonLink(lesson.id)
  const reading = readingForLesson(lesson.id)
  const workshops = caseSections(study, href)
  const sections: ReaderSection[] = reading ? [
    {
      id: "architecture", navTitle: "Schéma d’architecture", title: reading.diagram.title,
      content: <>
        <GuidedFigure diagram={reading.diagram} />
        <details className="model-glossary">
          <summary>Les termes du schéma</summary>
          <Terms items={termsForModel(lesson.id)} linkToDefinition />
        </details>
        <Passage citation={reading.diagram.source} />
      </>,
    },
    {
      id: "exemple", navTitle: "Exemple chiffré", kind: "Exemple chiffré", title: reading.worked.title,
      content: <>
        <WorkedExample example={reading.worked} />
        <a className="text-link" href={href + "?section=sources"}>
          Consulter les sources de l’exemple <ArrowRight size={14} />
        </a>
      </>,
    },
    {
      id: executionSection, navTitle: executionTitle, title: executionTitle,
      content: <ModelExecutionSection key={lesson.id} lessonId={lesson.id} />,
    },
    {
      id: "question", title: "Vérifier sa compréhension",
      content: <ReadingCheck check={reading.check} />,
    },
  ] : [...workshops]
  if (lesson.id === traceSection.lesson)
    sections.unshift({ id: traceSection.section, title: traceSection.title, content: <RequestTrace /> })
  if (lesson.id === engramSection.lesson)
    sections.unshift({ id: engramSection.section, title: engramSection.title, content: <EngramTable /> })
  if (lesson.id === loraLabSection.lesson)
    sections.unshift({ id: loraLabSection.section, title: loraLabSection.title, content: <LoRALab /> })
  if (lesson.id === harnessLabSection.lesson)
    sections.unshift({ id: harnessLabSection.section, title: harnessLabSection.title, content: <HarnessLab /> })
  const labSection = lessonLabSection(lesson.id)
  if (labSection) {
    const Lab =
      labSection.kind === "vision"
        ? SslLab
        : labSection.kind === "inference"
          ? InferenceRouteLab
          : labSection.kind === "flashinfer"
            ? FlashInferLab
            : labSection.kind === "kernel"
              ? KernelLab
              : MechanismLab
    sections.unshift({ id: labSection.section, title: labSection.title, content: <Lab lessonId={lesson.id} /> })
  }
  if (lesson.id === "runtime") {
    sections.unshift({
      id: executionSection, navTitle: executionTitle, title: executionTitle,
      content: <ModelExecutionSection key={lesson.id} />,
    })
  }
  sections.unshift(purposeSection(lesson, href, sections[0]))
  const layerMap = { id: "carte", title: "Carte des couches", content: <ModelMap lesson={lesson} /> }
  if (reading && lesson.layers?.length) sections.push(layerMap)
  sections.push({
    id: "definition",
    title: lesson.question,
    navTitle: reading ? "Vue d’ensemble" : "Définition",
    content: <>
      <p className="definition"><Formatted text={lesson.definition} /></p>
      {reading && <p className="illustrated-example"><Formatted text={lesson.example} /></p>}
      {before.length > 0 && (
        <div className="prerequisites">
          <span><ListTree size={15} /> À lire avant</span>
          {before.map(item => <a href={lessonLink(item.id)} key={item.id}>{item.title} <ArrowUpRight size={12} /></a>)}
        </div>
      )}
    </>,
  })
  if (!reading && lesson.layers?.length) sections.push(layerMap)
  if (lesson.id === "embedding")
    sections.push({ id: "table", title: "Manipuler la table d’embeddings", content: <EmbeddingExplorer /> })
  if (lesson.demo)
    sections.push({ id: "experience", title: "Manipuler le schéma", content: <Demo kind={lesson.demo} /> })
  if (lesson.steps.length)
    sections.push({
      id: "mecanisme",
      title: lesson.id === "embedding" ? "Lecture d’une table à trois colonnes" :
        lesson.stepLayout === "facets" ? "Repères de lecture" : "Le mécanisme",
      content: <Diagrams steps={lesson.steps} facets={lesson.stepLayout === "facets"} />,
    })
  if (lesson.figures?.length)
    sections.push({
      id: "figures",
      title: lesson.figures.length === 1 ? "Figure commentée" : "Figures commentées",
      content: (
        <div className="figure-stack">
          {lesson.figures.map((figure) => (
            <FigureView key={figure.file} figure={figure} />
          ))}
        </div>
      ),
    })
  if (reading) sections.push(...workshops)
  else sections.push({
    id: "exemple",
    title: "Exemple",
    content: <p className="illustrated-example"><Formatted text={lesson.example} /></p>,
  })
  sections.push({
    id: "limites",
    title: "Limites et conditions",
    content: <div className="caveat"><Info size={17} /><p><Formatted text={lesson.caveat} /></p></div>,
  })
  if (lesson.related?.length)
    sections.push({ id: "liens", title: "Notions liées", content: <LinkedLessons ids={lesson.related} /> })
  if (relatedPapers.length)
    sections.push({
      id: "articles-lies",
      title: "Articles associés",
      content: <RelatedPaperFigures items={relatedPapers} />,
    })
  sections.push({
    id: "sources",
    title: "Sources et passages",
    content: <References citations={reading
      ? combinePassages([reading.diagram.source, ...reading.sources, ...lesson.sources])
      : lesson.sources} />,
  })
  const heading = <Kicker icon={reading ? Layers3 : BookOpenText}>
    <a href={chapterLink(lesson.chapter)}>{chapter?.title}</a> <span className="kicker-slash">/</span>{" "}
    {reading ? "Architecture" : "Notion"}
  </Kicker>
  return (
    <article className={reading ? "reader-page study-reader model-reader" : "reader-page"}>
      {reading ? <header className="reader-header">
        {heading}
        <div className="model-title-row">
          <h1>{lesson.title}</h1>
          {lesson.layers?.length && <a className="text-link" href={href + "?section=carte"}>
            <Layers3 size={15} /> Carte des {lesson.layers.length} couches <ArrowRight size={14} />
          </a>}
        </div>
      </header> : <CaseHeader title={lesson.title}>{heading}</CaseHeader>}
      <ReaderLayout sections={sections} href={href} after={<JourneyContext lesson={lesson} />} />
    </article>
  )
}
