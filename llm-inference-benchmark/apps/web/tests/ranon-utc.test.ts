/** Run dates are normalized to ISO-8601 UTC; a timestamp without an offset is refused, never guessed. */
import { describe, expect, test } from "bun:test";
import { parseRunImport, toBenchmarkRun, upsertRun } from "../src/server/runs.js";
import { createCatalogSnapshot } from "../src/domain/catalog.js";
import { ValidationError } from "../src/domain/validation.js";

const base = (runDate: unknown) => ({
  identity: {
    modelName: "kimi-k3", gpuType: "B300", numGpus: 1, maxSystemReplicas: 1,
    runtimeVersion: "vllm-v0.31.0", dataset: "unique-prompts", runtimeConfig: { tensor_parallel_size: 1 },
  },
  benchmarkTool: "vllm bench serve",
  runDate,
  metrics: [{
    concurrency: 1, ttftMs: { mean: 400, p50: 400, p95: 1000, p99: 1200 },
    itlMs: { mean: 15, p50: 15, p95: 20, p99: 25 }, requestLatencyMs: { mean: null, p50: null, p95: null, p99: null },
    requestsPerSecond: 0.1, inputTps: 800, outputTps: 1000, totalTps: 1800, outputTpsPerUserP50: 60,
    successful: 100, errored: 0, incomplete: 0, durationSeconds: 60,
  }],
});

describe("runDate normalization", () => {
  test("a bare calendar date is midnight UTC", () => {
    expect(parseRunImport(base("2026-11-01")).runDate).toBe("2026-11-01T00:00:00.000Z");
  });

  test("an explicit offset is converted to UTC", () => {
    expect(parseRunImport(base("2026-11-01T12:00:00+02:00")).runDate).toBe("2026-11-01T10:00:00.000Z");
    expect(parseRunImport(base("2026-11-01T23:30:00-05:00")).runDate).toBe("2026-11-02T04:30:00.000Z");
    expect(parseRunImport(base("2026-11-01T10:00:00.123456Z")).runDate).toBe("2026-11-01T10:00:00.123Z");
  });

  test("a timestamp without an offset is refused", () => {
    expect(() => parseRunImport(base("2026-11-01T12:00:00"))).toThrow(ValidationError);
    expect(() => parseRunImport(base("2026-11-01 12:00:00"))).toThrow(ValidationError);
    expect(() => parseRunImport(base("2026-11-01T12:00:00+0200"))).toThrow(ValidationError);
  });

  test("an impossible calendar date is refused", () => {
    expect(() => parseRunImport(base("2026-02-30"))).toThrow(ValidationError);
    expect(() => parseRunImport(base("2026-13-01"))).toThrow(ValidationError);
  });
});

describe("upsert by seven-axis identity", () => {
  test("a newer run replaces the cell and keeps its id; an older run is kept out", () => {
    const first = toBenchmarkRun(parseRunImport(base("2026-11-01")), "run-1", createCatalogSnapshot());
    const newer = toBenchmarkRun(parseRunImport(base("2026-11-03")), "run-2", createCatalogSnapshot());
    const older = toBenchmarkRun(parseRunImport(base("2026-10-01")), "run-3", createCatalogSnapshot());
    const inserted = upsertRun([], first);
    expect(inserted.outcome).toBe("inserted");
    expect(inserted.runs[0]?.id).toBe("run-1");
    const replaced = upsertRun(inserted.runs, newer);
    expect(replaced.outcome).toBe("replaced");
    expect(replaced.runs[0]?.id).toBe("run-1");
    expect(replaced.runs[0]?.runDate).toBe("2026-11-03T00:00:00.000Z");
    const kept = upsertRun(replaced.runs, older);
    expect(kept.outcome).toBe("kept-newer");
    expect(kept.runs[0]?.runDate).toBe("2026-11-03T00:00:00.000Z");
    const forced = upsertRun(replaced.runs, older, { replaceOlder: true });
    expect(forced.outcome).toBe("replaced");
    expect(forced.runs[0]?.runDate).toBe("2026-10-01T00:00:00.000Z");
  });

  test("a fixture labelled _test is marked, never silently treated as a measurement", () => {
    expect(parseRunImport(base("2026-11-01")).test).toBe(false);
    expect(parseRunImport({ ...base("2026-11-01"), _test: "fixture" }).test).toBe(true);
  });
});
