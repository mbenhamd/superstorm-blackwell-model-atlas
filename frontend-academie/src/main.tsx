import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import { Header, LibraryFooter, Modal, routeName, SearchDialog, Sidebar } from "./navigation"
import {
  ChapterPage,
  ChaptersPage,
  Home,
  IndexPage,
  JourneyPage,
  JourneysPage,
  Missing,
  PapersPage,
} from "./overview"
import { LessonPage, PaperPage } from "./reader"
import { getChapter, getJourney, getLesson, getPaper, readRoute, type Route } from "./library"
import { useSidebarTree } from "./navigation-tree"
import "./styles.css"
import "./navigation-tree.css"

function CurrentPage({ route }: { route: Route }) {
  const { page, id } = route
  switch (page) {
    case "":
      return id ? <Missing /> : <Home />
    case "notions":
      return id ? <Missing /> : <IndexPage />
    case "chapitres":
      return id ? <Missing /> : <ChaptersPage />
    case "articles":
      return id ? <Missing /> : <PapersPage />
    case "article": {
      const paper = getPaper(id)
      return paper ? <PaperPage paper={paper} /> : <Missing />
    }
    case "chapitre": {
      const chapter = getChapter(id)
      return chapter ? <ChapterPage chapter={chapter} /> : <Missing />
    }
    case "notion": {
      const lesson = getLesson(id)
      return lesson ? <LessonPage lesson={lesson} /> : <Missing />
    }
    case "parcours": {
      const journey = getJourney(id)
      return !id ? <JourneysPage /> : journey ? <JourneyPage journey={journey} /> : <Missing />
    }
    default:
      return <Missing />
  }
}

function App() {
  const [route, setRoute] = useState(readRoute)
  const [overlay, setOverlay] = useState<null | "search" | "menu">(null)
  const [dark, setDark] = useState(() => {
    try {
      return localStorage.getItem("superstorm-academie-theme") === "dark"
    } catch {
      return false
    }
  })
  const mainRef = useRef<HTMLElement>(null)
  const initial = useRef(true)
  useEffect(() => {
    const navigate = () => {
      setRoute(readRoute())
      setOverlay(null)
    }
    const keys = (event: KeyboardEvent) => {
      const typing =
        event.target instanceof Element &&
        Boolean(event.target.closest("input, textarea, select, [contenteditable=true]"))
      const shortcut = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k"
      if (shortcut || (event.key === "/" && !typing && !event.ctrlKey && !event.metaKey && !event.altKey)) {
        event.preventDefault()
        if (!document.querySelector(".figure-dialog[open]"))
          setOverlay((current) => (current === "search" ? null : "search"))
      }
    }
    const drawerLayout = matchMedia("(max-width: 899px), (pointer: coarse) and (max-width: 1199px)")
    const resize = () => {
      if (drawerLayout.matches || !document.querySelector(".mobile-drawer[open]")) return
      setOverlay(null)
      requestAnimationFrame(() => {
        const destination = document.querySelector<HTMLElement>('.sidebar [aria-current="page"]') ?? mainRef.current
        destination?.focus({ preventScroll: true })
      })
    }
    window.addEventListener("hashchange", navigate)
    document.addEventListener("keydown", keys)
    drawerLayout.addEventListener("change", resize)
    return () => {
      window.removeEventListener("hashchange", navigate)
      document.removeEventListener("keydown", keys)
      drawerLayout.removeEventListener("change", resize)
    }
  }, [])
  useLayoutEffect(() => {
    document.title = routeName(route) + " · Superstorm Académie"
    const first = initial.current
    initial.current = false
    const section = route.section && document.getElementById(route.section)
    if (section) {
      // The responsive figures finish measuring their controls during the layout effects.
      const frame = requestAnimationFrame(() => {
        section.focus({ preventScroll: true })
        section.scrollIntoView({ block: "start" })
      })
      return () => cancelAnimationFrame(frame)
    } else if (!first) {
      mainRef.current?.focus({ preventScroll: true })
      window.scrollTo(0, 0)
    }
  }, [route])
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light"
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#111213" : "#f5f6f6")
    try {
      localStorage.setItem("superstorm-academie-theme", dark ? "dark" : "light")
    } catch {
      /* The theme still applies for this visit. */
    }
  }, [dark])
  const tree = useSidebarTree(route)
  function openMenu() {
    tree.revealCurrent()
    setOverlay("menu")
  }
  const sidebar = { route, tree, dark, toggleTheme: () => setDark((value) => !value) }
  return (
    <div className="academy" onClickCapture={(event) => {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
      const link = (event.target as Element).closest("a")
      const href = link?.getAttribute("href")
      // Reopening the exact same destination produces no native hashchange.
      if (!href?.startsWith("#/") || href !== location.hash || link?.target === "_blank") return
      event.preventDefault()
      setOverlay(null)
      setRoute(readRoute())
    }}>
      <button className="skip-link" onClick={() => mainRef.current?.focus()}>
        Aller au contenu
      </button>
      <aside className="sidebar">
        <Sidebar {...sidebar} />
      </aside>
      <div className="canvas">
        <Header route={route} onMenu={openMenu} onSearch={() => setOverlay("search")} />
        <main className="main-content" ref={mainRef} tabIndex={-1}>
          <CurrentPage key={route.page + "/" + route.id} route={route} />
        </main>
        <LibraryFooter />
      </div>
      {overlay === "search" && <SearchDialog close={() => setOverlay(null)} />}
      {overlay === "menu" && (
        <Modal label="Navigation" className="mobile-drawer" onClose={() => setOverlay(null)}>
          <Sidebar {...sidebar} onNavigate={() => setOverlay(null)} />
        </Modal>
      )}
    </div>
  )
}

createRoot(document.getElementById("root")!).render(<App />)

if (
  "serviceWorker" in navigator &&
  (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")
) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" }).catch(() => {
      /* Offline reading still works directly via file:// or without service workers. */
    })
  })
}
