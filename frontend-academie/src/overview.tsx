import { useMemo, useState } from "react"
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  BookOpenText,
  ChevronRight,
  Layers3,
  LibraryBig,
  Microscope,
  Route as RouteIcon,
  ScanLine,
  Search,
  X,
  type LucideIcon,
} from "lucide-react"
import { chapters, journeys, lessons, papers } from "./data"
import { EmbeddingExplorer, JourneyArt, journeyTheme } from "./atlas-graphics"
import {
  chapterLink,
  getLesson,
  getPaper,
  journeyLink,
  lessonLink,
  paperLink,
  searchEntries,
  searchLibrary,
  type Journey,
} from "./library"
import { chapterIcons, SectionHead } from "./navigation"
import { chapterNotionGroups, paperTopics } from "./navigation-taxonomy"
import { readingForLesson } from "./model-readings"
import type { Lesson, Paper } from "./types"
import { JourneyMap } from "./journey-map"

export function Kicker({ icon: Icon, children }: { icon: LucideIcon; children: React.ReactNode }) {
  return (
    <div className="kicker">
      <Icon size={15} />
      <span>{children}</span>
    </div>
  )
}

export function LandingHeading({
  icon,
  category,
  title,
  description,
}: {
  icon: LucideIcon
  category: string
  title: string
  description?: string
}) {
  return (
    <div className="landing-heading">
      <Kicker icon={icon}>{category}</Kicker>
      <h1>{title}</h1>
      {description && <p>{description}</p>}
    </div>
  )
}

export function JourneyCards() {
  return (
    <div className="journey-grid">
      {journeys.map((journey) => {
        const theme = journeyTheme(journey.id, journey.title)
        const category = { vision: "Vision", langage: "Langage", plateforme: "Infrastructure", registre: "IBM Cloud", moteurs: "Moteurs d’inférence", noyaux: "Exécution GPU", apprentissage: "Apprentissage", inference: "Runtime" }[theme]
        return (
          <a key={journey.id} className="journey-card" href={journeyLink(journey.id)}>
            <JourneyArt theme={theme} />
            <div className="journey-info">
              <span className={"domain domain-" + theme}>{category}</span>
              <h3>{journey.title}</h3>
              <p>{journey.description}</p>
            </div>
            <div className="journey-foot">
              <span>
                <RouteIcon size={13} />
                {journey.lessons.length} étapes
              </span>
              <ArrowRight size={16} />
            </div>
          </a>
        )
      })}
    </div>
  )
}

export function ChapterCards() {
  return (
    <div className="chapter-grid">
      {chapters.map((chapter) => {
        const Icon = chapterIcons[chapter.id]
        const count = lessons.filter((lesson) => lesson.chapter === chapter.id).length
        return (
          <a key={chapter.id} href={chapterLink(chapter.id)} className="chapter-card">
            <span className="chapter-icon">
              <Icon size={19} />
            </span>
            <span className="chapter-info">
              <strong>{chapter.title}</strong>
              <small>
                {count} notion{count > 1 ? "s" : ""}
              </small>
            </span>
            <ChevronRight size={15} />
          </a>
        )
      })}
    </div>
  )
}

export function ArticleList({ items }: { items: Paper[] }) {
  return (
    <div className="article-list">
      {items.map((paper) => (
        <a className="article-row" key={paper.id} href={paperLink(paper.id)}>
          <span className="paper-year">{paper.year}</span>
          <span>
            <strong>{paper.title}</strong>
            <small>{paper.question}</small>
          </span>
          <ArrowUpRight size={17} />
        </a>
      ))}
    </div>
  )
}

export function Home() {
  return (
    <>
      <section className="home-hero">
        <div className="hero-copy">
          <Kicker icon={BookOpenText}>Atlas pédagogique</Kicker>
          <h1>
            Comprendre
            <br />
            les modèles d’IA<span className="accent-period">.</span>
          </h1>
          <p>
            Des pixels aux tokens, des poids au service d’inférence. Explorez chaque mécanisme avec ses
            schémas, ses exemples et ses sources.
          </p>
          <a className="primary-link" href="#/notions">
            Explorer les notions <ArrowRight size={16} />
          </a>
        </div>
        <EmbeddingExplorer lessonHref={lessonLink("embedding")} />
      </section>
      <section className="home-section">
        <SectionHead title="Parcours guidés" link="#/parcours" action="Tous les parcours" />
        <JourneyCards />
      </section>
      <section className="home-section">
        <SectionHead title="Explorer les chapitres" link="#/chapitres" action="Tous les chapitres" />
        <ChapterCards />
      </section>
      {papers.length > 0 && (
        <section className="home-section">
          <SectionHead title="Articles scientifiques" link="#/articles" action="Tous les articles" />
          <ArticleList items={papers.slice(0, 3)} />
        </section>
      )}
    </>
  )
}

export function JourneysPage() {
  return (
    <>
      <LandingHeading
        icon={RouteIcon}
        category="Bibliothèque"
        title="Parcours guidés"
        description="Suivez une transformation de bout en bout. Chaque étape ouvre une notion que vous pouvez approfondir indépendamment."
      />
      <JourneyCards />
    </>
  )
}

export function ChaptersPage() {
  return (
    <>
      <LandingHeading
        icon={LibraryBig}
        category="Bibliothèque"
        title="Tous les chapitres"
        description="Retrouvez les notions regroupées par domaine, des représentations numériques à la mesure d’un service."
      />
      <ChapterCards />
    </>
  )
}

export function LessonList({ items, numbered = false, showArchitecture = false }: {
  items: Lesson[]
  numbered?: boolean
  showArchitecture?: boolean
}) {
  return (
    <ol className={"lesson-list" + (numbered ? " numbered" : "")}>
      {items.map((item, index) => {
        const diagram = showArchitecture ? readingForLesson(item.id)?.diagram : undefined
        const Icon = diagram ? ScanLine : BookOpen
        return (
          <li key={item.id}>
            <a href={lessonLink(item.id) + (diagram ? "?section=architecture" : "")}>
              <span className="row-icon">
                {numbered ? String(index + 1).padStart(2, "0") : <Icon size={16} />}
              </span>
              <span className="row-copy">
                <strong>{item.title}</strong>
                <small>{diagram?.title ?? item.question}</small>
              </span>
              <ArrowRight size={16} />
            </a>
          </li>
        )
      })}
    </ol>
  )
}

export function JourneyPage({ journey }: { journey: Journey }) {
  const items = journey.lessons.map(getLesson).filter((lesson): lesson is Lesson => Boolean(lesson))
  return (
    <>
      <div className="journey-heading journey-heading-plain">
        <div>
          <LandingHeading
            icon={RouteIcon}
            category="Parcours guidé"
            title={journey.title}
            description={journey.description}
          />
          {items[0] && (
            <a className="primary-link" href={lessonLink(items[0].id)}>
              Commencer le parcours <ArrowRight size={15} />
            </a>
          )}
        </div>
      </div>
      <JourneyMap journey={journey} />
      <SectionHead title={"Les " + items.length + " étapes"} />
      <LessonList items={items} numbered />
    </>
  )
}

export function ChapterPage({ chapter }: { chapter: (typeof chapters)[number] }) {
  return (
    <>
      <LandingHeading
        icon={chapterIcons[chapter.id]}
        category="Chapitre"
        title={chapter.title}
        description={chapter.description}
      />
      {chapterNotionGroups[chapter.id].map((group) => (
        <section className="catalog-topic" key={group.id}>
          <SectionHead title={group.title} />
          <LessonList items={group.ids.map((id) => getLesson(id)!)}
            showArchitecture={chapter.id === "modeles"} />
        </section>
      ))}
    </>
  )
}

export function PapersPage() {
  const [sort, setSort] = useState("theme")
  const sorted = useMemo(
    () => [...papers].sort((a, b) => a.year.localeCompare(b.year) || a.title.localeCompare(b.title, "fr")),
    [],
  )
  return (
    <>
      <LandingHeading
        icon={Microscope}
        category="Bibliothèque"
        title="Articles scientifiques"
        description="Explorez le schéma de chaque article, refaites son exemple et comparez les résultats avec le tableau de la publication."
      />
      <div className="index-meta">
        {sorted.length} articles{" "}
        <label className="index-select">
          <span className="sr-only">Classement des articles</span>
          <select value={sort} onChange={(event) => setSort(event.target.value)}>
            <option value="theme">Par thème</option>
            <option value="annee">Par année de publication</option>
          </select>
        </label>
      </div>
      {sort === "theme" ? paperTopics.map((topic) => (
        <section className="catalog-topic" key={topic.id}>
          <SectionHead title={topic.title} />
          <ArticleList items={topic.ids.map((id) => getPaper(id)!)} />
        </section>
      )) : <ArticleList items={sorted} />}
    </>
  )
}

export function IndexPage() {
  const [query, setQuery] = useState("")
  const [selectedChapter, setSelectedChapter] = useState("")
  const items = useMemo(() => {
    const candidates = lessons.filter((item) => !selectedChapter || item.chapter === selectedChapter)
    if (!query.trim()) return candidates.sort((a, b) => a.title.localeCompare(b.title, "fr"))
    const records = searchEntries.filter((item) => item.category === "Notion")
    const byLink = new Map(candidates.map((item) => [lessonLink(item.id), item]))
    return searchLibrary(query, records)
      .map((result) => byLink.get(result.href.split("?")[0]))
      .filter((item): item is Lesson => Boolean(item))
  }, [selectedChapter, query])
  return (
    <>
      <LandingHeading
        icon={LibraryBig}
        category="Bibliothèque"
        title="Index des notions"
        description="Une question par fiche. Cherchez un terme français, anglais ou une abréviation, puis affinez par chapitre."
      />
      <div className="index-filters">
        <label className="index-input">
          <Search size={16} />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="Filtrer les notions"
            placeholder="Rechercher une notion…"
          />
        </label>
        <label className="index-select">
          <span className="sr-only">Filtrer par chapitre</span>
          <select value={selectedChapter} onChange={(event) => setSelectedChapter(event.target.value)}>
            <option value="">Tous les chapitres</option>
            {chapters.map((chapter) => (
              <option value={chapter.id} key={chapter.id}>
                {chapter.title}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="index-meta" role="status">
        {items.length} notion{items.length > 1 ? "s" : ""}
        <span>{query ? "Par pertinence" : "Ordre alphabétique"}</span>
      </div>
      {items.length > 0 ? (
        <LessonList items={items} />
      ) : (
        <div className="empty-search bordered">
          <Search size={24} />
          <p>Aucune notion ne correspond à ces filtres.</p>
          <button
            className="secondary-button"
            onClick={() => {
              setSelectedChapter("")
              setQuery("")
            }}
          >
            <X size={14} /> Effacer les filtres
          </button>
        </div>
      )}
    </>
  )
}

export function Missing() {
  return (
    <div className="missing">
      <Kicker icon={Layers3}>Bibliothèque</Kicker>
      <h1>Page introuvable</h1>
      <p>Cette adresse ne correspond à aucune fiche de l’académie.</p>
      <a className="primary-link" href="#/">
        Retour à l’accueil <ArrowRight size={15} />
      </a>
    </div>
  )
}
