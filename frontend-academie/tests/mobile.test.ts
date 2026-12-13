import { afterAll, beforeAll, expect, test } from "bun:test"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { chromium, devices, webkit, type Browser, type Page } from "playwright"
import { modelReadings, readingForLesson } from "../src/model-readings"
import { lookupBigram } from "../src/content/engram-example"

const useWebKit = process.env.ACADEMIE_TEST_WEBKIT === "1"
const device = devices[useWebKit ? "iPhone 13" : "Pixel 7"]
const entry = pathToFileURL(resolve(import.meta.dir, "../dist/index.html")).href
let browser: Browser

beforeAll(async () => { browser = await (useWebKit ? webkit : chromium).launch() })
afterAll(async () => { await browser?.close() })

async function openPhone(width: number, height: number, route: string) {
  const page = await browser.newPage({ ...device, viewport: { width, height }, reducedMotion: "reduce" })
  await page.goto(entry + "#" + route)
  await page.locator("main h1").waitFor()
  return page
}

async function pageFits(page: Page) {
  const width = page.viewportSize()!.width
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1)
}

test("deux motifs peuvent partager une ligne sans partager la seconde", () => {
  expect(lookupBigram(1, 2)).toEqual({ addresses: [0, 3], embedding: [2, -1, 0, 3], projected: [2, 2] })
  expect(lookupBigram(2, 4)).toEqual({ addresses: [0, 1], embedding: [2, -1, -2, 5], projected: [0, 4] })
})

test("la table Engram s’ouvre par recherche et la porte conserve les adresses", async () => {
  const page = await openPhone(320, 640, "/")
  try {
    // Keep local file reads available in WebKit while rejecting every network request.
    await page.route(/^https?:\/\//, route => route.abort("internetdisconnected"))
    await page.getByRole("button", { name: "Rechercher dans l’académie" }).tap()
    await page.getByRole("combobox").fill("Manipuler la table Engram")
    await page.getByRole("option").first().tap()
    await page.locator("#table:focus").waitFor()
    const lab = page.locator(".engram-lab")
    const selected = lab.locator('.engram-lookup td[data-read="true"] span')
    expect(await selected.allTextContents()).toEqual(["[2 ; -1]", "[0 ; 3]"])
    await lab.getByRole("button", { name: "(2, 4)", exact: true }).tap()
    expect(await selected.allTextContents()).toEqual(["[2 ; -1]", "[-2 ; 5]"])
    await lab.getByRole("button", { name: "0,75", exact: true }).press("Space")
    expect(await lab.getByRole("status").innerText()).toContain("[0 ; 3]")
    expect(await selected.count()).toBe(2)
    await pageFits(page)
    await lab.getByRole("link", { name: "Lire la méthode des auteurs" }).tap()
    await page.locator("#methode:focus").waitFor()
    expect(page.url()).toContain("/article/article-engram?section=methode")
    const image = page.locator("#figure .study-plate img")
    await image.evaluate((img: HTMLImageElement) => img.decode())
    const bounds = (await image.boundingBox())!
    // The bottom panel shows the context gate, below the two address tables.
    await image.tap({ position: { x: bounds.width / 2, y: bounds.height * 0.83 } })
    const figure = page.getByRole("dialog")
    expect(await figure.getByRole("combobox", { name: "Repère de lecture" }).inputValue()).toBe("3")
    await figure.getByRole("button", { name: "Fermer" }).tap()
    expect(await page.locator("#figure figcaption strong").innerText()).toContain("Contribution du contexte")
  } finally { await page.close() }
}, 15_000)

test("à 320 px une question d’usage ouvre la motivation, son passage et l’atelier", async () => {
  const page = await openPhone(320, 640, "/")
  try {
    await page.context().setOffline(true)
    await page.getByRole("button", { name: "Rechercher dans l’académie" }).tap()
    await page.getByRole("combobox").fill("À quoi sert le cache KV ?")
    await page.getByRole("option").first().tap()
    const intro = page.locator("#utilite:focus")
    await intro.waitFor()
    expect(page.url()).toContain("/notion/cache-kv?section=utilite")
    await intro.locator("summary").tap()
    expect(await page.locator("#utilite a.study-passage").getAttribute("href")).toMatch(/^https?:\/\//)
    await pageFits(page)
    await page.locator("#utilite").getByRole("link", { name: "Atelier illustré" }).tap()
    await page.locator("#atelier:focus").waitFor()
  } finally { await page.close() }
}, 15_000)

test("au toucher, la recherche rejoint une fiche et le sommaire reste utilisable après rotation", async () => {
  const page = await openPhone(390, 844, "/")
  try {
    const search = page.getByRole("button", { name: "Rechercher dans l’académie" })
    await search.tap()
    const input = page.getByRole("combobox")
    await input.fill("ICR")
    const result = page.getByRole("option", { name: /IBM Cloud Container Registry/ }).first()
    await result.tap()
    await page.getByRole("heading", { name: "IBM Cloud Container Registry (ICR)", level: 1 }).waitFor()

    await page.setViewportSize({ width: 667, height: 320 })
    const contents = page.locator(".mobile-reader-contents")
    await contents.locator("summary").tap()
    const menu = contents.getByRole("navigation")
    const first = menu.getByRole("link").first()
    await first.waitFor()
    await page.waitForFunction(() => {
      const link = document.querySelector(".mobile-reader-contents[open] nav a")
      const bounds = link?.getBoundingClientRect()
      return bounds && bounds.top >= 0 && bounds.bottom <= document.documentElement.clientHeight
    }, undefined, { timeout: 2500 })
    await menu.locator('a[href$="?section=code"]').tap()
    await page.locator("#code:focus").waitFor()
    await pageFits(page)

    await page.setViewportSize({ width: 932, height: 430 })
    await page.getByRole("button", { name: "Ouvrir le menu de navigation" }).tap()
    const drawer = page.getByRole("dialog", { name: "Navigation" })
    await drawer.locator('a[aria-current="page"]').waitFor()
    await page.setViewportSize({ width: 390, height: 844 })
    await drawer.getByRole("button", { name: "Fermer" }).tap()
    await drawer.waitFor({ state: "hidden" })
    const example = page.locator("#code .case-code").first()
    const command = example.locator("pre[tabindex]")
    const original = await command.textContent()
    const wrap = example.getByRole("button", { name: "Retour à la ligne" })
    await wrap.tap()
    expect(await wrap.getAttribute("aria-pressed")).toBe("true")
    expect(await command.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    expect(await command.textContent()).toBe(original)
    await wrap.tap()
    expect(await command.textContent()).toBe(original)
    await pageFits(page)

    await page.goto(entry + "#/notion/ibm-cloud-container-registry?section=pas-a-pas")
    await page.reload()
    await page.locator("#pas-a-pas:focus").waitFor()
    await page.waitForFunction(() =>
      document.querySelector(".mobile-contents-location")?.textContent === "Pas à pas",
      undefined, { timeout: 2500 },
    )
  } finally { await page.close() }
}, 25_000)

test("sur un écran de 320 px, comparer, changer d’étape et agrandir la figure au toucher", async () => {
  const page = await openPhone(320, 568, "/article/papier-edgecrafter?section=atelier")
  try {
    const workshop = page.locator("#atelier")
    const compare = workshop.getByRole("button", { name: "Comparer au départ" })
    expect(await compare.getAttribute("aria-pressed")).toBe("true")
    expect(await workshop.locator(".case-states figure").count()).toBe(2)
    await compare.tap()
    expect(await workshop.locator(".case-states figure").count()).toBe(1)
    await compare.tap()
    await pageFits(page)

    const steps = page.locator("#pas-a-pas")
    const tab = steps.getByRole("tab").nth(1)
    await tab.tap()
    expect(await tab.getAttribute("aria-selected")).toBe("true")
    await steps.locator(".case-expand").tap()
    const viewer = page.getByRole("dialog")
    await viewer.getByRole("button", { name: "Grossir le schéma" }).tap()
    expect(await viewer.locator("output").innerText()).toContain("150")
    await page.setViewportSize({ width: 667, height: 320 })
    await viewer.getByRole("button", { name: "Fermer" }).tap()
    await viewer.waitFor({ state: "hidden" })
    expect(await tab.getAttribute("aria-selected")).toBe("true")
    await pageFits(page)
  } finally { await page.close() }
}, 25_000)

test("à 320 px, une carte de modèle et une grille de pixels se manipulent sans élargir la page", async () => {
  const page = await openPhone(320, 568, "/notion/modele-kimi-k3?section=carte")
  try {
    const layer = page.getByRole("combobox", { name: "Examiner une couche" })
    await layer.selectOption("2")
    expect(await page.locator(".map-grid .selected").innerText()).toBe("2")
    await pageFits(page)

    await page.goto(entry + "#/notion/champ-recepteur?section=experience")
    const coords = page.getByRole("group", { name: "Coordonnées du pixel de sortie" })
    await coords.getByLabel("Ligne").selectOption("2")
    await coords.getByLabel("Colonne").selectOption("3")
    const pixel = page.getByRole("button", { name: "Sortie ligne 2, colonne 3", exact: true })
    expect(await pixel.getAttribute("aria-pressed")).toBe("true")
    await page.getByRole("button", { name: "Sortie ligne 1, colonne 2", exact: true }).tap()
    expect(await coords.getByLabel("Ligne").inputValue()).toBe("1")
    expect(await coords.getByLabel("Colonne").inputValue()).toBe("2")
    await pageFits(page)
  } finally { await page.close() }
}, 15_000)

test("les schémas de modèles se trouvent par chapitre et par recherche et se lisent par zone à 320 px", async () => {
  const page = await openPhone(320, 568, "/chapitre/modeles")
  try {
    await page.context().setOffline(true)
    const id = "modele-kimi-k3"
    const { diagram, worked } = readingForLesson(id)!
    const href = "#/notion/" + id + "?section=architecture"
    const models = page.locator('main a[href$="?section=architecture"]')
    expect(await models.count()).toBe(Object.keys(modelReadings).length)
    await page.locator('main a[href="' + href + '"]').tap()
    const section = page.locator("#architecture:focus")
    await section.waitFor()
    await section.getByRole("radio", { name: "Vue entière" }).focus()
    await page.keyboard.press("ArrowRight")
    const figure = page.locator("#architecture .guided-figure")
    expect(await figure.locator("figcaption strong").innerText()).toContain(diagram.regions[0].label)
    const inspect = figure.getByRole("button", { name: "Agrandir le détail" })
    await inspect.tap()
    const dialog = page.getByRole("dialog")
    const picker = dialog.getByRole("combobox", { name: "Repère de lecture" })
    await picker.selectOption("1")
    await dialog.getByRole("button", { name: "Augmenter le grossissement" }).tap()
    expect(await dialog.locator("output").innerText()).toContain("150")
    await page.keyboard.press("Escape")
    expect(await inspect.evaluate(el => el === document.activeElement)).toBe(true)
    expect(await figure.locator("figcaption strong").innerText()).toContain(diagram.regions[1].label)
    await pageFits(page)

    const glossary = page.locator("#architecture .model-glossary")
    await glossary.locator("summary").tap()
    await pageFits(page)
    await glossary.getByRole("link", { name: /KDA/ }).tap()
    await page.locator("#definition:focus").waitFor()
    expect(await page.locator("main h1").innerText()).toBe("La récurrence KDA")

    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole("button", { name: "Rechercher dans l’académie" }).tap()
    await page.getByRole("dialog").getByRole("combobox").fill(worked.title)
    await page.getByRole("option", { name: /Kimi K3/ }).first().tap()
    await page.locator("#exemple:focus").waitFor()
    expect(await page.locator("#exemple h2").innerText()).toBe(worked.title)
    await pageFits(page)
  } finally { await page.close() }
}, 20_000)
