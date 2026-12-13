import { afterAll, beforeAll, expect, test } from "bun:test"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { chromium, type Browser } from "playwright"

let browser: Browser
const entry = pathToFileURL(resolve(import.meta.dir, "../dist/index.html")).href
beforeAll(async () => {
  browser = await chromium.launch()
})
afterAll(async () => {
  await browser?.close()
})

test("le masque, les probabilités et la perte de Gram répondent aux contrôles", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  try {
    await page.goto(entry + "#/notion/mae?section=laboratoire")
    const lab = page.locator("#laboratoire")
    const tiles = lab.locator(".ssl-patch-image")
    expect(await tiles.nth(1).locator("svg:has(rect)").count()).toBe(4)
    expect(await tiles.nth(2).locator("svg:has(rect)").count()).toBe(12)
    await lab.getByRole("slider").press("ArrowRight")
    expect(await tiles.nth(1).locator("svg:has(rect)").count()).toBe(5)
    expect(await tiles.nth(2).locator("svg:has(rect)").count()).toBe(11)
    const counts = lab.locator(".ssl-accounting")
    expect(await counts.innerText()).toContain("6 × 6 = 36")
    await lab.getByRole("slider").press("Home")
    expect(await counts.innerText()).toContain("2 × 2 = 4")
    await lab.getByRole("slider").press("End")
    expect(await counts.innerText()).toContain("16 × 16 = 256")
    expect(await counts.innerText()).toContain("1 position évaluée")
    await lab.getByRole("link", { name: "DINOv2" }).click()
    await lab.getByText("Vue large · enseignant").waitFor()
    const firstProbability = lab.locator(".ssl-distribution em").first()
    expect(await firstProbability.innerText()).toContain("64,2")
    const student = lab.locator(".ssl-distribution em").nth(1)
    const prediction = await student.innerText()
    expect(prediction).toContain("63,3")
    await lab.getByRole("slider").press("End")
    expect(parseFloat((await firstProbability.innerText()).replace(",", "."))).toBeLessThan(40)
    expect(await student.innerText()).toBe(prediction)
    await lab.getByRole("link", { name: "DINOv3" }).click()
    const vectors = lab.locator(".ssl-vector-plot svg")
    await vectors.waitFor()
    await lab.getByRole("slider").press("Home")
    expect(await vectors.locator(".ssl-vector-label").allTextContents()).toEqual(["p1 = p2", "p3"])
    expect(await vectors.locator("text").evaluateAll(labels => labels.every(label => {
      const { x, y, width, height } = (label as SVGTextElement).getBBox()
      return x >= 0 && y >= 0 && x + width <= 220 && y + height <= 220
    }))).toBe(true)
    await lab.getByRole("radio", { name: /seulement p2/ }).check()
    await lab.getByRole("slider").press("End")
    const loss = lab.locator(".ssl-metric strong")
    expect(await loss.innerText()).toContain("2,000")
    expect(await lab.locator(".ssl-metric span").innerText()).toContain("0,222")
    await lab.getByRole("radio", { name: /3 vecteurs/ }).check()
    expect(await loss.innerText()).toContain("0,000")
    expect(await lab.locator(".ssl-metric span").innerText()).toContain("0,000")
  } finally {
    await page.close()
  }
})

test("le repli CPU compte les traversées et le plan natif refuse le lot hors profil", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  try {
    await page.goto(entry + "#/notion/tensorrt-cuda?section=laboratoire")
    const lab = page.locator("#laboratoire")
    await lab.getByRole("checkbox").check()
    expect(await lab.locator(".inference-lab-node small").allTextContents()).toEqual([
      "TensorRT · GPU",
      "ORT · CPU",
      "TensorRT · GPU",
    ])
    await lab.locator(".inference-lab-node").nth(1).click()
    expect((await lab.locator(".inference-operand-inspector").innerText()).toLowerCase()).toContain(
      "opération sélectionnée · ort · cpu",
    )
    expect(await lab.innerText()).toContain("64 octets")
    await lab.getByRole("button", { name: "TensorRT natif" }).click()
    await lab.getByRole("button", { name: "9", exact: true }).click()
    expect(await lab.getByRole("status").innerText()).toContain("aucune sortie")
    expect(await lab.locator(".inference-lab-output").count()).toBe(0)
    expect(await lab.locator(".inference-operand-inspector").count()).toBe(0)
    await lab.getByRole("button", { name: "Intel · GPU" }).click()
    expect(await lab.locator(".inference-lab-output strong").innerText()).toBe("9×2")
    expect(await lab.locator(".inference-lab-node small").first().innerText()).toBe("OpenVINO · GPU")
  } finally {
    await page.close()
  }
})

test("les schémas ordinaires exposent les dimensions et les calculs", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  try {
    await page.goto(entry + "#/notion/padding-image?section=laboratoire")
    const lab = page.locator("#laboratoire")
    expect(await lab.locator(".conv-board").first().locator("span").count()).toBe(49)
    expect(await lab.locator(".conv-board").first().locator(".is-border").count()).toBe(24)
    expect(await lab.locator(".conv-board.output").locator("span").count()).toBe(25)
    expect(
      await lab
        .locator(".conv-board")
        .first()
        .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length),
    ).toBe(7)
    expect(await lab.locator(".conv-board.output").isVisible()).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

    await page.goto(entry + "#/notion/softmax?section=laboratoire")
    const softmax = page.locator("#laboratoire")
    await softmax.getByRole("slider").fill("2")
    expect(await softmax.locator(".mechanism-note").innerText()).toContain("À T = 2,0")

    await page.goto(entry + "#/notion/projection-affine?section=laboratoire")
    const projection = page.locator("#laboratoire")
    await projection.getByRole("slider").fill("-2")
    expect(await projection.innerText()).toContain("2 × (−2) + 1 = −3")
    expect(await projection.innerText()).toContain("−1 × (−2) + 3 = 5")

    await page.goto(entry + "#/notion/attention-visuelle?section=laboratoire")
    const attention = page.locator("#laboratoire")
    expect(await attention.locator(".attention-sum").innerText()).toContain("2,4")
  } finally {
    await page.close()
  }
})
