import { cp, mkdir, writeFile } from "node:fs/promises"
import { resolve } from "node:path"
import tailwind from "bun-plugin-tailwind"
import { checkContent } from "./check"
import { frenchFigure, modelFigures } from "./model-figures"
import { modelReadings } from "../src/model-readings"

const root = resolve(import.meta.dir, "..")
const outdir = resolve(root, "dist")
const references = checkContent()
await mkdir(outdir, { recursive: true })
const result = await Bun.build({
  entrypoints: [resolve(root, "src/main.tsx")],
  outdir,
  naming: "app.[ext]",
  target: "browser",
  format: "iife",
  minify: true,
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  plugins: [
    tailwind,
    {
      name: "academy-source-registry",
      setup(builder) {
        builder.onResolve({ filter: /^academie:references$/ }, () => ({
          path: "references",
          namespace: "academy",
        }))
        builder.onLoad({ filter: /.*/, namespace: "academy" }, () => ({
          contents: "export const references = " + JSON.stringify(references),
          loader: "js",
        }))
      },
    },
  ],
})
if (!result.success) throw new AggregateError(result.logs, "La construction de l’application a échoué.")
await cp(resolve(root, "public/figures"), resolve(outdir, "figures"), { recursive: true })
await mkdir(resolve(outdir, "figures/modeles"), { recursive: true })
await Promise.all(modelFigures.map(({ key, original, file }) =>
  writeFile(resolve(outdir, file), frenchFigure(original, modelReadings[key]))))
await cp(resolve(root, "src/index.html"), resolve(outdir, "index.html"))
console.log("Application disponible dans dist/index.html")
