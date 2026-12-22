import { useMemo, useState } from "react"
import { ArrowRight, ArrowUpRight, CheckCheck, ChevronDown, FileText, Info, ScanLine } from "lucide-react"
import { caseStudies } from "./ateliers"
import { CaseHeader, caseSections } from "./case-explorer"
import { paperStudies } from "./data"
import { Demo } from "./demos"
import { getLesson, lessonLink, paperLessonIds, paperLink } from "./library"
import { Kicker } from "./overview"
import { GuidedFigure } from "./paper-figure"
import { purposeSection } from "./purpose-section"
import { Formatted, LinkedLessons, Passage, ReaderLayout, References, type ReaderSection } from "./reader-layout"
import type { PaperStudy } from "./readings/types"
import type { Paper } from "./types"

export function RelatedPaperFigures({ items }: { items: Paper[] }) {
  return (
    <ul className="notion-paper-links">
      {items.map((paper) => {
        const diagram = paperStudies[paper.id]?.diagram
        return (
          <li key={paper.id}>
            <span className="paper-year">{paper.year}</span>
            <div>
              <a href={paperLink(paper.id)} className="notion-paper-title">
                {paper.title} <ArrowUpRight size={14} />
              </a>
              {diagram && (
                <a className="notion-paper-figure" href={paperLink(paper.id) + "?section=figure"}>
                  <ScanLine size={14} />
                  <span>Figure commentée · {diagram.title}</span>
                  <ArrowRight size={13} />
                </a>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
}

export function Terms({ items, linkToDefinition = false }: { items: PaperStudy["vocabulary"]; linkToDefinition?: boolean }) {
  return (
    <dl className="study-terms">
      {items.map(({ term, meaning, lesson }) => (
        <div key={term}>
          <dt>
            {lesson && getLesson(lesson) ? (
              <a href={lessonLink(lesson) + (linkToDefinition ? "?section=definition" : "")}>
                <Formatted text={term} /> <ArrowUpRight size={13} />
              </a>
            ) : (
              <Formatted text={term} />
            )}
          </dt>
          <dd>
            <Formatted text={meaning} />
          </dd>
        </div>
      ))}
    </dl>
  )
}

export function WorkedExample({ example }: { example: PaperStudy["worked"] }) {
  return (
    <div className="worked-example">
      <p className="study-lead">
        <Formatted text={example.assumptions} />
      </p>
      <ol className="worked-steps">
        {example.steps.map((step, index) => (
          <li key={index}>
            <span className="worked-number" aria-hidden="true">
              {index + 1}
            </span>
            <div>
              <h3>
                <Formatted text={step.label} />
              </h3>
              <p>
                <Formatted text={step.detail} />
              </p>
            </div>
          </li>
        ))}
      </ol>
      <p className="worked-conclusion">
        <Formatted text={example.conclusion} />
      </p>
    </div>
  )
}

export function ReadingCheck({ check }: { check: PaperStudy["check"] }) {
  return (
    <div className="study-check">
      <h3><Formatted text={check.question} /></h3>
      <details>
        <summary>
          <CheckCheck size={15} /> <span className="check-show">Voir la réponse</span>
          <span className="check-hide">Masquer la réponse</span> <ChevronDown size={14} />
        </summary>
        <p><Formatted text={check.answer} /></p>
      </details>
    </div>
  )
}

function numericValue(value: string): number | undefined {
  const clean = value.trim().replace(/−/g, "-").replace(/,/g, ".")
  if (!/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(clean)) return undefined
  const parsed = Number(clean)
  return Number.isFinite(parsed) ? parsed : undefined
}

type ResultGraphicSpec = {
  columns: number[]
  pairedColumns?: [number, number]
  rowLabel?: (row: string[]) => string
  note?: string
}

/**
 * Only publish a chart when the paper dossier has reviewed the metric and its
 * row conditions. A numeric-looking cell elsewhere in a table is not enough.
 */
const resultGraphicSpecs: Record<string, ResultGraphicSpec> = {
  "article-mae": { columns: [1, 2], note: "ViT-L/16 · ImageNet-1K · tableau 1d" },
  "article-dinov2": { columns: [2, 3], note: "Ablation MIM · même nombre d’itérations · tableau 3b" },
  "article-dinov3": {
    columns: [2],
    note: "ADE20K mIoU · résolution du Gram teacher explicitée dans chaque ligne · figure 9b",
    rowLabel: row => `${row[0]} · ${row[1]}`,
  },
  "papier-edgecrafter": { columns: [1], note: "COCO val2017 · box AP · tableau 6" },
  "papier-detr": { columns: [1], note: "COCO 2017 · box AP · tableau 4" },
  "papier-gqa": { columns: [1], note: "T5-XXL · secondes par exemple et par puce · tableau 1" },
  "papier-kimi-linear": { columns: [1, 2], note: "Ablation 16 couches · perplexité publiée · tableau 1" },
  "article-engram": { columns: [], pairedColumns: [1, 2], note: "MoE-27B contre Engram-27B · scores en pourcentage · tableau 1" },
  "article-freehand": { columns: [], pairedColumns: [2, 3], note: "Terminal-Bench 4 · 63 tâches · 5 essais par configuration · tableaux 2 et 7" },
  "article-flashinfer": { columns: [], pairedColumns: [1, 2], note: "SGLang v0.3.4 sur H100 FP16 · ITL médian en ms (plus bas = meilleur) · figure 7" },
  "article-flashattention-3": { columns: [2, 1], note: "NVIDIA H100 SXM5 · FP16 · ablations indépendantes · tableau 2" },
  "article-deepseek-v2-mla": { columns: [1, 2, 3], note: "Évaluation interne DeepSeek-AI · scores publiés · tableau 2" },
  "article-mamba-2-ssd": { columns: [1, 3], note: "Modèles 2,7B entraînés sur 300B tokens de The Pile · tableau 3" },
  "article-mooncake": { columns: [1, 2], note: "Simulation sur traces de production Kimi · taux de hit du pool KV · tableau 1" },
  "article-nsa": { columns: [3, 2], note: "Volume mémoire au décodage (d = 16, n = 16, l’ = 64, w = 512) · tableau 4" },
  "article-vattention": { columns: [1, 3], note: "Tokens par groupe de pages physiques CUDA VMM selon le modèle et le TP · tableau 8" },
}

function ResultGraphic({ paperId, experiment }: { paperId: string; experiment: PaperStudy["experiment"] }) {
  const spec = resultGraphicSpecs[paperId]
  const metrics = useMemo(() => {
    if (spec?.pairedColumns) {
      const [leftColumn, rightColumn] = spec.pairedColumns
      const values = experiment.rows.map(row => [numericValue(row[leftColumn]), numericValue(row[rightColumn])] as const)
      if (values.every(([left, right]) => left !== undefined && right !== undefined)) {
        return [{ label: `${experiment.columns[leftColumn]} / ${experiment.columns[rightColumn]}`, columns: spec.pairedColumns, values, present: values.flat().filter((value): value is number => value !== undefined), paired: true as const }]
      }
      return []
    }
    return (spec?.columns ?? []).flatMap(column => {
    const label = experiment.columns[column]
    if (!label) return []
    const values = experiment.rows.map(row => numericValue(row[column]))
    const present = values.filter((value): value is number => value !== undefined)
      return present.length >= 2 ? [{ label, column, values, present, paired: false as const }] : []
    })
  }, [experiment, spec])
  const [selected, setSelected] = useState(0)
  if (!metrics.length) return null
  const metric = metrics[Math.min(selected, metrics.length - 1)]
  const max = Math.max(...metric.present, 0)
  const min = Math.min(...metric.present, 0)
  const span = max - min || 1
  const zero = ((0 - min) / span) * 100
  return (
    <figure className="result-graphic" aria-labelledby="result-graphic-title">
      <div className="result-graphic-head">
        <div>
          <p className="result-graphic-kicker">Lecture visuelle du tableau</p>
          <h3 id="result-graphic-title">{metric.label}</h3>
        </div>
        <span className="result-graphic-count">{metric.present.length} observations · valeur publiée</span>
      </div>
      {metrics.length > 1 && (
        <div className="result-graphic-tabs" role="tablist" aria-label="Mesure à afficher">
          {metrics.map((item, index) => (
            <button
              key={item.label}
              type="button"
              role="tab"
              aria-selected={selected === index}
              onClick={() => setSelected(index)}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
      {metric.paired && (
        <div className="result-graphic-key" aria-label="Légende des deux séries">
          <span><i data-series="left" /> {experiment.columns[metric.columns[0]]}</span>
          <span><i data-series="right" /> {experiment.columns[metric.columns[1]]}</span>
        </div>
      )}
      <div className={metric.paired ? "result-graphic-plot result-graphic-paired" : "result-graphic-plot"} aria-label={`Barres comparant les valeurs publiées pour ${metric.label}`}>
        {experiment.rows.map((row, index) => {
          if (metric.paired) {
            const [leftValue, rightValue] = metric.values[index]
            if (leftValue === undefined || rightValue === undefined) return null
            const leftWidth = Math.abs(leftValue / span) * 100
            const rightWidth = Math.abs(rightValue / span) * 100
            const delta = rightValue - leftValue
            return (
              <div className="result-graphic-row" key={row[0]}>
                <span className="result-graphic-label">{spec?.rowLabel?.(row) ?? row[0]}</span>
                <span className="result-graphic-track result-graphic-paired-track">
                  <i data-series="left" style={{ width: `${leftWidth}%` }} />
                  <i data-series="right" style={{ width: `${rightWidth}%` }} />
                </span>
                <strong className="result-graphic-paired-values">
                  <span data-series="left" title={experiment.columns[metric.columns[0]]} aria-label={`${experiment.columns[metric.columns[0]]}: ${leftValue}`}>{leftValue.toLocaleString("fr-FR")}</span>
                  <span data-series="right" title={experiment.columns[metric.columns[1]]} aria-label={`${experiment.columns[metric.columns[1]]}: ${rightValue}`}>{rightValue.toLocaleString("fr-FR")}</span>
                  <small>Δ {delta > 0 ? "+" : ""}{delta.toLocaleString("fr-FR")}</small>
                </strong>
              </div>
            )
          }
          const value = metric.values[index]
          if (value === undefined) return null
          const width = Math.abs(value / span) * 100
          const left = value < 0 ? zero - width : zero
          return (
            <div className="result-graphic-row" key={row[0]}>
              <span className="result-graphic-label">{spec?.rowLabel?.(row) ?? row[0]}</span>
              <span className="result-graphic-track">
                <i className="result-graphic-zero" style={{ left: `${zero}%` }} aria-hidden="true" />
                <i style={{ left: `${left}%`, width: `${width}%` }} />
              </span>
              <strong>{row[metric.column]}</strong>
            </div>
          )
        })}
      </div>
      <figcaption>
        {spec?.note}. {metric.paired ? "Chaque ligne garde les deux mesures du même benchmark. La troisième valeur donne l’écart de la seconde mesure à la première." : "La largeur est normalisée à la valeur absolue la plus grande de cette colonne."} Les barres servent à lire les écarts entre lignes, pas à conclure qu’une configuration est meilleure. Les unités et les conditions restent celles du tableau associé.
      </figcaption>
    </figure>
  )
}

function Experiment({ paperId, experiment }: { paperId: string; experiment: PaperStudy["experiment"] }) {
  return (
    <>
      <p className="study-lead">
        <Formatted text={experiment.protocol} />
      </p>
      <table className="study-table" role="table">
        <caption className="sr-only">{experiment.title}</caption>
        <thead role="rowgroup">
          <tr role="row">
            {experiment.columns.map((column, i) => (
              <th role="columnheader" scope="col" key={i}>
                <Formatted text={column} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {experiment.rows.map((row, i) => (
            <tr role="row" key={i}>
              {row.map((cell, j) => {
                const content = (
                  <>
                    <span className="cell-label" aria-hidden="true">
                      {experiment.columns[j]}
                    </span>
                    <span>
                      <Formatted text={cell} />
                    </span>
                  </>
                )
                return j === 0 ? (
                  <th key={j} role="rowheader" scope="row">
                    {content}
                  </th>
                ) : (
                  <td key={j} role="cell">
                    {content}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <ResultGraphic paperId={paperId} experiment={experiment} />
      <Passage citation={experiment.source} />
      <div className="evidence-takeaway">
        <h3>Lecture du résultat</h3>
        <p>
          <Formatted text={experiment.interpretation} />
        </p>
      </div>
    </>
  )
}

export function PaperPage({ paper }: { paper: Paper }) {
  const study = paperStudies[paper.id]
  const atelier = caseStudies[paper.id]
  const href = paperLink(paper.id)
  const workshops = caseSections(atelier, href)
  const sections: ReaderSection[] = [
    {
      id: "figure",
      navTitle: "Figure commentée",
      kind: "Figure commentée",
      title: study.diagram.title,
      content: (
        <>
          <p className="case-paper-question">{paper.question}</p>
          <GuidedFigure diagram={study.diagram} />
          <Passage citation={study.diagram.source} />
        </>
      ),
    },
    { id: "vocabulaire", title: "Termes de l’article", content: <Terms items={study.vocabulary} /> },
    {
      id: "methode",
      title: "Le mécanisme",
      content: (
        <div className="study-mechanism">
          {study.mechanism.map((part) => (
            <div className="study-mechanism-part" key={part.title}>
              <h3>{part.title}</h3>
              {part.paragraphs.map((text, i) => (
                <p key={i}>
                  <Formatted text={text} />
                </p>
              ))}
              <Passage citation={part.source} />
            </div>
          ))}
        </div>
      ),
    },
    {
      id: "exemple",
      title: study.worked.title,
      navTitle: "Exemple construit",
      kind: "Exemple construit",
      content: <WorkedExample example={study.worked} />,
    },
  ]
  // Keep the canonical annotated figure directly after the motivation. The
  // workshop is the applied reading that follows the publication's own figure.
  sections.unshift(purposeSection(paper, href, sections[0]))
  sections.push(...workshops)
  if (study.demo)
    sections.push({ id: "experience", title: "Manipuler le mécanisme", content: <>
      <Demo kind={study.demo} />
      {study.demoSource && <Passage citation={study.demoSource} />}
    </> })
  sections.push(
    {
      id: "resultat",
      navTitle: "Résultat publié",
      kind: "Comparaison publiée",
      title: study.experiment.title,
      content: <Experiment paperId={paper.id} experiment={study.experiment} />,
    },
    {
      id: "limites",
      title: "Limites de l’expérience",
      content: (
        <div className="caveat">
          <Info size={17} />
          <p>
            <Formatted text={study.experiment.boundary} />
          </p>
        </div>
      ),
    },
    {
      id: "question",
      title: "Vérifier sa compréhension",
      content: <ReadingCheck check={study.check} />,
    },
    {
      id: "liens",
      title: "Notions associées",
      content: <LinkedLessons ids={paperLessonIds(paper)} />,
    },
    { id: "sources", title: "Publication et passages",
      content: <><Passage citation={study.mechanism[0]?.source ?? paper.source} prominent /><References citations={study.demoSource ? [paper.source, study.demoSource] : [paper.source]} /></> },
  )
  return (
    <article className="reader-page paper-reader study-reader">
      <CaseHeader title={paper.title}>
        <Kicker icon={FileText}>
          <a href="#/articles">Article scientifique</a> <span className="kicker-slash">/</span> {paper.year}
        </Kicker>
      </CaseHeader>
      <ReaderLayout sections={sections} href={href} label="Dans cet article" />
    </article>
  )
}
