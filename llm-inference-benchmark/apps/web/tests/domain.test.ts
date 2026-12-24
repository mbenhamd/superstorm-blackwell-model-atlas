/**
 * Domain arithmetic and the catalog snapshot. The catalog rows are reference facts
 * pinned from the atlas; the metric rows below are hand-written inputs for the
 * calculations under test, never measurements.
 */
import { describe, expect, test } from "bun:test";
import { ATLAS, createCatalogSnapshot, measuredSnapshot, parseMetricRow } from "../src/domain/catalog.js";
import {
  capacity, composite, DEFAULT_SLO, findMaxSustainableConcurrency, nominalTtftCeilingMs,
  percentile, rank, safeCsv, SLO_PRESETS, sweepCapacity, tieBand, ttftCeilingMs,
} from "../src/domain/metrics.js";
import { ConflictError, gpuFootprint, parseDatasets, transitionExperiment, ValidationError } from "../src/domain/validation.js";
import type { BenchmarkRun, Deployment, Experiment, MetricRow } from "../src/domain/types.js";

const snapshot = createCatalogSnapshot();
const stats = (p50: number | null, p95: number | null) => ({ mean: null, p50, p95, p99: null });
const row = (concurrency: number, overrides: Partial<MetricRow> = {}): MetricRow => ({
  concurrency,
  ttftMs: stats(400, 1000), itlMs: stats(15, 20), requestLatencyMs: stats(null, null),
  requestsPerSecond: 0.1, inputTps: 800, outputTps: 1000 * concurrency, totalTps: 800 + 1000 * concurrency,
  outputTpsPerUserP50: 60, successful: 100, errored: 0, incomplete: 0, durationSeconds: 60,
  ...overrides,
});
const failing = (concurrency: number): MetricRow => row(concurrency, { itlMs: stats(20, 30) });
const base = (): Deployment => {
  const found = snapshot.configurations?.find((item) => item.id === "qwen3.8-27b.bf16.vllm.v031.fi-bf16-kv");
  if (!found) throw new Error("catalog configuration missing");
  return structuredClone(found);
};
const runFor = (configuration: Deployment, metrics: MetricRow[], dataset = "unique-prompts"): BenchmarkRun => {
  const artifact = ATLAS.artifacts.find((item) => item.id === configuration.artifactId);
  if (!artifact) throw new Error("artifact missing");
  return {
    id: `run-${configuration.id}-${dataset}`, configurationId: configuration.id, benchmarkTool: "unit-test",
    runDate: "2026-11-01T00:00:00Z", metrics,
    identity: {
      modelName: artifact.slug, gpuType: "B300", numGpus: configuration.gpus, maxSystemReplicas: 1,
      runtimeVersion: "vllm-v0.31.0", dataset, runtimeConfig: {},
    },
  };
};

describe("catalog snapshot", () => {
  test("GPU footprints accept real multi-GPU and non-power-of-two allocations", () => {
    expect(gpuFootprint(16)).toBe(16);
    expect(gpuFootprint(6)).toBe(6);
    expect(gpuFootprint(32)).toBe(32);
    expect(() => gpuFootprint(2_147_483_648)).toThrow(ValidationError);
  });
  test("pins 12 models, 9 workloads and 54 reference configurations, with no measured row", () => {
    expect(snapshot.models).toHaveLength(12);
    expect(snapshot.workloads).toHaveLength(9);
    expect(snapshot.configurations).toHaveLength(54);
    expect(snapshot.deployments).toHaveLength(0);
    expect(snapshot.configurations?.every((item) => item.evidence === "reference" && item.points.length === 0)).toBe(true);
    expect(snapshot.configurations?.every((item) => item.command.length > 0)).toBe(true);
  });

  test("launch commands pin the resolved vLLM revision without duplicating an explicit one", () => {
    const catalog = snapshot.configurations!;
    const pinned = catalog.find((item) => item.runtime === "vLLM" && item.artifactRevision !== "not recorded" &&
      !item.engineArgs.some((arg) => arg === "--revision" || arg.startsWith("--revision=")));
    expect(pinned).toBeDefined();
    expect(pinned!.command).toContain("--revision");
    expect(pinned!.command).toContain(pinned!.artifactRevision);
    const explicit = catalog.find((item) => item.runtime === "vLLM" && item.engineArgs.some((arg) => arg === "--revision" || arg.startsWith("--revision=")));
    expect(explicit).toBeDefined();
    expect(explicit!.command.match(/--revision(?=\s|=)/g)).toHaveLength(1);
    const sglang = catalog.find((item) => item.runtime === "SGLang" && item.artifactRevision !== "not recorded" &&
      !item.engineArgs.some((arg) => arg === "--revision" || arg.startsWith("--revision=")));
    expect(sglang).toBeDefined();
    expect(sglang!.command).not.toContain("--revision");
  });

  test("a measured run adds exactly one measured deployment and leaves the catalog intact", () => {
    const measured = measuredSnapshot([runFor(base(), [row(1), row(2)])]);
    expect(measured.deployments).toHaveLength(1);
    expect(measured.deployments[0]?.evidence).toBe("measured");
    expect(measured.configurations).toHaveLength(54);
    expect(measured.runs).toHaveLength(1);
  });
});

describe("SLO arithmetic", () => {
  test("nearest-rank percentile and the prefill ceiling", () => {
    expect(percentile([], 0.95)).toBeNull();
    expect(percentile([10, 20, 30, 40], 0.5)).toBe(20);
    expect(percentile([10, 20, 30, 40], 0.95)).toBe(40);
    expect(() => percentile([1], 1.1)).toThrow(RangeError);
    expect(ttftCeilingMs(8000, DEFAULT_SLO)).toBeCloseTo(6153.846, 3);
    expect(ttftCeilingMs(null, DEFAULT_SLO)).toBeNull();
    expect(nominalTtftCeilingMs({ inputTokens: 8000, turns: 1, sharedPrefixes: null }, DEFAULT_SLO)).toBeCloseTo(6153.846, 3);
    expect(nominalTtftCeilingMs({ inputTokens: 8000, turns: 8, sharedPrefixes: null }, DEFAULT_SLO)).toBeNull();
  });

  test("a level passes only when TTFT p95, ITL p95 and the minimum success rate all hold", () => {
    expect(sweepCapacity([row(1)], 1).selectedPoint?.passes).toBe(true);
    expect(sweepCapacity([failing(1)], 1).points[0]?.passes).toBe(false);
    expect(sweepCapacity([row(1, { successful: 90, errored: 10 })], 1).points[0]?.failures).toEqual(["SUCCESS_RATE"]);
    expect(sweepCapacity([row(1, { successful: 99, incomplete: 1 })], 1).points[0]?.passes).toBe(true);
    expect(sweepCapacity([row(1, { successful: 98, incomplete: 2 })], 1).points[0]?.passes).toBe(false);
    expect(sweepCapacity([row(1, { successful: 100, incomplete: -1 })], 1).points[0]?.passes).toBe(false);
    expect(ttftCeilingMs(66_000, DEFAULT_SLO)).toBe(10_000);
    expect(ttftCeilingMs(66_000, { ...DEFAULT_SLO, maxTtftMs: 0 })).toBeNull();
    expect(ttftCeilingMs(66_000, { ...DEFAULT_SLO, maxTtftMs: undefined })).toBe(10_000);
    expect(sweepCapacity([row(1, { successful: 0, errored: 10 })], 1).points[0]?.passes).toBe(false);
    expect(sweepCapacity([row(1, { ttftMs: stats(400, 9000) })], 1).points[0]?.passes).toBe(false);
    expect(sweepCapacity([row(1, { ttftMs: stats(400, null) })], 1).points[0]?.passes).toBe(false);
  });

  test("C_max keeps the last passing level before two consecutive failures", () => {
    expect(findMaxSustainableConcurrency([row(1), failing(2), row(3), failing(4), failing(5)])).toBe(3);
    expect(findMaxSustainableConcurrency([row(1), row(2), failing(3)])).toBe(2);
    expect(findMaxSustainableConcurrency([failing(1)])).toBeNull();
    expect(findMaxSustainableConcurrency([failing(1), row(2), row(4)])).toBe(4);
    expect(findMaxSustainableConcurrency([])).toBeNull();
    expect(findMaxSustainableConcurrency([row(4), row(2), row(1)])).toBe(4);
    expect(findMaxSustainableConcurrency([failing(2), row(1), failing(4), row(8)])).toBe(1);
    const repeated = sweepCapacity([failing(2), row(2, { outputTps: 125 })], 1);
    expect(repeated.selectedPoint?.passes).toBe(true);
    expect(repeated.selectedPoint?.outputTps).toBe(125);
  });

  test("capacity uses total tokens at C_max, margin and participating GPUs", () => {
    const measured = measuredSnapshot([runFor(base(), [row(1), row(2), failing(3), failing(4)])]);
    const deployment = measured.deployments[0]!;
    const capacityValue = capacity(deployment);
    expect(capacityValue.highestPassingConcurrency).toBe(2);
    expect(capacityValue.passingLevels).toBe(2);
    expect(capacityValue.totalLevels).toBe(4);
    expect(capacityValue.capacityTpsPerGpu).toBeCloseTo(2000 * 0.8, 6);
    expect(capacityValue.sustainableTpmPerGpu).toBeCloseTo((800 + 2000) * 0.8 * 60, 6);
    expect(capacityValue.sustainableOutputTpmPerGpu).toBeCloseTo(2000 * 0.8 * 60, 6);
  });

  test("rank lists every configuration and only measured rows carry a capacity", () => {
    const rows = rank(measuredSnapshot([runFor(base(), [row(1), row(2)])]), "unique-prompts");
    expect(rows).toHaveLength(54);
    expect(rows.filter((item) => item.deployment.evidence === "measured")).toHaveLength(1);
    expect(rows.find((item) => item.deployment.evidence === "measured")?.capacity.highestPassingConcurrency).toBe(2);
  });

  test("tie band, composite coverage and CSV escaping", () => {
    expect(tieBand(100, 102)).toBe("tie");
    expect(tieBand(100, 120)).toBe("b");
    expect(tieBand(null, 1)).toBeNull();
    expect(composite(null)).toEqual({ score: null, coverage: 0 });
    const evaluation = { id: "e", suiteId: "s", revision: "r", dimensions: { a: 80, b: 60 }, weights: { a: 1, b: 1 }, sampleCount: 2, evidence: "measured" as const, artifactRevision: "r" };
    expect(composite(evaluation)).toEqual({ score: 70, coverage: 1 });
    expect(composite({ ...evaluation, dimensions: { a: 80, b: null } })).toEqual({ score: null, coverage: 0.5 });
    expect(safeCsv([["=cmd", 1], ['a"b', null]])).toBe('"\'=cmd","1"\r\n"a""b",""');
  });

  test("metric rows reject a total that is not input + output", () => {
    expect(() => parseMetricRow({ ...row(1), totalTps: 999 })).toThrow(ValidationError);
    expect(parseMetricRow(row(1)).totalTps).toBe(1800);
  });
});

describe("board validation", () => {
  const experiment: Experiment = {
    id: "exp-1", name: "Qwen test", deploymentId: "qwen3.8-27b.bf16.vllm.v031.fi-bf16-kv",
    datasets: ["unique-prompts"], status: "Backlog", priority: "Normal", scheduledDate: "2026-11-20",
    owner: "AI Engineering", notes: "", blockedReason: null, version: 1, createdAt: "2026-11-01T00:00:00Z",
  };
  test("dataset validation keeps catalog names and rejects unknown ones", () => {
    expect(parseDatasets(["unique-prompts"], snapshot, "unique-prompts")).toEqual(["unique-prompts"]);
    expect(() => parseDatasets(["not-a-workload"], snapshot, "unique-prompts")).toThrow(ValidationError);
    expect(() => parseDatasets([], snapshot, "unique-prompts")).toThrow(ValidationError);
  });
  test("transitions are versioned and refuse an illegal move", () => {
    const scheduled = transitionExperiment(experiment, "Scheduled", 1);
    expect(scheduled).toMatchObject({ status: "Scheduled", version: 2 });
    expect(() => transitionExperiment(experiment, "Complete", 1)).toThrow(ValidationError);
    expect(() => transitionExperiment(experiment, "Scheduled", 2)).toThrow(ConflictError);
  });
});
