/** Basket identities, coverage cells and the four-configuration limit. */
import { describe, expect, test } from "bun:test";
import { ATLAS, createCatalogSnapshot, measuredSnapshot } from "../src/domain/catalog.js";
import {
  compareIdOf, compareLabelOf, compareRowKeyOf, compareRowKeys, coverageMatrix, DEFAULT_BASKET_SIZE,
  defaultCompareEntries, deploymentForRun, deploymentForRunId, normalizeCompareIds, reanchorCompareIds,
  resolveCompareEntries,
} from "../src/domain/compare.js";
import type { BenchmarkRun, Deployment, MetricRow } from "../src/domain/types.js";

const snapshot = createCatalogSnapshot();
const catalog = snapshot.configurations ?? [];
const QWEN = ["qwen3.8-27b.bf16.vllm.v031.fi-bf16-kv", "qwen3.8-27b.fp8.vllm.v031.fi-bf16-kv", "qwen3.8-27b.nvfp4.vllm.v031.fi-bf16-kv"];
const base = (index: number): Deployment => {
  const found = catalog.find((item) => item.id === QWEN[index]);
  if (!found) throw new Error(`catalog row ${index} missing`);
  return structuredClone(found);
};
const row = (concurrency: number): MetricRow => ({
  concurrency, ttftMs: { mean: null, p50: 400, p95: 1000, p99: null }, itlMs: { mean: null, p50: 15, p95: 20, p99: null },
  requestLatencyMs: { mean: null, p50: null, p95: null, p99: null }, requestsPerSecond: 0.1,
  inputTps: 800, outputTps: 1000 * concurrency, totalTps: 800 + 1000 * concurrency,
  outputTpsPerUserP50: 60, successful: 100, errored: 0, incomplete: 0, durationSeconds: 60,
});
const runFor = (deployment: Deployment, dataset: string, metrics: MetricRow[]): BenchmarkRun => {
  const artifact = ATLAS.artifacts.find((item) => item.id === deployment.artifactId);
  if (!artifact) throw new Error("artifact missing");
  return {
    id: `run-${deployment.id}-${dataset}`, configurationId: deployment.id, benchmarkTool: "unit-test",
    runDate: "2026-11-01T00:00:00Z", metrics,
    identity: {
      modelName: artifact.slug, gpuType: "B300", numGpus: deployment.gpus, maxSystemReplicas: 1,
      runtimeVersion: "vllm-v0.31.0", dataset, runtimeConfig: {},
    },
  };
};

describe("basket identity", () => {
  test("a configuration is one basket entry regardless of dataset", () => {
    const deployment = base(0);
    expect(compareIdOf(deployment)).toBe(deployment.configurationId);
    expect(compareLabelOf(deployment, "Qwen 3.8 27B")).toContain("Qwen 3.8 27B • ");
    expect(compareLabelOf(deployment, "Qwen 3.8 27B")).toMatch(/TP\d+ • \d+x GPU$/);
    expect(compareRowKeyOf(deployment)).toBe(deployment.configurationId);
    expect(compareRowKeys([deployment, { ...deployment, workloadId: "other" }])).toEqual([deployment.configurationId]);
  });

  test("normalization trims, removes duplicates and caps at four", () => {
    const ids = catalog.slice(0, 6).map((item) => item.configurationId).filter((id): id is string => Boolean(id));
    expect(normalizeCompareIds([` ${ids[0]!} `, ids[0]!, "", ids[1]!])).toEqual([ids[0]!, ids[1]!]);
    expect(normalizeCompareIds(ids)).toHaveLength(DEFAULT_BASKET_SIZE);
    expect(normalizeCompareIds(["missing"], catalog)).toEqual([]);
    expect(normalizeCompareIds([`${ids[0]!}@unique-prompts`], catalog)).toEqual([ids[0]!]);
  });

  test("reanchoring keeps valid ids and fills from the available list", () => {
    const available = catalog.slice(0, 5);
    const ids = available.slice(0, 2).map((item) => item.configurationId).filter((id): id is string => Boolean(id));
    expect(reanchorCompareIds([ids[0]!, "gone"], available, 4)).toEqual([ids[0]!, ...available.slice(1, 4).map((item) => item.configurationId!)]);
    expect(reanchorCompareIds([], available, 2)).toHaveLength(2);
  });
});

describe("resolution and coverage", () => {
  const first = base(0);
  const second = base(1);
  const measured = measuredSnapshot([runFor(first, "unique-prompts", [row(1), row(2)]), runFor(second, "unique-prompts", [row(1)])]);

  test("a measured run resolves to a measured entry; a catalog-only id stays reference", () => {
    const entries = resolveCompareEntries(measured, [first.configurationId!, second.configurationId!, base(2).configurationId!], "unique-prompts");
    expect(entries).toHaveLength(3);
    expect(entries[0]?.deployment.evidence).toBe("measured");
    expect(entries[0]?.capacity?.highestPassingConcurrency).toBe(2);
    expect(entries[2]?.deployment.evidence).toBe("reference");
    expect(entries[2]?.capacity).toBeUndefined();
    expect(entries[2]?.dataset).toBe("unique-prompts");
  });

  test("alias datasets resolve to the canonical column, keeping the run's raw name", () => {
    const aliased = measuredSnapshot([runFor(first, "single-turn-8k", [row(1)])]);
    expect(aliased.runs?.[0]?.identity.dataset).toBe("single-turn-8k");
    const entries = resolveCompareEntries(aliased, [`${first.configurationId}@single-turn-8k`]);
    expect(entries[0]?.deployment.evidence).toBe("measured");
    expect(entries[0]?.dataset).toBe("unique-prompts");
  });

  test("a measured configuration stays reference on a column it did not run", () => {
    const measuredOnly = measuredSnapshot([runFor(first, "unique-prompts", [row(1)])]);
    const suffixed = resolveCompareEntries(measuredOnly, [`${first.configurationId}@agentic-code`]);
    expect(suffixed[0]?.deployment.evidence).toBe("reference");
    expect(suffixed[0]?.deployment.points).toEqual([]);
    expect(suffixed[0]?.dataset).toBe("agentic-code");
    expect(suffixed[0]?.capacity).toBeUndefined();
    const explicit = resolveCompareEntries(measuredOnly, [first.configurationId!], "agentic-code");
    expect(explicit[0]?.deployment.evidence).toBe("reference");
    expect(explicit[0]?.dataset).toBe("agentic-code");
  });

  test("deploymentForRun and deploymentForRunId keep catalog identity", () => {
    const run = measured.runs![0]!;
    const view = deploymentForRun(first, run);
    expect(view.id).toBe(first.id);
    expect(view.evidence).toBe("measured");
    expect(deploymentForRunId(measured, run.id)?.configurationId).toBe(first.configurationId);
    expect(deploymentForRunId(measured, "unknown")).toBeUndefined();
  });

  test("run ids preserve distinct measured knob/runtime variants of one configuration", () => {
    const firstRun = runFor(first, "unique-prompts", [row(1)]);
    const secondRun: BenchmarkRun = { ...firstRun, id: `${firstRun.id}-other`, runDate: "2026-11-02T00:00:00Z", identity: { ...firstRun.identity, runtimeVersion: "vllm-v0.32.0", runtimeConfig: { enable_prefix_caching: true } } };
    const both = measuredSnapshot([firstRun, secondRun]);
    const entries = resolveCompareEntries(both, [firstRun.id, secondRun.id], "unique-prompts");
    expect(entries).toHaveLength(2);
    expect(entries.map((entry) => entry.id)).toEqual([`run:${firstRun.id}`, `run:${secondRun.id}`]);
    expect(resolveCompareEntries(both, entries.map((e) => e.id), "unique-prompts")).toEqual(entries);
    expect(coverageMatrix(both, entries, ["unique-prompts", "agentic-code"])[0]?.[0]).toBe("measured");
    expect(entries[0]?.deployment.runId).toBe(firstRun.id);
    expect(entries[1]?.deployment.runId).toBe(secondRun.id);
    expect(entries[0]?.deployment.runConfig).not.toEqual(entries[1]?.deployment.runConfig);
    expect(resolveCompareEntries(both, [firstRun.id], "agentic-code")).toEqual([]);
  });

  test("coverage distinguishes measured, no passing level and not run", () => {
    const matrix = coverageMatrix(measured, [first, second], ["unique-prompts", "agentic-code"]);
    expect(matrix.datasets).toEqual(["unique-prompts", "agentic-code"]);
    expect(matrix[0]?.[0]).toBe("measured");
    expect(matrix[0]?.[1]).toBe("not-run");
    expect(matrix[0]?.key).toBe(first.configurationId);
    expect(matrix[0]?.label.length).toBeGreaterThan(0);
  });

  test("default entries come from the ranked configurations", () => {
    const entries = defaultCompareEntries(measured, "unique-prompts", undefined, 2);
    expect(entries).toHaveLength(2);
    expect(entries.every((entry) => entry.deployment.evidence === "measured")).toBe(true);
    expect(entries[0]?.capacity?.sustainableTpmPerGpu).toBeGreaterThan(0);
  });
});
