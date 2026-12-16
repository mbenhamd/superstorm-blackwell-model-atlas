import { afterAll, beforeAll, expect, test } from "bun:test"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { chromium, type Browser, type Locator } from "playwright"

const distUrl = pathToFileURL(resolve(import.meta.dir, "../dist/index.html")).href
let browser: Browser

beforeAll(async () => {
  browser = await chromium.launch()
})

afterAll(async () => {
  await browser?.close()
})

async function expectVisible(locator: Locator) {
  await locator.waitFor({ state: "visible", timeout: 5_000 })
  expect(await locator.isVisible()).toBe(true)
}

test("le laboratoire banques SMEM/LDS bascule entre CUDA Warp-32, ROCm Wave-64 et swizzling XOR (ligne & colonne)", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  try {
    await page.goto(distUrl + "#/notion/memoire-partagee-lds?section=laboratoire")
    const lab = page.locator(".kernel-lab")
    await expectVisible(lab.getByText("8 cycles (conflit 8×)"))

    const xorBtn = lab.getByRole("button", { name: /Swizzle XOR/ })
    expect(await xorBtn.getAttribute("aria-pressed")).toBe("false")
    await xorBtn.click()
    expect(await xorBtn.getAttribute("aria-pressed")).toBe("true")
    await expectVisible(lab.getByText("1 cycle (0 conflit)"))

    // Verify XOR row read is ALSO conflict-free
    await lab.getByRole("button", { name: "Lecture ligne r" }).click()
    await expectVisible(lab.getByText("1 cycle (0 conflit)"))
    await expectVisible(lab.getByText(/reste une bijection exacte/))

    await lab.getByRole("button", { name: "AMD CDNA4 MI355X (Wave-64)" }).click()
    await expectVisible(lab.getByText(/Wavefront AMD CDNA4 · 64 fils · 6 étapes shfl_xor/))
    await expectVisible(lab.getByText(/160 Kio LDS \/ CU · CDNA4 64 banques/))
  } finally {
    await page.close()
  }
}, 15_000)

test("le laboratoire Roofline / KV / NIXL met à jour B300 vs MI355X, décimales FR et note dynamique sur mobile 375 px", async () => {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } })
  try {
    await page.goto(distUrl + "#/notion/llm-d?section=laboratoire")
    const lab = page.locator(".kernel-lab")
    await expectVisible(lab.getByRole("progressbar"))
    // Smart default on llm-d starts at 64k context
    await expectVisible(lab.getByText(/KV \(64k · GQA-8/))

    // Test BF16 dynamic note (no hardcoded NVFP4 or raw backticks)
    await lab.getByRole("button", { name: "BF16" }).click()
    const noteText = await lab.locator(".kernel-lab-note").innerText()
    expect(noteText).toContain("En BF16")
    expect(noteText).not.toContain("`llm-d`")

    // Test B300 NVFP4 HGX ceiling (13,50 PF/s)
    await lab.getByRole("button", { name: "NVFP4" }).click()
    await expectVisible(lab.locator(".kernel-metrics-row").getByText(/13,50 PF\/s/))

    // Test AMD MI355X MXFP4 ceiling (10,10 PF/s) and MLA-576
    await lab.getByRole("button", { name: "AMD MI355X (gfx950)" }).click()
    await lab.getByRole("button", { name: "MXFP4" }).click()
    await expectVisible(lab.locator(".kernel-metrics-row").getByText(/10,10 PF\/s/))
    await lab.getByRole("button", { name: "MLA-576" }).click()
    await expectVisible(lab.locator(".kernel-metrics-row").getByText(/KV \(64k · MLA-576/))

    // Verify dark-mode active button uses dark-safe --accent-solid (WCAG AA contrast >= 4.5:1 with white)
    await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"))
    await page.waitForTimeout(220) // allow 0.14s CSS background transition to settle
    const activeBg = await lab.locator("button.active").first().evaluate((el) => getComputedStyle(el).backgroundColor)
    expect(activeBg).toBe("rgb(82, 91, 169)") // #525ba9 (--accent-solid in dark mode, contrast > 6:1 with white)

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(2)
  } finally {
    await page.close()
  }
}, 15_000)

test("les deux nouveaux parcours affichent leur carte JourneyMap et les six dossiers ouvrent leurs schémas", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  try {
    for (const journeyId of ["ingenierie-noyaux-cuda-rocm", "architectures-kv-et-service-distribue"]) {
      await page.goto(distUrl + "#/parcours/" + journeyId)
      const board = page.locator(".journey-map-board-" + journeyId)
      await expectVisible(board)
      expect(await board.locator(".journey-map-stop").count()).toBe(5)
    }

    const ids = [
      "article-flashattention-3",
      "article-flashattention-4",
      "article-deepseek-v2-mla",
      "article-mamba-2-ssd",
      "article-mooncake",
      "article-flashinfer",
    ]
    for (const id of ids) {
      await page.goto(distUrl + "#/article/" + id)
      await expectVisible(page.locator("h1"))
      const img = page.locator("img[src*='" + id + ".svg']")
      await expectVisible(img)
      const naturalWidth = await img.evaluate((el: HTMLImageElement) => el.naturalWidth)
      expect(naturalWidth).toBeGreaterThan(0)
    }
  } finally {
    await page.close()
  }
}, 25_000)
