import { createHash } from "node:crypto"
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { relative, resolve } from "node:path"
import tailwind from "bun-plugin-tailwind"
import { checkContent } from "./check"
import { frenchFigure, modelFigures } from "./model-figures"
import { modelReadings } from "../src/model-readings"

async function listFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  const out: string[] = []
  for (const entry of entries) {
    const full = resolve(dir, entry.name)
    if (entry.isDirectory()) out.push(...(await listFiles(full)))
    else if (entry.isFile()) out.push(full)
  }
  return out.sort()
}

function renderServiceWorker(version: string, coreAssets: string[], figureAssets: string[]): string {
  return `const CACHE_PREFIX = "superstorm-academie-"
const CACHE_NAME = CACHE_PREFIX + ${JSON.stringify(version)}
const CORE_ASSETS = ${JSON.stringify(coreAssets, null, 2)}
const FIGURE_ASSETS = ${JSON.stringify(figureAssets, null, 2)}

async function cacheFresh(cache, url) {
  const response = await fetch(new Request(url, { cache: "reload" }))
  if (!response.ok) throw new Error("HTTP " + response.status + " for " + url)
  await cache.put(url, response)
}

async function warmFigures(cache) {
  const batchSize = 10
  for (let i = 0; i < FIGURE_ASSETS.length; i += batchSize) {
    const batch = FIGURE_ASSETS.slice(i, i + batchSize)
    await Promise.allSettled(
      batch.map(async (url) => {
        if (await cache.match(url)) return
        await cacheFresh(cache, url)
      }),
    )
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(async (cache) => {
        await Promise.all(CORE_ASSETS.map((url) => cacheFresh(cache, url)))
        await warmFigures(cache)
      })
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  )
})

self.addEventListener("fetch", (event) => {
  const { request } = event
  if (request.method !== "GET") return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.endsWith("/sw.js")) return

  if (request.mode === "navigate") {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = (await cache.match("./index.html")) || (await cache.match("./"))
        if (cached) return cached
        const response = await fetch(request)
        if (response.ok) cache.put("./index.html", response.clone())
        return response
      }),
    )
    return
  }

  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(request)
      if (cached) return cached
      const response = await fetch(request)
      if (response.ok && response.type === "basic") cache.put(request, response.clone())
      return response
    }),
  )
})
`
}

const root = resolve(import.meta.dir, "..")
const outdir = resolve(root, "dist")
const references = checkContent()
await rm(outdir, { recursive: true, force: true })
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
await cp(resolve(root, "public/icons"), resolve(outdir, "icons"), { recursive: true })
await cp(resolve(root, "public/manifest.webmanifest"), resolve(outdir, "manifest.webmanifest"))
await mkdir(resolve(outdir, "figures/modeles"), { recursive: true })
await Promise.all(modelFigures.map(({ key, original, file }) =>
  writeFile(resolve(outdir, file), frenchFigure(original, modelReadings[key]))))
await cp(resolve(root, "src/index.html"), resolve(outdir, "index.html"))

const builtFiles = (await listFiles(outdir))
  .map((full) => "./" + relative(outdir, full).replaceAll("\\", "/"))
  .filter((rel) => rel !== "./sw.js")
const hash = createHash("sha256")
for (const rel of builtFiles) {
  hash.update(rel + "\n")
  hash.update(await readFile(resolve(outdir, rel)))
}
const version = hash.digest("hex").slice(0, 12)
const figureAssets = builtFiles.filter((rel) => rel.startsWith("./figures/"))
const coreAssets = ["./", ...builtFiles.filter((rel) => !rel.startsWith("./figures/"))]
await writeFile(resolve(outdir, "sw.js"), renderServiceWorker(version, coreAssets, figureAssets))
console.log(`Application disponible dans dist/index.html (cache hors ligne ${version})`)
