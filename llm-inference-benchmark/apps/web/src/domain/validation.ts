import type { Deployment, Experiment, ExperimentInput, ExperimentStatus, Snapshot } from "./types.js";

/** Statuts de planification exposés par la console (032 / 041). */
export const STATUSES = ["Backlog", "Scheduled", "Running", "Complete", "Failed"] as const;
export type Status = (typeof STATUSES)[number];

/** Une carte ne peut planifier qu'un nombre borné de charges de travail. */
export const MAX_DATASETS = 6;

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

export class ConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConflictError";
  }
}

/** Transitions autorisées par le kanban ; toute autre transition est un conflit. */
export const TRANSITIONS: Record<Status, readonly Status[]> = {
  Backlog: ["Scheduled"],
  Scheduled: ["Running", "Backlog"],
  Running: ["Complete", "Failed"],
  Complete: [],
  Failed: ["Backlog", "Scheduled"],
};

const LEGACY_STATUSES: Record<string, Status> = {
  backlog: "Backlog",
  pending: "Backlog",
  scheduled: "Scheduled",
  queued: "Scheduled",
  running: "Running",
  benching: "Running",
  deploying: "Running",
  done: "Complete",
  complete: "Complete",
  completed: "Complete",
  failed: "Failed",
  cancelled: "Failed",
  canceled: "Failed",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new ValidationError(`${field} doit être une chaîne non vide`);
  }
  return value.trim();
}

/**
 * Datasets d'une carte : 1–6 noms uniques. Avec un snapshot, les noms sont
 * validés contre ses workloads et remis dans l'ordre du catalogue ; le repli
 * (`fallback`) sert aux cartes antérieures à la colonne `datasets`.
 */
export function parseDatasets(input: unknown): string[];
export function parseDatasets(input: unknown, snapshot: Snapshot, fallback: string): string[];
export function parseDatasets(input: unknown, snapshot?: Snapshot, fallback = ""): string[] {
  if (snapshot) {
    if (input === undefined || input === null) return [fallback];
    if (!Array.isArray(input) || input.some((item) => typeof item !== "string")) {
      throw new ValidationError("datasets doit être une liste de noms");
    }
    const datasets = [...new Set(input as string[])];
    if (datasets.length !== input.length) throw new ValidationError("chaque dataset ne peut apparaître qu'une fois");
    if (datasets.length < 1 || datasets.length > MAX_DATASETS) {
      throw new ValidationError(`choisir 1 à ${MAX_DATASETS} datasets`);
    }
    const unknown = datasets.find((id) => !snapshot.workloads.some((workload) => workload.id === id));
    if (unknown !== undefined) throw new ValidationError(`dataset inconnu : ${unknown}`);
    return snapshot.workloads.map((workload) => workload.id).filter((id) => datasets.includes(id));
  }
  const values = typeof input === "string" ? input.split(/[,\n]/) : input;
  if (!Array.isArray(values)) {
    throw new ValidationError("datasets doit être un tableau ou une chaîne");
  }
  const seen = new Set<string>();
  const datasets: string[] = [];
  for (const value of values) {
    if (typeof value !== "string") throw new ValidationError("dataset invalide");
    const name = value.trim();
    if (!name) continue;
    if (seen.has(name)) continue;
    seen.add(name);
    datasets.push(name);
  }
  if (datasets.length === 0) throw new ValidationError("au moins un dataset est requis");
  if (datasets.length > MAX_DATASETS) {
    throw new ValidationError(`au plus ${MAX_DATASETS} datasets par carte`);
  }
  return datasets;
}

/** Empreinte GPU d'une carte : puissance de deux entre 1 et 8, défaut 1. */
export function gpuFootprint(input: unknown = 1): number {
  let value: unknown = input;
  if (isRecord(input)) {
    value = input.gpu_footprint ?? input.gpuFootprint ?? input.gpus ?? input.num_gpus ?? 1;
  }
  if (typeof value === "string" && value.trim() !== "") value = Number(value);
  if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value)) {
    throw new ValidationError("gpu_footprint doit être un entier");
  }
  if (value < 1 || value > 8 || (value & (value - 1)) !== 0) {
    throw new ValidationError("gpu_footprint doit être une puissance de deux entre 1 et 8");
  }
  return value;
}

function normalizeStatus(value: unknown): Status {
  if (typeof value !== "string") throw new ValidationError("statut invalide");
  const status = LEGACY_STATUSES[value.trim().toLowerCase()];
  if (!status) throw new ValidationError(`statut inconnu : ${value}`);
  return status;
}

/**
 * Valide un formulaire de création (045) contre le catalogue complet. `configurations`
 * contient les configurations de référence, mesurées ou non ; `deployments` n'est que
 * la vue mesurée et ne doit pas restreindre les choix de planification (042).
 */
export function catalogDeployments(snapshot: Pick<Snapshot, "configurations" | "deployments">): Deployment[] {
  return snapshot.configurations ?? snapshot.deployments;
}

export function parseExperiment(raw: unknown): Experiment;
export function parseExperiment(raw: unknown, snapshot: Snapshot): ExperimentInput;
export function parseExperiment(raw: unknown, snapshot?: Snapshot): Experiment | ExperimentInput {
  if (!isRecord(raw)) throw new ValidationError("expérience invalide");
  if (snapshot) {
    const name = typeof raw.name === "string" ? raw.name.trim() : "";
    if (name.length < 3 || name.length > 100) throw new ValidationError("le nom doit contenir 3 à 100 caractères");
    const requested = typeof raw.deploymentId === "string" ? raw.deploymentId : "";
    // A legacy `config@dataset` identity still names the configuration and its dataset.
    const separator = requested.indexOf("@");
    const requestedConfiguration = separator >= 0 ? requested.slice(0, separator) : requested;
    const requestedDataset = separator >= 0 ? requested.slice(separator + 1) : "";
    const deployment = catalogDeployments(snapshot).find((item) =>
      item.id === requested || item.configurationId === requested ||
      item.id === requestedConfiguration || item.configurationId === requestedConfiguration);
    if (!deployment) throw new ValidationError("choisir une configuration existante");
    const deploymentId = deployment.configurationId;
    if (!catalogDeployments(snapshot).some((item) => item.id === deploymentId || item.configurationId === deploymentId)) {
      throw new ValidationError("choisir une configuration existante");
    }
    const fallbackDataset = requestedDataset && snapshot.workloads.some((workload) => workload.id === requestedDataset)
      ? requestedDataset
      : deployment.workloadId;
    const datasets = parseDatasets(raw.datasets, snapshot, fallbackDataset);
    const blockedReason = typeof raw.blockedReason === "string" ? raw.blockedReason.trim() : "";
    if (raw.blockedReason !== undefined && raw.blockedReason !== null && typeof raw.blockedReason !== "string") {
      throw new ValidationError("la raison de blocage doit être du texte");
    }
    if (blockedReason.length > 200) throw new ValidationError("la raison de blocage doit contenir au plus 200 caractères");
    const scheduledDate = typeof raw.scheduledDate === "string" ? raw.scheduledDate : "";
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(scheduledDate) ||
      !Number.isFinite(Date.parse(scheduledDate)) ||
      new Date(scheduledDate).toISOString().slice(0, 10) !== scheduledDate
    ) {
      throw new ValidationError("choisir une date calendaire valide");
    }
    const notes = typeof raw.notes === "string" ? raw.notes.trim() : "";
    if (notes.length > 1000) throw new ValidationError("les notes doivent contenir au plus 1 000 caractères");
    if (raw.priority !== "Normal" && raw.priority !== "High") throw new ValidationError("priorité invalide");
    return { name, deploymentId, datasets, scheduledDate, notes, priority: raw.priority, blockedReason: blockedReason || null };
  }
  const id = text(raw.id ?? raw.card_id, "id");
  const status = normalizeStatus(raw.status ?? "backlog");
  const datasets = parseDatasets(raw.datasets ?? raw.datasets_detail ?? []);
  const createdAt = typeof raw.createdAt === "string" ? raw.createdAt : String(raw.created_at ?? "");
  const scheduledDate =
    typeof raw.scheduledDate === "string"
      ? raw.scheduledDate
      : String(raw.scheduled_start_at ?? raw.scheduled_date ?? "");
  return {
    id,
    name: typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : id,
    deploymentId: String(raw.deploymentId ?? raw.deployment_id ?? raw.manifest_path ?? ""),
    datasets,
    status,
    priority: raw.priority === "High" ? "High" : "Normal",
    scheduledDate,
    owner: typeof raw.owner === "string" ? raw.owner : "",
    notes: typeof raw.notes === "string" ? raw.notes : "",
    blockedReason:
      typeof raw.blockedReason === "string"
        ? raw.blockedReason
        : typeof raw.blocked_reason === "string"
          ? raw.blocked_reason
          : null,
    version: Number.isInteger(raw.version) ? Number(raw.version) : 1,
    createdAt,
  };
}

/**
 * Reprend une carte héritée (statut backlog/done, colonnes snake_case).
 * Avec un snapshot, renvoie `null` quand la carte ne résout plus (045) ;
 * sans snapshot, lève une erreur de validation (042).
 */
export function migrateExperiment(raw: unknown): Experiment;
export function migrateExperiment(raw: unknown, snapshot: Snapshot): Experiment | null;
export function migrateExperiment(raw: unknown, snapshot?: Snapshot): Experiment | null {
  if (!isRecord(raw)) {
    if (snapshot) return null;
    throw new ValidationError("expérience invalide");
  }
  if (snapshot) {
    const item = raw as Partial<Experiment> & Record<string, unknown>;
    const status = typeof item.status === "string" ? LEGACY_STATUSES[item.status.trim().toLowerCase()] : undefined;
    if (
      typeof item.id !== "string" ||
      typeof item.name !== "string" ||
      typeof item.deploymentId !== "string" ||
      !status ||
      !Number.isInteger(item.version)
    ) {
      return null;
    }
    const separator = item.deploymentId.indexOf("@");
    const requested = separator >= 0 ? item.deploymentId.slice(0, separator) : item.deploymentId;
    const requestedDataset = separator >= 0 ? item.deploymentId.slice(separator + 1) : "";
    const deployment = catalogDeployments(snapshot).find((candidate) => candidate.id === requested || candidate.configurationId === requested);
    if (!deployment) return null;
    const fallbackDataset = requestedDataset && snapshot.workloads.some((workload) => workload.id === requestedDataset)
      ? requestedDataset
      : deployment.workloadId;
    let datasets: string[];
    try {
      datasets = parseDatasets(item.datasets, snapshot, fallbackDataset);
    } catch {
      datasets = [fallbackDataset];
    }
    return {
      id: item.id,
      name: item.name,
      deploymentId: deployment.configurationId,
      datasets,
      status,
      priority: item.priority === "High" ? "High" : "Normal",
      scheduledDate: typeof item.scheduledDate === "string" ? item.scheduledDate : "",
      owner: typeof item.owner === "string" ? item.owner : "",
      notes: typeof item.notes === "string" ? item.notes : "",
      blockedReason: typeof item.blockedReason === "string" && item.blockedReason ? item.blockedReason : null,
      version: item.version as number,
      createdAt: typeof item.createdAt === "string" ? item.createdAt : "",
      ...(typeof item.board === "string" ? { board: item.board as Experiment["board"] } : {}),
      ...(typeof item.position === "number" ? { position: item.position } : {}),
      ...(item.gridRow !== undefined || raw.grid_row !== undefined
        ? { gridRow: (item.gridRow ?? raw.grid_row ?? null) as number | null }
        : {}),
      ...(item.gridCol !== undefined || raw.grid_col !== undefined
        ? { gridCol: (item.gridCol ?? raw.grid_col ?? null) as number | null }
        : {}),
      ...(typeof item.gpuFootprint === "number" || typeof raw.gpu_footprint === "number"
        ? { gpuFootprint: (item.gpuFootprint ?? raw.gpu_footprint) as number }
        : {}),
      ...(item.executionState !== undefined ? { executionState: item.executionState } : {}),
    };
  }
  const migrated: Record<string, unknown> = { ...raw };
  if (typeof raw.created_at === "string" && migrated.createdAt === undefined) {
    migrated.createdAt = raw.created_at;
  }
  if (typeof raw.updated_at === "string" && migrated.updatedAt === undefined) {
    migrated.updatedAt = raw.updated_at;
  }
  if (raw.grid_row !== undefined && migrated.gridRow === undefined) migrated.gridRow = raw.grid_row;
  if (raw.grid_col !== undefined && migrated.gridCol === undefined) migrated.gridCol = raw.grid_col;
  if (raw.gpu_footprint !== undefined && migrated.gpuFootprint === undefined) {
    migrated.gpuFootprint = raw.gpu_footprint;
  }
  return parseExperiment(migrated);
}

/** Valide une transition ; avec `version`, applique le contrôle optimiste de 045. */
export function transitionExperiment(experiment: Experiment, next: ExperimentStatus): Experiment;
export function transitionExperiment(experiment: Experiment, next: ExperimentStatus, version: number): Experiment;
export function transitionExperiment(experiment: Experiment, next: ExperimentStatus, version?: number): Experiment {
  const current = normalizeStatus(experiment.status);
  const target = normalizeStatus(next);
  if (version !== undefined && version !== experiment.version) {
    throw new ConflictError("cette carte a changé ; rechargez avant de réessayer");
  }
  if (version !== undefined) {
    if (!TRANSITIONS[current].includes(target)) {
      throw new ValidationError(`transition ${current} → ${target} impossible`);
    }
    return { ...experiment, status: target, version: experiment.version + 1 };
  }
  if (current === target) return { ...experiment, status: target };
  if (!TRANSITIONS[current].includes(target)) {
    throw new ConflictError(`transition ${current} → ${target} refusée`);
  }
  return { ...experiment, status: target, version: experiment.version + 1 };
}
