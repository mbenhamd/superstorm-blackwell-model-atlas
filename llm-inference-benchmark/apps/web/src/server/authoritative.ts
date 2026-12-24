import { applyRuns, consoleDatasetName, createCatalogSnapshot, matchConfiguration, observedArtifact, parseIdentity } from "../domain/catalog.js";
import type { BenchmarkRun, MetricRow, RunIdentity, Snapshot } from "../domain/types.js";
import { metricFromDb, observedDeploymentGpus, type MetricDbRow } from "./runs.js";

/**
 * Adapter for the benchmark corpus written by the engine (003/008). It is MEASURED-ONLY: it reads
 * `experiments` and `metrics` and returns runs; it never invents a catalog row and never narrows a
 * run away. The console catalog supplies configuration identities; a run that cannot be attached
 * keeps `configurationId: null` in `runs`, creates no measured deployment, and is counted as
 * unmatched by the probe.
 */

export type Dialect = "poc" | "authoritative" | "generation";
export interface QueryResult<Row> { rows: Row[] }
export interface Queryable {
  query<Row extends Record<string, unknown> = Record<string, unknown>>(text: string, values?: unknown[]): Promise<QueryResult<Row>>;
}

export class UnsupportedMetricsSchema extends Error {}

export async function detectDialect(db: Queryable): Promise<Dialect> {
  const result = await db.query<{ table_name: string; column_name: string }>(
    `SELECT c.relname AS table_name, a.attname AS column_name
       FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
      WHERE c.oid IN (to_regclass('experiments'), to_regclass('metrics'))
        AND a.attnum > 0 AND NOT a.attisdropped`,
  );
  const metrics = new Set(result.rows.filter((row) => row.table_name === "metrics").map((row) => row.column_name));
  const capability = result.rows.some((row) => row.table_name === "experiments" && row.column_name === "capability");
  if (metrics.has("generation_metrics") || capability) {
    const required = ["raw_results", "generation_metrics", "experiment_id", "concurrency", "request_latency_ms", "requests_per_second",
      "input_tokens_per_sec", "successful_requests", "errored_requests", "incomplete_requests", "duration_s"];
    const legacy = ["successful", "input_tokens_per_second", "goodput", "ttft_ms", "itl_ms", "prompt_tokens_mean",
      "output_tokens_per_sec", "total_tokens_per_sec", "output_tok_s_per_user_p50", "output_tok_s_per_user_p95",
      "prefill_tok_s_p50", "prefill_tok_s_p95", "total_tok_s_p50", "total_tok_s_p95", "output_tok_s_p50", "output_tok_s_p95"];
    if (capability && required.every((column) => metrics.has(column)) && !legacy.some((column) => metrics.has(column))) {
      return "generation";
    }
    throw new UnsupportedMetricsSchema("Partial or mixed capability metrics require a verified mapping.");
  }
  if (metrics.has("input_tokens_per_sec") && metrics.has("successful_requests")) return "authoritative";
  if (metrics.has("input_tokens_per_second") && metrics.has("successful")) return "poc";
  throw new UnsupportedMetricsSchema("Unrecognized metrics schema. Select an initialized benchmark database.");
}

interface ExperimentRow extends Record<string, unknown> {
  id: string; model_name: string; gpu_type: string; num_gpus: number; max_system_replicas: number;
  runtime_version: string; dataset: string; runtime_config: Record<string, unknown>; benchmark_tool: string;
  run_date: Date | string; system_config: Record<string, unknown> | null; configuration_id?: string | null;
}

interface AuthoritativeMetricRow extends Record<string, unknown> {
  prompt_mean?: number | null;
  experiment_id: string; concurrency: number; ttft_ms: MetricDbRow["ttft_ms"]; itl_ms: MetricDbRow["itl_ms"];
  request_latency_ms: MetricDbRow["request_latency_ms"]; requests_per_second: number; input_tps: number | null;
  goodput: number | null; output_tps: number | null; total_tps: number | null; output_tps_per_user_p50: number | null; successful: number;
  errored: number; incomplete: number; duration_seconds: number;
}

function measuredNumber(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new UnsupportedMetricsSchema("Missing or invalid numeric generation measurement.");
  }
  return value;
}

function measurementObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new UnsupportedMetricsSchema("Invalid generation measurement object.");
  }
  return value as Record<string, unknown>;
}

function latency(value: unknown): MetricDbRow["ttft_ms"] {
  const stats = measurementObject(value);
  const optional = (n: unknown) => n == null ? null : measuredNumber(n);
  return { mean: optional(stats.mean), p50: optional(stats.p50), p95: optional(stats.p95), p99: optional(stats.p99) };
}

/** Joint per-preset goodput is distinct from the scalar legacy GuideLLM rate. */
function jointGoodput(value: unknown, row: AuthoritativeMetricRow): Pick<MetricRow, "jointGoodput" | "goodputEvaluatedRequests"> {
  const level = measurementObject(value);
  const presets = measurementObject(level.presets);
  const count = row.successful + row.errored + row.incomplete;
  const evaluated = measuredNumber(level.evaluated_successful_requests);
  if (!Object.keys(presets).length || count <= 0 || count !== level.total_requests ||
      !Number.isSafeInteger(evaluated) || evaluated > row.successful) {
    throw new UnsupportedMetricsSchema("Inconsistent goodput counts.");
  }
  const result: NonNullable<MetricRow["jointGoodput"]> = {};
  for (const [key, raw] of Object.entries(presets)) {
    if (!["classic", "low_latency", "frontier"].includes(key)) throw new UnsupportedMetricsSchema("Invalid goodput preset.");
    const metrics = measurementObject(raw);
    const passingRequests = measuredNumber(metrics.passing_requests);
    const attainmentRate = measuredNumber(metrics.attainment_rate);
    if (!Number.isInteger(passingRequests) || passingRequests > evaluated ||
        Math.abs(attainmentRate - passingRequests / count) > 1e-12) {
      throw new UnsupportedMetricsSchema("Inconsistent joint goodput.");
    }
    result[key] = { passingRequests, attainmentRate, goodputRps: measuredNumber(metrics.goodput_rps) };
  }
  return { jointGoodput: result, goodputEvaluatedRequests: evaluated };
}

function generationRow(row: AuthoritativeMetricRow): AuthoritativeMetricRow {
  const metrics = measurementObject(row.generation_metrics);
  const optionalRate = (n: unknown) => n === undefined ? null : measuredNumber(n);
  return {
    ...row, goodput: null, request_latency_ms: latency(row.request_latency_ms ?? {}),
    prompt_mean: optionalRate(metrics.prompt_tokens_mean ?? row.prompt_mean ?? undefined),
    ttft_ms: latency(metrics.ttft_ms === undefined ? {} : metrics.ttft_ms),
    itl_ms: latency(metrics.itl_ms === undefined ? {} : metrics.itl_ms),
    requests_per_second: measuredNumber(row.requests_per_second),
    output_tps: optionalRate(metrics.output_tokens_per_sec), total_tps: optionalRate(metrics.total_tokens_per_sec),
    output_tps_per_user_p50: optionalRate(metrics.output_tok_s_per_user_p50),
  };
}

/** The explicit configuration wins; otherwise the seven-axis identity must match exactly one catalog row. */
export function configurationIdOf(identity: RunIdentity, catalog: Snapshot, explicit: string | null = null): string | null {
  return matchConfiguration(identity, catalog, explicit);
}

function isoDate(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function textOr(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function countOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 ? value : fallback;
}

/**
 * Identity kept for display when the strict catalog validator rejects a row (uppercase model name,
 * engine suffix outside the known grammar). It is never used to attach a configuration: measurements
 * stay visible instead of one malformed identity hiding the whole snapshot.
 */
function rawIdentity(row: ExperimentRow): RunIdentity {
  const runtimeConfig = row.runtime_config;
  return {
    modelName: textOr(row.model_name, "unknown"),
    gpuType: textOr(row.gpu_type, "unknown"),
    // Une valeur absente ou invalide ne prouve pas une allocation : zéro est
    // le marqueur inconnu, jamais un GPU inventé. L'avertissement d'identité
    // accompagne la ligne et la console affiche « unknown ».
    numGpus: countOr(row.num_gpus, 0),
    maxSystemReplicas: countOr(row.max_system_replicas, 0),
    runtimeVersion: textOr(row.runtime_version, "unknown"),
    dataset: consoleDatasetName(textOr(row.dataset, "unknown")),
    runtimeConfig: runtimeConfig && typeof runtimeConfig === "object" && !Array.isArray(runtimeConfig) ? runtimeConfig : {},
  };
}

/**
 * Reads the corpus and attaches each run to its catalog configuration. Dataset names are folded from
 * repository vocabulary (`single-turn-8k`, `chat-8-turn`, …) onto console workload ids; the GPU type
 * is kept as recorded (catalog matching folds the vendor prefix itself). `prompt_tokens_mean` is the
 * lazy fallback for `input_tokens_per_sec`, including the copy stored inside `raw_results`.
 */
export async function readAuthoritativeRuns(db: Queryable, catalog: Snapshot = createCatalogSnapshot()): Promise<BenchmarkRun[]> {
  const dialect = await detectDialect(db);
  if (dialect === "poc") {
    throw new UnsupportedMetricsSchema("The measured snapshot requires the engine database. This is the console POC schema.");
  }
  const experiments = await db.query<ExperimentRow>(
    `SELECT id::text AS id, model_name, gpu_type, num_gpus, max_system_replicas, runtime_version,
            dataset, runtime_config, benchmark_tool, run_date, system_config
       FROM experiments
      ${dialect === "generation" ? "WHERE capability = 'generation'" : ""}
      ORDER BY run_date DESC, id`,
  );
  const metrics = await db.query<AuthoritativeMetricRow>(
    dialect === "generation" ?
    `SELECT m.experiment_id::text AS experiment_id, m.concurrency, m.generation_metrics, m.request_latency_ms,
            CASE WHEN jsonb_typeof(m.raw_results #> '{metrics,prompt_token_count,successful,mean}') = 'number'
                 THEN (m.raw_results #>> '{metrics,prompt_token_count,successful,mean}')::double precision
                 WHEN jsonb_typeof(m.raw_results -> 'prompt_tokens_mean') = 'number'
                 THEN (m.raw_results ->> 'prompt_tokens_mean')::double precision
            END AS prompt_mean,
            m.requests_per_second, m.input_tokens_per_sec AS input_tps, m.successful_requests AS successful,
            m.errored_requests AS errored, m.incomplete_requests AS incomplete, m.duration_s AS duration_seconds
       FROM metrics m JOIN experiments e ON e.id = m.experiment_id
      WHERE e.capability = 'generation'
      ORDER BY m.experiment_id, m.concurrency` :
    `SELECT experiment_id::text AS experiment_id, concurrency, ttft_ms, itl_ms, request_latency_ms,
            requests_per_second, goodput,
            COALESCE(input_tokens_per_sec,
                     COALESCE(prompt_tokens_mean, (raw_results ->> 'prompt_tokens_mean')::double precision)
                     * requests_per_second) AS input_tps,
            output_tokens_per_sec AS output_tps,
            total_tokens_per_sec AS total_tps,
            output_tok_s_per_user_p50 AS output_tps_per_user_p50,
            successful_requests AS successful, errored_requests AS errored,
            incomplete_requests AS incomplete, duration_s AS duration_seconds
       FROM metrics
      ORDER BY experiment_id, concurrency`,
  );
  const byExperiment = new Map<string, MetricRow[]>();
  for (const source of metrics.rows) {
    const row = dialect === "generation" ? generationRow(source) : source;
    const list = byExperiment.get(row.experiment_id) ?? [];
    const converted = metricFromDb({
      concurrency: row.concurrency, ttft_ms: row.ttft_ms, itl_ms: row.itl_ms, request_latency_ms: row.request_latency_ms,
      goodput: row.goodput, requests_per_second: row.requests_per_second, input_tokens_per_second: measuredNumber(row.input_tps),
      output_tokens_per_second: row.output_tps, total_tokens_per_second: row.total_tps,
      output_tokens_per_second_per_user_p50: row.output_tps_per_user_p50, successful: row.successful,
      errored: row.errored, incomplete: row.incomplete, duration_seconds: row.duration_seconds,
    });
    if (dialect === "generation") {
      converted.promptTokensMean = row.prompt_mean ?? null;
      const payload = measurementObject(source.generation_metrics);
      const goodput = payload.goodput;
      if (payload.spec_decode_mean_acceptance_length != null) {
        converted.specDecodeMeanAcceptanceLength = measuredNumber(payload.spec_decode_mean_acceptance_length);
      }
      if (payload.prefix_cache_hit_rate != null) {
        converted.prefixCacheHitRate = measuredNumber(payload.prefix_cache_hit_rate);
        if (converted.prefixCacheHitRate > 1) throw new UnsupportedMetricsSchema("Invalid prefix cache hit fraction.");
      }
      if (goodput != null) Object.assign(converted, jointGoodput(goodput, row));
    }
    list.push(converted);
    byExperiment.set(row.experiment_id, list);
  }
  return experiments.rows.map((row) => {
    for (const field of ["num_gpus", "max_system_replicas"] as const) {
      if (!Number.isSafeInteger(row[field]) || row[field] <= 0) {
        throw new UnsupportedMetricsSchema(`Invalid ${field}. Expected a positive integer.`);
      }
    }
    let identity: RunIdentity;
    let identityWarning: string | undefined;
    try {
      identity = parseIdentity({
        modelName: row.model_name, gpuType: row.gpu_type, numGpus: row.num_gpus,
        maxSystemReplicas: row.max_system_replicas, runtimeVersion: row.runtime_version,
        dataset: consoleDatasetName(row.dataset), runtimeConfig: row.runtime_config ?? {},
      });
    } catch (error) {
      identity = rawIdentity(row);
      identityWarning = error instanceof Error ? error.message : "identity is invalid";
    }
    const pins = observedArtifact(identity.runtimeConfig, row.system_config);
    const sourceRevision = pins.revision;
    const configurationId = identityWarning ? null : matchConfiguration(identity, catalog, row.configuration_id, pins);
    if (pins.conflict || (!configurationId && (sourceRevision || pins.repo)
        && configurationIdOf(identity, catalog, row.configuration_id))) {
      identityWarning ??= "Recorded weight identity conflicts with the catalog or another recorded pin.";
    }
    return {
      id: row.id, identity, configurationId, sourceDataset: row.dataset,
      ...(sourceRevision ? { sourceRevision } : {}),
      ...(identityWarning ? { identityWarning } : {}),
      measuredDeploymentGpus: observedDeploymentGpus(row.system_config?.measuredDeploymentGpus, identity),
      benchmarkTool: row.benchmark_tool, runDate: isoDate(row.run_date),
      metrics: byExperiment.get(row.id) ?? [],
    };
  });
}

/** Catalog + measured runs from the authoritative schema. Planning cards are not read here. */
export async function readAuthoritativeSnapshot(db: Queryable, catalog: Snapshot = createCatalogSnapshot()): Promise<Snapshot> {
  return applyRuns(catalog, await readAuthoritativeRuns(db, catalog));
}
