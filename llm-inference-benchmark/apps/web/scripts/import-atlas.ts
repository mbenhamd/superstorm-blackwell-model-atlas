/**
 * Checks the committed console catalog against the pinned atlas snapshot.
 *
 *   bun scripts/import-atlas.ts --check
 *
 * The node's catalog is vendored at src/data/atlas.json from the research
 * atlas revision recorded in `atlas.commit`. This repository does not read
 * the parent atlas at build time: the committed file is the source of truth
 * for an air-gapped build. `--check` verifies the schema, the frozen counts,
 * unique ids and that every AA release with a catalog key carries a
 * publisher URL; it exits non-zero on drift. Regeneration from the parent
 * atlas is intentionally not performed here, because the node catalog is a
 * reviewed subset (12 models, 54 configurations, 9 workloads) and a blind
 * import would replace it with the upstream superset.
 */
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const file = Bun.file(join(root, "src/data/atlas.json"));
if (!await file.exists()) {
  console.error("import-atlas: src/data/atlas.json is missing");
  process.exit(1);
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const list = (value: unknown): Json[] => Array.isArray(value) ? value.filter(isObject) : [];
const problems: string[] = [];
const document = await file.json() as Json;
if (!isObject(document)) {
  console.error("import-atlas: catalog must be an object");
  process.exit(1);
}
const atlas = isObject(document.atlas) ? document.atlas : {};
if (typeof atlas.commit !== "string" || !/^[0-9a-f]{40}$/.test(atlas.commit)) problems.push("atlas.commit must be a full 40-character revision");
if (typeof atlas.asOf !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(atlas.asOf)) problems.push("atlas.asOf must be an ISO date");

const models = list(document.models);
const configurations = list(document.configurations);
const workloads = list(document.workloads);
const hardware = list(document.hardware);
const intelligence = isObject(document.intelligence) ? document.intelligence : {};
const releases = list(intelligence.releases);

if (models.length !== 12) problems.push(`models: expected 12, found ${models.length}`);
if (configurations.length !== 54) problems.push(`configurations: expected 54, found ${configurations.length}`);
if (workloads.length !== 10) problems.push(`workloads: expected 10 (9 registry profiles plus the legacy balanced profile), found ${workloads.length}`);
if (hardware.length !== 1) problems.push(`hardware: expected 1, found ${hardware.length}`);

const unique = (rows: Json[], field: string, label: string): void => {
  const seen = new Set<string>();
  for (const row of rows) {
    const value = row[field];
    if (typeof value !== "string" || !value) { problems.push(`${label}: missing ${field}`); continue; }
    if (seen.has(value)) problems.push(`${label}: duplicate ${field} ${value}`);
    seen.add(value);
  }
};
unique(models, "id", "models");
unique(configurations, "id", "configurations");
unique(workloads, "id", "workloads");

for (const model of models) {
  if (typeof model.hfId !== "string" || !/^[^/]+\/[^/]+$/.test(model.hfId)) problems.push(`model ${String(model.id)}: hfId must be a Hugging Face repository id`);
}
for (const configuration of configurations) {
  if (typeof configuration.modelId !== "string") problems.push(`configuration ${String(configuration.id)}: missing modelId`);
  if (!models.some((model) => model.id === configuration.modelId)) problems.push(`configuration ${String(configuration.id)}: unknown model ${String(configuration.modelId)}`);
}
for (const release of releases) {
  const key = release.catalogKey;
  if (typeof key !== "string" || !key) continue;
  if (!models.some((model) => model.id === key)) problems.push(`intelligence release ${key}: no catalog model`);
  if (typeof release.weightsUrl !== "string" || !/^https:\/\/huggingface\.co\/[^/]+\/[^/]+$/.test(release.weightsUrl)) {
    problems.push(`intelligence release ${key}: weightsUrl must be a Hugging Face repository URL`);
  }
}

if (problems.length) {
  for (const problem of problems) console.error(`import-atlas: ${problem}`);
  process.exit(1);
}
console.log(`import-atlas: catalog OK (${models.length} models, ${configurations.length} configurations, ${workloads.length} workloads, ${releases.filter((release) => typeof release.catalogKey === "string").length} AA releases)`);
