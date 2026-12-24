/** The authoritative adapter is measured-only: it reads experiments/metrics, folds dataset names, and attaches runs. */
import { describe, expect, test } from "bun:test";
import { allocationLabel } from "../src/client/lib/display.js";
import { ATLAS, applyRuns, createCatalogSnapshot } from "../src/domain/catalog.js";
import {
  configurationIdOf, detectDialect, readAuthoritativeRuns, readAuthoritativeSnapshot,
  type Queryable,
} from "../src/server/authoritative.js";
import type { BenchmarkRun, MetricRow, RunIdentity } from "../src/domain/types.js";
import { setupStandings } from "../src/domain/setups.js";
import { engineVerdict } from "../src/client/components/app/engine-data.js";
import { rank, sweepCapacity } from "../src/domain/metrics.js";

const snapshot = createCatalogSnapshot();
const qwen = (snapshot.configurations ?? []).find((item) => item.id === "qwen3.8-27b.bf16.vllm.v031.fi-bf16-kv")!;
const slug = ATLAS.artifacts.find((item) => item.id === qwen.artifactId)!.slug;
const narrow = { ...snapshot, configurations: [qwen] };

const identity: RunIdentity = {
  modelName: slug, gpuType: "NVIDIA B300", numGpus: qwen.gpus, maxSystemReplicas: 1,
  runtimeVersion: "vllm-v0.31.0", dataset: "unique-prompts", runtimeConfig: {},
};
const metric = {
  experiment_id: "11111111-1111-1111-1111-111111111111", concurrency: 4,
  ttft_ms: { mean: 400, p50: 400, p95: 1000, p99: 1200 },
  itl_ms: { mean: 15, p50: 15, p95: 20, p99: 25 },
  request_latency_ms: { mean: null, p50: null, p95: null, p99: null },
  goodput: 0, requests_per_second: 0.1, input_tps: 800, output_tps: 4000, total_tps: 4800,
  output_tps_per_user_p50: 60, successful: 100, errored: 0, incomplete: 0, duration_seconds: 60,
};
const experiment = {
  id: "11111111-1111-1111-1111-111111111111", model_name: slug, gpu_type: "NVIDIA B300",
  num_gpus: qwen.gpus, max_system_replicas: 1, runtime_version: "vllm-v0.31.0",
  dataset: "single-turn-8k", runtime_config: {}, benchmark_tool: "vllm bench serve",
  run_date: new Date("2026-11-01T10:00:00Z"), system_config: null,
};
const fake = (
  rows: Record<string, unknown>[],
  metricColumns: string[] = ["successful_requests", "input_tokens_per_sec"],
  metricRows: Record<string, unknown>[] = [metric],
  capability = false,
): Queryable => ({
  async query<Row extends Record<string, unknown>>(text: string) {
    if (text.includes("pg_catalog.pg_attribute")) {
      const columns = metricColumns.map((column_name) => ({ table_name: "metrics", column_name }));
      if (capability) columns.push({ table_name: "experiments", column_name: "capability" });
      return { rows: columns as unknown as Row[] };
    }
    if (capability) expect(text).toContain("capability = 'generation'");
    if (text.includes("FROM experiments")) return { rows: rows as unknown as Row[] };
    if (text.includes("FROM metrics")) return { rows: metricRows as unknown as Row[] };
    throw new Error(`unexpected query: ${text.slice(0, 40)}`);
  },
});

describe("dialect detection", () => {
  test("the engine's metric columns select the authoritative dialect", async () => {
    expect(await detectDialect(fake([]))).toBe("authoritative");
    expect(await detectDialect(fake([], ["input_tokens_per_second", "successful"]))).toBe("poc");
    await expect(detectDialect(fake([], []))).rejects.toThrow("Unrecognized metrics schema");
    await expect(readAuthoritativeRuns(fake([], ["generation_metrics", "input_tokens_per_sec"]))).rejects.toThrow("verified mapping");
  });
});

describe("configuration attachment", () => {
  test("the explicit id wins; otherwise the seven-axis identity must match exactly one row", () => {
    // The real catalog has two qwen bf16 vLLM rows (baseline and a fixture-knob row): the bare identity is ambiguous.
    expect(configurationIdOf(identity, snapshot)).toBeNull();
    expect(configurationIdOf(identity, snapshot, qwen.id)).toBe(qwen.id);
    expect(configurationIdOf(identity, narrow)).toBe(qwen.id);
    expect(configurationIdOf({ ...identity, modelName: "unknown" }, snapshot)).toBeNull();
  });
});

const measuredMetric = (outputTps: number): MetricRow => ({
  concurrency: 1,
  ttftMs: { mean: 10, p50: 10, p95: 20, p99: 25 },
  itlMs: { mean: 2, p50: 2, p95: 4, p99: 5 },
  requestLatencyMs: { mean: null, p50: null, p95: null, p99: null },
  requestsPerSecond: 1, inputTps: 100, outputTps, totalTps: 100 + outputTps,
  outputTpsPerUserP50: 50, successful: 1, errored: 0, incomplete: 0, durationSeconds: 1,
});
const run = (id: string, sourceDataset: string, runDate: string, outputTps: number): BenchmarkRun => ({
  id, identity: { ...identity, dataset: "agentic-code-long" }, configurationId: qwen.id,
  sourceDataset, benchmarkTool: "guidellm", runDate, metrics: [measuredMetric(outputTps)],
});

describe("authoritative runs", () => {
  test("dataset names fold onto console workloads and the GPU type stays as recorded", async () => {
    const runs = await readAuthoritativeRuns(fake([experiment]), narrow);
    expect(runs).toHaveLength(1);
    expect(runs[0]?.configurationId).toBe(qwen.id);
    expect(runs[0]?.identity.dataset).toBe("unique-prompts");
    expect(runs[0]?.identity.gpuType).toBe("NVIDIA B300");
    expect(runs[0]?.runDate).toBe("2026-11-01T10:00:00.000Z");
    expect(runs[0]?.metrics).toHaveLength(1);
    expect(runs[0]?.metrics[0]?.concurrency).toBe(4);
    expect(runs[0]?.metrics[0]?.totalTps).toBe(4800);
    expect(runs[0]?.metrics[0]?.goodput).toBe(0);
  });

  test("a run that cannot be attached keeps a null configuration and creates no measured row", async () => {
    const stranger = { ...experiment, model_name: "unknown-artifact" };
    const runs = await readAuthoritativeRuns(fake([stranger]), snapshot);
    expect(runs[0]?.configurationId).toBeNull();
    const measured = await readAuthoritativeSnapshot(fake([stranger]), snapshot);
    expect(measured.deployments).toEqual([]);
  });

  test("a malformed identity stays visible instead of hiding the whole snapshot", async () => {
    const malformed = { ...experiment, id: "22222222-2222-2222-2222-222222222222", model_name: "Kimi-K3", runtime_version: "vllm-rocm-aiter-v0.8.1" };
    const malformedMetric = { ...metric, experiment_id: malformed.id };
    const measured = await readAuthoritativeSnapshot(fake([experiment, malformed], undefined, [metric, malformedMetric]), narrow);
    expect(measured.runs).toHaveLength(2);
    expect(measured.runs?.[0]?.configurationId).toBe(qwen.id);
    const rejected = measured.runs?.find((item) => item.id === malformed.id);
    expect(rejected?.configurationId).toBeNull();
    expect(rejected?.identity.modelName).toBe("Kimi-K3");
    expect(rejected?.identity.runtimeVersion).toBe("vllm-rocm-aiter-v0.8.1");
    expect(rejected?.identityWarning).toBeTruthy();
    expect(allocationLabel(rejected!)).toBe(`NVIDIA B300 × ${qwen.gpus} · 1 replica`);
    expect(rejected?.metrics).toHaveLength(1);
    expect(measured.deployments.filter((item) => item.evidence === "measured")).toHaveLength(1);
  });

  test("a newer quality evaluation never replaces a performance run", () => {
    const applied = applyRuns(narrow, [
      run("perf", "agentic-code-long-v3", "2026-11-01T10:00:00Z", 4000),
      run("eval", "agentic-code-long-v3-eval", "2026-11-02T10:00:00Z", 9999),
    ]);

    const measured = applied.deployments.filter((item) => item.evidence === "measured");
    expect(measured).toHaveLength(1);
    expect(measured[0]?.runId).toBe("perf");
    expect(measured[0]?.points[0]?.outputTps).toBe(4000);
    expect((applied.runs ?? []).map((item) => item.id)).toEqual(["perf", "eval"]);
  });

  test("the observed weights revision stays visible next to the catalog match", async () => {
    const revision = "ff62230e1c990bdf05bbf6efa1c73fefe094ebf4";
    const withRevision = { ...experiment, system_config: { extra_args: { campaign_revision: revision } } };
    const runs = await readAuthoritativeRuns(fake([withRevision]), narrow);
    expect(runs[0]?.sourceRevision).toBe(revision);
  });

  test("native launch revisions and repositories must agree with the catalog before ranking", async () => {
    const read = async (system_config: Record<string, unknown>) =>
      (await readAuthoritativeRuns(fake([{ ...experiment, system_config }]), narrow))[0]!;
    const matching = { model: qwen.exportHfId, extra_args: { revision: qwen.artifactRevision } };
    expect((await read(matching)).configurationId).toBe(qwen.id);
    expect((await read(matching)).sourceRevision).toBe(qwen.artifactRevision);
    expect((await read({ ...matching, model: "another/export" })).configurationId).toBeNull();
    expect((await read({ ...matching, campaign_revision: "0".repeat(40) })).configurationId).toBeNull();
    expect((await read({ revision: "0".repeat(40) })).configurationId).toBeNull();
  });

  test("native pins disambiguate exports without rewriting runtime identity", async () => {
    const other = { ...qwen, id: "other", configurationId: "other", artifactRevision: "0".repeat(40) };
    const catalog = { ...snapshot, configurations: [other, qwen] };
    const runtime_config = { revision: null, model_revision: "  " };
    const system_config = { model: qwen.exportHfId.toLowerCase(), hf_id: qwen.exportHfId, extra_args: { revision: qwen.artifactRevision } };
    const data = await readAuthoritativeSnapshot(fake([{ ...experiment, runtime_config, system_config }]), catalog);
    expect(data.runs?.[0]?.identity.runtimeConfig).toEqual(runtime_config);
    expect(data.runs?.[0]?.configurationId).toBe(qwen.id);
    expect(data.deployments.map((item) => item.configurationId)).toEqual([qwen.id]);
    const [runtime] = await readAuthoritativeRuns(fake([{ ...experiment, runtime_config: { revision: other.artifactRevision } }]), catalog);
    expect(runtime?.sourceRevision).toBe(other.artifactRevision);
    expect(runtime?.configurationId).toBe(other.id);
  });

  test("conflicting runtime and campaign pins are visible even outside the catalog", async () => {
    const runtime_config = { revision: "0".repeat(40) };
    const system_config = { extra_args: { campaign_revision: qwen.artifactRevision } };
    const [row] = await readAuthoritativeRuns(fake([{ ...experiment, gpu_type: "AMD MI355X", runtime_config, system_config }]), narrow);
    expect(row?.configurationId).toBeNull();
    expect(row?.sourceRevision).toBeUndefined();
    expect(row?.identityWarning).toContain("conflicts");
  });

  test("invalid allocation counts cannot enter per-GPU calculations", async () => {
    for (const field of ["num_gpus", "max_system_replicas"]) {
      for (const n of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
        await expect(readAuthoritativeRuns(fake([{ ...experiment, [field]: n }]), narrow)).rejects.toThrow(field);
      }
    }
  });

  test("a matched run becomes exactly one measured deployment", async () => {
    const measured = await readAuthoritativeSnapshot(fake([experiment]), narrow);
    expect(measured.deployments).toHaveLength(1);
    expect(measured.deployments[0]?.id).toBe(qwen.id);
    expect(measured.deployments[0]?.evidence).toBe("measured");
    expect(measured.deployments[0]?.points).toHaveLength(1);
    expect(measured.deployments[0]?.points[0]?.outputTps).toBe(4000);
  });
});

describe("generation measurements", () => {
  const columns = ["raw_results", "experiment_id", "concurrency", "generation_metrics", "input_tokens_per_sec", "requests_per_second",
    "request_latency_ms", "successful_requests", "errored_requests", "incomplete_requests", "duration_s"];
  const payload = { ttft_ms: { p50: 0 }, itl_ms: metric.itl_ms, output_tokens_per_sec: 350, total_tokens_per_sec: 1150 };
  const generation = (generation_metrics: unknown) => fake([experiment], columns, [{ ...metric, generation_metrics }], true);

  test("selects only generation and preserves missing values and measured zeroes", async () => {
    const db = generation(payload);
    expect(await detectDialect(db)).toBe("generation");
    const runs = await readAuthoritativeRuns(db, narrow);
    expect(runs[0]?.metrics[0]).toMatchObject({
      goodput: null, ttftMs: { p50: 0, p95: null }, inputTps: 800, outputTps: 350, totalTps: 1150, outputTpsPerUserP50: null,
    });
    const withZero = await readAuthoritativeRuns(generation({ ...payload, output_tok_s_per_user_p50: 0 }));
    expect(withZero[0]?.metrics[0]?.outputTpsPerUserP50).toBe(0);
  });

  test("measured server telemetry preserves zero, missing fields and units", async () => {
    const [run] = await readAuthoritativeRuns(generation({ ...payload, prefix_cache_hit_rate: 0, spec_decode_mean_acceptance_length: 2.5 }));
    expect(run!.metrics[0]).toMatchObject({ prefixCacheHitRate: 0, specDecodeMeanAcceptanceLength: 2.5 });
    const [missing] = await readAuthoritativeRuns(generation(payload));
    expect(missing!.metrics[0]?.prefixCacheHitRate).toBeUndefined();
    await expect(readAuthoritativeRuns(generation({ ...payload, prefix_cache_hit_rate: 20 }))).rejects.toThrow("fraction");
    await expect(readAuthoritativeRuns(generation({ ...payload, spec_decode_mean_acceptance_length: -1 }))).rejects.toThrow("measurement");
  });

  test("sparse v7 levels stay visible without manufacturing latency, throughput or capacity", async () => {
    const [run] = await readAuthoritativeRuns(generation({}));
    expect(run!.metrics[0]).toMatchObject({
      ttftMs: { p95: null }, itlMs: { p95: null }, totalTps: null, outputTps: null,
    });
    const sparse = sweepCapacity(run!.metrics, 2);
    expect(sparse.passingLevels).toBe(0);
    expect(sparse.rawPeakTpsPerGpu).toBeNull();
    const [timed] = await readAuthoritativeRuns(generation({ ttft_ms: metric.ttft_ms, itl_ms: metric.itl_ms, prompt_tokens_mean: 8000 }));
    const cap = sweepCapacity(timed!.metrics, 2);
    expect(cap.passingLevels).toBe(1);
    expect(cap.sustainableTpmPerGpu).toBeNull();
    expect(cap.deploymentOutputTpm).toBeNull();
    expect(cap.deploymentInputTpm).toBeGreaterThan(0);
    const [zero] = await readAuthoritativeRuns(generation({ output_tokens_per_sec: 0 }));
    expect(sweepCapacity(zero!.metrics, 2).rawPeakTpsPerGpu).toBe(0);
  });

  test("v7 uses the measured mean across unequal windows and never substitutes the rate ratio", async () => {
    const read = async (prompt_tokens_mean?: number, prompt_mean?: number) => {
      const generation_metrics = { ...payload, ttft_ms: { p95: 1000 }, prompt_tokens_mean };
      const row = { ...metric, generation_metrics, prompt_mean, requests_per_second: 1.2, input_tps: 2000 };
      const [run] = await readAuthoritativeRuns(fake([experiment], columns, [row], true), narrow);
      return sweepCapacity(run!.metrics, 2);
    };
    const recorded = await read(1000, 9000);
    expect(recorded.highestPassingConcurrency).toBeNull();
    expect(recorded.points[0]?.ttftCeilingMs).toBeCloseTo(1000 / 1300 * 1000);
    expect((await read()).points[0]?.ttftCeilingMs).toBeNull();
    expect((await read(0, 9000)).highestPassingConcurrency).toBeNull();
    expect((await read(undefined, 1400.5)).selectedPoint?.promptTokens).toBe(1400);
    expect((await read(1401.5)).selectedPoint?.promptTokens).toBe(1402);
  });

  test("joint goodput is separate from the legacy rate and checked against request counts", async () => {
    const goodput = { total_requests: 100, evaluated_successful_requests: 100,
      presets: { classic: { passing_requests: 50, attainment_rate: 0.5, goodput_rps: 2.5 } } };
    const row = { ...metric, generation_metrics: { ...payload, goodput } };
    const [run] = await readAuthoritativeRuns(fake([experiment], columns, [row], true), narrow);
    expect(run!.metrics[0]?.jointGoodput?.classic).toEqual({ passingRequests: 50, attainmentRate: 0.5, goodputRps: 2.5 });
    const withEvaluated = (evaluated: number) => readAuthoritativeRuns(fake([experiment], columns, [
      { ...metric, generation_metrics: { ...payload, goodput: { ...goodput, evaluated_successful_requests: evaluated } } },
    ], true), narrow);
    const [partial] = await withEvaluated(80);
    expect(partial!.metrics[0]?.goodputEvaluatedRequests).toBe(80);
    expect(partial!.metrics[0]?.jointGoodput?.classic?.attainmentRate).toBe(0.5);
    await expect(withEvaluated(49)).rejects.toThrow("joint goodput");
    await expect(withEvaluated(101)).rejects.toThrow("counts");
    await expect(withEvaluated(80.5)).rejects.toThrow("counts");
    await expect(readAuthoritativeRuns(fake([experiment], columns, [{ ...row, errored: 1 }], true), narrow)).rejects.toThrow("counts");
  });

  test("v7 and legacy require at least 99% success", async () => {
    const generation_metrics = { ...payload, ttft_ms: metric.ttft_ms, prompt_tokens_mean: 8000 };
    for (const counts of [{ errored: 1 }, { incomplete: 1 }]) {
      const row = { ...metric, generation_metrics, successful: 99, ...counts };
      const [run] = await readAuthoritativeRuns(fake([experiment], columns, [row], true), narrow);
      const cap = sweepCapacity(run!.metrics, 2);
      expect(cap.points[0]?.failures).toEqual([]);
      expect(sweepCapacity([{ ...run!.metrics[0]!, successful: 98, errored: 2, incomplete: 0 }], 2).points[0]?.failures).toEqual(["SUCCESS_RATE"]);
      const [legacy] = await readAuthoritativeRuns(fake([experiment], undefined, [row]), narrow);
      expect(sweepCapacity(legacy!.metrics, 2).passingLevels).toBe(1);
    }
  });

  test("a passing v7 level with unknown total rate stays unranked without an SLO failure", async () => {
    const db = generation({ ttft_ms: metric.ttft_ms, itl_ms: metric.itl_ms, prompt_tokens_mean: 8000 });
    const data = await readAuthoritativeSnapshot(db, narrow);
    const row = rank(data, "unique-prompts").find((item) => item.deployment.configurationId === qwen.id)!;
    expect(row.capacity.highestPassingConcurrency).toBe(4);
    expect(setupStandings([row])[0]?.standing.kind).toBe("unknown-throughput");
    expect(engineVerdict({ vLLM: row, SGLang: row }).kind).toBe("unknown-throughput");
    const failed = { ...row, capacity: sweepCapacity([], 2) };
    expect(engineVerdict({ vLLM: row, SGLang: failed })).toEqual({ kind: "no-passing", passing: "vLLM" });
    expect(engineVerdict({ vLLM: failed, SGLang: row })).toEqual({ kind: "no-passing", passing: "SGLang" });
  });

  test("generation keys can be absent, but present values must satisfy the database types", async () => {
    for (const change of [{ generation_metrics: null }, { generation_metrics: { ttft_ms: null } },
      { generation_metrics: { output_tokens_per_sec: null } }, { generation_metrics: {}, input_tps: null }]) {
      await expect(readAuthoritativeRuns(fake([experiment], columns, [{ ...metric, ...change }], true))).rejects.toThrow();
    }
    const row = { ...metric, generation_metrics: {}, request_latency_ms: null };
    const [run] = await readAuthoritativeRuns(fake([experiment], columns, [row], true));
    expect(run?.metrics[0]?.requestLatencyMs.p95).toBeNull();
    await expect(readAuthoritativeRuns(fake([experiment], undefined, [{ ...metric, input_tps: null }]))).rejects.toThrow();
  });

  test("rejects partial, mixed and invalid generation rows", async () => {
    await expect(detectDialect(fake([], columns))).rejects.toThrow("verified mapping");
    await expect(detectDialect(fake([], [...columns, "ttft_ms"], [], true))).rejects.toThrow("verified mapping");
    for (const change of [{ ttft_ms: [] }, { itl_ms: { p95: "1" } }, { output_tokens_per_sec: -1 },
      { total_tokens_per_sec: "0" }, { output_tok_s_per_user_p50: "0" }, { goodput: 0 }]) {
      await expect(readAuthoritativeRuns(generation({ ...payload, ...change }))).rejects.toThrow();
    }
  });
});
