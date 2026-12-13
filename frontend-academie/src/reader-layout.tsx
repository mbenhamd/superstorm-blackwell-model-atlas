import { Fragment, useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react"
import { ArrowUpRight, BookOpen, ChevronDown, ChevronRight, FileText, TableOfContents } from "lucide-react"
import { references } from "./data"
import { getLesson, lessonLink } from "./library"
import type { Citation } from "./types"
import "./paper-reader.css"

export function Formatted({ text }: { text: string }) {
  return (
    <>
      {text
        .split(/(`[^`]+`|\*\*[^*]+\*\*)/)
        .map((part, i) =>
          part.startsWith("`") && part.endsWith("`") ? (
            <code key={i}>{part.slice(1, -1)}</code>
          ) : part.startsWith("**") && part.endsWith("**") ? (
            <strong key={i}>{part.slice(2, -2)}</strong>
          ) : (
            <Fragment key={i}>{part}</Fragment>
          ),
        )}
    </>
  )
}

export function Passage({ citation, prominent = false }: { citation: Citation; prominent?: boolean }) {
  const reference = references[citation.id]
  if (!reference) return null
  if (!reference.url) return <span className="study-passage">
    <FileText size={14} /><span>{reference.localFilename} · p. {citation.page} · {citation.at}</span>
  </span>
  const pdfPage = citation.page ? reference.url.split("#")[0] + "#page=" + citation.page : undefined
  return (
    <a
      className={"study-passage" + (prominent ? " prominent" : "")}
      href={pdfPage ?? reference.url}
      target="_blank"
      rel="noreferrer"
      title={reference.title}
    >
      <FileText size={14} />
      <span>
        {prominent && <b>Publication originale</b>}
        <Formatted text={citation.at} />
        {pdfPage && <small> · PDF p. {citation.page}</small>}
      </span>
      <ArrowUpRight size={13} />
    </a>
  )
}

export function References({ citations }: { citations: Citation[] }) {
  return (
    <ul className="source-list">
      {citations.map((citation, index) => {
        const source = references[citation.id]
        return (
          <li key={citation.id + index}>
            <span className="source-index">{String(index + 1).padStart(2, "0")}</span>
            <div>
              {source?.url ? (
                <a href={citation.page ? source.url.split("#")[0] + "#page=" + citation.page : source.url} target="_blank" rel="noreferrer" className="source-title">
                  {source.title} <ArrowUpRight size={14} />
                </a>
              ) : (
                <strong className={source?.localFilename ? "source-title" : undefined}>
                  {source?.title ?? citation.id}{source?.localFilename && <> · {source.localFilename}, p. {citation.page} du PDF</>}
                </strong>
              )}
              <p>
                <Formatted text={citation.at} />
              </p>
              <span className="source-id">{citation.id}</span>
              {source?.revision && (
                <span className="source-revision" title={source.revision}>
                  {" "}
                  · rév. {source.revision.length === 40 ? source.revision.slice(0, 12) : source.revision}
                </span>
              )}
              {source?.retrieved_at && (
                <span className="source-revision">
                  {" "}
                  · consulté le <time dateTime={source.retrieved_at}>{source.retrieved_at.slice(0, 10)}</time>
                </span>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
}

export function LinkedLessons({ ids }: { ids: string[] }) {
  return (
    <div className="related-links">
      {[...new Set(ids)].map((id) => {
        const lesson = getLesson(id)
        return (
          lesson && (
            <a key={id} href={lessonLink(id)}>
              <BookOpen size={14} />
              <span>{lesson.title}</span>
              <ChevronRight size={14} />
            </a>
          )
        )
      })}
    </div>
  )
}

export interface ReaderSection {
  id: string
  title: string
  navTitle?: string
  kind?: string
  content: ReactNode
}

function followSection(event: MouseEvent<HTMLAnchorElement>, id: string) {
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return
  event.currentTarget.closest("details")?.removeAttribute("open")
  if (location.hash !== event.currentTarget.hash) return
  // A repeated hash does not trigger the route handler.
  event.preventDefault()
  const section = document.getElementById(id)
  section?.focus({ preventScroll: true })
  section?.scrollIntoView({ block: "start" })
}

export function ReaderLayout({
  sections,
  href,
  before,
  after,
  label = "Dans cette fiche",
}: {
  sections: ReaderSection[]
  href: string
  before?: ReactNode
  after?: ReactNode
  label?: string
}) {
  const column = useRef<HTMLDivElement>(null)
  const contents = useRef<HTMLDetailsElement>(null)
  const [active, setActive] = useState(sections[0]?.id)
  function fitContents() {
    const menu = contents.current
    if (!menu?.open) return
    if (!menu.offsetHeight) {
      menu.open = false
      return
    }
    const nav = menu.querySelector("nav")!
    const overflow = nav.getBoundingClientRect().bottom + 8 - document.documentElement.clientHeight
    if (overflow > 0) window.scrollBy(0, overflow)
  }
  useEffect(() => {
    function dismiss(event: PointerEvent) {
      const menu = contents.current
      if (menu?.open && !menu.contains(event.target as Node)) menu.open = false
    }
    document.addEventListener("pointerdown", dismiss)
    window.addEventListener("resize", fitContents)
    return () => {
      document.removeEventListener("pointerdown", dismiss)
      window.removeEventListener("resize", fitContents)
    }
  }, [])
  useEffect(() => {
    const body = column.current
    if (!body) return
    const headings = [...body.querySelectorAll<HTMLElement>(".reader-section")]
    let frame = 0
    let restoreFrame = 0
    let restoring = false
    let pendingWidth = 0
    let snapshot: { id: string; fraction: number; width: number } | undefined
    const update = () => {
      frame = 0
      if (!headings[0]) return
      if (restoring) return
      const margin = parseFloat(getComputedStyle(headings[0]).scrollMarginTop)
      const threshold = margin + 4
      let current = headings[0]
      for (const section of headings) {
        if (section.getBoundingClientRect().top > threshold) break
        current = section
      }
      if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2) {
        const requested = headings.find(
          (section) =>
            section === document.activeElement && section.getBoundingClientRect().top >= threshold - 4,
        )
        current = requested ?? headings[headings.length - 1]
      }
      setActive(current.id)
      if (window.scrollY <= 1) snapshot = undefined
      else if (!pendingWidth && (!snapshot || snapshot.width === window.innerWidth) && current.getBoundingClientRect().top <= threshold) {
        const rect = current.getBoundingClientRect()
        snapshot = { id: current.id, fraction: Math.max(0, Math.min(1, (margin - rect.top) / Math.max(rect.height, 1))), width: window.innerWidth }
      }
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    update()
    const observer = new ResizeObserver(schedule)
    observer.observe(body)
    window.addEventListener("scroll", schedule, { passive: true })
    const cancelRestoreOnNavigation = () => {
      pendingWidth = 0
      snapshot = undefined
      cancelAnimationFrame(restoreFrame)
      schedule()
    }
    window.addEventListener("hashchange", cancelRestoreOnNavigation)
    const preserveViewportAnchor = () => {
      const width = window.innerWidth
      const previous = snapshot
      const significantWidthChange = previous && width !== previous.width && Math.abs(width - previous.width) >= 80
      const desktop = width >= 1200 && (previous?.width ?? 0) >= 1200
      if (desktop || (!significantWidthChange && previous && width !== previous.width)) {
        pendingWidth = 0
        snapshot = undefined
        cancelAnimationFrame(restoreFrame)
        schedule()
        return
      }
      if (document.querySelector(".figure-dialog[open], .academy-dialog[open]")) return
      pendingWidth = significantWidthChange ? width : 0
      if (!significantWidthChange || !previous) {
        schedule()
        return
      }
      cancelAnimationFrame(restoreFrame)
      let lastTop = Number.NaN
      let lastHeight = Number.NaN
      let stableFrames = 0
      let frames = 0
      const settleAndRestore = () => {
        frames += 1
        const section = headings.find((item) => item.id === previous.id)
        if (!section) {
          pendingWidth = 0
          return
        }
        const top = section?.getBoundingClientRect().top ?? Number.NaN
        const height = section?.getBoundingClientRect().height ?? Number.NaN
        if (Math.abs(top - lastTop) < 0.5 && Math.abs(height - lastHeight) < 0.5) stableFrames += 1
        else stableFrames = 0
        lastTop = top
        lastHeight = height
        if (stableFrames >= 4 || frames >= 20) {
          const margin = parseFloat(getComputedStyle(section).scrollMarginTop) || 0
          const targetTop = margin - previous.fraction * Math.max(section.getBoundingClientRect().height, 1)
          const target = window.scrollY + section.getBoundingClientRect().top - targetTop
          if (Math.abs(window.scrollY - target) > 1) {
            restoring = true
            window.scrollTo(0, Math.max(0, target))
            requestAnimationFrame(() => {
              restoring = false
              schedule()
            })
          }
          snapshot = { id: previous.id, fraction: previous.fraction, width }
          pendingWidth = 0
          schedule()
          return
        }
        restoreFrame = requestAnimationFrame(settleAndRestore)
      }
      restoreFrame = requestAnimationFrame(settleAndRestore)
    }
    window.addEventListener("resize", preserveViewportAnchor)
    return () => {
      cancelAnimationFrame(frame)
      cancelAnimationFrame(restoreFrame)
      observer.disconnect()
      window.removeEventListener("scroll", schedule)
      window.removeEventListener("hashchange", cancelRestoreOnNavigation)
      window.removeEventListener("resize", preserveViewportAnchor)
    }
  }, [href])
  const activeSection = sections.find(section => section.id === active)
  const links = sections.map((section) => (
    <a
      key={section.id}
      href={href + "?section=" + section.id}
      aria-current={section.id === active ? "location" : undefined}
      onClick={(event) => followSection(event, section.id)}
    >
      {section.navTitle ?? section.title}
    </a>
  ))
  return (
    <>
      <details className="mobile-reader-contents" ref={contents}
        onToggle={fitContents}
        onKeyDown={(event) => {
          const menu = event.currentTarget
          if (!menu.open) return
          if (event.key === "Tab") {
            requestAnimationFrame(() => {
              if (!menu.contains(document.activeElement)) menu.open = false
            })
          }
          if (event.key !== "Escape") return
          event.preventDefault()
          menu.open = false
          menu.querySelector("summary")?.focus({ preventScroll: true })
        }}
      >
        <summary>
          <TableOfContents size={15} />
          {label}
          <span className="mobile-contents-location" aria-hidden="true">
            {activeSection?.navTitle ?? activeSection?.title}
          </span>
          <ChevronDown size={14} />
        </summary>
        <nav aria-label="Sommaire sur mobile">{links}</nav>
      </details>
      <div className="reading-layout">
        <div className="reading-column" ref={column}>
          {before}
          <div className="reader-content">
            {sections.map((section) => (
              <section
                id={section.id}
                tabIndex={-1}
                key={section.id}
                className={"reader-section section-" + section.id}
              >
                {section.kind && <p className="study-section-kind">{section.kind}</p>}
                <h2>{section.title}</h2>
                {section.content}
              </section>
            ))}
          </div>
          {after}
        </div>
        <aside className="reader-aside">
          <nav className="contents" aria-label="Sommaire">
            <h2>
              <TableOfContents size={15} />
              {label}
            </h2>
            {links}
          </nav>
        </aside>
      </div>
    </>
  )
}
