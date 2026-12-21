/** Check the full model graph before selecting artifacts for a platform. */
type Row = Record<string, any>;

export function engineLabel(engine: string): "vLLM" | "SGLang" {
  if (engine === "vllm") return "vLLM";
  if (engine === "sglang") return "SGLang";
  throw new Error(`Unsupported B300 engine: ${engine}`);
}

// These references predate the archive and point to a different revision than the B300 FP8 row.
const historical = new Set([
  "qwen3.8-flash-next.fp8.vllm.mi355x.tp4",
  "qwen3.8-flash-next.fp8.sglang.mi355x.tp1",
]);
const supportsAMD = (row: Row) => !row.reference_platforms || row.reference_platforms.includes("amd-mi355x");

function unique(rows: Row[], key: string): Map<string, Row> {
  const result = new Map<string, Row>();
  for (const row of rows) {
    const id = row[key];
    if (typeof id !== "string" || !id.trim() || result.has(id)) throw new Error(`Invalid or duplicate ${key}: ${id}`);
    result.set(id, row);
  }
  return result;
}

export function checkIdentities(models: Row[], checkpoints: Row[], configurations: Row[]) {
  const pins = unique(checkpoints, "key");
  const configs = unique(configurations, "id");
  const byModel = unique(models, "key");
  const seen = new Set<string>();
  for (const model of models) {
    const keys: string[] = model.mi355x_checkpoint_keys ?? [];
    if (new Set(keys).size !== keys.length || keys.some((key) => pins.get(key)?.model_key !== model.key)) {
      throw new Error(`Invalid checkpoint links for ${model.key}`);
    }
  }
  for (const pin of checkpoints) {
    const model = byModel.get(pin.model_key);
    const pair = `${pin.hf_id}@${pin.revision}`;
    if (typeof pin.hf_id !== "string" || !pin.hf_id.trim() || typeof pin.revision !== "string" ||
        !/^[0-9a-f]{40}$/.test(pin.revision) || seen.has(pair)) {
      throw new Error(`Invalid or duplicate checkpoint identity for ${pin.key}`);
    }
    seen.add(pair);
    if (!model?.mi355x_checkpoint_keys?.includes(pin.key) || !supportsAMD(model)) {
      throw new Error(`Missing MI355X owner for ${pin.key}`);
    }
    const variants = unique(model.variants, "key");
    const artifact = variants.get(pin.variant_key);
    const matches = (v: Row) => v.hf_id === pin.hf_id && v.revision === pin.revision;
    if (!artifact || !supportsAMD(artifact) || !matches(artifact) || model.variants.filter(matches).length !== 1) {
      throw new Error(`Ambiguous or missing variant for ${pin.key}`);
    }
    const ids: string[] = pin.configuration_ids;
    if (new Set(ids).size !== ids.length || ids.some((id) => configs.get(id)?.checkpoint_key !== pin.key)) {
      throw new Error(`Invalid reference links for ${pin.key}`);
    }
  }
  for (const c of configurations) {
    if (c.hardware_platform !== "amd-mi355x") {
      if (c.checkpoint_key || c.artifact_variant_key) throw new Error(`MI355X link on another platform: ${c.id}`);
      continue;
    }
    if (!c.checkpoint_key && !c.artifact_variant_key && historical.has(c.id) &&
        c.model_key === "qwen3.8-flash-next" && c.hf_id === "Qwen/Qwen3.8-Flash-Next-FP8" &&
        c.model_revision === "7fb48d708ca6cd8eeed8f4db0433be18af96984f") continue;
    const pin = pins.get(c.checkpoint_key);
    if (!pin || c.model_key !== pin.model_key || c.artifact_variant_key !== pin.variant_key ||
        c.hf_id !== pin.hf_id || c.model_revision !== pin.revision || !pin.configuration_ids.includes(c.id)) {
      throw new Error(`Configuration ${c.id} does not match its checkpoint`);
    }
  }
}
