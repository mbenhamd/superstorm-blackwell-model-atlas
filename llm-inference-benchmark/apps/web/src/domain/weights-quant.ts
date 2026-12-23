import type { Deployment, Precision } from "./types.js";

/**
 * Axe de quantification des poids, du plus large au plus étroit. C'est l'ordre
 * d'affichage de la console ; il ne présume pas de la qualité relative.
 */
export const QUANT_VALUES = ["BF16", "FP8", "FP4/FP8", "MXFP4", "NVFP4"] as const;
export type Quant = (typeof QUANT_VALUES)[number];

/** Quantification retenue quand aucune valeur n'est enregistrée. */
export const QUANT_DEFAULT: Quant = "BF16";

/** Rang d'affichage d'une quantification ; les valeurs inconnues passent en dernier. */
export function quantIndex(value: string | null | undefined): number {
  if (!value) return QUANT_VALUES.length;
  const index = (QUANT_VALUES as readonly string[]).indexOf(value.trim().toUpperCase());
  return index < 0 ? QUANT_VALUES.length : index;
}

function canonical(value: unknown): Quant | null {
  if (typeof value !== "string") return null;
  const folded = value.trim().toUpperCase();
  if (folded === "FP4/FP8" || folded === "FP8/FP4" || folded === "FP4-FP8") return "FP4/FP8";
  return (QUANT_VALUES as readonly string[]).includes(folded) ? (folded as Quant) : null;
}

function fromRecord(record: Record<string, unknown>): Quant | null {
  for (const key of ["precision", "quantization", "quant", "weights_quantization", "weight_precision"]) {
    const found = canonical(record[key]);
    if (found) return found;
  }
  const runtimeConfig = record.runtimeConfig ?? record.runtime_config;
  if (runtimeConfig && typeof runtimeConfig === "object" && !Array.isArray(runtimeConfig)) {
    const nested = fromRecord(runtimeConfig as Record<string, unknown>);
    if (nested) return nested;
  }
  const args = record.engineArgs ?? record.args;
  if (Array.isArray(args)) {
    for (let index = 0; index < args.length; index += 1) {
      const arg = args[index];
      if (typeof arg !== "string") continue;
      const inline = arg.match(/^--quantization(?:=|\s+)(.+)$/);
      if (inline) {
        const found = canonical(inline[1]);
        if (found) return found;
      }
      if (arg === "--quantization" || arg === "-q") {
        const found = canonical(args[index + 1]);
        if (found) return found;
      }
    }
  }
  return null;
}

/**
 * Quantification réellement enregistrée pour un déploiement, un run ou un
 * runtime_config. Ne devine jamais depuis le nom du modèle : absent → null.
 */
export function recordedQuant(input: unknown): Quant | null {
  if (typeof input === "string") return canonical(input);
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const record = input as Record<string, unknown>;
  const direct = fromRecord(record);
  if (direct) return direct;
  const precision = (input as Deployment).precision as Precision | undefined;
  return canonical(precision);
}
