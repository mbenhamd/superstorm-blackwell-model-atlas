import { modelReadings } from "../src/model-readings"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import type { ModelReading } from "../src/model-readings"

const atlas = resolve(import.meta.dir, "../..")
const catalog: { models: { key: string; path: string }[] } =
  JSON.parse(readFileSync(resolve(atlas, "catalog/models.json"), "utf8"))

/** Only files below the catalogued report directories are distributed with the reader. */
export const modelFigures = catalog.models.filter(({ key }) => Object.hasOwn(modelReadings, key)).map(({ key, path }) => {
  if (!/^companies\/[\w.-]+\/[\w.-]+$/.test(path) || path.split("/").at(-1) !== key ||
      path.split("/").some(part => part === ".." || part === ".")) {
    throw new Error("Dossier d’architecture invalide : " + path)
  }
  return {
    key,
    original: resolve(atlas, path, "architecture-flow.svg"),
    report: resolve(atlas, path, "architecture.md"),
    file: "figures/modeles/" + key + ".svg",
  }
})

/** Localize the standalone SVG and its accessible titles at build time. */
export function frenchFigure(original: string, { diagram }: ModelReading): string {
  const rewriter = new HTMLRewriter()
    .on("svg", { element: el => { el.setAttribute("xml:lang", "fr") } })
    .on("svg > title", { element: el => { el.setInnerContent(diagram.title) } })
    .on("svg > desc", { element: el => { el.setInnerContent(diagram.alt) } })
    .on("text[data-fr]", {
      element(el) {
        // HTMLRewriter returns the attribute's original XML entities. Preserve them in the text node.
        const translated = el.getAttribute("data-fr")!
        el.setInnerContent(translated.replaceAll("<", "&lt;"), { html: true })
        el.removeAttribute("data-fr")
      },
    })
  diagram.regions.forEach((region, index) => {
    const selector = `g#region-${index + 1}`
    rewriter.on(selector + " > title", {
      element: el => { el.setInnerContent(region.label) },
    })
    rewriter.on(selector + " > desc", {
      element: el => { el.setInnerContent(region.explanation) },
    })
  })
  return rewriter.transform(readFileSync(original, "utf8"))
}
