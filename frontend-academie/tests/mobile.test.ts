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

async function resizePhone(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height })
  // Wait for the new layout viewport and the reader's scroll/resize callbacks.
  await page.evaluate(() => new Promise<void>(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  await pageFits(page)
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
    const table = lab.locator(".engram-lookup")
    await table.locator("th, td span").evaluateAll(items => {
      for (const cell of items) cell.style.fontSize = parseFloat(getComputedStyle(cell).fontSize) * 2 + "px"
    })
    expect(await table.locator("td, th").evaluateAll(cells =>
      cells.every(cell => cell.scrollWidth <= cell.clientWidth + 1))).toBe(true)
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

test("à 320 px les seize reconstructions INT4 restent entières à chaque échelle", async () => {
  const page = await openPhone(320, 568, "/notion/int4?section=experience")
  try {
    const grid = page.locator(".extra-grid16")
    await grid.waitFor()
    expect(await grid.evaluate(el => getComputedStyle(el).gridTemplateColumns.split(" ").length)).toBe(4)
    expect(await grid.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    const scales = page.getByRole("group", { name: "Échelle", exact: true })
    for (const scale of ["0,25", "0,5", "1"]) {
      await scales.getByRole("button", { name: scale, exact: true }).tap()
      const cells = grid.locator(".extra-code")
      expect(await cells.count()).toBe(16)
      expect(await cells.evaluateAll(items => items.every(cell => {
        const value = cell.querySelector("small")!
        const text = document.createRange()
        text.selectNodeContents(value)
        const bounds = cell.getBoundingClientRect()
        const rects = text.getClientRects()
        return rects.length === 1 && rects[0].left >= bounds.left - 1 && rects[0].right <= bounds.right + 1
      }))).toBe(true)
      await pageFits(page)
    }
  } finally { await page.close() }
}, 15_000)

test("les quatre tailles de lot sont accessibles au toucher et survivent à la rotation", async () => {
  const page = await openPhone(320, 568, "/notion/tensorrt-cuda?section=laboratoire")
  try {
    const buttons = page.locator(".inference-lab-segment button")
    await buttons.first().waitFor()
    expect(await buttons.count()).toBe(4)
    expect(await buttons.evaluateAll(items => items.every(item => {
      const { width, height } = item.getBoundingClientRect()
      return width >= 44 && height >= 44
    }))).toBe(true)
    await buttons.last().tap()
    await page.locator(".inference-lab-blocked").waitFor()
    await page.setViewportSize({ width: 568, height: 320 })
    expect(await buttons.last().getAttribute("aria-pressed")).toBe("true")
    await buttons.nth(2).tap()
    await page.locator(".inference-lab-output").waitFor()
    expect(await page.locator(".inference-lab-output strong").innerText()).toBe("8×2")
    await pageFits(page)
    const ruler = page.locator(".inference-profile-ruler")
    for (const [width, height] of [[768, 1024], [1440, 960]]) {
      await resizePhone(page, width, height)
      expect(await ruler.evaluate(el => {
        const ticks = [...el.querySelectorAll(".inference-profile-ticks span")].map(tick => tick.getBoundingClientRect())
        return ticks.length === 4 && el.scrollWidth <= el.clientWidth + 1 &&
          ticks.every((rect, i) => !i || rect.left >= ticks[i - 1].right || rect.top >= ticks[i - 1].bottom)
      })).toBe(true)
    }
  } finally { await page.close() }
}, 15_000)

test("les deux scores et leur écart tiennent dans chaque ligne du graphique après rotation", async () => {
  const page = await openPhone(390, 844, "/article/article-engram?section=resultat")
  try {
    const rows = page.locator(".result-graphic-paired .result-graphic-row")
    await rows.first().waitFor()
    const values = rows.locator(".result-graphic-paired-values")
    const initial = await values.allTextContents()
    expect(initial.length).toBeGreaterThan(1)
    for (const [width, height] of [[568, 320], [768, 1024], [320, 568]]) {
      await resizePhone(page, width, height)
      expect(await values.allTextContents()).toEqual(initial)
      expect(await rows.evaluateAll(items => items.every(row =>
        row.scrollWidth <= row.clientWidth + 1 &&
        [...row.querySelectorAll(".result-graphic-paired-values span")].every(el => el.scrollWidth <= el.clientWidth + 1)
      ))).toBe(true)
    }
  } finally { await page.close() }
}, 15_000)

test("la rotation conserve la section lue même après avoir quitté le lien initial", async () => {
  const page = await openPhone(390, 844, "/article/article-engram?section=resultat")
  try {
    const atHeading = (id: string) => page.waitForFunction(sectionId => {
      const current = document.querySelector('.mobile-reader-contents nav a[aria-current="location"]')
      const section = document.getElementById(sectionId)!
      const offset = section.getBoundingClientRect().top - parseFloat(getComputedStyle(section).scrollMarginTop)
      return current?.getAttribute("href")?.endsWith("?section=" + sectionId) && Math.abs(offset) <= 4
    }, id, { timeout: 2500 })
    await page.locator("#resultat:focus").waitFor()
    await atHeading("resultat")
    await resizePhone(page, 844, 390)
    await atHeading("resultat")

    // Scrolling into another section must take priority over the deep link.
    await page.locator("#atelier").evaluate(section => section.scrollIntoView({ block: "start" }))
    await atHeading("atelier")
    expect(page.url()).toContain("?section=resultat")
    await resizePhone(page, 390, 844)
    await atHeading("atelier")

    const section = page.locator("#atelier")
    // Let the browser deliver the scroll event before simulating a second rotation.
    await section.evaluate(el => new Promise<void>(resolve => {
      window.addEventListener("scroll", () => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      }, { once: true })
      window.scrollBy(0, el.getBoundingClientRect().height * 0.55)
    }))
    const withinSection = () => page.waitForFunction(() => {
      const el = document.getElementById("atelier")!
      const { top, height } = el.getBoundingClientRect()
      return Math.abs((parseFloat(getComputedStyle(el).scrollMarginTop) - top) / height - 0.55) < 0.02
    }, undefined, { timeout: 2500 })
    await withinSection()
    await resizePhone(page, 844, 390)
    await withinSection()
    await resizePhone(page, 390, 844)
    await withinSection()
  } finally { await page.close() }
}, 15_000)

test("à 320 px les titres et les identifiants techniques restent lisibles avec le texte agrandi", async () => {
  const page = await openPhone(320, 568, "/notion/retropropagation")
  try {
    for (const [route, selector] of [
      ["/notion/retropropagation", "main h1"],
      ["/notion/dynamo-protocoles-reseau", ".mechanism-detail p"],
      ["/article/article-engram", ".result-graphic-count"],
    ]) {
      await page.goto(entry + "#" + route)
      const target = page.locator(selector).first()
      await target.waitFor()
      // These captions and headings use px sizes, so increase the text itself.
      await target.evaluate(el => {
        el.style.fontSize = parseFloat(getComputedStyle(el).fontSize) * 1.5 + "px"
      })
      expect(await target.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
      await pageFits(page)
    }
  } finally { await page.close() }
}, 15_000)

test("les commandes de classement et de mesure des articles sont assez grandes au toucher", async () => {
  const page = await openPhone(390, 844, "/articles")
  try {
    const sort = page.getByRole("combobox", { name: "Classement des articles" })
    expect((await sort.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    await sort.selectOption("annee")
    const mae = page.locator('main a[href="#/article/article-mae"]')
    await mae.tap()
    const metrics = page.getByRole("tablist", { name: "Mesure à afficher" }).getByRole("tab")
    await metrics.first().waitFor()
    expect(await metrics.count()).toBeGreaterThan(1)
    for (const metric of await metrics.all()) {
      expect((await metric.boundingBox())!.height).toBeGreaterThanOrEqual(44)
      await metric.tap()
      expect(await metric.getAttribute("aria-selected")).toBe("true")
      expect(await page.locator("#result-graphic-title").innerText()).toBe(await metric.innerText())
      await pageFits(page)
    }
  } finally { await page.close() }
}, 15_000)

test("à 320 px les légendes agrandies restent séparées dans les figures MAE et FP8", async () => {
  const page = await openPhone(320, 568, "/notion/mae?section=laboratoire")
  try {
    for (const [route, selector] of [
      ["/notion/mae?section=laboratoire", ".ssl-flow, .ssl-accounting-flow"],
      ["/article/papier-formats-fp8?section=experience", ".hw-octet"],
    ]) {
      await page.goto(entry + "#" + route)
      const figures = page.locator(selector)
      await figures.first().waitFor()
      await figures.evaluateAll(items => {
        const labels = items.flatMap(item => [...item.querySelectorAll<HTMLElement>("span, b, strong")])
        const sizes = labels.map(label => parseFloat(getComputedStyle(label).fontSize))
        labels.forEach((label, index) => { label.style.fontSize = sizes[index] * 2 + "px" })
      })
      expect(await figures.evaluateAll(items => items.every(item => {
        const groups = [...item.querySelectorAll(":scope > div")]
        return groups.length === 3 && groups.every(group => group.scrollWidth <= group.clientWidth + 1)
      }))).toBe(true)
      await pageFits(page)
    }
  } finally { await page.close() }
}, 15_000)
