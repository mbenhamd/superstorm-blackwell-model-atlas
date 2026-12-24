import type { Deployment } from "./types.js";

/**
 * Short knob chips for a configuration, in the console's vocabulary ("kv fp8", "eagle ×3", "mtp ×5", "ctx 262144").
 * Source: the applied run's recorded runtime_config when present (what actually ran), otherwise the catalog's
 * engine arguments (what is configured). Primary chips come first (KV dtype, speculative decoding, context),
 * then secondary knobs; callers show the first few and fold the rest into "+N". Values are read, never inferred.
 */
export function configChips(deployment: Pick<Deployment, "runConfig" | "engineArgs" | "systemConfig">): string[] {
  if (!deployment.runConfig && !deployment.systemConfig) return fromArgs(deployment.engineArgs);
  const controls = Object.entries(deployment.systemConfig ?? {}).filter(([key]) => RUN_KEYS.has(key) || key === "campaign_recipe_sha256");
  return fromRunConfig({ ...Object.fromEntries(controls), ...deployment.runConfig });
}

const flagMap = (args: readonly string[]): Map<string, string> => {
  const map = new Map<string, string>();
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!;
    if (!arg.startsWith("--")) continue;
    const [name, inline] = arg.split("=", 2) as [string, string | undefined];
    const next = args[index + 1];
    const value = inline ?? (next !== undefined && !next.startsWith("--") ? next : "");
    if (inline === undefined && value) index += 1;
    map.set(name, value);
  }
  return map;
};

const json = (text: string | undefined): Record<string, unknown> | null => {
  if (!text) return null;
  try { const value = JSON.parse(text) as unknown; return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null; } catch { return null; }
};

const kvChip = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const normalised = value.trim().toLowerCase();
  if (!normalised || normalised === "auto" || normalised === "none" || normalised === "default" || normalised === "(default)") return null;
  return `kv ${normalised === "fp8_e4m3" ? "fp8" : normalised}`;
};
const ctxChip = (value: unknown): string | null => (typeof value === "number" || (typeof value === "string" && /^\d+$/.test(value))) ? `ctx ${value}` : null;

const sentinel = (value: unknown): boolean => value == null || typeof value === "string" && ["", "null", "none", "default", "(default)", "auto"].includes(value.trim().toLowerCase());
const booleanText = (value: unknown): boolean | null => {
  if (value === true || (typeof value === "string" && value.trim().toLowerCase() === "true")) return true;
  if (value === false || (typeof value === "string" && value.trim().toLowerCase() === "false")) return false;
  return null;
};

function speculativeChip(algorithm: unknown, steps: unknown): string | null {
  if (typeof algorithm !== "string" || !algorithm || sentinel(algorithm) || booleanText(algorithm) !== null) return null;
  const name = algorithm.toLowerCase().replace(/_/g, "-");
  const n = typeof steps === "number" ? steps : typeof steps === "string" && /^\d+$/.test(steps) ? Number(steps) : null;
  return n ? `${name} ×${n}` : name;
}

function fromArgs(args: readonly string[]): string[] {
  const flags = flagMap(args);
  const config = json(flags.get("--speculative-config"));
  const primary = [
    kvChip(flags.get("--kv-cache-dtype")),
    config ? speculativeChip(config.method, config.num_speculative_tokens) : speculativeChip(flags.get("--speculative-algorithm"), flags.get("--speculative-num-steps") ?? flags.get("--speculative-dspark-block-size")),
    ctxChip(flags.get("--max-model-len") ?? flags.get("--context-length")),
  ];
  const attention = flags.get("--attention-backend") ?? (json(flags.get("--attention-config"))?.backend as string | undefined);
  const dp = flags.get("--data-parallel-size") ?? flags.get("--dp-size");
  const ep = flags.has("--enable-expert-parallel") || flags.has("--ep-size");
  const seqs = flags.get("--max-num-seqs") ?? flags.get("--max-running-requests");
  const moe = flags.get("--moe-backend") ?? flags.get("--moe-runner-backend");
  const secondary = [
    attention ? `attn ${String(attention).toLowerCase()}` : null,
    ep ? `ep${flags.get("--ep-size") ? ` ${flags.get("--ep-size")}` : ""}` : null,
    dp ? `dp ${dp}` : null,
    seqs ? `seqs ${seqs}` : null,
    moe ? `moe ${moe}` : null,
    flags.get("--quantization") ? `quant ${flags.get("--quantization")}` : null,
  ];
  return [...primary, ...secondary].filter((chip): chip is string => chip !== null);
}

const RUN_KEYS = new Set(["kv_cache_dtype", "speculative_algorithm", "speculative_method", "speculative_config", "num_speculative_tokens", "speculative_num_steps", "speculative_depth", "speculative_num_draft_tokens", "max_model_len", "context_length", "attention_backend", "max_num_seqs", "max_running_requests", "gpu_memory_utilization", "mem_fraction_static", "enable_prefix_caching", "disable_radix_cache"]);
function fromRunConfig(config: Record<string, unknown>): string[] {
  const spec = config.speculative_config && typeof config.speculative_config === "object" ? config.speculative_config as Record<string, unknown> : null;
  const prefixCaching = booleanText(config.enable_prefix_caching);
  const radixDisabled = booleanText(config.disable_radix_cache);
  const campaignMetadata = Object.keys(config).some((key) => key.startsWith("campaign_"));
  const prefixChip = campaignMetadata && prefixCaching === false ? null : prefixCaching === false || radixDisabled === true ? "prefix cache off" : prefixCaching === true || radixDisabled === false ? "prefix cache on" : null;
  const chips = [
    sentinel(config.kv_cache_dtype) ? null : kvChip(config.kv_cache_dtype),
    spec ? speculativeChip(spec.method, spec.num_speculative_tokens ?? spec.speculative_num_draft_tokens ?? spec.speculative_depth) : speculativeChip(config.speculative_algorithm ?? config.speculative_method, config.num_speculative_tokens ?? config.speculative_num_steps ?? config.speculative_num_draft_tokens ?? config.speculative_depth),
    ctxChip(config.max_model_len ?? config.context_length),
    typeof config.attention_backend === "string" && !sentinel(config.attention_backend) ? `attn ${config.attention_backend.toLowerCase()}` : null,
    config.max_num_seqs ?? config.max_running_requests ? `seqs ${String(config.max_num_seqs ?? config.max_running_requests)}` : null,
    config.gpu_memory_utilization ?? config.mem_fraction_static ? `mem ${String(config.gpu_memory_utilization ?? config.mem_fraction_static)}` : null,
    prefixChip,
  ];
  // Remaining recorded keys stay visible as key=value (the "+N" overflow), so nothing recorded is hidden.
  const rest = Object.keys(config).filter((key) => !RUN_KEYS.has(key) && !key.startsWith("campaign_") && !sentinel(config[key])).sort().map((key) => `${key}=${typeof config[key] === "object" ? JSON.stringify(config[key]) : String(config[key])}`);
  return [...chips.filter((chip): chip is string => chip !== null), ...rest];
}
