import { modelReadings } from "../src/model-readings"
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

// These schedules describe the target only. Nemotron counts individual mixer
// blocks, whereas a Mistral or gpt-oss row includes attention and a feed-forward block.
function targetSchedule({ key, config_projection: cfg }: CatalogModel, revision: string) {
  function verify(ok: boolean) {
    if (!ok) throw new Error(`Revoir l’ordre et les effectifs des couches pour ${key}@${revision}`)
  }
  function schedule(kinds: string[], positions: number[]) {
    verify(positions.length === cfg.layers && positions.every(index => kinds[index] !== undefined))
    return { styles: kinds.map(kind => ({ kind, note: "" })), positions }
  }
  if (key === "gpt-oss-120b") {
    verify(cfg.sliding_attention_layer_indices_0based === "even (0, 2, ..., 34)" &&
      cfg.full_attention_layer_indices_0based === "odd (1, 3, ..., 35)" &&
      cfg.layers === 36 && cfg.sliding_attention_layers === 18 && cfg.full_attention_layers === 18)
    return schedule(["sliding", "full"], Array.from({ length: 36 }, (_, i) => i % 2))
  }
  if (key === "mistral-small-4") {
    verify(cfg.attention === "MLA" && cfg.first_k_dense_replace === 0 && cfg.layers === 36)
    return schedule(["full"], Array(36).fill(0))
  }
  if (key !== "nemotron-3-super-120b-a12b" && key !== "nemotron-3-ultra-550b-a55b") return
  const ultra = key === "nemotron-3-ultra-550b-a55b"
  // The Ultra projection retains attention indices but omits layers_block_type.
  // Transcribed from nemotron-3-ultra-CFG, reviewed only for this revision.
  if (ultra) verify(revision === "77df655d5e9f8362164ed14dd8b48f8bce657498")
  const pattern = ultra ? "MEMEMEM*EMEMEM*EMEMEMEM*E".repeat(4) + "MEMEMEME" : cfg.hybrid_override_pattern
  if (typeof pattern !== "string") throw new Error(`Motif hybride absent pour ${key}`)
  const positions = Array.from(pattern, letter => "ME*".indexOf(letter))
  const attention = positions.flatMap((kind, i) => kind === 2 ? [i] : [])
  verify(positions.filter(kind => kind === 0).length === (ultra ? cfg.mamba_layers : cfg.mamba2_layers) &&
    positions.filter(kind => kind === 1).length === (ultra ? cfg.moe_layers : cfg.latent_moe_layers) &&
    attention.length === cfg.attention_layers &&
    JSON.stringify(attention) === JSON.stringify(cfg.attention_layer_ids))
  return schedule(["mamba", "moe", "full"], positions)
}

const maps = catalog.models.filter(({ key }) => Object.hasOwn(modelReadings, key)).map((model) => {
  const revision = model.variants.find((variant) => variant.hf_id === model.hf_id)?.revision
  if (!revision) throw new Error(`Révision éditeur manquante pour ${model.key}`)
  const target = targetSchedule(model, revision)
  if (target) return { id: model.key, name: model.name, repo: model.hf_id, revision, ...target }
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
