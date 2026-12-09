import { ArrowDownRight } from "lucide-react"
import { purposeCitation, purposeNavTitle, purposes } from "./purposes"
import { Formatted, Passage, type ReaderSection } from "./reader-layout"
import type { Lesson, Paper } from "./types"

export function purposeSection(page: Lesson | Paper, href: string, illustration: ReaderSection): ReaderSection {
  const purpose = purposes[page.id]
  const citation = purposeCitation(page)
  return {
    id: "utilite", navTitle: purposeNavTitle,
    title: "method" in page ? "Quel problème l’article cherche-t-il à résoudre ?" : "Pourquoi en a-t-on besoin ?",
    content: <>
      <p className="purpose-why"><Formatted text={purpose.why} /></p>
      <div className="purpose-use">
        <h3>À quoi ça sert en pratique ?</h3>
        <p><Formatted text={purpose.use} /></p>
      </div>
      <div className="purpose-links">
        <a className="text-link" href={href + "?section=" + illustration.id}>
          <ArrowDownRight size={15} />{illustration.navTitle ?? illustration.title}
        </a>
        {citation && <details>
          <summary>Source du mécanisme</summary>
          <Passage citation={citation} />
        </details>}
      </div>
    </>,
  }
}
