// Regenerate offline with bun run scripts/model-projections.ts from frontend-academie.
// The full model catalogue and the bench calculation stay outside the browser bundle.
import { readFileSync, writeFileSync } from "node:fs"
import {
  deriveArchitecture,
  type ArchLayer,
  type ArchitectureInput,
} from "../../frontend-bench/src/domain/architecture"

interface CatalogModel {
  key: string
  name: string
  hf_id: string
  config_projection: ArchitectureInput["configProjection"]
  variants: { hf_id: string | null; revision: string | null }[]
}

const location = (relative: string) => new URL(relative, import.meta.url)
const catalog = JSON.parse(readFileSync(location("../../catalog/models.json"), "utf8")) as {
  models: CatalogModel[]
}

function attributes(layer: ArchLayer) {
  const values: string[] = []
  if (layer.compressRatio) values.push(`rapport ${layer.compressRatio}`)
  if (layer.noRope) values.push("NoPE")
  if (layer.indexBorrowed !== undefined)
    values.push(layer.indexBorrowed ? "sélection réutilisée" : "sélection propre")
  if (layer.kvBorrowedFrom !== undefined) values.push(`KV du bloc d’indice ${layer.kvBorrowedFrom}`)
  return values.join(" · ")
}

const maps = catalog.models.map((model) => {
  const revision = model.variants.find((variant) => variant.hf_id === model.hf_id)?.revision
  if (!revision) throw new Error(`Révision éditeur manquante pour ${model.key}`)
  const map = deriveArchitecture({
    id: model.key,
    revision,
    configProjection: model.config_projection,
    architecture: "",
  })
  if (
    !map.layers.length ||
    map.checks.some((check) => check.derived !== check.recorded) ||
    map.layers.some((layer) => layer.positionUnknown)
  ) {
    throw new Error(`Carte incomplète à revoir pour ${model.key}@${revision}`)
  }
  const styles: { kind: string; note: string }[] = []
  const positions = map.layers.map((layer) => {
    const note = attributes(layer)
    const previous = styles.findIndex((style) => style.kind === layer.kind && style.note === note)
    if (previous !== -1) return previous
    styles.push({ kind: layer.kind, note })
    return styles.length - 1
  })
  return { id: model.key, name: model.name, repo: model.hf_id, revision, styles, positions }
})
const destination = location("../src/content/model-maps.json")
const serialized = JSON.stringify(maps, null, 2) + "\n"
if (process.argv.includes("--check")) {
  if (readFileSync(destination, "utf8") !== serialized) {
    throw new Error(
      "Les cartes ne correspondent plus au catalogue. Revoir les fiches et régénérer les projections.",
    )
  }
} else {
  writeFileSync(destination, serialized)
}
