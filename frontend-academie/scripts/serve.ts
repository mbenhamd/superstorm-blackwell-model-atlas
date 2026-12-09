import { resolve, sep, extname } from "node:path"
import { existsSync } from "node:fs"

const root = resolve(import.meta.dir, "../dist")
if (!existsSync(resolve(root, "index.html"))) throw new Error("Construisez l’application avec bun run build.")
const port = Number(process.env.PORT ?? 4174)
const server = Bun.serve({
  hostname: process.env.ACADEMIE_HOST ?? "127.0.0.1",
  port,
  async fetch(request) {
    if (!["GET", "HEAD"].includes(request.method))
      return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } })
    let path: string
    try {
      path = decodeURIComponent(new URL(request.url).pathname)
    } catch {
      return new Response(null, { status: 400 })
    }
    const filename = resolve(root, "." + (path === "/" ? "/index.html" : path))
    if (!filename.startsWith(root + sep) || !extname(filename)) return new Response(null, { status: 404 })
    const file = Bun.file(filename)
    if (!(await file.exists())) return new Response(null, { status: 404 })
    return new Response(request.method === "HEAD" ? null : file, {
      headers: {
        "Content-Type": file.type,
        "Content-Length": String(file.size),
        "Cache-Control": "no-cache",
      },
    })
  },
})
console.log("Superstorm Académie · " + server.url)
