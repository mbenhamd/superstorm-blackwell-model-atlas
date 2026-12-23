import type { Deployment } from "./types.js";

/**
 * Commande de service « telle qu'exécutée » : jumeau de
 * `build_serve_command` (035). Le rendu part de la configuration système
 * enregistrée (`systemConfig`) et ne contacte rien. Une ligne d'entrée puis un
 * argument par ligne, joints par une continuation de deux espaces.
 */
export type ServeRuntime = "vLLM" | "SGLang";
export type ArgumentKind = "int" | "float" | "flag" | "text";
export type ArgumentSpec = readonly [key: string, flag: string, kind: ArgumentKind];

export interface AsRunCommand {
  runtime: ServeRuntime;
  model: string;
  lines: string[][];
  command: string;
}

export interface DeploymentExport {
  runtime: ServeRuntime;
  systemConfig: Record<string, unknown>;
}

const SAFE_SHELL_ARGUMENT = /^[\w@%+=:,./-]+$/;
const SENSITIVE_ARGUMENT = /(?:api[_-]?key|access[_-]?token|auth[_-]?token|secret|password|authorization|credential)/i;
const TRUE_STRINGS = new Set(["1", "true", "yes", "on"]);
const FALSE_STRINGS = new Set(["0", "false", "no", "off", "none", "null", ""]);

/** Arguments vLLM reconnus, dans l'ordre de rendu de 035. */
export const VLLM_ARGS: readonly ArgumentSpec[] = [
  ["tensor_parallel_size", "--tensor-parallel-size", "int"],
  ["pipeline_parallel_size", "--pipeline-parallel-size", "int"],
  ["data_parallel_size", "--data-parallel-size", "int"],
  ["enable_expert_parallel", "--enable-expert-parallel", "flag"],
  ["max_model_len", "--max-model-len", "int"],
  ["max_num_seqs", "--max-num-seqs", "int"],
  ["max_num_batched_tokens", "--max-num-batched-tokens", "int"],
  ["gpu_memory_utilization", "--gpu-memory-utilization", "float"],
  ["kv_cache_dtype", "--kv-cache-dtype", "text"],
  ["enable_prefix_caching", "--enable-prefix-caching", "flag"],
  ["attention_backend", "--attention-backend", "text"],
  ["dtype", "--dtype", "text"],
  ["trust_remote_code", "--trust-remote-code", "flag"],
  ["enforce_eager", "--enforce-eager", "flag"],
  ["enable_chunked_prefill", "--enable-chunked-prefill", "flag"],
  ["enable_async_output", "--enable-async-output", "flag"],
  ["swap_space", "--swap-space", "float"],
  ["block_size", "--block-size", "int"],
  ["seed", "--seed", "int"],
];

/** Arguments SGLang reconnus, dans l'ordre de rendu de 035. */
export const SGLANG_ARGS: readonly ArgumentSpec[] = [
  ["tensor_parallel_size", "--tp-size", "int"],
  ["pipeline_parallel_size", "--pp-size", "int"],
  ["data_parallel_size", "--dp-size", "int"],
  ["max_model_len", "--context-length", "int"],
  ["gpu_memory_utilization", "--mem-fraction-static", "float"],
  ["max_num_seqs", "--max-running-requests", "int"],
  ["max_num_batched_tokens", "--max-total-tokens", "int"],
  ["enable_prefix_caching", "--enable-prefix-caching", "flag"],
  ["attention_backend", "--attention-backend", "text"],
  ["kv_cache_dtype", "--kv-cache-dtype", "text"],
  ["dtype", "--dtype", "text"],
  ["trust_remote_code", "--trust-remote-code", "flag"],
];

const SGLANG_EXTRA_FLAGS: Record<string, string> = {
  chunked_prefill_size: "--chunked-prefill-size",
  mem_fraction_static: "--mem-fraction-static",
  max_running_requests: "--max-running-requests",
  max_total_tokens: "--max-total-tokens",
  tp_size: "--tp-size",
  dp_size: "--dp-size",
  pp_size: "--pp-size",
  context_length: "--context-length",
  quantization: "--quantization",
  speculative_algorithm: "--speculative-algorithm",
  speculative_num_steps: "--speculative-num-steps",
  speculative_eagle_topk: "--speculative-eagle-topk",
  speculative_num_draft_tokens: "--speculative-num-draft-tokens",
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** JSON canonique : clés triées, comme `json.dumps(..., sort_keys=True)` de 035. */
const canonicalJson = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (isRecord(value)) {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
};

const textOf = (value: unknown): string => {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
};

const optionalInt = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.trunc(parsed) : null;
  }
  return null;
};

const optionalFloat = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};

const formatNumber = (value: number): string => {
  const rendered = String(value);
  return rendered.includes("e") ? value.toFixed(6).replace(/0+$/, "").replace(/\.$/, "") : rendered;
};

const field = (source: Record<string, unknown>, ...names: string[]): unknown => {
  for (const name of names) {
    if (name in source && source[name] !== undefined) return source[name];
  }
  return undefined;
};

const shellValue = (value: unknown): string => {
  const text = textOf(value);
  if (text && SAFE_SHELL_ARGUMENT.test(text)) return text;
  return `'${text.replace(/'/g, "'\\''")}'`;
};

const joinCommand = (lines: readonly (readonly string[])[]): string =>
  lines.filter((line) => line.length > 0).map((line) => line.map(shellValue).join(" ")).join(" \\\n  ");

const typedOption = (config: Record<string, unknown>, key: string, flag: string, kind: ArgumentKind): string[] | null => {
  const value = field(config, key, key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()));
  if (value === null || value === undefined || value === "") return null;
  if (kind === "flag") return TRUE_STRINGS.has(textOf(value).toLowerCase()) || value === true ? [flag] : null;
  if (kind === "int") {
    const number = optionalInt(value);
    return number === null ? null : [flag, String(number)];
  }
  if (kind === "float") {
    const number = optionalFloat(value);
    return number === null ? null : [flag, formatNumber(number)];
  }
  const text = textOf(value);
  return text ? [flag, text] : null;
};

const optionLine = (flag: string, value: unknown): string[] | null => {
  if (value === null || value === undefined) return null;
  if (typeof value === "boolean") return value ? [flag] : null;
  if (isRecord(value) || Array.isArray(value)) return [flag, canonicalJson(value)];
  const text = textOf(value);
  if (!text || FALSE_STRINGS.has(text.toLowerCase())) return null;
  if (TRUE_STRINGS.has(text.toLowerCase())) return [flag];
  return [flag, text];
};

const extraArguments = (config: Record<string, unknown>, seen: Set<string>): string[][] => {
  const extra = field(config, "extra_args", "extraArgs");
  if (!isRecord(extra)) return [];
  const lines: string[][] = [];
  for (const [key, value] of Object.entries(extra)) {
    if (SENSITIVE_ARGUMENT.test(key)) continue;
    const flag = key.startsWith("--") ? key : `--${key.replace(/_/g, "-")}`;
    if (seen.has(flag)) continue;
    const line = optionLine(flag, value);
    if (line) {
      lines.push(line);
      seen.add(flag);
    }
  }
  return lines;
};

const vllmSpeculative = (config: Record<string, unknown>): string[] | null => {
  const explicit = field(config, "speculative_config", "speculativeConfig");
  if (isRecord(explicit) && Object.keys(explicit).length > 0) {
    return ["--speculative-config", canonicalJson(explicit)];
  }
  const method = textOf(field(config, "speculative_method", "speculativeMethod"));
  const depth = field(config, "speculative_depth", "speculativeDepth");
  if (!method && depth === undefined) return null;
  const payload: Record<string, unknown> = {};
  if (method) payload.method = method;
  if (depth !== undefined) payload.num_speculative_tokens = optionalInt(depth);
  const attention = textOf(field(config, "speculative_attention", "speculativeAttention"));
  if (attention) payload.attention_backend = attention;
  if (Object.keys(payload).length === 0) return null;
  return ["--speculative-config", canonicalJson(payload)];
};

const sglangSpeculative = (config: Record<string, unknown>): string[][] => {
  const method = textOf(field(config, "speculative_algorithm", "speculativeAlgorithm", "speculative_method", "speculativeMethod"));
  const depth = field(config, "speculative_num_steps", "speculativeNumSteps", "speculative_depth", "speculativeDepth");
  if (!method && depth === undefined) return [];
  const lines: string[][] = [];
  if (method) lines.push(["--speculative-algorithm", method]);
  if (depth !== undefined) lines.push(["--speculative-num-steps", textOf(depth)]);
  const topk = field(config, "speculative_eagle_topk", "speculativeEagleTopk");
  if (topk !== undefined) lines.push(["--speculative-eagle-topk", textOf(topk)]);
  const draftTokens = field(config, "speculative_num_draft_tokens", "speculativeNumDraftTokens");
  if (draftTokens !== undefined) lines.push(["--speculative-num-draft-tokens", textOf(draftTokens)]);
  return lines;
};

const quantizationOption = (config: Record<string, unknown>): string[] | null => {
  const text = textOf(field(config, "quantization", "weights_quantization", "weightsQuantization"));
  if (!text || FALSE_STRINGS.has(text.toLowerCase())) return null;
  return ["--quantization", text];
};

const modelReference = (config: Record<string, unknown>, fallback: string): string => {
  for (const name of ["model", "model_source", "modelSource", "model_path", "modelPath", "hf_id", "hfId", "served_model_name", "servedModelName"]) {
    const value = textOf(field(config, name));
    if (value) return value;
  }
  return fallback;
};

const sglangKnownExtraLines = (config: Record<string, unknown>, seen: Set<string>): string[][] => {
  const extra = field(config, "extra_args", "extraArgs");
  if (!isRecord(extra)) return [];
  const lines: string[][] = [];
  for (const [key, value] of Object.entries(extra)) {
    const flag = SGLANG_EXTRA_FLAGS[key];
    if (!flag || seen.has(flag)) continue;
    const line = optionLine(flag, value);
    if (line) {
      lines.push(line);
      seen.add(flag);
    }
  }
  return lines;
};

const render = (runtime: ServeRuntime, config: Record<string, unknown>, fallbackModel: string): AsRunCommand => {
  const model = modelReference(config, fallbackModel);
  const lines: string[][] = [];
  if (runtime === "SGLang") {
    lines.push(["python", "-m", "sglang.launch_server"]);
    if (model) lines.push(["--model-path", model]);
    const seen = new Set<string>(["--model-path"]);
    for (const [key, flag, kind] of SGLANG_ARGS) {
      const line = typedOption(config, key, flag, kind);
      if (line) {
        lines.push(line);
        seen.add(flag);
      }
    }
    for (const line of sglangSpeculative(config)) {
      lines.push(line);
      seen.add(line[0]!);
    }
    const quantization = quantizationOption(config);
    if (quantization) {
      lines.push(quantization);
      seen.add(quantization[0]!);
    }
    lines.push(...sglangKnownExtraLines(config, seen), ...extraArguments(config, seen));
  } else {
    lines.push(["vllm", "serve", model]);
    const seen = new Set<string>();
    for (const [key, flag, kind] of VLLM_ARGS) {
      const line = typedOption(config, key, flag, kind);
      if (line) {
        lines.push(line);
        seen.add(flag);
      }
    }
    const speculative = vllmSpeculative(config);
    if (speculative) {
      lines.push(speculative);
      seen.add(speculative[0]!);
    }
    const quantization = quantizationOption(config);
    if (quantization) {
      lines.push(quantization);
      seen.add(quantization[0]!);
    }
    lines.push(...extraArguments(config, seen));
  }
  return { runtime, model, lines, command: joinCommand(lines) };
};

/**
 * Rendu de la commande d'un déploiement. `systemConfig` est la configuration
 * système enregistrée ; les champs de catalogue servent seulement de repli
 * quand elle est absente. Aucun secret n'est rendu.
 */
export function asRunCommand(deployment: Pick<Deployment, "runtime" | "systemConfig"> & Partial<Pick<Deployment, "exportHfId" | "tensorParallel" | "dataParallel" | "contextCap" | "precision">>): AsRunCommand {
  const config: Record<string, unknown> = { ...(deployment.systemConfig ?? {}) };
  if (config.tensor_parallel_size === undefined && deployment.tensorParallel !== undefined) config.tensor_parallel_size = deployment.tensorParallel;
  if (config.data_parallel_size === undefined && deployment.dataParallel !== undefined) config.data_parallel_size = deployment.dataParallel;
  if (config.max_model_len === undefined && deployment.contextCap !== undefined && deployment.contextCap !== null) config.max_model_len = deployment.contextCap;
  return render(deployment.runtime, config, deployment.exportHfId ?? "");
}

/** Projection exportable d'un déploiement : ce que la commande as-run doit rendre. */
export function deploymentForExport(deployment: Deployment): DeploymentExport {
  const config: Record<string, unknown> = { ...(deployment.systemConfig ?? {}) };
  const defaults: Record<string, unknown> = {
    model: deployment.exportHfId,
    runtime_version: deployment.runtimeVersion,
    gpu_type: deployment.gpuType,
    num_gpus: deployment.gpus,
    max_system_replicas: deployment.replicas,
    quantization: deployment.precision,
    max_model_len: deployment.contextCap,
    tensor_parallel_size: deployment.tensorParallel,
    data_parallel_size: deployment.dataParallel === 1 ? undefined : deployment.dataParallel,
  };
  for (const [key, value] of Object.entries(defaults)) {
    if (config[key] === undefined && value !== undefined && value !== null) config[key] = value;
  }
  return { runtime: deployment.runtime, systemConfig: config };
}
