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

function Experiment({ experiment }: { experiment: PaperStudy["experiment"] }) {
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
  sections.unshift(purposeSection(paper, href, sections[0]), ...workshops)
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
      content: <Experiment experiment={study.experiment} />,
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
