import { catalogDeployments } from "../../domain/validation.js";
import { firstFreePlacement, needsPlacement } from "./bench-placement.js";
import * as React from "react";
import { Activity, ArrowRightLeft, CalendarDays, ClipboardList, Cpu, Download, Ellipsis, FileSearch, Play, Plus, RefreshCw, RotateCcw, SquareKanban, Table2, Timer, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { DistributionBar } from "@/components/ui/distribution-bar";
import { DotPlot } from "@/components/ui/dot-plot";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { STATUSES, TRANSITIONS } from "../../domain/validation.js";
import type { Deployment, Experiment, ExperimentStatus } from "../../domain/types.js";
import { gpuFootprint } from "../../domain/validation.js";
import { runIdentity } from "./throughput.js";
import { openExperimentForm, openRun } from "../components/app/overlays.js";
import { EmptyState, PageHeader } from "../components/app/primitives.js";
import { ConfigChips, WorkloadTags } from "../components/app/performance.js";
import { benchBoardEnabled, moveExperiment, navigate, update, useAppState } from "../state.js";
import { configDetail, configName, engineBuildDetail, hardwareShape, workloadOf } from "../lib/display.js";
import { exportExperiments } from "../lib/export.js";
import { toast } from "../lib/toast.js";

const statusTone: Record<ExperimentStatus, "neutral" | "info" | "good" | "critical"> = { Backlog: "neutral", Scheduled: "info", Running: "info", Complete: "good", Failed: "critical" };
const statusDot: Record<ExperimentStatus, string> = { Backlog: "bg-muted-foreground/50", Scheduled: "bg-chart-1", Running: "bg-warning", Complete: "bg-good", Failed: "bg-critical" };
const statusColor: Record<ExperimentStatus, string> = { Backlog: "color-mix(in oklab, var(--muted-foreground) 50%, transparent)", Scheduled: "var(--chart-1)", Running: "var(--warning)", Complete: "var(--good)", Failed: "var(--critical)" };
/** model_name and runtime_version exactly as the bench would key the runs of this card. */
function identityOf(deployment: Deployment, dataset: string): { modelName: string; runtimeVersion: string } {
  const values = Object.fromEntries(runIdentity(deployment, dataset));
  return { modelName: values.model_name ?? deployment.artifactId, runtimeVersion: values.runtime_version ?? deployment.runtime };
}

function DatasetChips({ datasets, className, tags = false }: { datasets: string[]; className?: string; tags?: boolean }) {
  return (
    <span className={cn("flex flex-wrap gap-1", className)} data-testid="experiment-datasets-chips">
      {datasets.map((dataset) => {
        const workload = tags ? workloadOf(dataset) : undefined;
        return (
          <span key={dataset} className="bg-subtle text-ink-2 inline-flex items-center gap-1 rounded-sm border py-px pr-0.5 pl-1.5 font-mono text-[11px]">
            {dataset}
            {workload?.tags.length ? <WorkloadTags tags={workload.tags} compact className="[&_[data-slot=badge]]:h-4 [&_[data-slot=badge]]:border-0 [&_[data-slot=badge]]:bg-transparent" /> : null}
          </span>
        );
      })}
    </span>
  );
}

/** Extra wall-clock per sweep from the datasets' "costly · +Nh/run" tags (bench dataset config), summed per card. */
function costlyHours(datasets: string[]): number {
  return datasets.reduce((sum, dataset) => {
    const tag = workloadOf(dataset)?.tags.find((item) => item.startsWith("costly"));
    const hours = tag ? Number(/\+(\d+(?:\.\d+)?)h/.exec(tag)?.[1] ?? 0) : 0;
    return sum + hours;
  }, 0);
}

const isoDay = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
/** Monday–Sunday of the current ISO week in local time, as YYYY-MM-DD strings. */
function currentWeek(now = new Date()): string[] {
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, index) => isoDay(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + index)));
}

/**
 * Planned dataset runs per target date in the current week (cards × datasets: one run identity per dataset).
 * Planning records, not executed runs; 0 is a real count. One dashboardcn dot column per day, today highlighted.
 */
function WeekStrip({ items }: { items: Experiment[] }) {
  const days = currentWeek();
  const today = isoDay(new Date());
  const counts = days.map((day) => items.filter((item) => item.scheduledDate === day).reduce((sum, item) => sum + item.datasets.length, 0));
  const top = Math.max(4, ...counts);
  return (
    <section className="bg-card shadow-panel rounded-lg border" aria-labelledby="week-title" data-testid="week-strip">
      <div className="flex items-baseline justify-between gap-3 border-b px-4 py-2.5">
        <h2 id="week-title" className="text-[13px] font-medium">This week <span className="text-muted-foreground font-normal tabular-nums">{dateLabel(days[0]!)} – {dateLabel(days[6]!)}</span></h2>
        <span className="text-muted-foreground text-xs tabular-nums">{counts.reduce((a, b) => a + b, 0)} planned runs</span>
      </div>
      <ol className="grid grid-cols-7 divide-x" aria-label="Planned runs by target date">
        {days.map((day, index) => {
          const runs = counts[index]!;
          const cards = items.filter((item) => item.scheduledDate === day).length;
          const isToday = day === today;
          return (
            <li key={day} className={cn("flex min-w-0 flex-col items-center gap-1.5 px-1 py-2", isToday && "bg-selection")} data-week-day={day} aria-current={isToday ? "date" : undefined} title={`${runs} planned ${runs === 1 ? "run" : "runs"} · ${cards} ${cards === 1 ? "card" : "cards"}`}>
              <DotPlot data={[runs]} max={top} rows={4} emphasis={0} showTooltip={false} color={isToday ? "var(--brand)" : "var(--chart-1)"} className="h-12 items-end [--dot-gap:0.2rem] [--dot-size:0.5rem]" aria-hidden="true" role={undefined} />
              <span className="flex items-baseline gap-1.5">
                <span className={cn("text-[11px] font-medium uppercase", isToday ? "text-foreground" : "text-muted-foreground")}>{new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" })}</span>
                <span className={cn("text-[13px] leading-5 font-semibold tabular-nums", runs === 0 && "text-muted-foreground font-normal")}>{runs}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

const dateLabel = (value: string) => new Date(`${value}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

async function move(id: string, status: ExperimentStatus): Promise<void> {
  try { await moveExperiment(id, status); toast(`Moved to ${status}`, "Planning record only. No job was launched."); }
  catch (error) { toast("Move not allowed", error instanceof Error ? error.message : "Move failed", true); }
}

/** Compact "…" menu: Move to (valid stages only, as a submenu) and Inspect configuration. Keyboard accessible via Radix. */
function CardMenu({ item }: { item: Experiment }) {
  const next = TRANSITIONS[item.status];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${item.name}`} data-move-experiment={item.id} onClick={(event) => event.stopPropagation()}>
          <Ellipsis aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        {next.length ? (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger data-move-submenu={item.id}><ArrowRightLeft aria-hidden="true" />Move to</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              {next.map((status) => (
                <DropdownMenuItem key={status} data-move-option={status} onSelect={() => void move(item.id, status)}>
                  <span className={cn("size-2 rounded-full", statusDot[status])} aria-hidden="true" />{status}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        ) : <DropdownMenuItem disabled>Final stage</DropdownMenuItem>}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => openRun(item.deploymentId)}><FileSearch aria-hidden="true" />Inspect configuration</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Horizontal scroller that fades the edge which still has hidden content. */
function BoardScroller({ children }: { children: React.ReactNode }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [edges, setEdges] = React.useState({ left: false, right: false });
  const measure = React.useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setEdges({ left: el.scrollLeft > 1, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 1 });
  }, []);
  React.useEffect(() => {
    measure();
    const observer = new ResizeObserver(measure);
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, [measure]);
  const mask = edges.left && edges.right ? "linear-gradient(to right, transparent, black 32px, black calc(100% - 32px), transparent)"
    : edges.right ? "linear-gradient(to right, black calc(100% - 32px), transparent)"
    : edges.left ? "linear-gradient(to right, transparent, black 32px)" : undefined;
  return (
    <div ref={ref} onScroll={measure} className="relative overflow-x-auto pb-2" style={mask ? { maskImage: mask, WebkitMaskImage: mask } : undefined} data-testid="board-scroller" data-overflowing={edges.right || edges.left || undefined}>
      {children}
    </div>
  );
}

function ExperimentCard({ item }: { item: Experiment }) {
  const state = useAppState();
  const deployment = catalogDeployments(state.snapshot).find((d) => d.id === item.deploymentId) ?? state.snapshot.deployments.find((d) => d.id === item.deploymentId);
  return (
    <article
      draggable
      data-experiment-id={item.id}
      onDragStart={(event) => { event.dataTransfer.setData("text/plain", item.id); event.dataTransfer.effectAllowed = "move"; event.currentTarget.classList.add("opacity-50"); }}
      onDragEnd={(event) => event.currentTarget.classList.remove("opacity-50")}
      className="experiment-card bg-card hover:border-border-strong cursor-grab space-y-2.5 rounded-md border p-3 transition-[border-color,opacity] duration-150 active:cursor-grabbing"
    >
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-[13.5px] leading-5 font-medium">{item.name}</h3>
        {item.priority === "High" ? <Badge variant="warning">High</Badge> : null}
      </div>
      {deployment ? (() => {
        const identity = identityOf(deployment, item.datasets[0] ?? deployment.workloadId);
        return (
          <button type="button" onClick={() => openRun(deployment.id)} className="hover:bg-subtle -mx-1 block w-[calc(100%+0.5rem)] space-y-0.5 rounded px-1 py-0.5 text-left transition-colors" title={`${configName(deployment)} · ${configDetail(deployment)}`}>
            <span className="block truncate font-mono text-[12px] font-medium" data-testid="experiment-model-name">{identity.modelName}</span>
            <span className="text-muted-foreground block truncate font-mono text-[11.5px]">{identity.runtimeVersion} · {hardwareShape(deployment)}</span>
            <span className="text-muted-foreground block truncate text-[11.5px]">{engineBuildDetail(deployment)}</span>
          </button>
        );
      })() : null}
      {deployment ? <ConfigChips deployment={deployment} max={3} /> : null}
      <DatasetChips datasets={item.datasets} tags />
      {item.blockedReason ? <p className="text-warning-text line-clamp-1 text-xs" title={item.blockedReason}><Badge variant="warning" className="mr-1.5">Blocked</Badge>{item.blockedReason}</p> : null}
      {item.notes ? <p className="text-muted-foreground line-clamp-1 text-xs" title={item.notes}>{item.notes}</p> : null}
      <div className="flex items-center justify-between gap-2 pt-0.5">
        <span className="text-muted-foreground inline-flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs tabular-nums">
          <span className="inline-flex items-center gap-1"><CalendarDays className="size-3.5" aria-hidden="true" />{dateLabel(item.scheduledDate)}</span>
          {deployment ? <span className="inline-flex items-center gap-1" title="gpu_footprint: GPUs reserved per dataset run"><Cpu className="size-3.5" aria-hidden="true" />{gpuFootprint(deployment)} GPU</span> : null}
          {costlyHours(item.datasets) > 0 ? <span className="text-warning-text inline-flex items-center gap-1" title="Estimated extra wall-clock from costly datasets (bench dataset tags), not a measurement" data-testid="experiment-costly"><Timer className="size-3.5" aria-hidden="true" />+{costlyHours(item.datasets)}h</span> : null}
          {item.priority === "High" ? null : <span>Normal</span>}
        </span>
        <span className="inline-flex items-center gap-0.5">
          {item.status === "Complete" && deployment ? <Button variant="ghost" size="icon-sm" aria-label={`Results for ${item.name}`} title="Open in Throughput" data-experiment-results={item.id} onClick={() => navigate("throughput", { run: deployment.id })}><Activity aria-hidden="true" /></Button> : null}
          <CardMenu item={item} />
        </span>
      </div>
    </article>
  );
}

function Column({ status, items }: { status: ExperimentStatus; items: Experiment[] }) {
  const [over, setOver] = React.useState(false);
  return (
    <section
      aria-label={`${status} experiments`}
      data-drop-status={status}
      onDragOver={(event) => { event.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => { event.preventDefault(); setOver(false); const id = event.dataTransfer.getData("text/plain"); if (id) void move(id, status); }}
      className={cn("bg-subtle/60 relative flex min-w-0 flex-col gap-2 rounded-lg border p-2 transition-colors duration-150 md:min-h-[220px]", items.length === 0 && "border-dashed", over && "border-ring bg-selection")}
    >
      <div className="flex items-center gap-2 px-1.5 pt-0.5 pb-1">
        <span className={cn("size-2 rounded-full", statusDot[status])} aria-hidden="true" />
        <h2 className="text-[13px] font-semibold">{status}</h2>
        <span className="text-muted-foreground text-xs tabular-nums">{items.length}</span>
        {status === "Backlog" ? <Button variant="ghost" size="icon-sm" className="ml-auto size-6" aria-label={benchBoardEnabled() ? "New benchmark" : "New experiment"} onClick={() => openExperimentForm()}><Plus aria-hidden="true" /></Button> : null}
      </div>
      {items.map((item) => <ExperimentCard key={item.id} item={item} />)}
      {items.length === 0 ? <p className="text-muted-foreground flex flex-1 items-center justify-center py-1 text-center text-xs md:py-0" data-empty-column={status}><span aria-hidden="true">—</span><span className="sr-only">No {status.toLowerCase()} experiments; drop a card here</span></p> : null}
    </section>
  );
}


type CampaignProfileView = {
  id: string;
  key: string;
  repo: string;
  engine: string;
  tp: number | null;
  context_cap: number | null;
  max_sequences: number | null;
  recorded_model_name: string;
  revision: string;
  image: string;
  notes: string;
  single_client: boolean;
  workload_issues: Record<string, string[]>;
  status: "ready" | "pending";
  pending_reason: string;
  family: string;
  source: "campaign" | "fixtures";
};

type BenchCardView = {
  id: string;
  slug: string;
  manifest_path: string;
  status: string;
  execution_state: string;
  campaign_profile: string | null;
  campaign_source: string | null;
  gpu_footprint: number;
  grid_row: number | null;
  grid_col: number | null;
  blocked: boolean;
  datasets: string[];
  error_note: string | null;
  progress: {
    stage: string;
    detail: string;
    completed_work: { dataset: string; rate: number }[];
    current_work: { dataset: string; rate: number } | null;
    remaining_work: { dataset: string; rate: number }[];
  } | null;
};

async function benchJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  const body = (await response.json().catch(() => ({}))) as { detail?: string; error?: string };
  if (!response.ok) throw new Error(body.detail ?? body.error ?? `HTTP ${response.status}`);
  return body as T;
}

function progressLabel(card: BenchCardView): string {
  if (card.status === "done") return "done";
  if (card.execution_state === "failed" || card.execution_state === "cancelled") return card.execution_state;
  const progress = card.progress;
  if (!progress) return card.execution_state;
  const total = progress.completed_work.length + progress.remaining_work.length + (progress.current_work ? 1 : 0);
  const current = progress.current_work ? ` · ${progress.current_work.dataset}@${progress.current_work.rate}` : "";
  return `${progress.stage}${current} · ${progress.completed_work.length}/${total}`;
}

type CampaignPlan = {
  primary_runs: number;
  extra_runs: number;
  used_slots: number;
  total_slots: number;
  minimum_waves: number;
  excluded: Record<string, string[]>;
  waves: Array<{
    wave: number;
    used: number;
    jobs: Array<{ profile: string; dataset: string; engine: string; tp: number; grid_row: number }>;
  }>;
};

function CampaignPreview({ dataset, datasets, profiles }: {
  dataset: string;
  datasets: string[];
  profiles: CampaignProfileView[];
}) {
  const [open, setOpen] = React.useState(false);
  const [gpus, setGpus] = React.useState(8);
  const [isolated, setIsolated] = React.useState(false);
  const [extra, setExtra] = React.useState("");
  const [plan, setPlan] = React.useState<CampaignPlan | null>(null);
  const [error, setError] = React.useState("");
  const fill = !isolated && extra !== dataset && datasets.includes(extra) ? extra : "";
  React.useEffect(() => {
    if (!open || !dataset) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ dataset, gpus: String(gpus), isolated: String(isolated) });
    if (fill) params.set("fill_with", fill);
    setPlan(null);
    setError("");
    void benchJson<CampaignPlan>(`/api/campaign-plan?${params}`, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setPlan(result); })
      .catch((cause) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Plan indisponible"); });
    return () => controller.abort();
  }, [open, dataset, gpus, isolated, fill]);

  return (
    <details className="border-b p-4 text-xs" data-testid="campaign-plan" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer font-medium">Plan MI355X · {dataset}</summary>
      <div className="mt-3 flex flex-wrap items-center gap-4">
        <label>GPU disponibles
          <select className="border-input bg-background ml-2 rounded border p-1" value={gpus} onChange={(event) => setGpus(Number(event.target.value))}>
            {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => <option key={n}>{n}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={isolated} onChange={(event) => setIsolated(event.target.checked)} />Mesure isolée</label>
        <label>Complément
          <select className="border-input bg-background ml-2 max-w-48 rounded border p-1" disabled={isolated} value={fill} onChange={(event) => setExtra(event.target.value)}>
            <option value="">Aucun</option>
            {datasets.filter((name) => name !== dataset).map((name) => <option key={name}>{name}</option>)}
          </select>
        </label>
      </div>
      <p className="text-muted-foreground mt-2">Simulation de la campagne sur une grille vide. Ces réglages ne réservent aucun GPU et ne modifient pas les cartes. Isoler les mesures de latence.</p>
      {error ? <p role="alert">{error}</p> : plan ? <>
        <p className="my-3 font-medium tabular-nums">{plan.primary_runs} profils · {plan.extra_runs} compléments · {plan.minimum_waves} groupes · {plan.used_slots}/{plan.total_slots} places GPU</p>
        <div className="max-h-80 overflow-auto">
          {plan.waves.map((wave) => (
            <div key={wave.wave} className="flex items-center gap-3 border-t py-2">
              <span className="w-16 shrink-0 font-mono">#{wave.wave} · {wave.used}/{gpus}</span>
              <div className="flex min-w-0 flex-wrap gap-1">
                {wave.jobs.map((job) => (
                  <span key={job.profile} className="bg-muted rounded px-2 py-1">
                    <strong>{job.profile}</strong> · {profiles.find((item) => item.id === job.profile)?.key} · {job.engine} TP{job.tp} · L{job.grid_row}{job.tp > 1 ? `–${job.grid_row + job.tp - 1}` : ""}{job.dataset !== dataset ? ` · ${job.dataset}` : ""}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
        {Object.keys(plan.excluded).length > 0 ? <details className="mt-2">
          <summary className="cursor-pointer">{Object.keys(plan.excluded).length} profils écartés</summary>
          {Object.entries(plan.excluded).map(([id, reasons]) => <p key={id} className="mt-1">{id} · {reasons.join(" · ")}</p>)}
        </details> : null}
      </> : <p className="mt-2">Calcul du plan…</p>}
    </details>
  );
}

function BenchCardsPanel() {
  const [profiles, setProfiles] = React.useState<CampaignProfileView[]>([]);
  const [cards, setCards] = React.useState<BenchCardView[]>([]);
  const [datasets, setDatasets] = React.useState<string[]>(["unique-prompts-smoke"]);
  const [profileId, setProfileId] = React.useState("FIX-DS-VLLM");
  const [source, setSource] = React.useState<"campaign" | "fixtures">("fixtures");
  const [manifest, setManifest] = React.useState("runs/e2e/sim-deepseek-vllm.yaml");
  const [dataset, setDataset] = React.useState("unique-prompts-smoke");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");

  const refreshCards = React.useCallback(async () => {
    try { setCards(await benchJson<BenchCardView[]>("/api/bench-cards")); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Cartes indisponibles"); }
  }, []);

  React.useEffect(() => {
    let live = true;
    async function loadProfiles() {
      try {
        const [campaign, fixtures] = await Promise.all([
          benchJson<{ profiles: Omit<CampaignProfileView, "source">[]; datasets: string[] }>("/api/campaign-profiles"),
          benchJson<{ profiles: Omit<CampaignProfileView, "source">[] }>("/api/campaign-profiles?fixtures=true"),
        ]);
        if (!live) return;
        setDatasets(campaign.datasets);
        setDataset((current) => campaign.datasets.includes(current) ? current : (campaign.datasets[0] ?? ""));
        setProfiles([
          ...campaign.profiles.map((item) => ({ ...item, source: "campaign" as const })),
          ...fixtures.profiles.map((item) => ({ ...item, source: "fixtures" as const })),
        ]);
      } catch (cause) { if (live) setError(cause instanceof Error ? cause.message : "Profils indisponibles"); }
    }
    void loadProfiles();
    void refreshCards();
    const timer = window.setInterval(() => { void refreshCards(); }, 3000);
    return () => { live = false; window.clearInterval(timer); };
  }, [refreshCards]);

  const selectProfile = (id: string) => {
    setProfileId(id);
    const profile = profiles.find((item) => item.id === id);
    if (profile) setSource(profile.source);
  };

  const placeCard = async (cardId: string, footprint = 1, collection = cards): Promise<boolean> => {
    // Une cellule occupée déclencherait une cascade serveur : on choisit un
    // bloc réellement libre et on remonte l'erreur au lieu de la masquer.
    const cell = firstFreePlacement(collection.filter((card) => card.id !== cardId), footprint);
    if (!cell) return false;
    await benchJson(`/api/bench-cards/${cardId}/move`, { method: "POST", body: JSON.stringify(cell) });
    return true;
  };

  const retryPlacement = async (cardId: string) => {
    setBusy(true); setError("");
    try {
      // Le bloc libre doit couvrir toute l'empreinte de la carte, pas un seul GPU.
      const placed = await placeCard(cardId, cards.find((card) => card.id === cardId)?.gpu_footprint ?? 1);
      await refreshCards();
      if (!placed) {
        setError("Aucune cellule libre : la carte reste non placée.");
        return;
      }
      toast("Bench card placed", cardId);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Placement impossible"); }
    finally { setBusy(false); }
  };

  const selected = profiles.find((item) => item.id === profileId);
  const issues = selected?.workload_issues[dataset] ?? [];
  const canLaunch = selected?.status === "ready" && datasets.includes(dataset) && !issues.length;
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canLaunch) return;
    setBusy(true); setError("");
    try {
      const created = await benchJson<{ created_card_id?: string; cards?: BenchCardView[] }>("/api/bench-cards", {
        method: "POST",
        body: JSON.stringify({ manifest_path: manifest, datasets: [dataset], campaign_profile: profileId, campaign_source: source }),
      });
      if (!created.created_card_id) {
        await refreshCards();
        setError("Carte créée sans identifiant serveur : placez-la depuis la carte.");
        return;
      }
      const createdCard = created.cards?.find((card) => card.id === created.created_card_id);
      let placed = false;
      try {
        placed = await placeCard(created.created_card_id, createdCard?.gpu_footprint ?? 1, created.cards ?? cards);
      } catch (cause) {
        await refreshCards();
        setError(`Carte créée mais placement refusé : ${cause instanceof Error ? cause.message : "requête invalide"}. Utilisez « Place » sur la carte.`);
        return;
      }
      await refreshCards();
      if (!placed) {
        setError("Carte créée mais aucune cellule libre : utilisez « Place » sur la carte.");
        return;
      }
      toast("Bench card created", `${profileId} · ${dataset}`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Création impossible"); }
    finally { setBusy(false); }
  };

  const cancel = async (id: string) => {
    setBusy(true); setError("");
    try { await benchJson(`/api/bench-cards/${id}/cancel`, { method: "POST" }); await refreshCards(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Action impossible"); }
    finally { setBusy(false); }
  };

  const resume = async (card: BenchCardView) => {
    setBusy(true); setError("");
    try {
      await benchJson(`/api/bench-cards/${card.id}/requeue`, { method: "POST" });
      let placed = card.grid_row !== null && card.grid_col !== null;
      if (!placed) {
        try {
          placed = await placeCard(card.id, card.gpu_footprint);
        } catch (cause) {
          await refreshCards();
          setError(`Carte remise en attente mais placement refusé : ${cause instanceof Error ? cause.message : "requête invalide"}. Utilisez « Place » sur la carte.`);
          return;
        }
      }
      await refreshCards();
      if (!placed) {
        setError("Carte remise en attente mais aucune cellule libre : utilisez « Place » sur la carte.");
        return;
      }
      toast("Bench card resumed", card.slug);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Reprise impossible"); }
    finally { setBusy(false); }
  };

  const active = cards.filter((item) => !["failed", "cancelled"].includes(item.execution_state) && item.status !== "done");

  return (
    <section className="bg-card shadow-panel rounded-lg border" aria-labelledby="bench-cards-title" data-testid="bench-cards-panel">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b px-4 py-2.5">
        <h2 id="bench-cards-title" className="flex items-center gap-2 text-[13px] font-medium"><Activity className="size-3.5" aria-hidden="true" />Bench cards <span className="text-muted-foreground font-normal tabular-nums">{active.length} active · {cards.length} total</span></h2>
        <Button variant="ghost" size="sm" onClick={() => void refreshCards()} disabled={busy}><RefreshCw aria-hidden="true" />Refresh</Button>
      </div>
      <form className="grid gap-3 border-b p-4 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_auto]" onSubmit={(event) => void submit(event)}>
        <label className="grid gap-1 text-xs font-medium">Profil
          <select className="border-input bg-background h-9 rounded-md border px-2 font-mono text-[12px]" value={profileId} onChange={(event) => selectProfile(event.target.value)}>
            {(["fixtures", "campaign"] as const).map((group) => (
              <optgroup key={group} label={group === "fixtures" ? "Fixtures locales" : "Campagne MI355X"}>
                {profiles.filter((item) => item.source === group).map((item) => (
                  <option key={item.id} value={item.id} disabled={item.status !== "ready"}>{item.id} · {item.key} · {item.engine} · TP{item.tp} · {item.context_cap}{item.status !== "ready" ? ` · ${item.pending_reason}` : ""}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs font-medium">Endpoint (manifeste)
          <input className="border-input bg-background h-9 rounded-md border px-2 font-mono text-[12px]" value={manifest} onChange={(event) => setManifest(event.target.value)} placeholder="runs/e2e/sim-deepseek-vllm.yaml" required />
        </label>
        <label className="grid gap-1 text-xs font-medium">Dataset
          <select className="border-input bg-background h-9 rounded-md border px-2 font-mono text-[12px]" value={dataset} onChange={(event) => setDataset(event.target.value)}>
            {datasets.map((name) => <option key={name} value={name}>{name}{selected?.workload_issues[name]?.length ? " · incompatible" : ""}</option>)}
          </select>
        </label>
        <div className="flex items-end"><Button type="submit" disabled={busy || !canLaunch}><Play aria-hidden="true" />Launch</Button></div>
        {selected ? (
          <div className="text-muted-foreground min-w-0 space-y-1 text-xs md:col-span-4">
            <p className="break-words"><strong className="text-foreground">{selected.repo}</strong> · {selected.engine} · TP{selected.tp} · contexte {selected.context_cap} · {selected.max_sequences} séq. · {selected.single_client ? "1 client" : "concurrence du dataset"}</p>
            {selected.notes ? <p>{selected.notes}</p> : null}
            {selected.recorded_model_name ? <p>Enregistré sous {selected.recorded_model_name}</p> : null}
            <details>
              <summary className="cursor-pointer">Révision des poids et image</summary>
              <p className="break-all font-mono">{selected.revision}</p>
              <p className="break-all font-mono">{selected.image}</p>
            </details>
            {issues.length ? <p role="alert" className="text-critical">{issues.join(" · ")}</p> : null}
          </div>
        ) : null}
        {error ? <p className="text-critical md:col-span-4 text-[12px]" role="alert">{error}</p> : null}
      </form>
      <CampaignPreview dataset={dataset} datasets={datasets} profiles={profiles} />
      <div className="divide-y">
        {cards.length === 0 ? <p className="text-muted-foreground p-4 text-[12px]">Aucune carte. Choisissez un profil prêt et un manifeste d'endpoint déjà démarré.</p> : null}
        {cards.map((card) => {
          const terminal = card.execution_state === "failed" || card.execution_state === "cancelled";
          return (
            <article key={card.id} className="grid gap-2 p-4 md:grid-cols-[minmax(0,1fr)_auto]" data-testid="bench-card">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[12.5px] font-medium">{card.slug}</span>
                  <Badge variant={card.status === "done" ? "good" : terminal ? "critical" : "info"}>{card.status}</Badge>
                  <Badge variant="neutral">{progressLabel(card)}</Badge>
                  {card.campaign_profile ? <Badge variant="info">{card.campaign_profile}</Badge> : null}
                  <span className="text-muted-foreground text-[11px]">{card.gpu_footprint} GPU · {card.datasets.join(", ")}</span>
                </div>
                <p className="text-muted-foreground mt-1 truncate font-mono text-[11.5px]" title={card.manifest_path}>{card.manifest_path}</p>
                {card.error_note ? <p className="text-critical mt-1 text-[11.5px]">{card.error_note}</p> : null}
              </div>
              <div className="flex items-center gap-2">
                {needsPlacement(card) ? <Button variant="outline" size="sm" disabled={busy} data-card-id={card.id} onClick={() => void retryPlacement(card.id)}><RefreshCw aria-hidden="true" />Place</Button> : null}
                {!terminal && card.status !== "done" && !card.blocked ? <Button variant="outline" size="sm" disabled={busy} onClick={() => void cancel(card.id)}><XCircle aria-hidden="true" />Cancel</Button> : null}
                {terminal || card.blocked ? <Button variant="outline" size="sm" disabled={busy} onClick={() => void resume(card)}><RotateCcw aria-hidden="true" />Resume</Button> : null}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

export function ExperimentsPage() {
  const state = useAppState();
  const items = state.snapshot.experiments;
  const storage = state.mode === "local" ? (state.storageAvailable ? "this browser" : "this tab only") : state.mode === "postgres" ? "PostgreSQL" : "server memory until restart";
  const newLabel = benchBoardEnabled() ? "New benchmark" : "New experiment";
  return (
    <div className="space-y-4">
      <PageHeader
        title="New benchmark"
        description={<span title={`Saved in ${storage}`}>Plan runs per configuration and dataset.</span>}
        actions={items.length ? (
          <>
            <Button variant="outline" onClick={exportExperiments}><Download aria-hidden="true" />Export plan</Button>
            <Button onClick={() => openExperimentForm()} data-testid="new-experiment"><Plus aria-hidden="true" />{newLabel}</Button>
          </>
        ) : undefined}
      />
      {document.querySelector('meta[name="bench-board"]')?.getAttribute("content") === "on" && <BenchCardsPanel />}
      {items.length === 0 ? (
        // No plan yet: one centred empty state; the week strip and the five-column board appear with the first experiment.
        <div className="bg-card rounded-lg border" data-testid="experiments-empty">
          <EmptyState
            icon={ClipboardList}
            title="No planned runs"
            description="An experiment plans one configuration on one or more datasets. Planning never starts a cluster job."
            action={<Button onClick={() => openExperimentForm()} data-testid="new-experiment"><Plus aria-hidden="true" />{newLabel}</Button>}
          />
        </div>
      ) : (
      <>
      <WeekStrip items={items} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2" data-testid="experiment-pipeline">
          {items.length ? (
            <DistributionBar
              className="w-40"
              showLegend={false}
              segments={STATUSES.map((status) => ({ name: status, value: items.filter((item) => item.status === status).length, color: statusColor[status] }))}
            />
          ) : null}
          <span className="text-muted-foreground text-xs tabular-nums" title="Drag a card or use its “…” menu to move it">{items.length} experiments</span>
        </div>
        <ToggleGroup type="single" variant="outline" size="sm" value={state.experimentView} aria-label="View" onValueChange={(value: string) => { if (value) update((s) => { s.experimentView = value as "board" | "table"; }); }}>
          <ToggleGroupItem value="board" className="gap-1.5 px-2.5"><SquareKanban className="size-3.5" aria-hidden="true" />Board</ToggleGroupItem>
          <ToggleGroupItem value="table" className="gap-1.5 px-2.5"><Table2 className="size-3.5" aria-hidden="true" />Table</ToggleGroupItem>
        </ToggleGroup>
      </div>
      {state.experimentView === "board" ? (
        <BoardScroller>
          {/* Phones: one stacked list grouped by status; md and up: five columns side by side. */}
          <div className="grid grid-cols-1 items-start gap-3 md:min-w-[960px] md:grid-cols-5">
            {STATUSES.map((status) => <Column key={status} status={status} items={items.filter((item) => item.status === status)} />)}
          </div>
        </BoardScroller>
      ) : (
        <div className="bg-card overflow-hidden rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Experiment</TableHead>
                <TableHead>model_name · runtime_version</TableHead>
                <TableHead>Datasets</TableHead>
                <TableHead className="text-right">GPUs</TableHead>
                <TableHead>Priority</TableHead>
                <TableHead>Target date</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right"><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.length === 0 ? <TableRow className="hover:bg-transparent"><TableCell colSpan={8} className="text-muted-foreground py-6 text-center">—</TableCell></TableRow> : null}
              {items.map((item) => {
                const deployment = catalogDeployments(state.snapshot).find((d) => d.id === item.deploymentId) ?? state.snapshot.deployments.find((d) => d.id === item.deploymentId);
                return (
                  <TableRow key={item.id}>
                    <TableCell className="font-medium">{item.name}{item.blockedReason ? <Badge variant="warning" className="ml-2" title={item.blockedReason}>Blocked</Badge> : null}</TableCell>
                    <TableCell>{deployment ? <button type="button" className="text-left hover:underline" onClick={() => openRun(deployment.id)} title={configName(deployment)}><span className="block font-mono text-[12px]">{identityOf(deployment, item.datasets[0] ?? deployment.workloadId).modelName}</span><span className="text-muted-foreground block font-mono text-[11.5px]">{identityOf(deployment, item.datasets[0] ?? deployment.workloadId).runtimeVersion} · {hardwareShape(deployment)}</span></button> : item.deploymentId}</TableCell>
                    <TableCell><DatasetChips datasets={item.datasets} /></TableCell>
                    <TableCell className="text-right tabular-nums">{deployment ? gpuFootprint(deployment) : "—"}</TableCell>
                    <TableCell>{item.priority === "High" ? <Badge variant="warning">High</Badge> : <span className="text-muted-foreground">Normal</span>}</TableCell>
                    <TableCell className="tabular-nums">{dateLabel(item.scheduledDate)}</TableCell>
                    <TableCell><Badge variant={statusTone[item.status]}>{item.status}</Badge></TableCell>
                    <TableCell className="text-right"><CardMenu item={item} /></TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
      </>
      )}
    </div>
  );
}
