/** Décide si une carte peut recevoir une action de placement manuel. */
export type PlacementCandidate = {
  id?: string;
  status: string;
  execution_state: string;
  blocked: boolean;
  grid_row: number | null;
  grid_col: number | null;
  gpu_footprint?: number;
};

export type FreePlacement = { grid_row: number; grid_col: number };

const GRID_ROWS = 8;

function retainsGpus(card: PlacementCandidate): boolean {
  return (
    card.status !== "done" &&
    card.execution_state !== "failed" &&
    card.execution_state !== "cancelled" &&
    card.execution_state !== null &&
    card.grid_row !== null &&
    card.grid_col !== null
  );
}

/**
 * First cell whose full GPU block is free. Choosing an occupied cell would make
 * the server cascade (shift) an existing card, so the client must never try one.
 */
export function firstFreePlacement(
  cards: readonly PlacementCandidate[],
  footprint = 1,
  rows = GRID_ROWS,
): FreePlacement | null {
  const size = Number.isInteger(footprint) && footprint >= 1 ? footprint : 1;
  if (size > rows) return null;
  const placed = cards.filter(retainsGpus);
  const lastColumn = placed.reduce((maximum, card) => Math.max(maximum, card.grid_col ?? 0), -1);
  for (let grid_col = 0; grid_col <= lastColumn + 1; grid_col += 1) {
    for (let grid_row = 0; grid_row + size <= rows; grid_row += 1) {
      const conflict = placed.some((card) => {
        if (card.grid_col !== grid_col) return false;
        const otherRow = card.grid_row ?? 0;
        const otherSize = Number.isInteger(card.gpu_footprint) && (card.gpu_footprint ?? 0) >= 1 ? card.gpu_footprint! : 1;
        return grid_row < otherRow + otherSize && otherRow < grid_row + size;
      });
      if (!conflict) return { grid_row, grid_col };
    }
  }
  return null;
}

export function needsPlacement(card: PlacementCandidate): boolean {
  return (
    card.status !== "done" &&
    card.execution_state === "pending" &&
    !card.blocked &&
    (card.grid_row === null || card.grid_col === null)
  );
}
