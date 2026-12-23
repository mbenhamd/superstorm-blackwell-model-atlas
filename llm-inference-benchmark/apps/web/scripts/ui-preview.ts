/**
 * Serves the built client as a static UI preview for visual review.
 *
 *   bun scripts/ui-preview.ts [--port 4173]
 *
 * Unlike `dev.ts`, this does not proxy mutations or read PostgreSQL: it serves
 * only public/index.html and public/assets/*, so every view renders from the
 * bundled snapshot. A missing build is reported instead of being generated
 * implicitly, keeping the preview reproducible and offline.
 */
import { join } from "node:path";

const root = join(import.meta.dir, "../public");
const portArg = process.argv.indexOf("--port");
const port = Number(portArg >= 0 ? process.argv[portArg + 1] : process.env.PORT ?? 4173);
if (!Number.isInteger(port) || port <= 0 || port > 65535) throw new Error("ui-preview: invalid port");

const files: Record<string, string> = {
  "/": "index.html",
  "/index.html": "index.html",
  "/assets/app.js": "assets/app.js",
  "/assets/styles.css": "assets/styles.css",
};

const server = Bun.serve({
  hostname: "127.0.0.1",
  port,
  async fetch(request) {
    if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405 });
    const path = new URL(request.url).pathname;
    const name = files[path];
    if (!name) return new Response("Not found", { status: 404 });
    const asset = Bun.file(join(root, name));
    if (!await asset.exists()) return new Response("Build assets missing. Run bun run build.", { status: 404 });
    return new Response(request.method === "HEAD" ? null : asset, {
      headers: { "X-Content-Type-Options": "nosniff", "Cache-Control": "no-cache" },
    });
  },
});
console.log(`UI preview: http://127.0.0.1:${server.port}`);
