import { describe, expect, test } from "bun:test";
import { firstFreePlacement, needsPlacement, type PlacementCandidate } from "../src/client/pages/bench-placement.js";

const card = (overrides: Partial<PlacementCandidate> = {}): PlacementCandidate => ({
  status: "scheduled",
  execution_state: "pending",
  blocked: false,
  grid_row: null,
  grid_col: null,
  ...overrides,
});

describe("needsPlacement", () => {
  test("offers placement for a pending unplaced card", () => {
    expect(needsPlacement(card())).toBe(true);
    expect(needsPlacement(card({ grid_row: 0 }))).toBe(true);
    expect(needsPlacement(card({ grid_col: 0 }))).toBe(true);
  });

  test("does not offer placement for a placed or blocked card", () => {
    expect(needsPlacement(card({ grid_row: 0, grid_col: 0 }))).toBe(false);
    expect(needsPlacement(card({ blocked: true }))).toBe(false);
  });

  test("does not offer placement for an active or terminal card", () => {
    expect(needsPlacement(card({ execution_state: "deploying" }))).toBe(false);
    expect(needsPlacement(card({ execution_state: "benching" }))).toBe(false);
    expect(needsPlacement(card({ execution_state: "failed" }))).toBe(false);
    expect(needsPlacement(card({ execution_state: "cancelled" }))).toBe(false);
    expect(needsPlacement(card({ status: "done" }))).toBe(false);
  });
});


describe("firstFreePlacement", () => {
  test("never targets a cell occupied by another card", () => {
    expect(firstFreePlacement([card({ grid_row: 0, grid_col: 0 })]))?.toEqual({ grid_row: 1, grid_col: 0 });
    expect(firstFreePlacement([
      card({ grid_row: 0, grid_col: 0 }),
      card({ grid_row: 1, grid_col: 0 }),
    ]))?.toEqual({ grid_row: 2, grid_col: 0 });
  });

  test("respects the multi-row footprint and skips a full column", () => {
    const twoRows = card({ grid_row: 0, grid_col: 0, gpu_footprint: 2 });
    expect(firstFreePlacement([twoRows], 2))?.toEqual({ grid_row: 2, grid_col: 0 });
    expect(firstFreePlacement([twoRows], 7))?.toEqual({ grid_row: 0, grid_col: 1 });
    const full = Array.from({ length: 8 }, (_, row) => card({ grid_row: row, grid_col: 0 }));
    expect(firstFreePlacement(full))?.toEqual({ grid_row: 0, grid_col: 1 });
  });

  test("ignores terminal cards and reports an impossible footprint", () => {
    expect(firstFreePlacement([card({ status: "done", grid_row: 0, grid_col: 0 })]))?.toEqual({ grid_row: 0, grid_col: 0 });
    expect(firstFreePlacement([], 9)).toBeNull();
  });
});
