import { afterAll, beforeAll, expect, test } from "bun:test"
import { resolve } from "node:path"
import { chromium, type Browser } from "playwright"

const distDir = resolve(import.meta.dir, "../dist")
let browser: Browser
let server: ReturnType<typeof Bun.serve>
let baseUrl: string

beforeAll(async () => {
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      const url = new URL(req.url)
      const rel = url.pathname === "/" ? "index.html" : url.pathname.replace(/^\/+/, "")
      const full = resolve(distDir, rel)
      if (!full.startsWith(distDir)) return new Response("Forbidden", { status: 403 })
      const file = Bun.file(full)
      return file.exists().then((ok) => (ok ? new Response(file) : new Response("Not found", { status: 404 })))
    },
  })
  baseUrl = `http://127.0.0.1:${server.port}/`
  browser = await chromium.launch()
})

afterAll(async () => {
  await browser?.close()
  server?.stop(true)
})

test("le manifeste PWA et le Service Worker mettent en cache l’application pour la lecture hors ligne", async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await context.newPage()
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  try {
    const manifestRes = await page.request.get(baseUrl + "manifest.webmanifest")
    expect(manifestRes.ok()).toBe(true)
    const manifest = await manifestRes.json()
    expect(manifest.display).toBe("standalone")
    expect(manifest.icons.length).toBeGreaterThanOrEqual(3)
    for (const icon of manifest.icons) {
      const iconRes = await page.request.get(new URL(icon.src, baseUrl).href)
      expect(iconRes.ok()).toBe(true)
    }

    await page.goto(baseUrl)
    await page.getByRole("heading", { level: 1 }).waitFor()

    // Wait for SW registration, activation, and full precache
    const cacheStats = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready
      // Ensure controlling worker is active
      const deadline = Date.now() + 10_000
      while (!navigator.serviceWorker.controller && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 50))
      }
      const names = await caches.keys()
      const cacheName = names.find((n) => n.startsWith("superstorm-academie-"))
      const count = cacheName ? (await (await caches.open(cacheName)).keys()).length : 0
      return { active: Boolean(reg.active), controlled: Boolean(navigator.serviceWorker.controller), cacheName, count }
    })
    expect(cacheStats.active).toBe(true)
    expect(cacheStats.controlled).toBe(true)
    expect(cacheStats.cacheName).toMatch(/^superstorm-academie-[a-f0-9]{12}$/)
    expect(cacheStats.count).toBeGreaterThan(150)

    // Cut network completely and reload directly onto a lesson with an embedded SVG & visual lab
    await context.setOffline(true)
    await page.goto(baseUrl + "#/notion/flashinfer")
    await page.getByRole("heading", { name: /FlashInfer/, level: 1 }).waitFor()
    const img = page.locator("img[src*='flashinfer-architecture.svg']")
    await img.scrollIntoViewIfNeeded()
    const width = await img.evaluate(async (el: HTMLImageElement) => {
      await el.decode()
      return el.naturalWidth
    })
    expect(width).toBeGreaterThan(0)
    expect(errors).toEqual([])
  } finally {
    await context.close()
  }
}, 25_000)
