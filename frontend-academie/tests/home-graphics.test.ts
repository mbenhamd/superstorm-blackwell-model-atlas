import { afterAll, beforeAll, expect, test } from "bun:test"
import { chromium, type Browser } from "playwright"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"

const entry = pathToFileURL(resolve(import.meta.dir, "../dist/index.html")).href
const choices = [
  ["Le", "[1, 0, 3, 1]"],
  ["chat", "[3, 2, 1, 3]"],
  ["dort", "[1, 0, 3, 0]"],
] as const
let browser: Browser

beforeAll(async () => { browser = await chromium.launch({ headless: true }) })
afterAll(async () => { await browser?.close() })

test("la table d’embeddings relie chaque token à sa ligne et son vecteur", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  try {
    await page.goto(entry)
    const output = page.locator(".embedding-result")
    const matrix = page.locator(".embedding-svg")
    for (const [token, vector] of choices) {
      await page.getByRole("button", { name: token, exact: true }).click()
      expect(await page.getByRole("button", { name: token, exact: true }).getAttribute("aria-pressed")).toBe("true")
      expect(await output.textContent()).toContain(vector)
      expect(await matrix.getAttribute("aria-labelledby")).toBe("embedding-plate-title embedding-plate-description")
    }
  } finally {
    await page.close()
  }
})
