import { afterAll, beforeAll, expect, test } from "bun:test"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { chromium, type Browser, type Page } from "playwright"
import { caseStudies } from "../src/ateliers"
import { visualGuides } from "../src/parcours-visuels"
import { papers } from "../src/curriculum"
import type { Visual } from "../src/ateliers/types"

const entry = pathToFileURL(resolve(import.meta.dir, "../dist/index.html")).href
const registry = (await Bun.file(resolve(import.meta.dir, "../../evidence/sources.json")).json()).sources
const articleIds = new Set(papers.map((paper) => paper.id))
const textOnly = (text: string) => text.replace(/\*\*|`/g, "")
let browser: Browser
beforeAll(async () => {
  browser = await chromium.launch()
})
afterAll(async () => {
  await browser?.close()
})

async function visit(page: Page, id: string, section = "atelier") {
  const base = (articleIds.has(id) ? "#/article/" : "#/notion/") + id
  await page.goto(entry + base + "?section=" + section)
  await page.locator("#" + section + ":focus").waitFor()
}

test("les deux lecteurs permettent de prédire, comparer et examiner au clavier, hors ligne", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" })
  try {
    await page.context().setOffline(true)
    for (const id of ["pixel", papers[0].id]) {
      const study = caseStudies[id]
      await visit(page, id)
      const published = page.locator("details.case-published")
      await published.locator("summary").click()
      expect(await published.innerText()).toContain(textOnly(study.real.detail))
      const citation = study.real.source ?? study.source
      const record = registry[citation.id]
      const url = record.academy_dossier_pdf?.url ?? record.academy_full_text_review?.url ?? record.url
      expect(await published.getByRole("link").getAttribute("href")).toBe(
        citation.page ? url.split("#")[0] + "#page=" + citation.page : url,
      )
      const tabs = page.getByRole("tablist", { name: "États de l’exemple" }).getByRole("tab")
      const compare = page.getByRole("button", { name: "Comparer au départ" })
      const view = page.locator("#atelier").getByRole("tabpanel")
      expect(await compare.getAttribute("aria-pressed")).toBe("true")
      expect(await tabs.nth(1).getAttribute("aria-selected")).toBe("true")
      expect(await view.locator("figure h3").allTextContents()).toEqual(study.states.slice(0, 2).map(s => s.visual.title))
      await tabs.first().focus()
      await page.keyboard.press("End")
      expect(await tabs.last().getAttribute("aria-selected")).toBe("true")
      expect(await view.innerText()).toContain(textOnly(study.states.at(-1)!.result))
      await compare.click()
      expect(await view.locator("figure").count()).toBe(1)
      expect(await compare.getAttribute("aria-pressed")).toBe("false")
      await compare.click()
      expect(await view.locator("figure").count()).toBe(2)
      expect(await view.innerText()).toContain(textOnly(study.states[0].operation))
      const variant = study.states.at(-1)!
      const variantName = "Variante · " + variant.label + ". " + variant.visual.title
      await page.getByRole("button", { name: "Voir la variante" }).press("Enter")
      expect(await view.getByRole("heading", { name: variantName }).evaluate(el => el === document.activeElement)).toBe(true)
      const expand = view.getByRole("button", { name: "Agrandir le schéma de l’atelier. " + variantName })
      await expand.click()
      expect(await page.getByRole("dialog", { name: "Schéma agrandi. " + variantName }).innerText()).toContain(textOnly(variant.operation))
      await page.getByRole("button", { name: "Grossir le schéma" }).click()
      expect(await page.getByRole("dialog").locator("output").innerText()).toContain("150")
      expect(
        await page
          .getByRole("dialog")
          .locator(".case-plot-window")
          .evaluate((el) => el.scrollWidth > el.clientWidth),
      ).toBe(true)
      await page.keyboard.press("Escape")
      expect(await expand.evaluate((el) => el === document.activeElement)).toBe(true)
      await tabs.last().focus()
      await page.keyboard.press("Home")
      expect(await view.locator("figure").count()).toBe(1)
      expect(await compare.getAttribute("aria-pressed")).toBe("true")
      await tabs.nth(1).click()
      expect(await view.locator("figure").count()).toBe(2)
      await tabs.first().click()
      await compare.click()
      await compare.click()
      expect(await tabs.nth(1).getAttribute("aria-selected")).toBe("true")
      await page.locator(".case-challenge summary").press("Enter")
      expect(await page.locator(".case-challenge details p").innerText()).toBe(
        textOnly(study.challenge.answer),
      )
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
  } finally {
    await page.close()
  }
}, 20_000)

test("le code, sa sortie et les fichiers associés restent accessibles au clavier, même sans presse-papiers", async () => {
  const page = await browser.newPage({ viewport: { width: 320, height: 640 } })
  try {
    await page.context().setOffline(true)
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined })
      document.execCommand = () => false
    })
    const [id, study] = Object.entries(caseStudies).find(([, study]) => study.code?.asset)!
    const sample = study.code!
    await visit(page, id, "code")
    const section = page.locator("#code")
    expect(await section.locator("pre code").textContent()).toBe(sample.snippet)
    expect(await section.locator(".case-expected pre").textContent()).toBe(sample.expected)
    const readerUrl = page.url()
    const dataDownload = page.waitForEvent("download")
    await section.getByRole("link", { name: sample.asset!.label }).click()
    const data = await dataDownload
    expect(data.suggestedFilename()).toBe(sample.asset!.file.split("/").at(-1)!)
    expect(await Bun.file((await data.path())!).json()).toEqual(await Bun.file(resolve(import.meta.dir, "../public", sample.asset!.file)).json())
    expect(page.url()).toBe(readerUrl)
    const script = section.getByRole("link", { name: "Télécharger le script" })
    expect(await script.getAttribute("download")).toBe(id + ".py")
    const download = page.waitForEvent("download")
    await script.click()
    const file = await download
    expect(await Bun.file((await file.path())!).text()).toBe(sample.snippet + "\n")
    await section.getByRole("button", { name: "Copier l’extrait" }).press("Enter")
    await section.getByRole("status").filter({ hasText: "Extrait sélectionné" }).waitFor()
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(sample.snippet)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (value: string) => {
            document.body.dataset.clip = value
          },
        },
      })
    })
    await section.getByRole("button", { name: "Copier l’extrait" }).click()
    await section.getByRole("status").filter({ hasText: "Extrait copié" }).waitFor()
    expect(await page.locator("body").getAttribute("data-clip")).toBe(sample.snippet)
  } finally {
    await page.close()
  }
})

test("les commandes de service vLLM et SGLang ont un lien direct distinct de la simulation Python", async () => {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } })
  try {
    await page.context().setOffline(true)
    for (const id of ["vllm", "sglang"]) {
      await visit(page, id, "terminal")
      const sample = caseStudies[id].terminal!
      const section = page.locator("#terminal")
      expect(await section.locator("pre code").textContent()).toBe(sample.snippet)
      expect(await section.locator("a.study-passage").getAttribute("href")).toBe(registry[sample.source!.id].url)
      expect(await page.locator("#code pre code").textContent()).toBe(caseStudies[id].code!.snippet)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
  } finally {
    await page.close()
  }
})

test("les six types de figures conservent leurs données lisibles dans les deux thèmes", async () => {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } })
  try {
    const kinds: Visual["kind"][] = ["bars", "image", "matrix", "tokens", "timeline", "graph"]
    for (const kind of kinds) {
      const [id, study] = Object.entries(caseStudies).find(([, study]) =>
        study.states.some((state) => state.visual.kind === kind),
      )!
      const index = study.states.findIndex((state) => state.visual.kind === kind)
      const visual = study.states[index].visual
      await visit(page, id)
      await page.getByRole("tablist", { name: "États de l’exemple" }).getByRole("tab").nth(index).click()
      const plot = page.locator("#atelier").getByRole("tabpanel").locator(".case-plot").last()
      expect(await plot.getAttribute("data-visual")).toBe(kind)
      switch (visual.kind) {
        case "bars":
          expect(await plot.locator(".case-bar-row").count()).toBe(visual.bars.length)
          break
        case "tokens":
          expect(await plot.getByRole("listitem").count()).toBe(
            visual.lanes.reduce((total, lane) => total + lane.cells.length, 0),
          )
          break
        case "matrix":
          expect(await plot.locator("th[scope=row]").count()).toBe(visual.rows.length)
          break
        case "timeline":
          expect(await plot.locator(".case-time-span").count()).toBe(
            visual.lanes.reduce((total, lane) => total + lane.spans.length, 0),
          )
          break
        case "graph":
          expect(await plot.locator(".case-route").count()).toBe(visual.edges.length)
          expect(await plot.locator('.case-edge-number[aria-hidden="true"]').count()).toBe(visual.edges.length)
          expect(await plot.getByRole("list", { name: "Trajets du schéma" }).ariaSnapshot()).toContain("vers")
          break
        case "image":
          expect(
            await plot.locator("img").evaluate(async (image) => {
              if (!(image instanceof HTMLImageElement)) return false
              await image.decode()
              return image.naturalWidth > 0
            }),
          ).toBe(true)
          break
      }
      for (const theme of ["dark", "light"]) {
        await page.evaluate((theme) => {
          document.documentElement.dataset.theme = theme
        }, theme)
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      }
    }
  } finally {
    await page.close()
  }
}, 15_000)

test("la comparaison conserve les unités et les échelles et montre les embranchements sur un téléphone", async () => {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 }, reducedMotion: "reduce" })
  try {
    await visit(page, "profondeur-monoculaire")
    expect(await page.locator("#atelier .heat-cell, #atelier .case-heat-key").count()).toBe(0)
    await visit(page, "residuel")
    const compare = page.getByRole("button", { name: "Comparer au départ" })
    expect(await compare.innerText()).toContain("Comparer au départ")
    expect(await compare.getAttribute("aria-pressed")).toBe("true")
    const scales = await page.locator("#atelier .case-heat-key").allTextContents()
    expect(scales.length).toBe(2)
    expect(scales[0]).toBe(scales[1])
    const sameValue = await page.locator("#atelier .case-matrix tbody tr:first-child td:first-of-type")
      .evaluateAll(cells => cells.map(cell => getComputedStyle(cell).backgroundColor))
    expect(sameValue[0]).toBe(sameValue[1])
    await visit(page, "recherche-dense")
    expect(await compare.getAttribute("aria-pressed")).toBe("true")
    const axes = await page.locator("#atelier .case-axis").allInnerTexts()
    expect(axes).toEqual(["0\n4,5\n9", "0\n4,5\n9"])
    const station = await page.locator("#atelier .case-bar-row").filter({ has: page.getByText("gare", { exact: true }) })
      .locator(".case-bar-fill").evaluateAll(bars => bars.map(bar => bar.getBoundingClientRect().width))
    expect(station.length).toBe(2)
    expect(station[0]).toBeCloseTo(station[1], 0)
    for (const id of ["article-eagle", "lecture-mtp"]) {
      await visit(page, id)
      const tabs = page.locator(".case-tabs [role=tab]")
      for (let i = 0; i < await tabs.count(); i++) {
        await tabs.nth(i).click()
        // The graph switches to its portrait layout after ResizeObserver measures the new figure.
        await page.evaluate(() => new Promise<void>(resolve =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
        expect(await page.locator("#atelier .case-graph .case-scroll").last().evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
        const nodes = await page.locator("#atelier figure").last().locator(".case-node-box").evaluateAll(boxes => boxes.map(box => box.getBoundingClientRect().toJSON()))
        expect(nodes[1].top).toBeGreaterThan(nodes[0].bottom)
      }
    }
    await visit(page, "bf16-fp16", "mecanisme")
    expect(await page.locator(".mechanism-arrow").count()).toBe(0)
    expect(await page.locator(".mechanism-node").first().innerText()).toContain("Repère")
    await visit(page, "softmax", "mecanisme")
    expect(await page.locator(".mechanism-arrow").count()).toBeGreaterThan(0)
  } finally { await page.close() }
}, 15_000)

test("le pas à pas ouvre la bonne figure et garde le clavier dans le lecteur", async () => {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 }, reducedMotion: "reduce" })
  try {
    await page.context().setOffline(true)
    for (const id of ["projection-affine", "article-dspark"]) {
      const guide = visualGuides[id]
      await visit(page, id, "pas-a-pas")
      const section = page.locator("#pas-a-pas")
      const tabs = section.getByRole("tab")
      const panel = section.getByRole("tabpanel")
      expect(await tabs.count()).toBe(guide.steps.length)
      expect(await section.getByRole("heading", { level: 2 }).innerText()).toBe(guide.title)
      expect(await section.getByRole("button", { name: "Étape précédente" }).isDisabled()).toBe(true)
      await tabs.first().focus()
      await page.keyboard.press("ArrowRight")
      expect(await panel.locator("h3").textContent()).toBe(guide.steps[1].visual.title)
      await panel.getByRole("button", { name: /Agrandir/ }).click()
      expect(await page.getByRole("dialog").innerText()).toContain(textOnly(guide.steps[1].explanation))
      await page.keyboard.press("Escape")
      await section.getByRole("button", { name: "Étape précédente" }).click()
      expect(await tabs.first().getAttribute("aria-selected")).toBe("true")
      await tabs.first().focus()
      await page.keyboard.press("End")
      expect(await section.getByRole("button", { name: "Étape suivante" }).isDisabled()).toBe(true)
      expect(await panel.innerText()).toContain(textOnly(guide.steps.at(-1)!.explanation))
    }
  } finally { await page.close() }
})
