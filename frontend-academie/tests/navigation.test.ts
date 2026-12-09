import { afterAll, beforeAll, expect, test } from "bun:test"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { chromium, type Browser, type Page } from "playwright"
import { chapters, journeys, lessons, papers } from "../src/curriculum"
import { validateNavigationTaxonomy } from "../src/navigation-taxonomy"

const entry = pathToFileURL(resolve(import.meta.dir, "../dist/index.html")).href
let browser: Browser

beforeAll(async () => {
  browser = await chromium.launch({ headless: true })
})
afterAll(async () => {
  await browser?.close()
})

async function visit(page: Page, path: string) {
  await page.goto(entry + "#" + path)
  await page.locator("main h1").waitFor()
}

test("les sous-groupes couvrent chaque fiche du catalogue une seule fois", () => {
  expect(validateNavigationTaxonomy()).toEqual([])
})

test("les notions du manuscrit relient l’atelier, la page du PDF local et les publications publiques", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  try {
    await page.context().setOffline(true)
    await visit(page, "/chapitre/these")
    const category = page.locator("main .catalog-topic")
    expect(await category.count()).toBe(4)
    for (const lesson of lessons.filter(item => item.chapter === "these")) {
      expect(await category.locator('a[href="#/notion/' + lesson.id + '"]').count()).toBe(1)
    }
    await page.getByRole("button", { name: "Rechercher dans l’académie" }).tap()
    await page.getByRole("combobox").fill("AKIS")
    await page.getByRole("option", { name: /OKS/ }).first().tap()
    await page.locator("main #pas-a-pas figure").waitFor()
    const source = page.locator("#sources li").filter({ hasText: "ACA-THESE-MANUSCRIT" })
    expect(await source.innerText()).toContain("main.pdf, p. 63")
    expect(await source.innerText()).toContain("perception_akis_methode.typ")
    expect(await source.getByRole("link").count()).toBe(0)
    expect(await page.locator('#sources a[href^="https://"]').count()).toBeGreaterThan(0)
  } finally { await page.close() }
}, 15_000)

test("rouvrir la même destination replace le lecteur et le focus, par la recherche ou le tiroir", async () => {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 }, reducedMotion: "reduce" })
  try {
    await visit(page, "/notion/pixel")
    for (const action of ["search", "drawer"]) {
      await page.evaluate(() => window.scrollTo(0, 1700))
      if (action === "search") {
        await page.keyboard.press("/")
        await page.getByRole("combobox").fill("pixel")
        await page.getByRole("combobox").press("Enter")
      } else {
        await page.getByRole("button", { name: "Ouvrir le menu de navigation" }).click()
        await page.getByRole("dialog").locator('a[aria-current="page"]').press("Enter")
      }
      await page.locator("main:focus").waitFor()
      expect(await page.evaluate(() => scrollY)).toBe(0)
    }
  } finally { await page.close() }
})

test("le sommaire déplié relie chaque fiche à son titre et garde les étapes des parcours dans l’ordre", async () => {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
  try {
    await visit(page, "/")
    const nav = page.getByRole("navigation", { name: "Bibliothèque", exact: true })
    for (let depth = 0; depth < 3; depth++) {
      await nav.locator('button[aria-expanded="false"]').evaluateAll((buttons) => {
        for (const button of buttons) (button as HTMLButtonElement).click()
      })
    }
    const links = await nav
      .locator("a[data-canonical]")
      .evaluateAll((anchors) =>
        anchors.map((anchor) => ({ href: anchor.getAttribute("href"), text: anchor.textContent })),
      )
    expect(new Set(links.map((link) => link.href)).size).toBe(links.length)
    for (const [prefix, items] of [
      ["notion", lessons],
      ["article", papers],
      ["chapitre", chapters],
      ["parcours", journeys],
    ] as const) {
      expect(links.filter((link) => link.href?.startsWith("#/" + prefix + "/")).length).toBe(items.length)
      for (const item of items) {
        expect(links.find((link) => link.href === "#/" + prefix + "/" + item.id)?.text).toBe(item.title)
      }
    }
    for (const index of ["", "articles", "notions", "chapitres", "parcours"]) {
      expect(links.find((link) => link.href === "#/" + index)).toBeDefined()
    }
    for (const journey of journeys) {
      const steps = nav.locator('[data-branch="journey/' + journey.id + '"] > ul .tree-leaf')
      expect(await steps.evaluateAll((anchors) => anchors.map((a) => a.getAttribute("href")))).toEqual(
        journey.lessons.map((id) => "#/notion/" + id),
      )
    }
    expect(await nav.locator('[aria-current="page"]').count()).toBe(1)
  } finally {
    await page.close()
  }
}, 15_000)

test("la piste active suit les liens entre article et notion, et les branches choisies restent ouvertes", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 690 } })
  try {
    await visit(page, "/article/article-sarathi-serve")
    const nav = page.getByRole("navigation", { name: "Bibliothèque", exact: true })
    const active = nav.locator('[aria-current="page"]')
    expect(await active.innerText()).toBe("Sarathi-Serve")
    await nav.getByRole("button", { name: "Déplier Parcours guidés" }).click()
    await nav.locator('.tree-related a[href="#/notion/prefill-par-morceaux"]').click()
    await page.getByRole("heading", { name: "Prefill par morceaux", exact: true, level: 1 }).waitFor()
    expect(await active.innerText()).toBe("Prefill par morceaux")
    expect(await nav.locator('.tree-related a[href="#/article/article-sarathi-serve"]').count()).toBe(1)
    expect(await active.locator("xpath=ancestor::ul[@hidden]").count()).toBe(0)
    await active.focus()
    await page.keyboard.press("ArrowLeft")
    const branch = nav.getByRole("button", { name: /Phases et ordonnancement/ })
    expect(await branch.evaluate((el) => el === document.activeElement)).toBe(true)
    await page.keyboard.press(" ")
    expect(await branch.getAttribute("aria-expanded")).toBe("false")
    await page.keyboard.press("ArrowRight")
    expect(await branch.getAttribute("aria-expanded")).toBe("true")
    await page.keyboard.press("ArrowRight")
    expect(await page.evaluate(() => document.activeElement?.getAttribute("href"))).toBe("#/notion/prefill")
    await page.reload()
    await active.waitFor()
    expect(await nav.getByRole("button", { name: "Replier Parcours guidés" }).count()).toBe(1)
    await page.keyboard.press("Control+k")
    const search = page.getByRole("combobox")
    await search.fill("dflash")
    await search.press("Enter")
    await page.getByRole("heading", { name: /DFlash/, level: 1 }).waitFor()
    expect(await active.getAttribute("href")).toBe(await page.evaluate(() => location.hash))
    await visit(page, "/article/papier-flashattention")
    await nav.locator('.tree-related a[href="#/notion/softmax"]').click()
    await page.getByRole("heading", { name: "Softmax", exact: true, level: 1 }).waitFor()
    expect(await nav.locator('.tree-related a[href="#/article/papier-flashattention"]').count()).toBe(1)
  } finally {
    await page.close()
  }
}, 15_000)

test("le tiroir place le focus sur la fiche courante sans déplacer la lecture, puis le rend à la fermeture", async () => {
  const page = await browser.newPage({ viewport: { width: 320, height: 640 }, reducedMotion: "reduce" })
  try {
    await visit(page, "/notion/modele-muse-glimmer-30b")
    await page.evaluate(() => window.scrollTo(0, 675))
    const y = await page.evaluate(() => window.scrollY)
    expect(y).toBeGreaterThan(0)
    const trigger = page.getByRole("button", { name: "Ouvrir le menu de navigation" })
    await trigger.click()
    const drawer = page.getByRole("dialog", { name: "Navigation" })
    const nav = drawer.getByRole("navigation", { name: "Bibliothèque", exact: true })
    const active = nav.locator('[aria-current="page"]')
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-current") === "page")
    expect(await active.innerText()).toBe("Muse Glimmer 30B")
    const visible = await active.evaluate((link) => {
      const nav = link.closest("nav")!
      const a = link.getBoundingClientRect()
      const n = nav.getBoundingClientRect()
      return a.top >= n.top && a.bottom <= n.bottom && nav.scrollWidth <= nav.clientWidth
    })
    expect(visible).toBe(true)
    expect(await page.evaluate(() => window.scrollY)).toBe(y)
    await page.keyboard.press("Escape")
    expect(await trigger.evaluate((el) => el === document.activeElement)).toBe(true)
    await trigger.click()
    await nav.getByRole("button", { name: "Déplier Articles scientifiques" }).click()
    await nav.getByRole("button", { name: /Transformers et attention/ }).click()
    await nav.getByRole("link", { name: /^GQA: Training/ }).click()
    await page.getByRole("heading", { level: 1, name: /^GQA: Training/ }).waitFor()
    expect(await drawer.count()).toBe(0)
    expect(await page.evaluate(() => document.activeElement === document.querySelector("main"))).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  } finally {
    await page.close()
  }
}, 15_000)

test("ICR ouvre le registre IBM et la recherche retrouve une étape de sa publication", async () => {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } })
  try {
    await page.context().setOffline(true)
    await visit(page, "/")
    await page.keyboard.press("/")
    const search = page.getByRole("combobox")
    await search.fill("ICR")
    const results = page.getByRole("option")
    expect(await results.first().innerText()).toContain("IBM Cloud Container Registry (ICR)")
    expect(await results.filter({ hasText: "microblocs de QSA" }).count()).toBe(0)
    await search.press("Enter")
    await page.getByRole("heading", { name: "IBM Cloud Container Registry (ICR)", level: 1 }).waitFor()
    await page.keyboard.press("/")
    await search.fill("Deux trajets pour publier puis lancer le moteur")
    await search.press("Enter")
    await page.locator("#pas-a-pas:focus").waitFor()
    expect(await page.locator("#pas-a-pas figure img").getAttribute("src")).toContain("pas-icr-cycle")
  } finally { await page.close() }
})
