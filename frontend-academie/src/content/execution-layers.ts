import type { Lesson } from "../types"

type Layer = NonNullable<Lesson["layers"]>[number]

// Keep exactly one mark per configured layer. Repeated passes through a shared
// layer (Inkling) and additional draft models do not create new weights here.
function legendLabel({ kind, label }: Layer) {
  // The detailed map also names a source layer, which can vary within a group.
  if (kind === "Historique comprimé") {
    const ratio = label.split(" · ")[1]
    return ratio ? "Fenêtre + " + ratio : kind
  }
  if (kind === "DSA sur MLA" || kind === "MLA indexée") {
    if (label.includes("sélection réutilisée")) return "Sélection réutilisée"
    if (label.includes("sélection propre")) return "Sélection propre"
  }
  return kind
}

export function executionLayers(lesson: Lesson) {
  const groups: { label: string; count: number }[] = []
  const marks = (lesson.layers ?? []).map(layer => {
    const label = legendLabel(layer)
    const index = groups.findIndex(group => group.label === label)
    if (index === -1) return groups.push({ label, count: 1 }) - 1
    groups[index].count++
    return index
  })
  return { marks, groups }
}
