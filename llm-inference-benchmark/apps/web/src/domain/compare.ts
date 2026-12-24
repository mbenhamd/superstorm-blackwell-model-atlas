import { consoleDatasetName, measuredDeployment } from "./catalog.js";
import { capacity, DEFAULT_SLO, rankConfigurations } from "./metrics.js";
import type { BenchmarkRun, Capacity, Deployment, SloPolicy, Snapshot } from "./types.js";

/**
 * Panier de comparaison : une entrée par configuration retenue. Le dataset est
 * une colonne de la matrice, pas une propriété de l'entrée ; une entrée peut
 * toutefois mémoriser le dataset qui l'a fait entrer dans le panier.
 */
export interface CompareEntry {
  /** Identité stable de la configuration dans le panier. */
  id: string;
  configurationId: string;
  /** Dataset de la mesure qui représente l'entrée ; "" pour une configuration non mesurée. */
  dataset: string;
  label: string;
  deployment: Deployment;
  /** Capacité sous le SLO courant, quand une mesure existe. */
  capacity?: Capacity;
}

export const DEFAULT_BASKET_SIZE = 4;
export const MAX_COMPARE_CONFIGURATIONS = DEFAULT_BASKET_SIZE;

const catalogOf = (snapshot: Snapshot): Deployment[] =>
  snapshot.configurations?.length ? snapshot.configurations : snapshot.deployments;

const time = (run: BenchmarkRun): number => Date.parse(run.runDate);

/** Identité de panier d'un déploiement : sa configuration, jamais son dataset. */
export function compareIdOf(deployment: Deployment): string {
  return deployment.configurationId || deployment.id;
}

/** Libellé console « modèle • configuration • TPn • Nx GPU ». */
export function compareLabelOf(deployment: Deployment, modelName?: string | null): string {
  const owner = modelName || deployment.exportLabel || deployment.modelId;
  const tp = deployment.tensorParallel > 1 ? `TP${deployment.tensorParallel}` : "TP1";
  return `${owner} • ${deployment.knob ?? deployment.id} • ${tp} • ${deployment.gpus}x GPU`;
}

/**
 * Vue mesurée d'une configuration sous un run : le run fournit les métriques et
 * la topologie, la configuration garde son identité de catalogue.
 */
export function deploymentForRun(deployment: Deployment, run: BenchmarkRun): Deployment {
  return measuredDeployment(deployment, run);
}

/** Déploiement mesuré correspondant à un run du snapshot ; undefined si le run ou sa configuration manque. */
export function deploymentForRunId(snapshot: Snapshot, runId: string): Deployment | undefined {
  const run = (snapshot.runs ?? []).find((item) => item.id === runId);
  if (!run) return undefined;
  const base = catalogOf(snapshot).find((deployment) => deployment.configurationId === run.configurationId);
  return base ? measuredDeployment(base, run) : undefined;
}

/** Run le plus récent d'une configuration sur un dataset (ou sur tous si dataset est vide). */
function newestRunFor(snapshot: Snapshot, configurationId: string, dataset?: string): BenchmarkRun | undefined {
  // Repository datasets have historical aliases; compare the console identity, not the raw spelling.
  // The run keeps its raw `identity.dataset` for provenance.
  const wanted = dataset ? consoleDatasetName(dataset) : "";
  return (snapshot.runs ?? [])
    .filter((run) => run.configurationId === configurationId && (!wanted || consoleDatasetName(run.identity.dataset) === wanted))
    .sort((a, b) => time(b) - time(a) || b.id.localeCompare(a.id))[0];
}

function entryOf(snapshot: Snapshot, deployment: Deployment, dataset: string, slo: SloPolicy): CompareEntry {
  const model = snapshot.models.find((item) => item.id === deployment.modelId);
  const measured = deployment.evidence === "measured" && deployment.points.length > 0;
  return {
    id: compareIdOf(deployment),
    configurationId: deployment.configurationId || deployment.id,
    dataset,
    label: compareLabelOf(deployment, model?.name),
    deployment,
    ...(measured ? { capacity: capacity(deployment, slo) } : {}),
  };
}

/**
 * Résout les identités du panier vers des entrées. Une identité peut être
 * l'id de configuration, l'id de déploiement (`config@dataset`) ou un ancien
 * id conservé par le client. L'ordre demandé est préservé, les doublons retirés.
 */
export function resolveCompareEntries(
  snapshot: Snapshot,
  ids: readonly string[],
  dataset = "",
  slo: SloPolicy = DEFAULT_SLO,
): CompareEntry[] {
  const catalog = catalogOf(snapshot);
  const measured = snapshot.deployments.filter((deployment) => deployment.evidence === "measured");
  const entries: CompareEntry[] = [];
  const seen = new Set<string>();
  for (const raw of ids) {
    const id = raw.trim();
    if (!id) continue;
    const selectedRun = (snapshot.runs ?? []).find((run) => `run:${run.id}` === id || run.id === id);
    if (selectedRun && !selectedRun.configurationId) continue;
    const direct = [...measured, ...catalog].find(
      (deployment) => deployment.id === id || compareIdOf(deployment) === id || `${compareIdOf(deployment)}@${deployment.workloadId}` === id,
    );
    const configurationId = selectedRun?.configurationId ?? (direct ? compareIdOf(direct) : id.split("@")[0]!);
    const entryKey = selectedRun ? `run:${selectedRun.id}` : configurationId;
    if (seen.has(entryKey)) continue;
    const base = catalog.find((deployment) => compareIdOf(deployment) === configurationId);
    if (!base) continue;
    // A `config@dataset` identity names the requested column even when no deployment row matches it.
    const suffixDataset = !selectedRun && id.includes("@") ? id.slice(id.indexOf("@") + 1) : "";
    const wantedDataset = dataset || suffixDataset || selectedRun?.identity.dataset || direct?.workloadId || "";
    const canonicalDataset = wantedDataset ? consoleDatasetName(wantedDataset) : "";
    if (selectedRun && dataset && consoleDatasetName(selectedRun.identity.dataset) !== canonicalDataset) continue;
    const run = selectedRun ?? newestRunFor(snapshot, configurationId, canonicalDataset || undefined);
    const deployment = run
      ? measuredDeployment(base, run)
      : direct && direct.evidence === "measured" && direct.workloadId === canonicalDataset
        // Reuse a measured row only for the workload it actually measured; another column stays reference.
        ? direct
        : { ...base, workloadId: canonicalDataset || base.workloadId, evidence: "reference" as const, points: [] };
    const entry = entryOf(snapshot, deployment, deployment.workloadId, slo);
    entries.push(selectedRun ? { ...entry, id: entryKey, deployment: { ...deployment, id: entryKey } } : entry);
    seen.add(entryKey);
  }
  return entries;
}

/** Clé de ligne de comparaison : la configuration, partagée par tous ses datasets. */
export function compareRowKeyOf(value: CompareEntry | Deployment): string {
  return "deployment" in value ? value.id : (value.configurationId || value.id);
}

/** Clés de lignes uniques, dans l'ordre d'apparition. */
export function compareRowKeys(values: readonly (CompareEntry | Deployment)[]): string[] {
  return [...new Set(values.map(compareRowKeyOf))];
}

/**
 * Normalise une sélection de panier : trim, doublons et identités absentes
 * retirés, ordre conservé, au plus quatre configurations.
 */
export function normalizeCompareIds(ids: readonly string[], available: readonly (CompareEntry | Deployment)[] = []): string[] {
  const known = available.length ? new Set(available.map(compareRowKeyOf)) : null;
  const result: string[] = [];
  for (const raw of ids) {
    const id = raw.trim();
    if (!id) continue;
    const key = id.includes("@") ? id.split("@")[0]! : id;
    if (known && !known.has(key)) continue;
    if (!result.includes(key)) result.push(key);
    if (result.length >= MAX_COMPARE_CONFIGURATIONS) break;
  }
  return result;
}

/**
 * Réancre une sélection après un changement de catalogue : garde les ids
 * encore valides et complète avec les entrées disponibles, sans dépasser la
 * taille du panier. Utile quand une configuration disparaît d'un snapshot.
 */
export function reanchorCompareIds(
  ids: readonly string[],
  entries: readonly (CompareEntry | Deployment)[],
  limit = MAX_COMPARE_CONFIGURATIONS,
): string[] {
  const available = entries.map(compareRowKeyOf);
  const keep = normalizeCompareIds(ids, entries).slice(0, limit);
  for (const key of available) {
    if (keep.length >= limit) break;
    if (!keep.includes(key)) keep.push(key);
  }
  return keep;
}

/** État d'une cellule de couverture : mesurée, mesurée sans niveau SLO, ou non exécutée. */
export type CoverageState = "measured" | "unavailable-rate" | "no-slo-level" | "not-run";

export interface CoverageRow extends Array<CoverageState> {
  key: string;
  label: string;
}

export interface CoverageMatrix extends Array<CoverageRow> {
  datasets: string[];
}

const cellState = (deployment: Deployment | undefined, slo: SloPolicy): CoverageState => {
  if (!deployment || deployment.evidence !== "measured" || deployment.points.length === 0) return "not-run";
  const result = capacity(deployment, slo);
  if (result.highestPassingConcurrency === null) return "no-slo-level";
  return result.sustainableTpmPerGpu === null ? "unavailable-rate" : "measured";
};

/**
 * Matrice configurations × datasets. `measured` : au moins un niveau mesuré
 * passe le SLO ; `no-slo-level` : mesuré mais aucun niveau ne passe ;
 * `not-run` : aucune mesure sur ce dataset.
 */
export function coverageMatrix(
  snapshot: Snapshot,
  entries: readonly (CompareEntry | Deployment)[],
  datasets: readonly string[],
  slo: SloPolicy = DEFAULT_SLO,
): CoverageMatrix {
  const keys = compareRowKeys(entries);
  const labels = new Map(entries.map((entry) => [compareRowKeyOf(entry), "label" in entry ? entry.label : compareLabelOf(entry)]));
  const rows = keys.map((key): CoverageRow => {
    const cells = datasets.map((dataset) => {
      if (key.startsWith("run:")) {
        const run = entries.find((entry) => compareRowKeyOf(entry) === key);
        const exact = run && "deployment" in run ? run.deployment : run;
        return cellState(exact?.workloadId === dataset ? exact : undefined, slo);
      }
      const found = snapshot.deployments.find(
        (deployment) => compareRowKeyOf(deployment) === key && deployment.workloadId === dataset && deployment.evidence === "measured",
      );
      return cellState(found, slo);
    });
    const row = cells as CoverageRow;
    row.key = key;
    row.label = labels.get(key) ?? key;
    return row;
  });
  const matrix = rows as CoverageMatrix;
  matrix.datasets = [...datasets];
  return matrix;
}

/**
 * Raccourci : les configurations classées pour un dataset deviennent les
 * entrées du panier. Sert aux pages qui n'ont pas encore d'état de panier.
 */
export function defaultCompareEntries(snapshot: Snapshot, dataset = "", slo: SloPolicy = DEFAULT_SLO, limit = DEFAULT_BASKET_SIZE): CompareEntry[] {
  const rows = rankConfigurations(snapshot, dataset || snapshot.workloads[0]?.id || "", slo).slice(0, limit);
  return rows.map((row) => entryOf(snapshot, row.deployment, row.deployment.workloadId, slo));
}
