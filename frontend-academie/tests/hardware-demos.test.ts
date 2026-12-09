import { expect, test } from "bun:test"
import { pathToFileURL } from "node:url"
import { resolve } from "node:path"
import { chromium } from "playwright"
import { mergeSoftmaxTiles, quantizeFp8 } from "../src/hardware-demos"

test("le changement de maximum conserve les poids et la sortie de l’attention dense", () => {
  for (const weight of [1, 2, 4, 8]) {
    const row = mergeSoftmaxTiles(Math.log(weight))
    expect(row.previousScale).toBeCloseTo(2 / Math.max(2, weight), 14)
    expect(row.newWeight).toBeCloseTo(weight / Math.max(2, weight), 14)
    const expected = (2 + 2 * 5 + weight * 8) / (3 + weight)
    expect(row.numerator / row.denominator).toBeCloseTo(expected, 14)
    expect(row.denseOutput).toBeCloseTo(expected, 14)
    row.probabilities.forEach((p, i) => expect(p).toBeCloseTo([1, 2, weight][i] / (3 + weight), 14))
  }
})

test("les voisins, les champs de l’octet et la reconstruction dépendent du format", () => {
  expect(quantizeFp8(1.14, 1, "E4M3")).toMatchObject({
    lower: 1.125,
    upper: 1.25,
    code: 0b00111001,
    q: 1.125,
  })
  const e5 = quantizeFp8(1.14, 1, "E5M2")
  expect(e5).toMatchObject({ lower: 1, upper: 1.25, code: 0b00111101, q: 1.25 })
  expect(e5.error).toBeCloseTo(0.11, 14)
  expect(quantizeFp8(480, 1, "E4M3")).toMatchObject({
    saturated: true,
    upper: undefined,
    code: 0x7e,
    reconstructed: 448,
  })
  expect(quantizeFp8(480, 2, "E4M3")).toMatchObject({
    saturated: false,
    q: 240,
    reconstructed: 480,
    error: 0,
  })
  expect(quantizeFp8(-65536, 1, "E5M2")).toMatchObject({
    saturated: true,
    lower: undefined,
    code: 0xfb,
    reconstructed: -57344,
  })
})

test("le bit faible départage les milieux des deux côtés de zéro et aux limites des exposants", () => {
  for (const sign of [-1, 1]) {
    for (const [x, nearest] of [
      [1.0625, 1],
      [1.1875, 1.25],
      [1.9375, 2],
    ]) {
      const result = quantizeFp8(sign * x, 1, "E4M3")
      expect(result.tie).toBe(true)
      expect(result.code & 1).toBe(0)
      expect(result.reconstructed).toBe(sign * nearest)
    }
  }
  expect(quantizeFp8(1.125, 1, "E5M2")).toMatchObject({ q: 1, tie: true })
})

test("la saturation à la borne dépend de la magnitude après arrondi", () => {
  for (const sign of [-1, 1]) {
    expect(quantizeFp8(sign * 449, 1, "E4M3")).toMatchObject({ saturated: false, q: sign * 448 })
    expect(quantizeFp8(sign * 464, 1, "E4M3")).toMatchObject({ saturated: false, tie: true, q: sign * 448 })
    expect(quantizeFp8(sign * 465, 1, "E4M3")).toMatchObject({ saturated: true, q: sign * 448 })
    expect(quantizeFp8(sign * 57345, 1, "E5M2")).toMatchObject({ saturated: false, q: sign * 57344 })
    expect(quantizeFp8(sign * 61439, 1, "E5M2")).toMatchObject({ saturated: false, q: sign * 57344 })
    expect(quantizeFp8(sign * 61440, 1, "E5M2")).toMatchObject({
      saturated: true,
      tie: true,
      q: sign * 57344,
    })
  }
})

test("le premier sous-normal et les zéros signés ont leurs codes réels", () => {
  for (const [encoding, fractionBits, tiny] of [
    ["E4M3", 3, 2 ** -9],
    ["E5M2", 2, 2 ** -16],
  ] as const) {
    expect(quantizeFp8(tiny, 1, encoding)).toMatchObject({ subnormal: true, code: 1, error: 0 })
    expect(quantizeFp8(tiny * 2 ** fractionBits, 1, encoding)).toMatchObject({
      subnormal: false,
      code: 2 ** fractionBits,
    })
    expect(quantizeFp8(-tiny / 2, 1, encoding)).toMatchObject({ code: 128, reconstructed: -0, tie: true })
    expect(quantizeFp8(-0, 1, encoding)).toMatchObject({ code: 128, reconstructed: -0, subnormal: false })
  }
  expect(quantizeFp8(0.001, 1, "E4M3")).toMatchObject({ subnormal: true, code: 1 })
  expect(quantizeFp8(0.001, 2, "E4M3")).toMatchObject({ subnormal: false, code: 0 })
})

test("le budget KV affiche la même quantité en Mio et en Gio au minimum de la grille", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    const entry = pathToFileURL(resolve(import.meta.dir, "../dist/index.html")).href
    await page.goto(entry + "#/notion/taille-cache-kv?section=experience")
    const lab = page.locator("#experience .lab-demo")
    await lab.getByRole("group", { name: "Positions conservées" }).getByRole("button").first().click()
    await lab.getByRole("group", { name: "Têtes KV" }).getByRole("button", { name: "1", exact: true }).click()
    await lab.getByRole("button", { name: "1 octet", exact: true }).click()
    expect(await lab.locator(".lab-note").innerText()).toContain("8 Mio, soit 0,0078125 Gio")
  } finally {
    await browser.close()
  }
})

test("les deux manipulations fonctionnent à 375 px et acceptent une saisie française au clavier", async () => {
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } })
  const entry = pathToFileURL(resolve(import.meta.dir, "../dist/index.html")).href
  const lab = page.locator("main #experience .lab-demo")
  try {
    await page.goto(entry + "#/article/papier-flashattention?section=experience")
    await lab.getByRole("button", { name: "0", exact: true }).click()
    expect(await lab.locator(".lab-note").innerText()).toContain("10 / 2 ≈ 5")
    await page.goto(entry + "#/article/papier-formats-fp8?section=experience")
    await lab.getByRole("img", { name: /Code E4M3 00111001/ }).waitFor()
    await lab.getByRole("button", { name: "E5M2" }).focus()
    await page.keyboard.press("Enter")
    await lab.getByRole("img", { name: /Code E5M2 00111101/ }).waitFor()
    await lab.getByRole("button", { name: "E4M3" }).click()
    await lab.getByRole("button", { name: "0,001", exact: true }).click()
    expect(await lab.locator(".lab-note").innerText()).toContain("Code sous-normal")
    await lab
      .getByRole("group", { name: "Échelle de reconstruction s" })
      .getByRole("button", { name: "2", exact: true })
      .click()
    expect(await lab.locator(".lab-note").innerText()).toContain("Arrondi à zéro")
    const input = lab.getByRole("textbox", { name: "Valeur d’entrée x" })
    await input.fill("")
    expect(await input.getAttribute("aria-invalid")).toBe("true")
    await input.fill("1e-500")
    expect(await input.getAttribute("aria-invalid")).toBe("true")
    expect(await lab.getByRole("status").innerText()).toContain("double précision")
    await input.fill("0e-500")
    expect(await lab.locator(".lab-note").innerText()).toContain("Zéro exact")
    await input.fill("-2,125")
    expect(await lab.locator(".lab-note").innerText()).toContain("à égale distance")
    await lab.getByRole("img", { name: /Code E4M3 10111000/ }).waitFor()
    await input.fill("896,000000002")
    expect(await lab.locator(".hw-axis-limits span").allTextContents()).toEqual(["416", "448"])
    await lab.getByRole("button", { name: "E5M2" }).click()
    await input.fill("122880")
    expect(await lab.locator(".lab-note").innerText()).toContain("l’arrondi pair dépasse la borne finie")
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  } finally {
    await browser.close()
  }
}, 15_000)
