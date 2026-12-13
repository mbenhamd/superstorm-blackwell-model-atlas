import { expect, test } from "bun:test"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { chromium, devices, webkit } from "playwright"
import { simulateRequest } from "../src/request-trace"

test("les KV copiés comprennent le préfixe et le dernier identifiant fournit les logits", () => {
  expect(simulateRequest(13, 2, "split", 1000)).toEqual({
    reused: 8, computed: 5, transferred: 851968, copyMs: 0.8125, decodeWorker: "B", nextPosition: 14,
    bytesPerPosition: 65536, promptBytes: 851968, nextBytes: 917504,
    blockSlots: 16, unusedSlots: 3, pageBytes: 1048576,
  })
  expect(simulateRequest(13, 0, "split", 1000)).toMatchObject({ computed: 13, transferred: 851968 })
  expect(simulateRequest(13, 2, "local", 1000)).toMatchObject({
    reused: 8, computed: 5, transferred: 0, copyMs: 0, decodeWorker: "A", nextPosition: 14,
  })
  expect(simulateRequest(13, 2, "split", 1000, 2)).toMatchObject({
    reused: 8, computed: 5, transferred: 212992, copyMs: 0.203125,
    bytesPerPosition: 16384, promptBytes: 212992, nextBytes: 229376,
    blockSlots: 16, unusedSlots: 3, pageBytes: 262144,
  })
  for (let tokens = 1; tokens <= 32; tokens++) {
    for (let blocks = 0; blocks <= 8; blocks++) {
      const state = simulateRequest(tokens, blocks, "split", 500)
      expect(state.reused % 4).toBe(0)
      expect(state.reused).toBeLessThan(tokens)
      expect(state.reused + state.computed).toBe(tokens)
      expect(state.copyMs).toBe(tokens / 8)
      expect(state.nextPosition).toBe(tokens + 1)
      const gqa = simulateRequest(tokens, blocks, "local", 500, 2)
      expect(gqa.promptBytes * 4).toBe(state.promptBytes)
      expect(gqa.nextBytes).toBe((tokens + 1) * 16384)
      expect(gqa.transferred).toBe(0)
      expect(gqa.pageBytes).toBe(gqa.promptBytes + gqa.unusedSlots * gqa.bytesPerPosition)
      expect(gqa.unusedSlots).toBe((4 - tokens % 4) % 4)
    }
  }
})

test("le simulateur précède l’atelier et reste manipulable hors ligne, au toucher et au clavier", async () => {
  const useWebKit = process.env.ACADEMIE_TEST_WEBKIT === "1"
  const browser = await (useWebKit ? webkit : chromium).launch()
  try {
    const page = await browser.newPage({
      ...devices[useWebKit ? "iPhone 13" : "Pixel 7"],
      viewport: { width: 320, height: 640 }, reducedMotion: "reduce",
    })
    // WebKit's offline emulation also rejects the initial file:// navigation.
    // Deny HTTP(S) during startup; then take the context fully offline.
    await page.context().route(/^https?:/, route => route.abort("internetdisconnected"))
    const entry = pathToFileURL(resolve(import.meta.dir, "../dist/index.html")).href
    const route = "#/notion/requete-jusqu-au-gpu"
    await page.goto(entry + route + "?section=trace")
    await page.context().setOffline(true)
    const trace = page.locator("#trace")
    await page.locator("#trace:focus").waitFor()
    expect(await page.locator("#utilite + #trace").count()).toBe(1)
    expect(await trace.getByRole("heading", { level: 2 }).textContent()).toBe("Simuler une requête")
    const length = trace.getByRole("combobox", { name: "Longueur de l’entrée tokenisée" })
    const prefix = trace.getByRole("combobox", { name: "Préfixe disponible sur A" })
    const status = trace.getByRole("status")
    const strips = trace.locator(".trace-strip")
    expect(await length.inputValue()).toBe("13")
    expect(await prefix.inputValue()).toBe("2")
    expect(await strips.first().locator("i.trace-work").count()).toBe(13)
    expect(await strips.last().locator("i.trace-hit").count()).toBe(8)
    expect(await status.innerText()).toContain("832 Kio en 0,8125 ms")
    await trace.getByRole("button", { name: "2 · GQA" }).tap()
    expect(await status.innerText()).toContain("208 Kio en 0,203125 ms")
    const totals = trace.locator(".trace-accounting-grid strong")
    expect((await totals.allTextContents()).slice(0, 3)).toEqual(["16 Kio", "208 Kio", "224 Kio"])
    await prefix.selectOption("0")
    expect(await status.innerText()).toContain("0 position en cache, 13 positions à calculer")
    expect(await status.innerText()).toContain("208 Kio en 0,203125 ms")
    await prefix.selectOption("2")
    await trace.getByRole("button", { name: "8 · MHA" }).tap()
    await trace.locator(".trace-assumptions summary").press("Enter")
    await trace.getByRole("button", { name: "500 Mio/s", exact: true }).press("Space")
    expect(await status.innerText()).toContain("832 Kio en 1,625 ms")
    const local = trace.getByRole("button", { name: "Sur A", exact: true })
    await local.tap()
    expect(await local.getAttribute("aria-pressed")).toBe("true")
    expect(await status.innerText()).toContain("0 Kio en 0 ms. Décodage sur A à la position 14")

    await length.selectOption("32")
    await prefix.selectOption("7")
    expect(await strips.last().locator(".trace-hit").count()).toBe(28)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await length.selectOption("4")
    expect(await prefix.inputValue()).toBe("0")
    expect(await prefix.locator("option").count()).toBe(1)
    await length.selectOption("5")
    await prefix.selectOption("1")
    expect(await strips.last().innerText()).toContain("1 position à calculer")
    await length.selectOption("1")
    expect(await status.innerText()).toContain("0 position en cache, 1 position à calculer")

    const menu = page.locator(".mobile-reader-contents")
    await menu.locator("summary").tap()
    await menu.getByRole("link", { name: "Simuler une requête" }).tap()
    await page.locator("#trace:focus").waitFor()
    await page.evaluate(() => { location.hash = "/notion/prefill" })
    await trace.waitFor({ state: "detached" })
    expect(await page.locator("#trace").count()).toBe(0)
    await page.getByRole("button", { name: "Rechercher dans l’académie" }).tap()
    await page.getByRole("combobox").fill("Simuler une requête")
    const firstResult = page.getByRole("option").first()
    expect(await firstResult.innerText()).toContain("Suivre une requête jusqu’au GPU")
    await firstResult.tap()
    await page.locator("#trace:focus").waitFor()
  } finally { await browser.close() }
}, 20_000)
