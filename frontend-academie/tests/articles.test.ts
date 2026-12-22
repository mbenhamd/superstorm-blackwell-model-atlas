import { afterAll, beforeAll, expect, test } from "bun:test"
import { chromium, type Browser } from "playwright"
import { pathToFileURL } from "node:url"
import { resolve } from "node:path"
import { paperStudies } from "../src/readings"
import { papers } from "../src/curriculum"
import { paperTopics } from "../src/navigation-taxonomy"
import { purposes } from "../src/purposes"

let browser: Browser
const entry = pathToFileURL(resolve(import.meta.dir, "../dist/index.html")).href
beforeAll(async () => { browser = await chromium.launch() })
afterAll(async () => { await browser?.close() })

test("les publications relient leurs figures, calculs et résultats aux pages du PDF en lecture hors ligne", async () => {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 }, reducedMotion: "reduce" })
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  try {
    await page.context().setOffline(true)
    for (const paper of papers) {
      const study = paperStudies[paper.id]
      await page.goto(entry + "#/article/" + paper.id)
      await page.getByRole("heading", { name: paper.title, exact: true, level: 1 }).waitFor()
      const intro = page.locator(".reader-section").first()
      expect(await intro.getAttribute("id")).toBe("utilite")
      expect(await intro.locator(".purpose-use p").textContent()).toBe(purposes[paper.id].use.replace(/\*\*|`/g, ""))
      expect(await intro.getByRole("link", { name: "Figure commentée" }).getAttribute("href")).toBe("#/article/" + paper.id + "?section=figure")
      const image = page.locator("main .guided-figure img").first()
      expect(await image.evaluate(async (el: HTMLImageElement) => { await el.decode(); return el.naturalWidth > 0 })).toBe(true)
      const regions = page.locator(".guided-figure .region-choices label")
      expect(await regions.count()).toBe(study.diagram.regions.length + 1)
      for (let i = 0; i < study.diagram.regions.length; i++) {
        await regions.nth(i + 1).click()
        expect(await page.locator("main .guided-figure figcaption").innerText()).toContain(study.diagram.regions[i].explanation)
      }
      expect(await page.locator("#methode h3").allTextContents()).toEqual(study.mechanism.map((part) => part.title))
      expect(await page.locator("#exemple ol li").count()).toBe(study.worked.steps.length)
      expect(await page.locator("#resultat tbody tr").count()).toBe(study.experiment.rows.length)
      for (const [selector, citation] of [["#figure", study.diagram.source], ["#resultat", study.experiment.source]] as const) {
        expect(await page.locator(selector + " a.study-passage").getAttribute("href")).toMatch(new RegExp("/pdf/[^#]+v[0-9]+#page=" + citation.page + "$"))
      }
      await page.locator("#question summary").click()
      expect(await page.locator("#question details p").isVisible()).toBe(true)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
    expect(errors).toEqual([])
  } finally { await page.close() }
}, 60_000)

test("les résultats sélectionnés disposent d’un graphique avec conditions visibles", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" })
  const selected = [
    ["article-mae", "Ajustement complet (%)"],
    ["article-dinov2", "ADE20K mIoU"],
    ["article-dinov3", "ADE20K mIoU"],
    ["papier-edgecrafter", "2 couches cibles · AP"],
    ["papier-detr", "AP"],
    ["papier-gqa", "s/exemple/puce"],
    ["papier-kimi-linear", "PPL validation"],
    ["article-engram", "MoE-27B"],
    ["article-freehand", "Score Freehand (%)"],
    ["article-flashinfer", "ITL Triton (ms) / ITL FlashInfer (ms)"],
    ["article-flashattention-3", "Débit (TFLOPs/s)"],
    ["article-deepseek-v2-mla", "MMLU (5-shot)"],
    ["article-mamba-2-ssd", "Pile ppl ↓"],
    ["article-mooncake", "LRUCache"],
    ["article-nsa", "Gain attendu (×)"],
    ["article-vattention", "Page 64 Kio (tok)"],
  ] as const
  try {
    for (const [id, metric] of selected) {
      await page.goto(entry + "#/article/" + id + "?section=resultat")
      const graphic = page.locator("#resultat .result-graphic")
      await graphic.waitFor()
      const metricTab = graphic.getByRole("tab", { name: metric, exact: true })
      if (await metricTab.count()) await metricTab.click()
      expect(await graphic.locator("h3").innerText()).toContain(metric)
      expect(await graphic.locator(".result-graphic-row").count()).toBeGreaterThanOrEqual(2)
      expect(await graphic.locator("figcaption").innerText()).toContain("conditions")
      if (id === "article-engram") {
        const values = await graphic.locator(".result-graphic-paired-values").first().innerText()
        expect(values).toContain("57,4")
        expect(values).toContain("60,4")
        expect(values).toContain("+3")
      }
      if (id === "article-freehand") {
        const values = await graphic.locator(".result-graphic-paired-values").last().innerText()
        expect(values).toContain("54,9")
        expect(values).toContain("61,9")
        expect(values).toContain("+7")
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
  } finally { await page.close() }
}, 30_000)

test("passer d’une notion au schéma et inspecter un détail au clavier", async () => {
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 }, reducedMotion: "reduce" })
  try {
    await page.goto(entry + "#/notion/flashattention")
    await page.locator('main a[href="#/article/papier-flashattention?section=figure"]').first().click()
    await page.locator("#figure:focus").waitFor()
    const first = page.getByRole("radio", { name: "Vue entière" })
    await first.focus()
    await page.keyboard.press("ArrowRight")
    expect(await page.locator(".guided-figure figcaption strong").innerText()).toContain("Les positions visibles")
    const inspect = page.getByRole("button", { name: "Agrandir le détail" })
    await inspect.click()
    const dialog = page.getByRole("dialog")
    await dialog.getByRole("button", { name: "Augmenter le grossissement" }).click()
    expect(await dialog.locator("output").innerText()).toContain("150")
    await dialog.getByRole("radio", { name: "Les positions visibles" }).focus()
    await page.keyboard.press("ArrowRight")
    expect(await dialog.locator("output").innerText()).toContain("100")
    await page.keyboard.press("Escape")
    expect(await inspect.evaluate((el) => el === document.activeElement)).toBe(true)
    expect(await page.locator(".guided-figure .region-pin").innerText()).toBe("2")
    expect(await page.locator(".guided-figure figcaption strong").innerText()).toContain("Le premier état")
    await page.keyboard.press("Control+k")
    await page.getByRole("combobox").fill("exposant biaisé")
    await page.getByRole("option", {name: /FP8 Formats for Deep Learning/}).click()
    await page.getByRole("heading", { name: "FP8 Formats for Deep Learning", exact: true, level: 1 }).waitFor()
    await page.locator("#vocabulaire:focus").waitFor()
    await page.keyboard.press("Control+k")
    await page.getByRole("combobox").fill("APPS/Intro")
    await page.getByRole("option", {name: /Better & Faster|Multi-token Prediction/i}).first().click()
    await page.locator("#resultat:focus").waitFor()
  } finally { await page.close() }
}, 15_000)

test("le catalogue retrouve les thèmes du rail et garde la lecture chronologique", async () => {
  const page = await browser.newPage()
  try {
    await page.goto(entry + "#/articles")
    const groups = page.locator("main section.catalog-topic")
    await groups.first().waitFor()
    expect(await groups.count()).toBe(paperTopics.length)
    expect(await groups.locator("a.article-row").count()).toBe(papers.length)
    await page.getByLabel("Classement des articles").selectOption("annee")
    const years = await page.locator("main .article-row .paper-year").allTextContents()
    expect(years).toEqual(papers.map((paper) => paper.year).sort())
    await page.goto(entry + "#/chapitre/vision")
    await page.getByRole("heading", { name: "Récurrence spatiale de GTR", exact: true }).waitFor()
    expect(await page.locator('section.catalog-topic a[href="#/notion/parcours-gtr"]').count()).toBe(1)
  } finally { await page.close() }
})

test("sur téléphone, le sommaire rejoint un résultat publié depuis la figure et la recherche distingue article et notion", async () => {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 }, reducedMotion: "reduce" })
  try {
    await page.goto(entry + "#/article/papier-flashattention?section=figure")
    await page.locator("#figure:focus").waitFor()
    await page.locator(".guided-figure figcaption").evaluate(el => el.scrollIntoView({ block: "start" }))
    const menu = page.locator(".mobile-reader-contents")
    const topbar = (await page.locator(".topbar").boundingBox())!
    const position = (await menu.boundingBox())!
    expect(position.y).toBeCloseTo(topbar.y + topbar.height, 0)
    const trigger = menu.locator("summary")
    await trigger.press("Enter")
    const result = menu.getByRole("link", { name: "Résultat publié" })
    await result.focus()
    await page.keyboard.press("Escape")
    expect(await trigger.evaluate(el => el === document.activeElement)).toBe(true)
    await trigger.press("Enter")
    await result.press("Enter")
    const target = page.locator("#resultat:focus")
    await target.waitFor()
    expect(await menu.getAttribute("open")).toBeNull()
    expect((await target.boundingBox())!.y).toBeGreaterThan(position.y + position.height)
    await page.keyboard.press("/")
    await page.getByRole("combobox").fill("flashattention")
    for (const category of ["Article", "Notion"]) {
      const option = page.getByRole("option", { name: new RegExp("^FlashAttention .*" + category + "$") })
      expect(await option.getByText(category, { exact: true }).isVisible()).toBe(true)
      expect(await option.locator("small").evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    }
  } finally { await page.close() }
})
