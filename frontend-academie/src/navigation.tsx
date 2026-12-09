import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import {
  ArrowRight,
  BookOpen,
  BookOpenText,
  ChevronRight,
  FileText,
  LibraryBig,
  Menu,
  Moon,
  Route as RouteIcon,
  Search,
  Sun,
  X,
} from "lucide-react"
import { journeys, lessons, papers } from "./data"
import {
  chapterLink,
  getChapter,
  getJourney,
  getLesson,
  getPaper,
  searchLibrary,
  type Route,
} from "./library"
import { NavigationTree, type SidebarTreeState } from "./navigation-tree"
export { chapterIcons } from "./navigation-tree"

export function Brand({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <a className="brand" onClick={onNavigate} href="#/" aria-label="Superstorm Académie, accueil">
      <svg viewBox="0 0 36 36" className="brand-mark" aria-hidden="true">
        <rect x="1" y="1" width="34" height="34" rx="8" fill="currentColor" />
        <g fill="none" stroke="#fff" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round">
          <path d="m7.5 13.8 10.6-5.3 10.6 5.3-10.6 5.5z" />
          <path d="m8 18.4 10.1 5.2 10.1-5.2m-20.2 4.7 10.1 5.2 10.1-5.2" />
        </g>
      </svg>
      <span>
        <strong>Superstorm</strong>
        <small>Académie</small>
      </span>
    </a>
  )
}

export function Modal({
  children,
  className = "",
  label,
  onClose,
}: {
  children: ReactNode
  className?: string
  label: string
  onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    const trigger = document.activeElement as HTMLElement | null
    const openingRoute = location.hash
    dialog.showModal()
    const previous = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      dialog.close()
      document.body.style.overflow = previous
      if (trigger?.isConnected && location.hash === openingRoute) trigger.focus({ preventScroll: true })
    }
  }, [])
  return (
    <dialog
      ref={ref}
      className={"academy-dialog " + className}
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return
        const box = event.currentTarget.getBoundingClientRect()
        if (
          event.clientX < box.left ||
          event.clientX > box.right ||
          event.clientY < box.top ||
          event.clientY > box.bottom
        )
          onClose()
      }}
    >
      {children}
    </dialog>
  )
}

export function CloseButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="icon-btn" aria-label="Fermer" title="Fermer" onClick={onClick}>
      <X size={18} />
    </button>
  )
}

export function Sidebar({
  route,
  tree,
  onNavigate,
  dark,
  toggleTheme,
}: {
  route: Route
  tree: SidebarTreeState
  onNavigate?: () => void
  dark: boolean
  toggleTheme: () => void
}) {
  return (
    <div className="sidebar-inner">
      <div className="brand-row">
        <Brand onNavigate={onNavigate} />
        {onNavigate && <CloseButton onClick={onNavigate} />}
      </div>
      <NavigationTree route={route} tree={tree} drawer={Boolean(onNavigate)} onNavigate={onNavigate} />
      <div className="sidebar-bottom">
        <button
          className="theme-control"
          onClick={toggleTheme}
          aria-label={dark ? "Activer le thème clair" : "Activer le thème sombre"}
        >
          {dark ? <Moon size={16} /> : <Sun size={16} />} <span>Apparence</span>
          <strong>{dark ? "Sombre" : "Clair"}</strong>
        </button>
      </div>
    </div>
  )
}

export function routeName({ page, id }: Route) {
  switch (page) {
    case "":
      return "Vue d’ensemble"
    case "notions":
      return "Index des notions"
    case "chapitres":
      return "Tous les chapitres"
    case "parcours":
      return id ? (getJourney(id)?.title ?? "Parcours introuvable") : "Parcours guidés"
    case "articles":
      return "Articles scientifiques"
    case "article":
      return getPaper(id)?.title ?? "Article introuvable"
    case "chapitre":
      return getChapter(id)?.title ?? "Chapitre introuvable"
    case "notion":
      return getLesson(id)?.title ?? "Notion introuvable"
    default:
      return "Page introuvable"
  }
}

export function Header({
  route,
  onMenu,
  onSearch,
}: {
  route: Route
  onMenu: () => void
  onSearch: () => void
}) {
  const chapter = route.page === "notion" && getChapter(getLesson(route.id)?.chapter ?? "")
  return (
    <header className="topbar">
      <button
        className="icon-btn mobile-menu"
        type="button"
        aria-label="Ouvrir le menu de navigation"
        aria-haspopup="dialog"
        onClick={(event) => {
          event.currentTarget.focus({ preventScroll: true })
          onMenu()
        }}
      >
        <Menu size={20} />
      </button>
      <nav className="breadcrumbs" aria-label="Fil d’Ariane">
        <a href="#/" className="crumb-home">
          <BookOpen size={15} />
          <span>Académie</span>
        </a>
        {chapter && (
          <>
            <ChevronRight size={13} className="crumb-intermediate" />
            <a className="crumb-intermediate" href={chapterLink(chapter.id)}>
              {chapter.title}
            </a>
          </>
        )}
        {route.page === "article" && (
          <>
            <ChevronRight size={13} className="crumb-intermediate" />
            <a className="crumb-intermediate" href="#/articles">
              Articles
            </a>
          </>
        )}
        {route.page === "parcours" && route.id && (
          <>
            <ChevronRight size={13} className="crumb-intermediate" />
            <a className="crumb-intermediate" href="#/parcours">
              Parcours
            </a>
          </>
        )}
        <ChevronRight size={13} />
        <span className="crumb-page" aria-current="page">
          {routeName(route)}
        </span>
      </nav>
      <button
        className="search-trigger"
        onClick={(event) => {
          event.currentTarget.focus({ preventScroll: true })
          onSearch()
        }}
        aria-haspopup="dialog"
        aria-label="Rechercher dans l’académie"
      >
        <Search size={16} />
        <span>Rechercher…</span>
        <kbd>{/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl"} K</kbd>
      </button>
    </header>
  )
}

const typeIcons = { Notion: BookOpenText, Article: FileText, Chapitre: LibraryBig, Parcours: RouteIcon }

export function SearchDialog({ close }: { close: () => void }) {
  const [query, setQuery] = useState("")
  const [index, setIndex] = useState(0)
  const normalized = query.trim()
  const results = normalized
    ? searchLibrary(query)
    : searchLibrary("").filter((item) => item.category === "Parcours")
  const selected = Math.min(index, Math.max(0, results.length - 1))
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    const input = inputRef.current!
    input.focus({ preventScroll: true })
    const viewport = window.visualViewport
    const dialog = input.closest("dialog")
    if (!viewport || !dialog) return
    // On iOS the keyboard resizes the visual viewport without resizing the layout viewport.
    const fitKeyboard = () => {
      if (viewport.scale !== 1) return
      dialog.style.setProperty("--search-height", viewport.height + "px")
      dialog.style.setProperty("--search-top", viewport.offsetTop + "px")
    }
    fitKeyboard()
    viewport.addEventListener("resize", fitKeyboard)
    viewport.addEventListener("scroll", fitKeyboard)
    return () => {
      viewport.removeEventListener("resize", fitKeyboard)
      viewport.removeEventListener("scroll", fitKeyboard)
    }
  }, [])
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" })
  }, [selected, query])
  return (
    <Modal label="Rechercher dans l’académie" className="search-dialog" onClose={close}>
      <div className="search-input-wrap">
        <Search size={21} />
        <input
          ref={inputRef}
          autoFocus
          autoComplete="off"
          enterKeyHint="go"
          role="combobox"
          aria-label="Rechercher une notion, un article ou un parcours"
          value={query}
          aria-expanded="true"
          aria-controls="academy-search-results"
          aria-autocomplete="list"
          aria-activedescendant={results.length ? "search-result-" + selected : undefined}
          onChange={(event) => {
            setQuery(event.target.value)
            setIndex(0)
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault()
              setIndex(
                Math.max(0, Math.min(results.length - 1, selected + (event.key === "ArrowDown" ? 1 : -1))),
              )
            }
            if (event.key === "Enter" && results[selected]) {
              event.preventDefault()
              listRef.current?.querySelector<HTMLAnchorElement>('[aria-selected="true"]')?.click()
            }
          }}
          placeholder="Token, attention, mémoire…"
        />
        <CloseButton onClick={close} />
      </div>
      <div className="search-summary" role="status">
        {normalized ? results.length + " résultat" + (results.length !== 1 ? "s" : "") : "Parcours guidés"}
      </div>
      <div
        className="search-results"
        ref={listRef}
        role="listbox"
        aria-label="Résultats de recherche"
        id="academy-search-results"
      >
        {results.map((result, i) => {
          const Icon = typeIcons[result.category]
          return (
            <a
              key={result.href}
              id={"search-result-" + i}
              href={result.href}
              role="option"
              aria-selected={i === selected}
              tabIndex={-1}
              onClick={close}
            >
              <Icon size={18} />
              <span>
                <strong>{result.title}</strong>
                <small>{result.subtitle}</small>
              </span>
              <span className="result-type">{result.category}</span>
            </a>
          )
        })}
      </div>
      {normalized && !results.length && (
        <div className="empty-search">
          <Search size={24} />
          <p>Aucun résultat pour « {query} ».</p>
          <span>Essayez un terme plus court, en français ou en anglais.</span>
        </div>
      )}
      <div className="search-foot">
        <span>
          <kbd>↑</kbd>
          <kbd>↓</kbd> parcourir
        </span>
        <span>
          <kbd>↵</kbd> ouvrir
        </span>
        <span>
          <kbd>Échap</kbd> fermer
        </span>
      </div>
    </Modal>
  )
}

export function LibraryFooter() {
  return (
    <footer className="library-footer">
      <span>
        <BookOpen size={14} /> Superstorm Académie
      </span>
      <nav aria-label="Index de la bibliothèque">
        <a href="#/notions">{lessons.length} notions</a>
        <a href="#/articles">{papers.length} articles</a>
        <a href="#/parcours">{journeys.length} parcours</a>
      </nav>
    </footer>
  )
}

export function SectionHead({ title, link, action }: { title: string; link?: string; action?: string }) {
  return (
    <div className="section-head">
      <h2>{title}</h2>
      {link && (
        <a className="text-link" href={link}>
          {action}
          <ArrowRight size={15} />
        </a>
      )}
    </div>
  )
}
