import { afterAll, beforeAll, expect, test } from "bun:test"
import { chromium, type Browser, type Page } from "playwright"
import { pathToFileURL } from "node:url"
import { resolve } from "node:path"
import { journeys, lessons, papers } from "../src/curriculum"
import { readingForLesson } from "../src/model-readings"
import { purposes } from "../src/purposes"
import { checkContent } from "../scripts/check"

const entry = pathToFileURL(resolve(import.meta.dir, "../dist/index.html")).href
let browser: Browser
beforeAll(async () => {
  browser = await chromium.launch({ headless: true })
})
afterAll(async () => {
  await browser?.close()
})

async function visit(page: Page, route: string) {
  await page.goto(entry + "#" + route)
  await page.locator("main h1").waitFor()
}

test("les parcours relient leurs notions et chaque source est attribuée", () => {
  const sources = checkContent()
  const byId = new Map(lessons.map((l) => [l.id, l]))
  for (const j of journeys) for (const id of j.lessons) expect(byId.get(id)).toBeDefined()
  for (const p of papers) expect(sources[p.source.id]?.url).toMatch(/^https?:\/\//)
  expect(new Set(lessons.filter((l) => l.demo).map((l) => l.demo)).size).toBe(17)
})

test("le site hors ligne ouvre les parcours, toutes les cartes et les articles", async () => {
  const page = await browser.newPage()
  const failures: string[] = []
  page.on("pageerror", (e) => failures.push(e.message))
  try {
    await page.context().setOffline(true)
    for (const j of journeys) {
      await visit(page, "/parcours/" + j.id)
      await page.getByRole("heading", { level: 1, name: j.title, exact: true }).waitFor()
      for (const id of j.lessons)
        expect(await page.locator('main a[href="#/notion/' + id + '"]').count()).toBeGreaterThan(0)
    }
    for (const lesson of lessons.filter((l) => l.layers?.length)) {
      await visit(page, "/notion/" + lesson.id)
      await page.getByRole("heading", { level: 1, name: lesson.title, exact: true }).waitFor()
      const { diagram, worked, check, sources } = readingForLesson(lesson.id)!
      const architecture = page.locator("#utilite + #architecture")
      const figure = architecture.locator(".guided-figure")
      const image = figure.getByRole("img", { name: diagram.alt, exact: true })
      expect(await image.getAttribute("src")).toBe(diagram.file)
      expect(await image.evaluate(async (el: HTMLImageElement) => { await el.decode(); return el.naturalWidth > 0 })).toBe(true)
      expect(await architecture.locator(".study-passage").getAttribute("href")).toMatch(/^https?:\/\//)
      expect(await figure.getByRole("radio").count()).toBe(diagram.regions.length + 1)
      await figure.getByRole("radio", { name: "Vue entière" }).focus()
      for (const region of diagram.regions) {
        await page.keyboard.press("ArrowRight")
        expect(await figure.locator("figcaption").textContent()).toContain(region.explanation.replace(/\*\*|`/g, ""))
      }
      const glossary = architecture.locator("figure + details")
      expect(await glossary.getAttribute("open")).toBeNull()
      await glossary.locator("summary").press("Enter")
      const termLinks = glossary.locator("dt a")
      const count = await termLinks.count()
      expect(count).toBeGreaterThanOrEqual(2)
      expect(count).toBeLessThanOrEqual(4)
      for (let i = 0; i < count; i++) {
        const href = await termLinks.nth(i).getAttribute("href")
        const matches = href?.match(/^#\/notion\/([\w-]+)\?section=definition$/)
        expect(lessons.some(item => item.id === matches?.[1] && item.chapter !== "modeles")).toBe(true)
        expect(await glossary.locator("dd").nth(i).isVisible()).toBe(true)
      }
      expect(await page.locator("#exemple .worked-steps li").count()).toBe(worked.steps.length)
      expect(await page.locator("#question details").getAttribute("open")).toBeNull()
      await page.locator("#question summary").press("Enter")
      expect(await page.locator("#question details p").textContent()).toBe(check.answer.replace(/\*\*|`/g, ""))
      const ids = await page.locator("#sources .source-id").allTextContents()
      for (const citation of [diagram.source, ...sources]) expect(ids).toContain(citation.id)
      const cells = page.locator(".map-grid").locator(":scope > *")
      expect(await cells.count()).toBe(lesson.layers!.length)
      await cells.first().focus()
      await page.keyboard.press("End")
      expect(await cells.last().evaluate((el) => el === document.activeElement)).toBe(true)
    }
    for (const paper of papers) {
      await visit(page, "/article/" + paper.id)
      await page.getByRole("heading", { name: paper.title, exact: true, level: 1 }).waitFor()
      expect(await page.locator("main .source-title").first().getAttribute("href")).toMatch(/^https?:\/\//)
    }
    expect(failures).toEqual([])
  } finally {
    await page.close()
  }
}, 30_000)

test("la recherche tolère un alias, le clavier ouvre la fiche et les états de cache changent", async () => {
  const page = await browser.newPage()
  try {
    await visit(page, "/")
    await page.keyboard.press("Control+k")
    const field = page.getByRole("combobox")
    await field.fill("sgland")
    await field.press("Enter")
    await page.getByRole("heading", { level: 1, name: "SGLang", exact: true }).waitFor()
    await page.getByRole("button", { name: "Changer le début", exact: true }).click()
    expect(await page.locator(".lab-note").innerText()).toContain("0 tokens")
    await visit(page, "/notion/decodage-speculatif")
    await page.getByRole("button", { name: "Vérifier avec la cible" }).click()
    expect(await page.locator(".lab-note").innerText()).toContain("3 token")
    await page.getByRole("button", { name: "Accord complet" }).click()
    await page.getByRole("button", { name: "Vérifier avec la cible" }).click()
    expect(await page.locator(".lab-note").innerText()).toContain("cinq tokens")
  } finally {
    await page.close()
  }
}, 15_000)

test("la vérification probabiliste redistribue le résidu et les deux conventions de bloc donnent les bonnes largeurs", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  try {
    await visit(page, "/notion/verification-speculative")
    const report = page.locator(".lab-note")
    expect(await report.innerText()).toContain("30 unités sont rejetées")
    await page.getByRole("button", { name: "50 / 50", exact: true }).click()
    expect(await report.innerText()).toContain("résidu est nul")
    await visit(page, "/notion/dflash")
    expect(await report.innerText()).toContain("quinze positions")
    await page.getByRole("button", { name: "DSpark · carte Kimi K3", exact: true }).click()
    expect(await report.innerText()).toContain("huit positions")
    await visit(page, "/notion/eagle")
    await page.getByRole("button", { name: "B → D", exact: true }).click()
    expect(await report.innerText()).toContain("B et D")
  } finally {
    await page.close()
  }
}, 15_000)

test("les figures sont lisibles sur mobile et la navigation rend le focus", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" })
  try {
    await visit(page, "/notion/token-visuel")
    const expand = page.getByRole("button", { name: /^Agrandir la figure/ }).first()
    await expand.click()
    const dialog = page.getByRole("dialog")
    expect(
      await dialog
        .locator("img")
        .evaluate(async (img: HTMLImageElement) => {
          await img.decode()
          return img.naturalWidth > 0
        }),
    ).toBe(true)
    await dialog.getByRole("button", { name: "Taille originale" }).click()
    await page.keyboard.press("Escape")
    expect(await expand.evaluate((el) => el === document.activeElement)).toBe(true)
    await page.getByRole("button", { name: "Ouvrir le menu de navigation" }).click()
    await page.getByRole("dialog").getByRole("button", { name: "Activer le thème sombre" }).click()
    expect(await page.locator("html").getAttribute("data-theme")).toBe("dark")
    await page.keyboard.press("Escape")
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  } finally {
    await page.close()
  }
}, 15_000)

test("chaque fiche du corpus s’ouvre sur mobile avec ses sources et ses figures embarquées", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" })
  const issues: string[] = []
  page.on("pageerror", (e) => issues.push(e.message))
  try {
    await visit(page, "/")
    for (const lesson of lessons) {
      await page.evaluate((id) => {
        location.hash = "/notion/" + id
      }, lesson.id)
      await page.getByRole("heading", { level: 1, name: lesson.title, exact: true }).waitFor()
      const intro = page.locator(".reader-section").first()
      expect(await intro.getAttribute("id")).toBe("utilite")
      const plain = (value: string) => value.replace(/\*\*|`/g, "")
      expect(await intro.locator(".purpose-why").textContent()).toBe(plain(purposes[lesson.id].why))
      expect(await intro.locator(".purpose-use p").textContent()).toBe(plain(purposes[lesson.id].use))
      const widthOK = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
      if (!widthOK) issues.push("Débordement sur " + lesson.id)
      const citations = await page.locator("main .source-title").count()
      if (citations < lesson.sources.length) issues.push("Citation non rendue sur " + lesson.id)
      if (lesson.demo && !(await page.locator("main .lab-demo").count()))
        issues.push("Démonstration absente sur " + lesson.id)
      for (const figure of lesson.figures ?? []) {
        const image = page.getByRole("img", { name: figure.alt, exact: true }).first()
        await image.scrollIntoViewIfNeeded()
        if (
          !(await image.evaluate(async (el) => {
            if (!(el instanceof HTMLImageElement)) return false
            try {
              await el.decode()
              return el.naturalWidth > 0
            } catch {
              return false
            }
          }))
        )
          issues.push("Figure illisible sur " + lesson.id)
      }
    }
    expect(issues).toEqual([])
  } finally {
    await page.close()
  }
}, 90_000)
