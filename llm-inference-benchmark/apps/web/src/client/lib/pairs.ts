/**
 * Dataset@rate work pairs, shared by the bench board and the progress cards.
 *
 * The vocabulary mirrors the engine's `BenchWorkItem` (step 009): a dataset
 * name and a positive integer rate. The separator is the one used by the
 * Python `format_work_list` helper, so a log summary can be read back without
 * a second grammar.
 */

export interface WorkPair {
  dataset: string;
  rate: number;
}

/** Separator between a dataset and its rate in the human summary. */
export const WORK_PAIR_SEPARATOR = " @ ";

/** Compact, stable identity for React keys and set membership. */
export function workPairKey(pair: WorkPair): string {
  return `${pair.dataset}${WORK_PAIR_SEPARATOR}${pair.rate}`;
}

/** Human label, e.g. `unique-prompts @ 8`. */
export function formatWorkPair(pair: WorkPair): string {
  return workPairKey(pair);
}

/** Human list, in the order received; `none` when empty, like the engine summary. */
export function formatWorkPairs(pairs: readonly WorkPair[] | null | undefined): string {
  if (!pairs || pairs.length === 0) return "none";
  return pairs.map(formatWorkPair).join(", ");
}

/**
 * Parse one `dataset @ rate` label. The dataset may itself contain spaces and
 * an `@`, so the last separator wins. Invalid rates yield null rather than a
 * partially formed pair.
 */
export function parseWorkPair(text: string): WorkPair | null {
  const trimmed = text.trim();
  const index = trimmed.lastIndexOf(WORK_PAIR_SEPARATOR);
  if (index <= 0) return null;
  const dataset = trimmed.slice(0, index).trim();
  const rate = Number(trimmed.slice(index + WORK_PAIR_SEPARATOR.length).trim());
  if (!dataset || !Number.isInteger(rate) || rate < 1) return null;
  return { dataset, rate };
}

/** Stable identity for a pair, usable as a Map/Set key. */
export const pairKey = workPairKey;

/** Whether two pairs designate the same dataset at the same rate. */
export function samePair(a: WorkPair, b: WorkPair): boolean {
  return a.dataset === b.dataset && a.rate === b.rate;
}

/** Remove duplicates while preserving the first occurrence order. */
export function uniqueWorkPairs(pairs: readonly WorkPair[]): WorkPair[] {
  const seen = new Set<string>();
  const result: WorkPair[] = [];
  for (const pair of pairs) {
    const key = workPairKey(pair);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(pair);
  }
  return result;
}

/** Work items still to run: the current item plus the remaining plan. */
export function pendingWork(
  current: WorkPair | null,
  remaining: readonly WorkPair[],
): WorkPair[] {
  return current ? [current, ...remaining] : [...remaining];
}

/** Fraction of the plan that is complete, in [0, 1]; a plan-less report is 0. */
export function workProgress(report: {
  completed_work: readonly WorkPair[];
  current_work: WorkPair | null;
  remaining_work: readonly WorkPair[];
}): number {
  const completed = report.completed_work.length;
  const total = completed + (report.current_work ? 1 : 0) + report.remaining_work.length;
  return total === 0 ? 0 : completed / total;
}
