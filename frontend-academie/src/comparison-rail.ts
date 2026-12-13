import type { Cell, Visual } from "./ateliers/types"

export type ComparisonPoint = { label: string; before: string; after: string; delta?: string; tone?: "up" | "down" | "change" }
export type ComparisonResult = { compatible: boolean; points: ComparisonPoint[]; note: string }

const comparisonText = (cell: Cell) => typeof cell === "string" ? cell : cell.text
const comparisonNumber = (value: string) => {
  const normalized = value.trim().replace("−", "-").replace(",", ".")
  if (!normalized) return undefined
  const parsed = Number(normalized)
  return Number.isFinite(parsed) ? parsed : undefined
}
const formatNumber = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 12, useGrouping: false })
const signed = (value: number) => `${value > 0 ? "+" : ""}${formatNumber.format(value)}`
const toneName = (tone: string | undefined) => ({ accent: "accent", green: "vert", amber: "ambre", red: "rouge", muted: "gris" }[tone ?? ""] ?? tone ?? "sans marque")
const stateCell = (cell: Cell) => ({ text: comparisonText(cell), tone: typeof cell === "string" ? undefined : cell.tone })
function changedCell(beforeCell: Cell, afterCell: Cell) {
  const before = stateCell(beforeCell)
  const after = stateCell(afterCell)
  const toneOnly = before.text === after.text && before.tone !== after.tone
  return {
    before: toneOnly ? `${before.text} · ${toneName(before.tone)}` : before.text,
    after: toneOnly ? `${after.text} · ${toneName(after.tone)}` : after.text,
    changed: before.text !== after.text || before.tone !== after.tone,
  }
}
const same = (left: string[], right: string[]) => left.length === right.length && left.every((value, index) => value === right[index])

export function comparisonPoints(base: Visual, variant: Visual): ComparisonResult {
  if (base.kind !== variant.kind) return { compatible: false, points: [], note: "Les deux étapes utilisent des représentations différentes." }
  if (base.kind === "matrix" && variant.kind === "matrix") {
    const sameShape = new Set(base.columns).size === base.columns.length && new Set(base.rows.map(row => row.label)).size === base.rows.length &&
      new Set(variant.columns).size === variant.columns.length && new Set(variant.rows.map(row => row.label)).size === variant.rows.length &&
      same(base.columns, variant.columns) && base.rows.length === variant.rows.length && base.rows.every((row, i) => row.label === variant.rows[i]?.label && row.cells.length === variant.rows[i]?.cells.length)
    if (!sameShape) return { compatible: false, points: [], note: "La grille change de forme ou d’étiquettes." }
    const points: ComparisonPoint[] = []
    base.rows.forEach((row, i) => row.cells.forEach((cell, j) => {
      const state = changedCell(cell, variant.rows[i].cells[j])
      if (!state.changed) return
      const beforeNumber = comparisonNumber(state.before)
      const afterNumber = comparisonNumber(state.after)
      points.push({ label: `${row.label} · ${base.columns[j]}`, before: state.before, after: state.after,
        delta: beforeNumber !== undefined && afterNumber !== undefined ? signed(afterNumber - beforeNumber) : undefined,
        tone: beforeNumber !== undefined && afterNumber !== undefined ? afterNumber > beforeNumber ? "up" : afterNumber < beforeNumber ? "down" : "change" : "change" })
    }))
    return { compatible: true, points, note: points.length ? `${points.length} cellule${points.length > 1 ? "s" : ""} changée${points.length > 1 ? "s" : ""}. Les autres cellules restent identiques.` : "Aucune cellule ne change entre ces deux états." }
  }
  if (base.kind === "bars" && variant.kind === "bars") {
    const sameDomain = base.unit === variant.unit && (base.min ?? 0) === (variant.min ?? 0) && base.max === variant.max
    const sameBars = new Set(base.bars.map(bar => bar.label)).size === base.bars.length && new Set(variant.bars.map(bar => bar.label)).size === variant.bars.length && base.bars.length === variant.bars.length && base.bars.every((bar, index) => bar.label === variant.bars[index]?.label)
    if (!sameDomain || !sameBars) return { compatible: false, points: [], note: "Les unités, l’échelle ou les étiquettes ne sont pas alignées." }
    const points: ComparisonPoint[] = []
    base.bars.forEach((bar, index) => {
      const next = variant.bars[index]
      if (bar.value === next.value) return
      points.push({ label: `${bar.label} · ${base.unit}`, before: new Intl.NumberFormat("fr-FR").format(bar.value), after: new Intl.NumberFormat("fr-FR").format(next.value), delta: signed(next.value - bar.value), tone: next.value > bar.value ? "up" : "down" })
    })
    return { compatible: true, points, note: points.length ? "Même unité et même échelle. La flèche donne le déplacement numérique." : "Les barres conservent leurs valeurs entre ces deux états." }
  }
  if (base.kind === "tokens" && variant.kind === "tokens") {
    const sameLanes = new Set(base.lanes.map(lane => lane.label)).size === base.lanes.length && new Set(variant.lanes.map(lane => lane.label)).size === variant.lanes.length && base.lanes.length === variant.lanes.length && base.lanes.every((lane, index) => lane.label === variant.lanes[index]?.label && lane.cells.length === variant.lanes[index]?.cells.length)
    if (!sameLanes) return { compatible: false, points: [], note: "Les lignes ou la longueur des séquences ne sont pas alignées." }
    const points: ComparisonPoint[] = []
    base.lanes.forEach((lane, laneIndex) => lane.cells.forEach((cell, index) => {
      const state = changedCell(cell, variant.lanes[laneIndex].cells[index])
      if (state.changed) points.push({ label: `${lane.label} · position ${index + 1}`, before: state.before, after: state.after, tone: "change" })
    }))
    return { compatible: true, points, note: points.length ? `${points.length} position${points.length > 1 ? "s" : ""} de séquence changée${points.length > 1 ? "s" : ""}.` : "Aucune position de séquence ne change entre ces deux états." }
  }
  if (base.kind === "timeline" && variant.kind === "timeline") {
    if (base.unit !== variant.unit || base.end !== variant.end || new Set(base.lanes.map(lane => lane.label)).size !== base.lanes.length || new Set(variant.lanes.map(lane => lane.label)).size !== variant.lanes.length || base.lanes.length !== variant.lanes.length || !base.lanes.every((lane, index) => lane.label === variant.lanes[index]?.label)) return { compatible: false, points: [], note: "Les axes ou les lignes de temps ne sont pas alignés." }
    const points: ComparisonPoint[] = []
    base.lanes.forEach((lane, index) => {
      const next = variant.lanes[index]
      const before = lane.spans.map(span => `${span.start}–${span.end} ${span.label}`).join(" · ")
      const after = next.spans.map(span => `${span.start}–${span.end} ${span.label}`).join(" · ")
      if (before !== after) points.push({ label: lane.label, before, after, tone: "change" })
    })
    return { compatible: true, points, note: points.length ? "Les segments de temps sont comparés ligne par ligne." : "Aucun segment de temps ne change entre ces deux états." }
  }
  if (base.kind === "graph" && variant.kind === "graph") {
    if (new Set(base.nodes.map(node => node.label)).size !== base.nodes.length || new Set(variant.nodes.map(node => node.label)).size !== variant.nodes.length) return { compatible: false, points: [], note: "Les libellés de nœuds ne sont pas uniques." }
    const beforeNodes = new Set(base.nodes.map(node => node.label))
    const afterNodes = new Set(variant.nodes.map(node => node.label))
    const edgeSignature = (edge: Extract<Visual, { kind: "graph" }>["edges"][number]) => `${edge.from}→${edge.to} · ${edge.label ?? "sans libellé"}`
    const beforeEdges = new Set(base.edges.map(edgeSignature))
    const afterEdges = new Set(variant.edges.map(edgeSignature))
    const added = [...afterNodes].filter(label => !beforeNodes.has(label))
    const removed = [...beforeNodes].filter(label => !afterNodes.has(label))
    const addedEdges = [...afterEdges].filter(edge => !beforeEdges.has(edge))
    const removedEdges = [...beforeEdges].filter(edge => !afterEdges.has(edge))
    const points: ComparisonPoint[] = []
    if (added.length) points.push({ label: "Nœuds ajoutés", before: "—", after: added.slice(0, 3).join(" · "), tone: "up" })
    if (removed.length) points.push({ label: "Nœuds retirés", before: removed.slice(0, 3).join(" · "), after: "—", tone: "down" })
    if (removedEdges.length) points.push({ label: "Liaisons retirées", before: removedEdges.slice(0, 3).join(" · "), after: "—", tone: "down" })
    if (addedEdges.length) points.push({ label: "Liaisons ajoutées", before: "—", after: addedEdges.slice(0, 3).join(" · "), tone: "up" })
    return { compatible: true, points, note: points.length ? "Les libellés de nœuds et les liaisons sont comparés. La position seule n’est pas interprétée." : "Les nœuds et liaisons portent les mêmes libellés dans ces deux états." }
  }
  return { compatible: false, points: [], note: "Ce type de figure ne fournit pas de correspondance sûre entre les deux états." }
}
