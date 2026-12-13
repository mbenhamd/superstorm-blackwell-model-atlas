import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { chapters, lessons, papers, journeys, manuscriptSource } from "../src/curriculum"
import manuscriptPassages from "../src/content/these-passages.json"
import { priorReading } from "../src/prior-reading"
import { paperStudies } from "../src/readings"
import { caseStudies } from "../src/ateliers"
import { visualGuides } from "../src/parcours-visuels"
import { purposes, purposeCitation } from "../src/purposes"
import { checkAteliers } from "./check-ateliers"
import { validateNavigationTaxonomy } from "../src/navigation-taxonomy"
import type { Citation, Reference } from "../src/types"
import { modelReadings, readingForLesson } from "../src/model-readings"
import { modelExecution, defaultExecutionModel } from "../src/content/model-execution"
import { modelFigures } from "./model-figures"
import type { FigureRegion } from "../src/readings/types"

function validRegion({ label, explanation, box }: FigureRegion) {
  const [x, y, w, h] = box
  return label.trim() && explanation.trim() && box.length === 4 && box.every(Number.isFinite) &&
    x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= 100.001 && y + h <= 100.001
}

const root = resolve(import.meta.dir, "..")
const sourceFile = resolve(root, "../evidence/sources.json")

/** Fail the build on a dangling learning path, broken local figure or unsupported citation. */
export function checkContent(): Record<string, Reference> {
  const sources = JSON.parse(readFileSync(sourceFile, "utf8")).sources
  const references: Record<string, Reference> = {}
  const problems = validateNavigationTaxonomy()
  const chapterIds = new Set(chapters.map((c) => c.id))
  const lessonIds = new Set(lessons.map((l) => l.id))
  const ids = new Set<string>()
  const figures = new Set<string>()
  function id(value: string) {
    if (ids.has(value) || !/^[a-z0-9][a-z0-9.-]*$/.test(value))
      problems.push("Identifiant en double ou invalide : " + value)
    ids.add(value)
  }
  function link(from: string, value: string) {
    if (!lessonIds.has(value)) problems.push(from + " → fiche absente : " + value)
  }
  function source(from: string, citation: Citation) {
    const ref = sources[citation.id]
    const local = ref?.local_document
    const localPdf = local && /^[\w.-]+\.pdf$/.test(local.filename) && /^[a-f0-9]{64}$/.test(local.sha256)
      && Number.isInteger(local.pages) && local.pages > 0
    if (!ref || !citation.at.trim() || (local ? !localPdf || citation.page === undefined : !/^https?:\/\//.test(ref.url))) {
      problems.push(from + " → source ou passage absent : " + citation.id)
      return
    }
    const pdf = local ?? ref.academy_dossier_pdf
    if (citation.page !== undefined && (!pdf || !Number.isInteger(citation.page) || citation.page < 1 || citation.page > pdf.pages)) {
      problems.push(from + " → page absente de la révision du PDF : " + citation.id + " p. " + citation.page)
    }
    references[citation.id] = {
      url: local ? undefined : pdf?.url ?? ref.academy_full_text_review?.url ?? ref.url,
      localFilename: local?.filename,
      title: ref.title || citation.id,
      revision: ref.revision ?? ref.last_recheck?.revision,
      retrieved_at:
        pdf?.retrieved_at ??
        ref.academy_full_text_review?.retrieved_at ??
        ref.retrieved_at ??
        ref.last_recheck?.retrieved_at ??
        ref.accessed_on,
    }
  }
  for (const lesson of lessons) {
    id(lesson.id)
    if (
      !chapterIds.has(lesson.chapter) ||
      !lesson.steps.length ||
      !lesson.sources.length ||
      [lesson.title, lesson.question, lesson.definition, lesson.example, lesson.caveat].some((s) => !s.trim())
    )
      problems.push("Fiche incomplète : " + lesson.id)
    lesson.sources.forEach((c) => source(lesson.id, c))
    if (lesson.chapter === "these" && !lesson.sources.some(c => c.id === manuscriptSource))
      problems.push("Passage du manuscrit absent : " + lesson.id)
    lesson.related?.forEach((to) => link(lesson.id, to))
    for (const step of [...lesson.steps, ...(lesson.layers ?? [])])
      if (step.lesson) link(lesson.id, step.lesson)
    for (const figure of lesson.figures || []) {
      if (
        !/^figures\/[\w.-]+\.(png|jpe?g|svg)$/.test(figure.file) ||
        !existsSync(resolve(root, "public", figure.file)) ||
        ![figure.alt, figure.caption, figure.credit].every((s) => s.trim())
      )
        problems.push("Figure incomplète : " + figure.file)
      if (/\.(png|jpe?g)$/.test(figure.file)) figures.add(figure.file)
    }
  }
  for (const paper of papers) {
    id(paper.id)
    source(paper.id, paper.source)
    paper.related.forEach((to) => link(paper.id, to))
    const study = paperStudies[paper.id]
    if (!study) {
      problems.push("Dossier d’article absent : " + paper.id)
      continue
    }
    for (const entry of study.vocabulary) if (entry.lesson) link(paper.id, entry.lesson)
    if (study.demoSource) source(paper.id, study.demoSource)
    for (const item of [...study.mechanism, study.diagram, study.experiment]) {
      if (item.source.page === undefined) problems.push("Page du passage à préciser : " + paper.id + " / " + item.title)
      source(paper.id, item.source)
    }
    const { diagram, experiment, worked } = study
    if (diagram.file !== "figures/articles/" + paper.id + ".svg" || !existsSync(resolve(root, "public", diagram.file)))
      problems.push("Schéma d’article manquant ou mal nommé : " + paper.id)
    for (const region of diagram.regions) {
      if (!validRegion(region))
        problems.push("Repère de figure invalide : " + paper.id + " / " + region.label)
    }
    if (experiment.columns.length < 2 || !experiment.rows.length || experiment.rows.some((row) =>
        row.length !== experiment.columns.length || row.some((cell) => !cell.trim())))
      problems.push("Comparaison publiée incomplète : " + paper.id)
    if (study.vocabulary.length === 0 || study.mechanism.some((part) => !part.paragraphs.length) ||
        study.mechanism.length < 2 || diagram.regions.length < 3 || worked.steps.length < 2 ||
        ![diagram.title, diagram.alt, diagram.caption, worked.assumptions, worked.conclusion, experiment.protocol,
          experiment.interpretation, experiment.boundary, study.check.question, study.check.answer].every((field) => field.trim()))
      problems.push("Dossier pédagogique incomplet : " + paper.id)
  }
  const paperIds = new Set(papers.map((paper) => paper.id))
  const modelKeys = new Set(modelFigures.map(({ key }) => key))
  for (const key of Object.keys(modelReadings))
    if (!modelKeys.has(key)) problems.push("Lecture sans modèle au catalogue : " + key)
  const modelLessons = new Set(lessons.filter(lesson => lesson.chapter === "modeles").map(lesson => lesson.id))
  if (!modelExecution[defaultExecutionModel]) problems.push("Modèle par défaut absent de la comparaison")
  for (const id of Object.keys(modelExecution))
    if (!modelLessons.has(id)) problems.push("Exécution sans modèle dans le catalogue · " + id)
  for (const { key, file, original, report } of modelFigures) {
    const lesson = "modele-" + key.replaceAll(".", "-")
    if (!modelLessons.delete(lesson) || !lessons.find(item => item.id === lesson)?.layers?.length)
      problems.push("Carte de couches absente du chapitre Modèles : " + lesson)
    const execution = modelExecution[lesson]
    if (!execution || ![execution.question, execution.prefill, execution.decode, execution.check].every(s => s.trim())) {
      problems.push("Exécution du modèle incomplète · " + lesson)
    } else {
      link(lesson, execution.related)
      source(lesson, execution.source)
      if (!lessons.find(item => item.id === lesson)?.sources.some(ref => ref.id === execution.source.id))
        problems.push("Source de l’exécution absente du modèle · " + lesson)
    }
    const reading = readingForLesson(lesson)
    if (!reading) {
      problems.push("Lecture d’architecture manquante : " + key)
      continue
    }
    const { diagram, worked, check } = reading
    if (diagram.file !== file || !existsSync(original) || !readFileSync(report, "utf8").includes("](architecture-flow.svg)"))
      problems.push("Schéma absent du modèle ou du rapport : " + key)
    if (diagram.regions.length < 3 || !diagram.regions.every(validRegion) ||
        new Set(diagram.regions.map(r => r.label)).size !== diagram.regions.length)
      problems.push("Repères de figure incomplets : " + key)
    if (worked.steps.length < 2 || !reading.sources.length ||
        ![diagram.title, diagram.alt, diagram.caption, worked.title, worked.assumptions, worked.conclusion,
          ...worked.steps.flatMap(step => [step.label, step.detail]), check.question, check.answer].every(s => s.trim()))
      problems.push("Exemple ou lecture incomplets : " + key)
    for (const citation of [diagram.source, ...reading.sources]) source(key, citation)
  }
  for (const id of Object.keys(manuscriptPassages)) link("Manuscrit", id)
  problems.push(...checkAteliers(root, new Set([...lessonIds, ...paperIds]), source))
  for (const id of Object.keys(paperStudies)) if (!paperIds.has(id)) problems.push("Dossier sans article : " + id)
  for (const journey of journeys) journey.lessons.forEach((to) => link(journey.id, to))
  const visited = new Set<string>()
  const path = new Set<string>()
  function prerequisites(id: string) {
    if (path.has(id)) {
      problems.push("Cycle dans les prérequis : " + [...path, id].join(" → "))
      return
    }
    if (visited.has(id)) return
    path.add(id)
    for (const dependency of priorReading[id] ?? []) {
      link(id, dependency)
      prerequisites(dependency)
    }
    path.delete(id)
    visited.add(id)
  }
  for (const id of Object.keys(priorReading)) {
    link("Prérequis", id)
    prerequisites(id)
  }
  for (const ch of chapters)
    if (!lessons.some((l) => l.chapter === ch.id)) problems.push("Chapitre vide : " + ch.id)
  if (figures.size !== 17)
    problems.push("Le guide source compte 17 figures distinctes. Figures reliées : " + figures.size)
  for (const id of modelLessons) problems.push("Carte sans modèle au catalogue : " + id)
  const explanations = new Set<string>()
  for (const page of [...lessons, ...papers]) {
    const purpose = purposes[page.id]
    if (!purpose?.why.trim() || !purpose.use.trim()) {
      problems.push("Motivation ou usage absent pour " + page.id)
      continue
    }
    for (const paragraph of [purpose.why, purpose.use]) {
      if (explanations.has(paragraph.trim())) problems.push("Paragraphe d’utilité répété pour " + page.id)
      explanations.add(paragraph.trim())
    }
    const citation = purposeCitation(page)
    if (citation) source(page.id, citation)
    else problems.push("Source du mécanisme absente de la fiche " + page.id + " · " + purpose.source)
  }
  for (const key of Object.keys(purposes)) if (!ids.has(key)) problems.push("Introduction sans fiche pour " + key)
  if (problems.length) throw new Error(problems.join("\n"))
  return references
}
if (import.meta.main) {
  const references = checkContent()
  const illustrations = new Set(lessons.flatMap((l) => l.figures?.map((f) => f.file) ?? []))
  for (const study of Object.values(paperStudies)) illustrations.add(study.diagram.file)
  for (const { diagram } of Object.values(modelReadings)) illustrations.add(diagram.file)
  const ateliers = Object.values(caseStudies)
  for (const study of ateliers) for (const { visual } of study.states)
    if (visual.kind === "image") illustrations.add(visual.file)
  const guides = Object.values(visualGuides)
  for (const guide of guides) for (const { visual } of guide.steps)
    if (visual.kind === "image") illustrations.add(visual.file)
  const demos = new Set(lessons.flatMap((l) => (l.demo ? [l.demo] : [])))
  for (const study of Object.values(paperStudies)) if (study.demo) demos.add(study.demo)
  console.log(
    lessons.length +
      " fiches, " +
      papers.length +
      " dossiers d’articles illustrés, " +
      Object.keys(references).length +
      " sources, " +
      illustrations.size +
      " illustrations dont 17 figures du guide, " +
      demos.size +
      " démonstrations et " + modelFigures.length + " cartes de modèles. " +
      ateliers.length + " ateliers, " + ateliers.reduce((n, c) => n + c.states.length, 0) +
      " états illustrés et " + ateliers.reduce((n, c) => n + Number(!!c.code) + Number(!!c.terminal), 0) + " extraits de code ou de commandes. " +
      guides.length + " pas à pas et " + guides.reduce((count, guide) => count + guide.steps.length, 0) + " étapes.",
  )
}
