import { expect, test } from "bun:test"
import { comparisonPoints } from "../src/comparison-rail"
import type { Visual } from "../src/ateliers/types"

test("n’aligne pas deux matrices dont les en-têtes décrivent des quantités différentes", () => {
  const first: Visual = { kind: "matrix", title: "A", columns: ["pixels"], rows: [{ label: "entrée", cells: ["1"] }] }
  const second: Visual = { kind: "matrix", title: "B", columns: ["poids"], rows: [{ label: "entrée", cells: ["2"] }] }
  expect(comparisonPoints(first, second).compatible).toBe(false)
})

test("refuse les barres si l’unité ou le domaine diffère", () => {
  const first: Visual = { kind: "bars", title: "A", unit: "octets", min: 0, max: 10, bars: [{ label: "X", value: 4 }] }
  const second: Visual = { kind: "bars", title: "B", unit: "ms", min: 0, max: 10, bars: [{ label: "X", value: 6 }] }
  expect(comparisonPoints(first, second).compatible).toBe(false)
})

test("compare des valeurs alignées et conserve une marque de masque", () => {
  const first: Visual = { kind: "matrix", title: "A", columns: ["p1"], rows: [{ label: "ligne", cells: [{ text: "4", tone: "green" }] }] }
  const second: Visual = { kind: "matrix", title: "B", columns: ["p1"], rows: [{ label: "ligne", cells: [{ text: "6", tone: "green" }] }] }
  const result = comparisonPoints(first, second)
  expect(result.compatible).toBe(true)
  expect(result.points[0]).toMatchObject({ label: "ligne · p1", before: "4", after: "6", delta: "+2" })

  const masked: Visual = { kind: "matrix", title: "C", columns: ["p1"], rows: [{ label: "ligne", cells: [{ text: "4", tone: "amber" }] }] }
  const toneChange = comparisonPoints(first, masked)
  expect(toneChange.points[0]).toMatchObject({ before: "4 · vert", after: "4 · ambre" })
})

test("détecte une liaison réécrite même quand le nombre reste identique", () => {
  const first: Visual = {
    kind: "graph", title: "A",
    nodes: [{ id: "a", label: "A", column: 0, row: 0 }, { id: "b", label: "B", column: 1, row: 0 }, { id: "c", label: "C", column: 1, row: 1 }],
    edges: [{ from: "a", to: "b", label: "x" }],
  }
  const second: Visual = { ...first, title: "B", edges: [{ from: "a", to: "c", label: "x" }] }
  const result = comparisonPoints(first, second)
  expect(result.compatible).toBe(true)
  expect(result.points.map(point => point.label)).toEqual(["Liaisons retirées", "Liaisons ajoutées"])
})
