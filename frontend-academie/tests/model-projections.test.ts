import { expect, test } from "bun:test"
import { modelFigures } from "../scripts/model-figures"
import maps from "../src/content/model-maps.json"

function schedule(id: string) {
  const map = maps.find(model => model.id === id)!
  return map.positions.map(index => map.styles[index]!.kind)
}

test("les cartes distinguent l’alternance de gpt-oss et les couches MLA uniformes de Mistral", () => {
  expect(schedule("gpt-oss-120b")).toEqual(Array(18).fill(["sliding", "full"]).flat())
  expect(schedule("mistral-small-4")).toEqual(Array(36).fill("full"))
})

// Zero-based attention positions in the pinned Super hybrid_override_pattern and
// Ultra layers_block_type. Removing attention leaves alternating Mamba and MoE.
for (const [id, length, indices] of [
  ["nemotron-3-super-120b-a12b", 88, [7, 16, 25, 36, 47, 58, 69, 78]],
  ["nemotron-3-ultra-550b-a55b", 108, [7, 14, 23, 32, 39, 48, 57, 64, 73, 82, 89, 98]],
] as const) {
  test(`${id} conserve la position et le type de chaque bloc du modèle principal`, async () => {
    const kinds = schedule(id)
    const svg = await Bun.file(modelFigures.find(figure => figure.key === id)!.original).text()
    const marks: string[] = []
    new HTMLRewriter().on("#block-order [data-kind]", {
      element(element) { marks.push(element.getAttribute("data-kind")!) },
    }).transform(svg)
    expect(marks).toEqual(kinds)
    expect(kinds).toHaveLength(length)
    expect(kinds.flatMap((kind, i) => kind === "full" ? [i] : [])).toEqual([...indices])
    expect(kinds.filter(kind => kind !== "full")).toEqual(
      Array((length - indices.length) / 2).fill(["mamba", "moe"]).flat(),
    )
  })
}
