import raw from "../../../data/external-benchmarks.json";
import { ATLAS } from "../../domain/catalog.js";
import { parseExternalDataset, type ExternalDataset } from "../../domain/external.js";

/**
 * External published results bundled with the console (data/external-benchmarks.json, written and checked by
 * scripts/import-external.ts). Evidence class "external": shown beside, never inside, measured rankings. Parsed and
 * validated once, on first use.
 */
let dataset: ExternalDataset | null = null;
/**
 * The published export can name a model or configuration the node catalog does not
 * list. Such records stay external-only: they are parsed and can be inspected, but
 * the UI never joins them to a catalog model or configuration. Extending the
 * reference sets keeps the shared export loadable without inventing catalog rows.
 */
export function catalogRefs(input: unknown): { modelIds: Set<string>; configurationModels: Map<string, string> } {
  const modelIds = new Set(ATLAS.models.map((model) => model.id));
  const configurationModels = new Map(ATLAS.configurations.map((config) => [config.id, config.modelId]));
  const records = typeof input === "object" && input !== null && "records" in input && Array.isArray(input.records) ? input.records : [];
  for (const record of records) {
    if (typeof record !== "object" || record === null) continue;
    const modelId = "modelId" in record && typeof record.modelId === "string" ? record.modelId : null;
    if (!modelId) continue;
    modelIds.add(modelId);
    for (const key of ["catalogConfigurationId", "closestCatalogConfigurationId"] as const) {
      const id = key in record && typeof record[key] === "string" ? record[key] : null;
      if (id && !configurationModels.has(id)) configurationModels.set(id, modelId);
    }
  }
  return { modelIds, configurationModels };
}
export function externalDataset(): ExternalDataset {
  dataset ??= parseExternalDataset(raw as unknown, catalogRefs(raw as unknown));
  return dataset;
}
