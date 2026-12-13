import { expect, test } from "bun:test"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { chromium, devices, webkit } from "playwright"
import { checkContent } from "../scripts/check"
import { modelExecution, defaultExecutionModel, executionTitle } from "../src/content/model-execution"
import { executionLayers } from "../src/content/execution-layers"
import { lessons } from "../src/curriculum"

const entry = pathToFileURL(resolve(import.meta.dir, "../dist/index.html")).href
const references = checkContent()
const models = lessons.filter(item => item.chapter === "modeles")
const runtime = "#/notion/runtime?section=execution"
const webKit = process.env.ACADEMIE_TEST_WEBKIT === "1"

test("chaque architecture a sa propre explication et une source de la fiche", () => {
  expect(Object.keys(modelExecution).sort()).toEqual(models.map(item => item.id).sort())
  for (const field of ["question", "prefill", "decode", "check"] as const) {
    expect(new Set(models.map(item => modelExecution[item.id][field])).size).toBe(models.length)
  }
  for (const item of models) {
    const { source, related } = modelExecution[item.id]
    const { marks, groups } = executionLayers(item)
    expect(marks.length).toBe(item.layers!.length)
    for (const [index, group] of groups.entries()) {
      expect(group.count).toBe(marks.filter(mark => mark === index).length)
    }
    expect(item.sources.some(c => c.id === source.id)).toBe(true)
    expect(lessons.some(l => l.id === related && l.chapter !== "modeles")).toBe(true)
  }
})

test("la carte sépare les groupes et compte une seule fois les couches réutilisées", () => {
  function mapFor(id: string) {
    return executionLayers(models.find(item => item.id === "modele-" + id)!)
  }
  expect(mapFor("gpt-oss-120b").marks).toEqual(Array.from({ length: 36 }, (_, i) => i % 2))
  expect(mapFor("glm-5-3").groups.map(g => g.count)).toEqual([21, 57])
  expect(mapFor("deepseek-v4-flash-0731").groups.map(g => g.count)).toEqual([2, 21, 20])
  expect(mapFor("deepseek-v4-1-flash-1017").groups.map(g => g.count)).toEqual([2, 18, 20])
  expect(mapFor("inkling-2-mini").marks).toHaveLength(24)
  expect(mapFor("nemotron-3-ultra-550b-a55b").groups.map(g => g.count)).toEqual([48, 48, 12])
})

test("changer de modèle hors ligne actualise les étapes, les liens et la référence sur petit écran", async () => {
  const browser = await (webKit ? webkit : chromium).launch()
  try {
    const page = await browser.newPage({
      ...devices[webKit ? "iPhone 13" : "Pixel 7"],
      viewport: { width: 320, height: 640 }, reducedMotion: "reduce",
    })
    page.setDefaultTimeout(4000)
    const errors: string[] = []
    page.on("pageerror", e => errors.push(e.message))
    await page.context().route(/^https?:/, route => route.abort("internetdisconnected"))
    await page.goto(entry + runtime)
    await page.context().setOffline(true)
    const section = page.locator("#execution")
    const picker = section.getByRole("combobox", { name: "Modèle à examiner" })
    const architecture = section.getByRole("link", { name: "Voir l’architecture" })
    await page.locator("#utilite + #execution:focus").waitFor()
    expect(await page.locator("#utilite .purpose-links a").first().getAttribute("href")).toBe(runtime)
    expect((await picker.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    expect(await picker.inputValue()).toBe(defaultExecutionModel)
    expect(await picker.locator("option").count()).toBe(models.length)
    for (const item of models) {
      const current = modelExecution[item.id]
      await picker.selectOption(item.id)
      await section.getByText(current.question, { exact: true }).waitFor()
      expect(await section.getByRole("heading", { name: item.title, exact: true }).count()).toBe(1)
      expect(await section.locator(".model-execution-stage p").allTextContents())
        .toEqual([current.prefill, current.decode, current.check])
      expect(await section.locator(".study-passage").getAttribute("href")).toBe(references[current.source.id].url!)
      expect(await section.locator('a[href="#/notion/' + current.related + '"]').count()).toBe(1)
      expect(await section.locator(".model-execution-layer-strip .model-execution-layer-mark").count()).toBe(item.layers!.length)
      expect(await section.locator('a[href="#/notion/' + item.id + '?section=carte"]').count()).toBe(1)
      expect(await architecture.getAttribute("href")).toBe("#/notion/" + item.id + "?section=architecture")
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
    const model = "modele-glm-5-3"
    await picker.selectOption(model)
    await architecture.tap()
    await page.locator("#architecture:focus").waitFor()
    const menu = page.locator(".mobile-reader-contents")
    await menu.locator("summary").tap()
    await menu.getByRole("link", { name: executionTitle }).tap()
    await page.locator("#exemple + #execution:focus").waitFor()
    expect(await picker.inputValue()).toBe(model)
    await picker.selectOption("modele-kimi-k3")
    await page.evaluate(() => { location.hash = "/notion/modele-mistral-large-4?section=execution" })
    await section.getByText(modelExecution["modele-mistral-large-4"].question, { exact: true }).waitFor()
    expect(await picker.inputValue()).toBe("modele-mistral-large-4")
    await section.locator('a[href$="section=trace"]').tap()
    await page.locator("#trace:focus").waitFor()
    await page.locator('#trace a[href="' + runtime + '"]').tap()
    await page.locator("#execution:focus").waitFor()
    expect(await picker.inputValue()).toBe(defaultExecutionModel)
    expect(errors).toEqual([])
  } finally { await browser.close() }
}, 25_000)

test("la recherche ouvre la comparaison générale et la question du modèle au bon endroit", async () => {
  const browser = await (webKit ? webkit : chromium).launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 900 }, reducedMotion: "reduce" })
    page.setDefaultTimeout(4000)
    await page.goto(entry)
    const model = "modele-mistral-large-4"
    for (const [query, href] of [[executionTitle, runtime], [modelExecution[model].question, "#/notion/" + model + "?section=execution"]]) {
      await page.getByRole("button", { name: "Rechercher dans l’académie" }).click()
      await page.getByRole("combobox", { name: /Rechercher une notion/ }).fill(query)
      await page.getByRole("listbox").getByRole("option").first().click()
      await page.locator("#execution:focus").waitFor()
      expect(new URL(page.url()).hash).toBe(href)
    }
  } finally { await browser.close() }
}, 15_000)
