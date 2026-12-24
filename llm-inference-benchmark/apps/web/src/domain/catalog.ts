import atlas from "../data/atlas.json";
import type {
  BenchmarkRun,
  ConfigurationStatus,
  Deployment,
  Experiment,
  Hardware,
  LatencyStats,
  MetricRow,
  Model,
  Precision,
  RunIdentity,
  Snapshot,
  Workload,
} from "./types.js";
import { ValidationError } from "./validation.js";

/**
 * Catalogue de référence figé depuis l'atlas de recherche. Aucune mesure n'y est
 * embarquée : les lignes mesurées sont dérivées des runs (voir `measuredSnapshot`)
 * et un catalogue nu renvoie une liste de déploiements vide.
 */

type AtlasModel = (typeof atlas.models)[number];
type AtlasArtifact = (typeof atlas.artifacts)[number];
type AtlasConfiguration = (typeof atlas.configurations)[number];

export const ATLAS = atlas;
export const DEFAULT_WORKLOAD = "unique-prompts";

// Couleurs d'identité neutres, distinctes entre modèles ; aucune couleur de marque.
const palette = ["#5e6ad2", "#e5793a", "#26a68e", "#b38600", "#d6457a", "#3b8fd9", "#8a63d2", "#2f9e5b", "#c2553a", "#6b7f99", "#a1764b", "#4aa3a3"];

const artifactById = new Map(atlas.artifacts.map((artifact: AtlasArtifact) => [artifact.id, artifact]));
const artifactBySlug = new Map(atlas.artifacts.map((artifact: AtlasArtifact) => [artifact.slug, artifact]));

/** Noms de datasets du dépôt d'exécution qui ne sont pas des charges de travail de la console. */
export const CONSOLE_EXCLUDED_DATASETS: ReadonlySet<string> = new Set([
  "balanced-8k-legacy",
  "agentic-code-long-v3",
  "agentic-code-long-v3-eval",
  "agentic-code-long-v3-eval-sm",
  "in-avg-8000-out-500",
]);

/** Alias historiques du dépôt vers les identifiants de charge de travail de la console. */
export const REPOSITORY_DATASET_ALIASES: Readonly<Record<string, string>> = {
  "single-turn-8k": "unique-prompts",
  "single-turn-smoke": "unique-prompts-smoke",
  "chat-8-turn": "chatbot-multiturn",
  "coding-agent-48-turn": "agentic-code",
  "coding-agent-long-context": "agentic-code-long",
  "balanced-8k-legacy": "unique-prompts",
  "in-avg-8000-out-500": "unique-prompts",
  "agentic-code-long-v3": "agentic-code-long",
  "agentic-code-long-v3-eval": "agentic-code-long",
  "agentic-code-long-v3-eval-sm": "agentic-code-long",
  "unique-prompts-smoke": "unique-prompts-smoke",
  "unique-prompts": "unique-prompts",
  "prefill-intensive-16k-for-slo-threshold": "prefill-intensive-16k-for-slo-threshold",
  "prefill-intensive-32k-for-slo-threshold": "prefill-intensive-32k-for-slo-threshold",
  "prefill-intensive-64k-for-slo-threshold": "prefill-intensive-64k-for-slo-threshold",
  "prefill-intensive-128k-for-slo-threshold": "prefill-intensive-128k-for-slo-threshold",
  "chatbot-multiturn": "chatbot-multiturn",
  "agentic-code": "agentic-code",
  "agentic-code-long": "agentic-code-long",
};

/** Normalise un identifiant de dataset ou de modèle en slug stable (minuscules, tirets). */
export function normalizeSlug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Identifiant de charge de travail de la console pour un dataset du dépôt. */
export function consoleDatasetName(dataset: string): string {
  return REPOSITORY_DATASET_ALIASES[dataset] ?? normalizeSlug(dataset);
}

/** Un dataset d'évaluation de qualité ne doit jamais remplacer une mesure de performance. */
export function isEvaluationDataset(dataset: string): boolean {
  return /(?:^|[-_.])(?:eval|evaluation|quality)(?:[-_.]|$)/i.test(dataset);
}

/** Famille de profil d'une charge de travail : deux datasets du même bucket restent comparables. */
export function bucketOwner(dataset: string): string {
  const name = consoleDatasetName(dataset);
  if (name.startsWith("prefill-intensive")) return "prefill";
  if (name.startsWith("chatbot")) return "chat";
  if (name.startsWith("agentic")) return "agentic";
  if (name === "unique-prompts" || name === "unique-prompts-smoke" || name.includes("balanced")) return "balanced";
  return name;
}

export function shellArg(arg: string): string {
  return /^[\w@%+=:,./-]+$/.test(arg) ? arg : `'${arg.replaceAll("'", `'\\''`)}'`;
}

/** Réduit un type de GPU à sa forme canonique ("NVIDIA B300" → "B300"). */
export function foldGpuType(value: string): string {
  return value
    .trim()
    .replace(/^(nvidia|amd(?:\s+instinct)?|intel)\s+/i, "")
    .replace(/\s+/g, " ")
    .toUpperCase();
}

export const models: Model[] = atlas.models.map((model: AtlasModel, index: number) => ({
  id: model.id,
  name: model.name,
  family: model.company,
  company: model.company,
  hfId: model.hfId,
  revision: model.revision,
  parametersB: model.totalParamsB,
  activeParamsB: model.activeParamsB,
  description: model.headline,
  color: palette[index % palette.length]!,
  contextTokens: model.contextTokens,
  architecture: model.architecture as Model["architecture"],
  layout: model.layout,
  license: model.license,
  recommended: model.recommended,
  configProjection: model.configProjection,
}));

export const hardware: Hardware[] = atlas.hardware.map(({ id, name, memoryGb, interconnect }, index: number) => ({
  id,
  name,
  memoryGb,
  interconnect,
  color: palette[index]!,
}));

/** Charges de travail visibles dans la console : l'atlas en contient 9+1, la legacy est exclue. */
export const workloads: Workload[] = atlas.workloads
  .filter((workload) => !CONSOLE_EXCLUDED_DATASETS.has(workload.id))
  .map((workload) => ({ ...workload, cache: workload.cache as Workload["cache"] }));

/** Type de GPU tel que l'identité du banc l'écrit ("B300"). */
export const GPU_TYPE = foldGpuType(atlas.hardware[0]!.name);

function launchCommand(engine: "vLLM" | "SGLang", hfId: string, args: string[], revision?: string | null): string {
  const entrypoint = engine === "vLLM" ? ["vllm", "serve", hfId] : ["python", "-m", "sglang.launch_server"];
  const lines = [entrypoint];
  if (engine === "SGLang" && !args.some((arg) => arg === "--model-path" || arg.startsWith("--model-path="))) {
    lines.push(["--model-path", hfId]);
  }
  for (const arg of args) {
    if (arg.startsWith("-") || !lines.at(-1)?.[0]?.startsWith("-")) lines.push([arg]);
    else lines.at(-1)!.push(arg);
  }
  // Pin the resolved artifact revision when the recorded args do not already choose one.
  // SGLang has no revision CLI flag; do not invent one for it.
  if (engine === "vLLM" && revision && revision !== "not recorded" && !args.some((arg) => arg === "--revision" || arg.startsWith("--revision="))) {
    lines.push(["--revision", revision]);
  }
  return lines.map((tokens, index) => `${index ? "  " : ""}${tokens.map(shellArg).join(" ")}`).join(" \\\n");
}

function referenceDeployment(config: AtlasConfiguration): Deployment {
  const artifact = artifactById.get(config.artifactId);
  if (!artifact) throw new Error(`Unknown export ${config.artifactId}`);
  const engine = config.engine as Deployment["runtime"];
  const artifactRevision = config.modelRevision ?? artifact.revision ?? "not recorded";
  return {
    id: config.id,
    configurationId: config.id,
    modelId: config.modelId,
    artifactId: config.artifactId,
    hardwareId: "b300",
    gpus: config.gpus,
    tensorParallel: config.tensorParallel,
    dataParallel: config.dataParallel,
    runtime: engine,
    // Build configuré uniquement ; la dernière recheck est un fait séparé, jamais substitué ici.
    runtimeVersion: config.engineRelease ?? "not recorded",
    runtimeCommit: config.sourceCommit ?? "not recorded",
    precision: artifact.precision as Precision,
    exportLabel: artifact.label,
    exportHfId: artifact.hfId,
    quantMethod: artifact.precisionDetail,
    artifactRevision,
    knob: config.knob,
    status: config.status as ConfigurationStatus,
    reason: config.reason,
    contextCap: config.contextCap,
    speculativeDecoding:
      Boolean(config.draftHfId) ||
      /mtp|dspark|dflash|eagle/i.test(config.id) ||
      config.engineArgs.some((arg) => arg.startsWith("--speculative")),
    draftHfId: config.draftHfId,
    testedOnTarget: config.testedOnTarget,
    engineArgs: config.engineArgs,
    command: launchCommand(engine, artifact.hfId, config.engineArgs, artifactRevision),
    notes: config.notes,
    sourceIds: config.sourceIds,
    reviewedOn: config.reviewedOn,
    referenceScope: config.referenceScope,
    recheck: config.recheck,
    priorRechecks: config.priorRechecks,
    workloadId: DEFAULT_WORKLOAD,
    evaluation: null,
    points: [],
    peakMemoryGb: null,
    evidence: "reference",
    measuredAt: null,
    runId: null,
    runtimeTag: null,
    gpuType: GPU_TYPE,
    replicas: null,
    runConfig: null,
    runGpus: null,
    topologyMismatch: false,
  };
}

/** Configurations de référence de l'atlas (jamais des mesures). */
export const deployments: Deployment[] = atlas.configurations.map(referenceDeployment);
export const configurations: Deployment[] = deployments;

function bareSnapshot(experiments: Experiment[]): Snapshot {
  return {
    schemaVersion: 2,
    atlasCommit: atlas.atlas.commit,
    models,
    hardware,
    workloads,
    deployments: [],
    configurations,
    experiments,
    runs: [],
  };
}

/**
 * Snapshot mesuré : les runs les plus récents par configuration × dataset sont fusionnés
 * au catalogue de référence, puis seules les lignes mesurées sont exposées.
 */
export function measuredSnapshot(runs: BenchmarkRun[] = [], experiments: Experiment[] = []): Snapshot {
  const base: Snapshot = { ...bareSnapshot(experiments), deployments: configurations };
  const merged = applyRuns(base, runs);
  return {
    ...merged,
    deployments: merged.deployments.filter((deployment) => deployment.evidence === "measured"),
    configurations,
  };
}

/**
 * Catalogue nu (aucun run) : `deployments` est vide, les configurations restent
 * disponibles dans `configurations`. Les runs fournis produisent les lignes mesurées.
 */
export function createCatalogSnapshot(
  runsOrExperiments: BenchmarkRun[] | Experiment[] = [],
  experiments: Experiment[] = [],
): Snapshot {
  const first = runsOrExperiments[0];
  if (first && "deploymentId" in first && !("identity" in first)) {
    return bareSnapshot(runsOrExperiments as Experiment[]);
  }
  return measuredSnapshot(runsOrExperiments as BenchmarkRun[], experiments);
}

/**
 * runtime_version : "<engine>[-<distribution>]-v<version>[-<flavor>]",
 * ex. "sglang-v0.5.23", "vllm-v0.33.0-cu130", "vllm-openai-v0.33.0-cu130".
 * Une version locale de paquet peut porter un suffixe tel que +rocm101.
 * Le préfixe `v` n'appartient pas au numéro de version retourné.
 */
export const RUNTIME_VERSION = /^(vllm|sglang|atom|qvac-grid)(?:-([a-z][a-z0-9]*(?:-[a-z0-9]+)*))?-v(\d+\.\d+(?:\.\d+)?(?:rc\d+)?)(?:[-+]([a-z0-9._-]+))?$/i;

export function splitRuntime(runtimeVersion: string): {
  engine: "vLLM" | "SGLang" | "ATOM" | "QVAC Grid" | null;
  distribution: string | null;
  version: string | null;
  flavor: string | null;
} {
  const match = RUNTIME_VERSION.exec(runtimeVersion);
  if (!match) return { engine: null, distribution: null, version: null, flavor: null };
  return {
    engine: match[1]!.toLowerCase() === "vllm" ? "vLLM" : match[1]!.toLowerCase() === "sglang" ? "SGLang" : match[1]!.toLowerCase() === "atom" ? "ATOM" : "QVAC Grid",
    distribution: match[2]?.toLowerCase() ?? null,
    version: match[3]!,
    flavor: match[4] ?? null,
  };
}

const finite = (value: unknown, field: string, min = 0): number => {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min) {
    throw new ValidationError(`${field} must be a finite number ≥ ${min}`);
  }
  return value;
};
const optional = (value: unknown, field: string): number | null =>
  value === null || value === undefined ? null : finite(value, field);
const stats = (value: unknown, field: string): LatencyStats => {
  const v = (value ?? {}) as Record<string, unknown>;
  return {
    mean: optional(v.mean, `${field}.mean`),
    p50: optional(v.p50, `${field}.p50`),
    p95: optional(v.p95, `${field}.p95`),
    p99: optional(v.p99, `${field}.p99`),
  };
};

/** Plus grand écart accepté entre totalTps et inputTps + outputTps : 1 % du total, ou 1 tok/s. */
export const TOTAL_TPS_TOLERANCE = 0.01;

/** Convert an engine LevelGoodput object into the compact console representation. */
export function parseGoodputSummary(
  value: unknown,
  counts: { successful: number; errored: number; incomplete: number },
  field = "goodput",
): Pick<MetricRow, "jointGoodput" | "goodputEvaluatedRequests"> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ValidationError(`${field} must be a LevelGoodput object`);
  }
  const summary = value as Record<string, unknown>;
  const numberField = (input: unknown, name: string, min = 0): number => {
    if (typeof input !== "number" || !Number.isFinite(input) || input < min) throw new ValidationError(`${field}.${name} must be a finite number ≥ ${min}`);
    return input;
  };
  const integerField = (input: unknown, name: string, min = 0): number => {
    const result = numberField(input, name, min);
    if (!Number.isSafeInteger(result)) throw new ValidationError(`${field}.${name} counts must be an integer`);
    return result;
  };
  const total = integerField(summary.total_requests, "total_requests", 1);
  const evaluated = integerField(summary.evaluated_successful_requests, "evaluated_successful_requests");
  const count = counts.successful + counts.errored + counts.incomplete;
  if (total !== count || evaluated > counts.successful) throw new ValidationError(`${field} counts are inconsistent with the metric row`);
  const presets = summary.presets;
  if (!presets || typeof presets !== "object" || Array.isArray(presets) || !Object.keys(presets).length) throw new ValidationError(`${field}.presets must contain at least one preset`);
  const result: NonNullable<MetricRow["jointGoodput"]> = {};
  for (const [name, raw] of Object.entries(presets)) {
    if (!["classic", "low_latency", "frontier"].includes(name) || !raw || typeof raw !== "object" || Array.isArray(raw)) throw new ValidationError(`${field}.presets.${name} is invalid`);
    const preset = raw as Record<string, unknown>;
    const passingRequests = integerField(preset.passing_requests, `${name}.passing_requests`);
    const attainmentRate = numberField(preset.attainment_rate, `${name}.attainment_rate`);
    if (attainmentRate > 1 || passingRequests > evaluated || Math.abs(attainmentRate - passingRequests / total) > 1e-12) throw new ValidationError(`${field}.presets.${name} is inconsistent`);
    result[name] = { passingRequests, attainmentRate, goodputRps: numberField(preset.goodput_rps, `${name}.goodput_rps`) };
  }
  return { jointGoodput: result, goodputEvaluatedRequests: evaluated };
}

export function parseMetricRow(input: unknown, index = 0): MetricRow {
  const r = (input ?? {}) as Record<string, unknown>;
  if (!Number.isInteger(r.concurrency) || (r.concurrency as number) < 1) {
    throw new ValidationError(`metrics[${index}].concurrency must be a positive integer`);
  }
  const row = parseMetricFields(r, index);
  const sum = row.inputTps + row.outputTps;
  if (Math.abs(row.totalTps - sum) > Math.max(1, TOTAL_TPS_TOLERANCE * row.totalTps)) {
    throw new ValidationError(`metrics[${index}].totalTps (${row.totalTps}) must equal inputTps + outputTps (${sum}) within 1 %`);
  }
  return r.goodput !== null && typeof r.goodput === "object"
    ? { ...row, ...parseGoodputSummary(r.goodput, row, `metrics[${index}].goodput`) }
    : row;
}

// Direct JSON imports still require both rates. The v7 database reader also accepts sparse rows.
function parseMetricFields(r: Record<string, unknown>, index: number): MetricRow & { outputTps: number; totalTps: number } {
  return {
    concurrency: r.concurrency as number,
    ttftMs: stats(r.ttftMs, `metrics[${index}].ttftMs`),
    itlMs: stats(r.itlMs, `metrics[${index}].itlMs`),
    requestLatencyMs: stats(r.requestLatencyMs, `metrics[${index}].requestLatencyMs`),
    goodput: r.goodput !== null && typeof r.goodput === "object" ? null : optional(r.goodput, `metrics[${index}].goodput`),
    requestsPerSecond: finite(r.requestsPerSecond, `metrics[${index}].requestsPerSecond`),
    inputTps: finite(r.inputTps, `metrics[${index}].inputTps`),
    outputTps: finite(r.outputTps, `metrics[${index}].outputTps`),
    totalTps: finite(r.totalTps, `metrics[${index}].totalTps`),
    outputTpsPerUserP50: optional(r.outputTpsPerUserP50, `metrics[${index}].outputTpsPerUserP50`),
    successful: finite(r.successful, `metrics[${index}].successful`),
    errored: finite(r.errored, `metrics[${index}].errored`),
    incomplete: finite(r.incomplete, `metrics[${index}].incomplete`),
    durationSeconds: finite(r.durationSeconds, `metrics[${index}].durationSeconds`, Number.MIN_VALUE),
  };
}

export function parseIdentity(input: unknown): RunIdentity {
  const v = (input ?? {}) as Record<string, unknown>;
  const text = (key: string, pattern: RegExp) => {
    if (typeof v[key] !== "string" || !pattern.test(v[key] as string)) {
      throw new ValidationError(`identity.${key} is missing or invalid`);
    }
    return v[key] as string;
  };
  const runtimeConfig = v.runtimeConfig;
  if (!runtimeConfig || typeof runtimeConfig !== "object" || Array.isArray(runtimeConfig)) {
    throw new ValidationError("identity.runtimeConfig must be an object");
  }
  const identity: RunIdentity = {
    modelName: text("modelName", /^[a-z0-9][a-z0-9._-]{1,120}$/),
    gpuType: text("gpuType", /^[A-Za-z0-9 ._-]{2,40}$/),
    numGpus: finite(v.numGpus, "identity.numGpus", 1),
    maxSystemReplicas: finite(v.maxSystemReplicas, "identity.maxSystemReplicas", 1),
    runtimeVersion: text("runtimeVersion", RUNTIME_VERSION),
    dataset: text("dataset", /^[a-z0-9][a-z0-9._-]{1,80}$/),
    runtimeConfig: runtimeConfig as Record<string, unknown>,
  };
  if (!Number.isInteger(identity.numGpus) || !Number.isInteger(identity.maxSystemReplicas)) {
    throw new ValidationError("GPU and replica counts must be integers");
  }
  return identity;
}

/** Exclude filesystem paths and reconcile recorded pins before counting compatible recipes. */
export function observedArtifact(runtime: Record<string, unknown>, config?: Record<string, unknown> | null) {
  const sources = [runtime, config, config?.extra_args, config?.runtime_config];
  const revisions = new Set<string>(), repos = new Set<string>();
  let invalid = false;
  for (const source of sources) {
    if (!source || typeof source !== "object" || Array.isArray(source)) continue;
    const fields = source as Record<string, unknown>;
    for (const key of ["campaign_revision", "revision", "model_revision"]) {
      const value = fields[key];
      if (value != null && typeof value !== "string") invalid = true;
      if (typeof value === "string" && value.trim()) revisions.add(value.trim());
    }
    for (const key of ["model", "hf_id"]) {
      const value = fields[key];
      if (typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value.trim())) {
        repos.add(value.trim().toLowerCase());
      }
    }
  }
  return {
    revision: revisions.size === 1 ? [...revisions][0] : undefined,
    repo: repos.size === 1 ? [...repos][0] : undefined,
    conflict: invalid || revisions.size > 1 || repos.size > 1,
  };
}

/** Une configuration fournie lève l'ambiguïté des recettes et autorise un autre nombre de GPU. */
export function matchConfiguration(
  identity: RunIdentity, snapshot: Snapshot, explicit?: string | null, pins = observedArtifact(identity.runtimeConfig),
): string | null {
  if (pins.conflict) return null;
  const artifact = artifactBySlug.get(identity.modelName);
  if (!artifact) return null;
  const { engine } = splitRuntime(identity.runtimeVersion);
  const gpuType = foldGpuType(identity.gpuType).toLowerCase();
  const catalog = snapshot.configurations ?? snapshot.deployments;
  const found = catalog.find((deployment) => foldGpuType(deployment.gpuType).toLowerCase() === gpuType);
  if (!found) return null;
  const matches = catalog.filter(
    (deployment) =>
      deployment.configurationId === deployment.id &&
      deployment.artifactId === artifact.id &&
      deployment.runtime === engine &&
      deployment.hardwareId === found.hardwareId &&
      (!pins.revision || pins.revision === deployment.artifactRevision) &&
      (!pins.repo || pins.repo === deployment.exportHfId.toLowerCase()) &&
      (explicit ? deployment.configurationId === explicit : deployment.gpus === identity.numGpus),
  );
  return matches.length === 1 ? matches[0]!.configurationId : null;
}

/**
 * Vue mesurée d'une configuration sous un run : la ligne garde son identité de
 * référence et le build configuré ; le run fournit les métriques, la date, le tag
 * de runtime, la topologie et le runtime_config enregistré.
 */
export function measuredDeployment(base: Deployment, run: BenchmarkRun): Deployment {
  const { identity } = run;
  const dataset = consoleDatasetName(identity.dataset);
  return {
    ...base,
    id: dataset === base.workloadId ? base.id : `${base.configurationId}@${dataset}`,
    workloadId: dataset,
    points: run.metrics,
    measuredAt: run.runDate,
    evidence: "measured",
    runId: run.id,
    runtimeTag: identity.runtimeVersion,
    gpuType: identity.gpuType,
    replicas: identity.maxSystemReplicas,
    runConfig: identity.runtimeConfig,
    systemConfig: run.systemConfig,
    measuredDeploymentGpus: run.measuredDeploymentGpus,
    runGpus: identity.numGpus,
    topologyMismatch: identity.numGpus !== base.gpus,
  };
}

/** Fusionne les runs : le plus récent par configuration × dataset fournit les métriques ; les runs non appariés restent dans `runs` sans déploiement mesuré. */
export function applyRuns(snapshot: Snapshot, runs: BenchmarkRun[]): Snapshot {
  const latest = new Map<string, BenchmarkRun>();
  const catalog = snapshot.configurations ?? snapshot.deployments;
  const matched = runs.filter((run) =>
    run.configurationId &&
    !isEvaluationDataset(run.sourceDataset ?? run.identity.dataset) &&
    matchConfiguration(run.identity, { ...snapshot, configurations: catalog }, run.configurationId));
  for (const run of matched) {
    const key = `${run.configurationId}|${consoleDatasetName(run.identity.dataset)}`;
    const current = latest.get(key);
    if (!current || Date.parse(run.runDate) > Date.parse(current.runDate)) latest.set(key, run);
  }
  const deployments = [...snapshot.deployments];
  for (const run of latest.values()) {
    const base = catalog.find((deployment) => deployment.id === run.configurationId);
    if (!base) continue;
    const measured = measuredDeployment(base, run);
    const index = deployments.findIndex((deployment) => deployment.id === measured.id);
    if (index >= 0) deployments[index] = measured;
    else deployments.push(measured);
  }
  const ordered = [...runs].sort((a, b) => Date.parse(a.runDate) - Date.parse(b.runDate) || a.id.localeCompare(b.id));
  return { ...snapshot, deployments, runs: ordered, ...(runs.some((run) => run.test) ? { testData: true } : {}) };
}
