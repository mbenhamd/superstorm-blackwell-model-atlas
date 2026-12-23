/**
 * Short, evidence-bounded documentation for the runtime flags shown in the
 * engine and methodology pages. A flag name maps to an engine-specific
 * meaning; the `equivalent` field records the spelling used by the other
 * engine only when the mapping is mechanical. Semantics are not asserted
 * equal: the console keeps that distinction in `run-config.ts`.
 */

export interface FlagDoc {
  /** Engine flag, including the leading `--`. */
  flag: string;
  /** Engine that documents the flag. */
  engine: "vLLM" | "SGLang";
  label: string;
  description: string;
  /** Flag spelling in the other engine, when one is documented. */
  equivalent?: string;
  /** Recorded `runtime_config` key that carries the same control. */
  recorded?: string;
}

export const FLAG_DOCS: readonly FlagDoc[] = [
  {
    flag: "--kv-cache-dtype",
    engine: "vLLM",
    label: "KV cache dtype",
    description: "Storage type for the key/value cache. fp8 lowers cache footprint and can change numerics; it is not a weights precision.",
    recorded: "kv_cache_dtype",
  },
  {
    flag: "--max-num-seqs",
    engine: "vLLM",
    label: "Maximum sequences",
    description: "Upper bound on sequences scheduled together in one engine step; the console's capacity sweep finds the highest concurrency that still meets the SLO.",
    equivalent: "--max-running-requests",
    recorded: "max_num_seqs",
  },
  {
    flag: "--max-running-requests",
    engine: "SGLang",
    label: "Maximum running requests",
    description: "SGLang's bound on concurrently running requests. It maps to vLLM's --max-num-seqs by name; scheduler behaviour can differ.",
    equivalent: "--max-num-seqs",
    recorded: "max_running_requests",
  },
  {
    flag: "--gpu-memory-utilization",
    engine: "vLLM",
    label: "GPU memory fraction",
    description: "Fraction of device memory the engine may reserve for weights, KV cache and activations. Higher values leave less headroom for other processes.",
    equivalent: "--mem-fraction-static",
    recorded: "gpu_memory_utilization",
  },
  {
    flag: "--mem-fraction-static",
    engine: "SGLang",
    label: "Static memory fraction",
    description: "SGLang's share of device memory reserved for the static memory pool. It maps to vLLM's --gpu-memory-utilization by name, not by an asserted equality of allocation policy.",
    equivalent: "--gpu-memory-utilization",
    recorded: "mem_fraction_static",
  },
  {
    flag: "--enable-prefix-caching",
    engine: "vLLM",
    label: "Prefix caching",
    description: "Reuse the KV cache of a shared prompt prefix across requests. The console normalises the boolean form and the --no- form to on/off.",
    recorded: "enable_prefix_caching",
  },
  {
    flag: "--no-enable-prefix-caching",
    engine: "vLLM",
    label: "Disable prefix caching",
    description: "Explicit off form of vLLM prefix caching. It normalises to off, not to an absent flag.",
    equivalent: "--disable-radix-cache",
    recorded: "enable_prefix_caching",
  },
  {
    flag: "--disable-radix-cache",
    engine: "SGLang",
    label: "Disable radix cache",
    description: "SGLang's prefix cache is radix-based; disabling it normalises to off. The inversion is explicit in the console's control mapping.",
    equivalent: "--no-enable-prefix-caching",
    recorded: "disable_radix_cache",
  },
  {
    flag: "--max-model-len",
    engine: "vLLM",
    label: "Maximum context length",
    description: "Context window the engine accepts. It must cover the workload's input plus output budget; a larger value can consume more KV cache.",
    equivalent: "--context-length",
    recorded: "max_model_len",
  },
  {
    flag: "--context-length",
    engine: "SGLang",
    label: "Context length",
    description: "SGLang's context window setting. It maps to vLLM's --max-model-len by name; the effective limit also depends on the model configuration.",
    equivalent: "--max-model-len",
    recorded: "context_length",
  },
  {
    flag: "--tensor-parallel-size",
    engine: "vLLM",
    label: "Tensor parallelism",
    description: "Number of GPUs across which one model replica is sharded. The console records topology separately from the GPU count.",
    equivalent: "--tp-size",
    recorded: "tensor_parallel_size",
  },
  {
    flag: "--tp-size",
    engine: "SGLang",
    label: "Tensor parallelism",
    description: "SGLang's tensor-parallel width. It maps to vLLM's --tensor-parallel-size by name.",
    equivalent: "--tensor-parallel-size",
    recorded: "tp_size",
  },
  {
    flag: "--quantization",
    engine: "vLLM",
    label: "Quantization",
    description: "Quantization method the engine applies. The console treats the configured precision and the run's recorded precision as evidence fields, not as a quality score.",
    recorded: "quantization",
  },
  {
    flag: "--dtype",
    engine: "vLLM",
    label: "Activation dtype",
    description: "Data type for activations and, unless overridden, weights. It is distinct from the KV-cache dtype.",
    recorded: "dtype",
  },
  {
    flag: "--enable-chunked-prefill",
    engine: "vLLM",
    label: "Chunked prefill",
    description: "Split long prompts into chunks so decode work can interleave. It can change TTFT and inter-token latency under load.",
    recorded: "enable_chunked_prefill",
  },
  {
    flag: "--enforce-eager",
    engine: "vLLM",
    label: "Eager execution",
    description: "Disable CUDA graphs and run eagerly. Useful for compatibility probes; it generally costs throughput.",
    recorded: "enforce_eager",
  },
  {
    flag: "--trust-remote-code",
    engine: "vLLM",
    label: "Trust remote code",
    description: "Allow model-repository Python code to run in the engine process. The console records the flag but does not treat it as a performance control.",
    recorded: "trust_remote_code",
  },
  {
    flag: "--served-model-name",
    engine: "vLLM",
    label: "Served model name",
    description: "Name exposed by the OpenAI-compatible endpoint. The console refuses to override it in a benchmark request: the card's identity comes from its configuration.",
    recorded: "served_model_name",
  },
] as const;

const BY_FLAG = new Map(FLAG_DOCS.map((doc) => [doc.flag, doc]));

/** Documentation for a flag, or undefined when the console has no reviewed text. */
export function flagDoc(flag: string): FlagDoc | undefined {
  return BY_FLAG.get(flag.trim());
}

/** Human label; falls back to the flag itself so an undocumented flag stays readable. */
export function flagLabel(flag: string): string {
  return flagDoc(flag)?.label ?? flag;
}

/** Reviewed description, or an explicit absence instead of invented prose. */
export function flagDescription(flag: string): string {
  return flagDoc(flag)?.description ?? "No reviewed description for this flag.";
}

/** The other engine's spelling, when the mapping is documented. */
export function flagEquivalent(flag: string): string | undefined {
  return flagDoc(flag)?.equivalent;
}

/** All documented flags for one engine, in documentation order. */
export function flagsForEngine(engine: "vLLM" | "SGLang"): FlagDoc[] {
  return FLAG_DOCS.filter((doc) => doc.engine === engine);
}

/** Documented flags that carry a recorded `runtime_config` key. */
export function documentedControls(): FlagDoc[] {
  return FLAG_DOCS.filter((doc) => doc.recorded !== undefined);
}
