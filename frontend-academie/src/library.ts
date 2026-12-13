import { chapters, journeys, lessons, papers, paperStudies } from "./data"
import type { Lesson, Paper } from "./types"
import { priorReading } from "./prior-reading"
import { caseStudies } from "./ateliers"
import { visualGuides } from "./parcours-visuels"
import { manuscriptSource } from "./curriculum"
import { readingForLesson } from "./model-readings"
import { modelExecution, executionSection, executionTitle } from "./content/model-execution"
import { traceSection } from "./content/runtime-trace"
import { engramSection } from "./content/engram-example"
import { loraLabSection } from "./content/lora-deep"
import { harnessLabSection } from "./content/harnais"
import { interactiveLabSections } from "./lab-sections"
import { purposes, purposeNavTitle } from "./purposes"

export const lessonLink = (id: string) => "#/notion/" + encodeURIComponent(id)
export const chapterLink = (id: string) => "#/chapitre/" + encodeURIComponent(id)
export const paperLink = (id: string) => "#/article/" + encodeURIComponent(id)
export const journeyLink = (id: string) => "#/parcours/" + encodeURIComponent(id)

export const getLesson = (id: string) => lessons.find((lesson) => lesson.id === id)
export const getChapter = (id: string) => chapters.find((chapter) => chapter.id === id)
export const getPaper = (id: string) => papers.find((paper) => paper.id === id)
export const getJourney = (id: string) => journeys.find((journey) => journey.id === id)
export type Journey = (typeof journeys)[number]

/** The reader and both directions of the sidebar use the same teaching links. */
export function paperLessonIds(paper: Paper): string[] {
  const vocabulary = paperStudies[paper.id]?.vocabulary ?? []
  return [...new Set([...paper.related, ...vocabulary.flatMap((entry) => entry.lesson ? [entry.lesson] : [])])]
}

export function prerequisites(lesson: Lesson): Lesson[] {
  const ids =
    priorReading[lesson.id] ??
    (lesson.layers ? lesson.layers.flatMap((layer) => (layer.lesson ? [layer.lesson] : [])) : [])
  return [...new Set(ids)].map(getLesson).filter((entry): entry is Lesson => Boolean(entry))
}

function normalize(text: string) {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/œ/g, "oe")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

const vocabulary = [
  ["poids", "weight", "weights"],
  ["apprentissage", "training", "entrainement"],
  ["inference", "serving"],
  ["quantification", "quantization", "quantisation"],
  ["token", "tokens", "jeton", "jetons"],
  ["attention", "attn"],
  ["memoire", "memory"],
  ["materiel", "hardware"],
  ["parallele", "parallel", "parallelisme", "parallelism"],
  ["plongement", "embedding", "embeddings"],
  ["couche", "layer", "layers"],
  ["vision", "image", "images"],
  ["plateforme", "platform", "infrastructure"],
  ["generation", "sampling", "echantillonnage"],
  ["convolution", "cnn"],
  ["gradient", "gradients"],
  ["entropie", "entropy"],
  ["perte", "loss"],
  ["debit", "throughput"],
  ["latence", "latency"],
  ["precision", "dtype"],
  ["file", "queue"],
  ["prefill", "prefilling", "preambule"],
  ["decodage", "decode", "decoding"],
  ["mesure", "benchmark", "evaluation"],
  ["epars", "sparse", "parsimonieux"],
  ["routage", "router", "routing"],
  ["experts", "expert", "moe"],
  ["objet", "object", "objects"],
  ["tenseur", "tensor", "tensors"],
  ["compression", "compressed"],
  ["modele", "model", "models"],
  ["langage", "language"],
  ["cache", "caching"],
  ["vecteur", "vector"],
  ["brouillon", "draft"],
  ["speculatif", "speculation", "speculative"],
  ["prefixe", "prefix"],
  ["deploiement", "deployment"],
  ["masque", "mask", "masking"],
  ["position", "positionnel", "positional"],
].map((items) => items.map(normalize))

export interface SearchEntry {
  href: string
  title: string
  category: "Notion" | "Article" | "Chapitre" | "Parcours"
  subtitle: string
  searchTitle: string
  aliases: string[]
  keywords: string
  body: string
  passages?: { section: string; text: string; title: string }[]
}

function entry(
  category: SearchEntry["category"],
  href: string,
  title: string,
  subtitle: string,
  aliases: string[] = [],
  body = "",
): SearchEntry {
  return {
    category,
    href,
    title,
    subtitle,
    searchTitle: normalize(title),
    aliases: aliases.map(normalize),
    keywords: normalize(aliases.join(" ")),
    body: normalize(subtitle + " " + body),
  }
}

function casePassages(id: string) {
  const c = caseStudies[id]
  const passages = [{ section: "atelier", title: c.title, text: normalize([c.real.title, c.real.detail, c.simple, c.title, c.setup, c.insight,
    ...c.states.flatMap(s => [s.label, s.visual.title, s.operation, s.result]), c.challenge.question, c.challenge.answer].join(" ")) }]
  const guide = visualGuides[id]
  if (guide) {
    const text = [guide.title, ...guide.steps.flatMap(step => [step.label, step.visual.title, step.explanation])]
    passages.push({ section: "pas-a-pas", title: guide.title, text: normalize(text.join(" ")) })
  }
  for (const [section, sample] of [["code", c.code], ["terminal", c.terminal]] as const) {
    if (sample) passages.push({ section, title: sample.title, text: normalize([sample.title, sample.language, sample.snippet, sample.expected, sample.why].join(" ")) })
  }
  const purpose = purposes[id]
  passages.push({ section: "utilite", title: purposeNavTitle, text: normalize([purposeNavTitle, purpose.why, purpose.use].join(" ")) })
  return passages
}

const searchableLabs = [traceSection, engramSection, loraLabSection, harnessLabSection, ...interactiveLabSections]

export const searchEntries: SearchEntry[] = [
  ...lessons.map((item) => {
    const passages = casePassages(item.id)
    const lab = searchableLabs.find(section => section.lesson === item.id)
    if (lab) {
      passages.unshift({ section: lab.section, title: lab.title, text: normalize(lab.title + " " + lab.description) })
    }
    const reading = readingForLesson(item.id)
    if (reading) {
      const { diagram, worked, check } = reading
      passages.unshift(
        { section: "architecture", title: diagram.title, text: normalize(["Schéma d’architecture", diagram.title, diagram.caption,
          ...diagram.regions.flatMap(region => [region.label, region.explanation])].join(" ")) },
        { section: "exemple", title: worked.title, text: normalize([worked.title, worked.assumptions,
          ...worked.steps.flatMap(step => [step.label, step.detail]), worked.conclusion].join(" ")) },
        { section: "question", title: check.question, text: normalize([check.question, check.answer].join(" ")) },
      )
    }
    const execution = modelExecution[item.id]
    if (execution || item.id === "runtime") {
      const details = execution
        ? [execution.question, execution.prefill, execution.decode, execution.check]
        : ["Comparer les modèles pendant le prefill et le décodage", "Modèle à examiner"]
      passages.push({ section: executionSection, title: executionTitle, text: normalize([executionTitle, ...details].join(" ")) })
    }
    const manuscript = item.sources.find(source => source.id === manuscriptSource)
    if (manuscript) passages.push({
      section: "sources", title: "Passage du manuscrit",
      text: normalize("Manuscrit " + manuscript.at),
    })
    const result = entry(
      "Notion",
      lessonLink(item.id),
      item.title,
      item.question,
      [item.id, ...(item.aliases ?? [])],
      [item.definition, getChapter(item.chapter)?.title, item.example, item.caveat, ...passages.map(p => p.text),
        ...item.steps.map((step) => step.label + " " + step.detail)].join(" "),
    )
    return { ...result, passages }
  }),
  ...papers.map((item) => {
    const study = paperStudies[item.id]
    const passages = [
      { section: "vocabulaire", title: "Termes de l’article", parts: study.vocabulary.map((word) => word.term + " " + word.meaning) },
      { section: "figure", title: study.diagram.title, parts: [study.diagram.caption, ...study.diagram.regions.map((region) => region.label + " " + region.explanation)] },
      { section: "methode", title: "Le mécanisme", parts: study.mechanism.flatMap((part) => [part.title, ...part.paragraphs]) },
      { section: "exemple", title: study.worked.title, parts: [study.worked.assumptions, ...study.worked.steps.map((step) => step.label + " " + step.detail), study.worked.conclusion] },
      { section: "resultat", title: study.experiment.title, parts: [study.experiment.protocol, ...study.experiment.columns, ...study.experiment.rows.flat(), study.experiment.interpretation] },
      { section: "limites", title: "Limites de l’expérience", parts: [study.experiment.boundary] },
      { section: "question", title: "Vérifier sa compréhension", parts: [study.check.question, study.check.answer] },
    ].map(({ section, title, parts }) => ({ section, title, text: normalize([title, ...parts].join(" ")) }))
    passages.push(...casePassages(item.id))
    const result = entry(
      "Article", paperLink(item.id), item.title, item.question,
      [item.id, item.year, ...study.vocabulary.map((word) => word.term)],
      [item.method, ...passages.map((passage) => passage.text)].join(" "),
    )
    return { ...result, passages }
  }),
  ...chapters.map((item) => entry("Chapitre", chapterLink(item.id), item.title, item.description, [item.id])),
  ...journeys.map((item) => entry("Parcours", journeyLink(item.id), item.title, item.description, [item.id])),
]

export function searchLibrary(input: string, entries = searchEntries) {
  const words = normalize(input)
  const purposeQuery = words.match(/^(?:a quoi (?:sert|servent)|pourquoi (?:utiliser|etudier)) (?:(?:l|le|la|les|un|une|des|du) )?(.+)$/)
  const query = purposeQuery?.[1] ?? words
  if (!query) return entries
  const terms = query
    .split(" ")
    .map((term) => [
      term,
      ...(vocabulary.find((group) => group.includes(term)) ?? []).filter((word) => word !== term),
    ].map(word => {
      // Short terms such as ICR and KV can be prefixes, but "microbloc" is not about ICR.
      const prefix = word.length <= 3 ? new RegExp("(?:^| )" + word) : undefined
      return (text: string) => prefix ? prefix.test(text) : text.includes(word)
    }))
  return entries
    .filter(item => !purposeQuery || item.passages)
    .map((item) => {
      const termScores = terms.map((group) =>
        Math.max(
          ...group.map((matches, i) => {
            const match = matches(item.searchTitle)
              ? 8
              : matches(item.keywords)
                ? 6
                : matches(item.body)
                  ? 2
                  : 0
            return match / (i ? 2 : 1)
          }),
        ),
      )
      const score = termScores.every((value) => value > 0)
        ? termScores.reduce((a, b) => a + b, 0) +
          (item.searchTitle === query ? 35 : item.aliases.includes(query) ? 25 :
            item.passages?.some(part => normalize(part.title) === query) ? 20 : item.searchTitle.includes(query) ? 12 : 0)
        : 0
      return { item, score }
    })
    .filter((result) => result.score > 0)
    .sort((a, b) => b.score - a.score || a.item.title.localeCompare(b.item.title, "fr"))
    .map(({ item }) => {
      if (purposeQuery) return { ...item, href: item.href + "?section=utilite", subtitle: purposeNavTitle }
      if (!item.passages || item.searchTitle.includes(query)) return item
      const passage = item.passages.find((part) => normalize(part.title) === query) ??
        item.passages.find((part) => part.text.includes(query))
      return passage
        ? { ...item, href: item.href + "?section=" + passage.section, subtitle: passage.title }
        : item
    })
}

export function readRoute() {
  const [rawPath, params = ""] = location.hash.replace(/^#\/?/, "").split("?")
  const path = rawPath.replace(/\/$/, "")
  const section = new URLSearchParams(params).get("section") ?? ""
  try {
    const [page = "", id = "", extra] = path.split("/").map(decodeURIComponent)
    return extra !== undefined ? { page: "introuvable", id: "", section: "" } : { page, id, section }
  } catch {
    return { page: "introuvable", id: "", section: "" }
  }
}

export type Route = ReturnType<typeof readRoute>
