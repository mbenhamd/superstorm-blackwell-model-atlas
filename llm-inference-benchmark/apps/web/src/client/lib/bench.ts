/**
 * Progress vocabulary shared by the bench board, the card log tail and the
 * progress cards. This is the TypeScript twin of the engine's step 009
 * `BenchProgressStage` / `BENCH_PROGRESS_SEQUENCE`; the marker and stage
 * strings must stay byte-identical to the Python values.
 */

export const BENCH_PROGRESS_SEQUENCE = [
  "deploying",
  "awaiting-route",
  "preparing",
  "dataset",
  "benchmarking",
  "grading",
  "persisting",
  "garaging",
] as const;

export type BenchProgressStage = (typeof BENCH_PROGRESS_SEQUENCE)[number];

/** Sentinelle machine entre le résumé humain et le JSON, espaces compris. */
export const BENCH_PROGRESS_MARKER = " ||bench-progress|| ";

export interface BenchWorkItem {
  dataset: string;
  rate: number;
}

/** Dernier état connu du banc, tel que persisté sur la carte. */
export interface BenchProgressReport {
  stage: BenchProgressStage;
  detail: string;
  completed_work: BenchWorkItem[];
  current_work: BenchWorkItem | null;
  remaining_work: BenchWorkItem[];
  reported_at: string;
}

export const BENCH_STAGE_LABELS: Record<BenchProgressStage, string> = {
  deploying: "Deploying",
  "awaiting-route": "Awaiting route",
  preparing: "Preparing",
  dataset: "Dataset",
  benchmarking: "Benchmarking",
  grading: "Grading",
  persisting: "Persisting",
  garaging: "Garaging",
};

export const TERMINAL_BENCH_STAGES: readonly BenchProgressStage[] = ["persisting", "garaging"];

export function isBenchProgressStage(value: unknown): value is BenchProgressStage {
  return typeof value === "string" && (BENCH_PROGRESS_SEQUENCE as readonly string[]).includes(value);
}

export function stageLabel(stage: BenchProgressStage): string {
  return BENCH_STAGE_LABELS[stage];
}

export function stageIndex(stage: BenchProgressStage): number {
  return BENCH_PROGRESS_SEQUENCE.indexOf(stage);
}

export function isTerminalStage(stage: BenchProgressStage): boolean {
  return TERMINAL_BENCH_STAGES.includes(stage);
}

/** Zero-based position in the sequence, clamped; unknown stages are -1. */
export function stageNumber(stage: BenchProgressStage): number {
  return stageIndex(stage) + 1;
}

/** Fraction of the eight stages reached, in [0, 1]. */
export function stageProgress(stage: BenchProgressStage): number {
  const index = stageIndex(stage);
  return index < 0 ? 0 : (index + 1) / BENCH_PROGRESS_SEQUENCE.length;
}

function parseWorkItem(value: unknown): BenchWorkItem | null {
  if (typeof value !== "object" || value === null) return null;
  const item = value as Record<string, unknown>;
  if (typeof item.dataset !== "string" || !item.dataset) return null;
  if (typeof item.rate !== "number" || !Number.isInteger(item.rate) || item.rate < 1) return null;
  return { dataset: item.dataset, rate: item.rate };
}

function parseWorkItems(value: unknown): BenchWorkItem[] {
  if (!Array.isArray(value)) return [];
  return value.map(parseWorkItem).filter((item): item is BenchWorkItem => item !== null);
}

/**
 * Validate the JSON payload of a progress line. Extra keys are ignored, like
 * the Python model's frozen report is read by the scheduler. A malformed
 * stage or a missing timestamp returns null; the caller keeps the last good
 * report instead of showing a half-parsed one.
 */
export function parseBenchProgressReport(value: unknown): BenchProgressReport | null {
  if (typeof value !== "object" || value === null) return null;
  const report = value as Record<string, unknown>;
  if (!isBenchProgressStage(report.stage)) return null;
  if (typeof report.reported_at !== "string" || !report.reported_at) return null;
  const current = report.current_work === null || report.current_work === undefined
    ? null
    : parseWorkItem(report.current_work);
  if (report.current_work !== null && report.current_work !== undefined && current === null) return null;
  return {
    stage: report.stage,
    detail: typeof report.detail === "string" ? report.detail : "",
    completed_work: parseWorkItems(report.completed_work),
    current_work: current,
    remaining_work: parseWorkItems(report.remaining_work),
    reported_at: report.reported_at,
  };
}

/**
 * Read one `summary ||bench-progress|| {json}` log line. The human summary is
 * intentionally ignored; only the machine payload is decoded.
 */
export function parseBenchProgressLine(line: string): BenchProgressReport | null {
  const marker = line.lastIndexOf(BENCH_PROGRESS_MARKER);
  if (marker < 0) return null;
  const payload = line.slice(marker + BENCH_PROGRESS_MARKER.length).trim();
  if (!payload) return null;
  try {
    return parseBenchProgressReport(JSON.parse(payload));
  } catch {
    return null;
  }
}

/** Last decodable report in a log tail, or null when no complete line exists. */
export function latestBenchProgress(text: string): BenchProgressReport | null {
  const lines = text.split(/\r?\n/);
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const report = parseBenchProgressLine(lines[index] ?? "");
    if (report) return report;
  }
  return null;
}

/** Human work label used by the progress summary, e.g. `unique-prompts @ 8`. */
export function workLabel(item: BenchWorkItem): string {
  return `${item.dataset} @ ${item.rate}`;
}

/** Completed / current / remaining summary matching the engine's log line. */
export function progressSummary(report: BenchProgressReport): string {
  const head = `${report.stage} ${report.detail.split(/\r?\n/).join(" ")}`.trim();
  if (!report.completed_work.length && report.current_work === null && !report.remaining_work.length) {
    return head;
  }
  const completed = report.completed_work.map(workLabel).join(", ") || "none";
  const current = report.current_work ? workLabel(report.current_work) : "none";
  const remaining = report.remaining_work.map(workLabel).join(", ") || "none";
  return `${head} | completed: ${completed} | current: ${current} | remaining: ${remaining}`;
}
