import { existsSync } from "node:fs"
import { resolve } from "node:path"
import { caseStudies } from "../src/ateliers"
import { visualGuides } from "../src/parcours-visuels"
import type { Cell, Visual } from "../src/ateliers/types"
import type { Citation } from "../src/types"

function hasCellText(cell: Cell): boolean {
  const text = typeof cell === "string" ? cell : cell?.text
  return typeof text === "string" && text.trim().length > 0
}

function validVisual(v: Visual, fileExists: (name: string) => boolean): boolean {
  if (!v.title.trim()) return false
  switch (v.kind) {
    case "matrix": {
      const { scale } = v
      if (scale && (!scale.label.trim() || !Number.isFinite(scale.min) || !Number.isFinite(scale.max) || scale.max <= scale.min)) return false
      return v.columns.length > 0 && v.rows.length > 0 && v.rows.every(row =>
        row.cells.length === v.columns.length && row.cells.every(hasCellText) && (!scale || row.cells.every(cell => {
          if (typeof cell !== "string" || !cell.trim()) return false
          const value = Number(cell.trim().replace("−", "-").replace(",", "."))
          return Number.isFinite(value) && value >= scale.min && value <= scale.max
        })))
    }
    case "tokens":
      return v.lanes.length > 0 && v.lanes.every(lane => lane.label.trim() && lane.cells.length > 0 && lane.cells.every(hasCellText))
    case "bars":
      return !!v.unit.trim() && Number.isFinite(v.max) && v.max > (v.min ?? 0) && v.bars.length > 0 &&
        v.bars.every(bar => bar.label.trim() && Number.isFinite(bar.value) && bar.value <= v.max && bar.value >= (v.min ?? 0))
    case "timeline":
      return !!v.unit.trim() && Number.isFinite(v.end) && v.end > 0 && v.lanes.length > 0 &&
        v.lanes.every(lane => lane.label.trim() && lane.spans.every(span => span.label.trim() &&
          span.start >= 0 && span.start < span.end && span.end <= v.end))
    case "graph": {
      const nodes = new Set(v.nodes.map(n => n.id))
      return nodes.size === v.nodes.length && nodes.size > 0 && v.nodes.every(n =>
        n.label.trim() && Number.isInteger(n.row) && n.row >= 0 && Number.isInteger(n.column) && n.column >= 0) &&
        v.edges.every(e => nodes.has(e.from) && nodes.has(e.to))
    }
    case "image":
      return !!v.alt.trim() && fileExists(v.file)
  }
}

export function checkAteliers(root: string, ids: Set<string>, source: (from: string, citation: Citation) => void): string[] {
  const issues: string[] = []
  const fileExists = (name: string) => /^figures\/ateliers\/[\w.-]+\.(svg|png|jpe?g|json)$/.test(name) && existsSync(resolve(root, "public", name))
  for (const id of ids) {
    if (!Object.hasOwn(visualGuides, id)) issues.push("Pas à pas absent : " + id)
    const study = caseStudies[id]
    if (!study) { issues.push("Atelier absent : " + id); continue }
    source(id, study.source)
    if (study.real.source) source(id, study.real.source)
    const fields = [study.title, study.simple, study.real.title, study.real.detail, study.setup, study.insight, study.challenge.question, study.challenge.answer]
    if (!fields.every(f => f.trim()) || study.states.length < 2)
      issues.push("Étude de cas incomplète : " + id)
    if (new Set(study.states.map(s => s.label)).size !== study.states.length)
      issues.push("Options du schéma indistinctes : " + id)
    for (const state of study.states)
      if (!state.label.trim() || !state.operation.trim() || !state.result.trim() || !validVisual(state.visual, fileExists))
        issues.push("État ou données du graphique à vérifier : " + id + " / " + state.label)
    for (const c of [study.code, study.terminal]) {
      if (!c) continue
      if (c.source) source(id, c.source)
      if (![c.title, c.language, c.snippet, c.expected, c.why].every(f => f.trim()) || (c.asset && !fileExists(c.asset.file)))
        issues.push("Exemple de code incomplet : " + id)
    }
  }
  for (const id of Object.keys(caseStudies)) if (!ids.has(id)) issues.push("Atelier sans fiche : " + id)
  for (const [id, guide] of Object.entries(visualGuides)) {
    if (!ids.has(id)) issues.push("Pas à pas sans fiche : " + id)
    if (guide.source) source(id, guide.source)
    if (!guide.title.trim() || guide.steps.length < 2 || new Set(guide.steps.map(step => step.label)).size !== guide.steps.length)
      issues.push("Séquence du pas à pas incomplète : " + id)
    for (const step of guide.steps) {
      if (!step.label.trim() || !step.explanation.trim() || !validVisual(step.visual, fileExists))
        issues.push("Étape ou valeurs à vérifier : " + id + " / " + step.label)
    }
  }
  return issues
}
