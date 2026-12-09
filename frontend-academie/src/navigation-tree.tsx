import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import {
  Activity,
  BookOpen,
  Boxes,
  BrainCircuit,
  ChevronRight,
  CircuitBoard,
  Compass,
  Cpu,
  FileText,
  GitBranch,
  Layers3,
  LibraryBig,
  Network,
  Route as RouteIcon,
  ScanEye,
  TextCursorInput,
  Workflow,
  type LucideIcon,
} from "lucide-react"
import { chapters, journeys, lessons, papers } from "./curriculum"
import {
  chapterLink,
  getLesson,
  getPaper,
  journeyLink,
  lessonLink,
  paperLessonIds,
  paperLink,
  type Route,
} from "./library"
import { chapterNotionGroups, paperTopics } from "./navigation-taxonomy"
import type { Chapter } from "./types"

export const chapterIcons = {
  fondamentaux: Boxes,
  vision: ScanEye,
  langage: TextCursorInput,
  architecture: Network,
  apprentissage: BrainCircuit,
  generation: GitBranch,
  inference: Workflow,
  materiel: Cpu,
  plateforme: CircuitBoard,
  mesure: Activity,
  modeles: Layers3,
  these: BookOpen,
} satisfies Record<Chapter, LucideIcon>

const notionShelf = (id: string) => "chapter/" + id
const notionGroup = (chapter: string, id: string) => notionShelf(chapter) + "/" + id
const paperShelf = (id: string) => "topic/" + id
const journeyShelf = (id: string) => "journey/" + id
const preferencesKey = "superstorm-academie-navigation-v1"

function pathFor(page: string, id: string) {
  switch (page) {
    case "notion": {
      const lesson = getLesson(id)
      if (!lesson) return []
      const section = chapterNotionGroups[lesson.chapter].find((item) => item.ids.includes(id))
      return [
        "notions",
        notionShelf(lesson.chapter),
        ...(section ? [notionGroup(lesson.chapter, section.id)] : []),
      ]
    }
    case "chapitre":
      return ["notions", notionShelf(id)]
    case "chapitres":
    case "notions":
      return ["notions"]
    case "article": {
      const section = paperTopics.find((item) => item.ids.includes(id))
      return section ? ["papers", paperShelf(section.id)] : []
    }
    case "articles":
      return ["papers"]
    case "parcours":
      return id ? ["journeys", journeyShelf(id)] : ["journeys"]
    default:
      return []
  }
}

function readPreferences(): Record<string, boolean> {
  try {
    const stored = JSON.parse(localStorage.getItem(preferencesKey) ?? "{}")
    return Object.fromEntries(
      Object.entries(stored).filter((entry) => typeof entry[1] === "boolean"),
    ) as Record<string, boolean>
  } catch {
    return {}
  }
}

export function useSidebarTree({ page, id }: Route) {
  const pageKey = page + "/" + id
  const trail = useMemo(() => pathFor(page, id), [page, id])
  const [preferences, setPreferences] = useState(readPreferences)
  const [dismissed, setDismissed] = useState({ pageKey, branches: new Set<string>() })
  useEffect(() => {
    setDismissed((previous) => (previous.pageKey === pageKey ? previous : { pageKey, branches: new Set() }))
  }, [pageKey])
  useEffect(() => {
    try {
      localStorage.setItem(preferencesKey, JSON.stringify(preferences))
    } catch {
      /* Private storage can be unavailable. The open branches still work for this session. */
    }
  }, [preferences])
  function isOpen(branch: string) {
    if (trail.includes(branch)) return dismissed.pageKey !== pageKey || !dismissed.branches.has(branch)
    return preferences[branch] ?? (page === "" && branch === "notions")
  }
  function toggle(branch: string) {
    const next = !isOpen(branch)
    setPreferences((current) => ({ ...current, [branch]: next }))
    if (trail.includes(branch)) {
      setDismissed((current) => {
        const branches = new Set(current.pageKey === pageKey ? current.branches : [])
        if (next) branches.delete(branch)
        else branches.add(branch)
        return { pageKey, branches }
      })
    }
  }
  function revealCurrent() {
    setDismissed({ pageKey, branches: new Set<string>() })
  }
  return { isOpen, toggle, trail, revealCurrent }
}

export type SidebarTreeState = ReturnType<typeof useSidebarTree>

function Branch({
  branch,
  title,
  tree,
  count,
  children,
  href,
  icon: Icon,
  current = false,
}: {
  branch: string
  title: string
  tree: SidebarTreeState
  count?: number
  children: ReactNode
  href?: string
  icon?: LucideIcon
  current?: boolean
}) {
  const contentId = useId()
  const open = tree.isOpen(branch)
  const label = (
    <>
      {Icon && <Icon size={16} aria-hidden="true" />}
      <span className="tree-label">{title}</span>
    </>
  )
  const counter = count !== undefined && (
    <span className="tree-count" aria-hidden="true">
      {count}
    </span>
  )
  const disclosure = {
    type: "button" as const,
    "aria-expanded": open,
    "aria-controls": contentId,
    onClick: () => tree.toggle(branch),
  }
  return (
    <li data-branch={branch}>
      <div className="tree-row" data-on-path={tree.trail.includes(branch) || undefined}>
        {href ? (
          <>
            <a
              className="tree-destination"
              href={href}
              data-canonical=""
              aria-current={current ? "page" : undefined}
            >
              {label}
              {counter}
            </a>
            <button
              {...disclosure}
              className="tree-toggle"
              aria-label={(open ? "Replier " : "Déplier ") + title}
            >
              <ChevronRight size={14} aria-hidden="true" />
            </button>
          </>
        ) : (
          <button {...disclosure} className="tree-section">
            {label}
            {counter}
            <ChevronRight size={13} aria-hidden="true" />
          </button>
        )}
      </div>
      <ul className="tree-children" id={contentId} hidden={!open}>
        {open && children}
      </ul>
    </li>
  )
}

interface Destination {
  title: string
  href: string
}

function Leaf({
  title,
  href,
  current,
  related,
  relatedLabel,
  step,
  canonical = true,
}: Destination & {
  current?: boolean
  canonical?: boolean
  related?: Destination[]
  relatedLabel?: string
  step?: number
}) {
  return (
    <li>
      <a
        className="tree-leaf"
        href={href}
        aria-current={current ? "page" : undefined}
        data-canonical={canonical ? "" : undefined}
      >
        {step !== undefined && (
          <span className="tree-step" aria-label={"Étape " + step}>
            {step}
          </span>
        )}
        <span className="tree-label">{title}</span>
      </a>
      {current && related?.length ? (
        <div className="tree-related">
          <p>{relatedLabel}</p>
          <ul aria-label={relatedLabel}>
            {related.map((item) => (
              <li key={item.href}>
                <a href={item.href}>{item.title}</a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </li>
  )
}

function lessonDestination(id: string): Destination {
  const lesson = getLesson(id)!
  return { href: lessonLink(id), title: lesson.title }
}

function revealInSidebar(nav: HTMLElement, link: HTMLElement) {
  const outer = nav.getBoundingClientRect()
  const inner = link.getBoundingClientRect()
  if (inner.top < outer.top + 6) nav.scrollTop += inner.top - outer.top - 6
  else if (inner.bottom > outer.bottom - 6) nav.scrollTop += inner.bottom - outer.bottom + 6
}

function navigateKeys(event: KeyboardEvent<HTMLElement>) {
  if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return
  const target = event.target as HTMLElement
  const item = target.closest("li")
  if (!item || !target.matches("a, button")) return
  const disclosure = item.querySelector<HTMLButtonElement>(":scope > .tree-row button[aria-expanded]")
  const open = disclosure?.getAttribute("aria-expanded") === "true"
  let destination: HTMLElement | null | undefined
  switch (event.key) {
    case "ArrowRight":
      if (!disclosure) return
      if (!open) disclosure.click()
      else
        destination = item.querySelector<HTMLElement>(
          ":scope > .tree-children > li a, :scope > .tree-children > li button",
        )
      break
    case "ArrowLeft":
      if (open && disclosure) {
        disclosure.click()
        destination = disclosure
      } else {
        const parent = item.parentElement?.closest("li[data-branch]")
        destination = parent?.querySelector<HTMLButtonElement>(":scope > .tree-row button[aria-expanded]")
      }
      break
    case "ArrowUp":
    case "ArrowDown":
    case "Home":
    case "End": {
      const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("a, button"))
      const index = controls.indexOf(target)
      if (event.key === "Home") destination = controls[0]
      if (event.key === "End") destination = controls[controls.length - 1]
      if (event.key === "ArrowUp") destination = controls[Math.max(0, index - 1)]
      if (event.key === "ArrowDown") destination = controls[Math.min(controls.length - 1, index + 1)]
      break
    }
    default:
      return
  }
  event.preventDefault()
  if (destination) {
    destination.focus({ preventScroll: true })
    revealInSidebar(event.currentTarget, destination)
  }
}

export function NavigationTree({
  route,
  tree,
  drawer,
  onNavigate,
}: {
  route: Route
  tree: SidebarTreeState
  drawer: boolean
  onNavigate?: () => void
}) {
  const ref = useRef<HTMLElement>(null)
  const { page, id } = route
  const current = (slug: string, item = "") => page === slug && id === item
  useEffect(() => {
    const nav = ref.current!
    function reveal(focus: boolean) {
      if (!nav.clientHeight) return
      const link = nav.querySelector<HTMLElement>('[aria-current="page"]')
      if (!link) return
      if (focus) link.focus({ preventScroll: true })
      revealInSidebar(nav, link)
    }
    const timer = requestAnimationFrame(() => reveal(drawer))
    const observer = new ResizeObserver(() => reveal(false))
    observer.observe(nav)
    return () => {
      cancelAnimationFrame(timer)
      observer.disconnect()
    }
  }, [page, id, drawer])

  return (
    <nav
      ref={ref}
      aria-label="Bibliothèque"
      className="sidebar-nav library-tree"
      onKeyDown={navigateKeys}
      onClick={(event) => {
        if ((event.target as Element).closest("a")) onNavigate?.()
      }}
    >
      <ul className="tree-home">
        <li>
          <a
            className="tree-destination"
            href="#/"
            data-canonical=""
            aria-current={current("") ? "page" : undefined}
          >
            <Compass size={16} aria-hidden="true" />
            <span>Vue d’ensemble</span>
          </a>
        </li>
      </ul>
      <p className="nav-heading">Bibliothèque</p>
      <ul className="tree-roots">
        <Branch
          tree={tree}
          branch="journeys"
          title="Parcours guidés"
          icon={RouteIcon}
          count={journeys.length}
          href="#/parcours"
          current={current("parcours")}
        >
          {journeys.map((journey) => (
            <Branch
              tree={tree}
              key={journey.id}
              branch={journeyShelf(journey.id)}
              title={journey.title}
              href={journeyLink(journey.id)}
              current={current("parcours", journey.id)}
            >
              {journey.lessons.map((key, index) => (
                <Leaf key={key} {...lessonDestination(key)} canonical={false} step={index + 1} />
              ))}
            </Branch>
          ))}
        </Branch>
        <Branch
          tree={tree}
          branch="papers"
          title="Articles scientifiques"
          icon={FileText}
          count={papers.length}
          href="#/articles"
          current={current("articles")}
        >
          {paperTopics.map((topic) => (
            <Branch
              tree={tree}
              key={topic.id}
              branch={paperShelf(topic.id)}
              title={topic.title}
              count={topic.ids.length}
            >
              {topic.ids.map((key) => {
                const paper = getPaper(key)!
                const selected = current("article", key)
                return (
                  <Leaf
                    key={key}
                    href={paperLink(key)}
                    title={paper.title}
                    current={selected}
                    relatedLabel="Notions liées"
                    related={selected ? paperLessonIds(paper).map(lessonDestination) : undefined}
                  />
                )
              })}
            </Branch>
          ))}
        </Branch>
        <Branch
          tree={tree}
          branch="notions"
          title="Index des notions"
          icon={LibraryBig}
          count={lessons.length}
          href="#/notions"
          current={current("notions")}
        >
          <li className="tree-chapter-index">
            <a
              className="tree-destination"
              href="#/chapitres"
              data-canonical=""
              aria-current={current("chapitres") ? "page" : undefined}
            >
              <BookOpen size={14} aria-hidden="true" />
              <span>Tous les chapitres</span>
            </a>
          </li>
          {chapters.map((chapter) => (
            <Branch
              tree={tree}
              key={chapter.id}
              branch={notionShelf(chapter.id)}
              title={chapter.title}
              icon={chapterIcons[chapter.id]}
              href={chapterLink(chapter.id)}
              current={current("chapitre", chapter.id)}
            >
              {chapterNotionGroups[chapter.id].map((section) => (
                <Branch
                  tree={tree}
                  key={section.id}
                  branch={notionGroup(chapter.id, section.id)}
                  title={section.title}
                  count={section.ids.length}
                >
                  {section.ids.map((key) => {
                    const selected = current("notion", key)
                    const related = selected
                      ? papers
                          .filter((paper) => paperLessonIds(paper).includes(key))
                          .map((paper) => ({
                            href: paperLink(paper.id),
                            title: paper.title,
                          }))
                      : undefined
                    return (
                      <Leaf
                        key={key}
                        {...lessonDestination(key)}
                        current={selected}
                        related={related}
                        relatedLabel="Articles liés"
                      />
                    )
                  })}
                </Branch>
              ))}
            </Branch>
          ))}
        </Branch>
      </ul>
    </nav>
  )
}
