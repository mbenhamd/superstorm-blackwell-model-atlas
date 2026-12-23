import * as React from "react";
import { BookOpen, Boxes, ChartScatter, ChevronRight, DatabaseZap, FileCheck2, FlaskConical, Gauge, Rows3, Upload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { KpiCard } from "@/components/ui/kpi-card";
import { Timeline, TimelineConnector, TimelineContent, TimelineItem, TimelineMarker, TimelineRail } from "@/components/ui/timeline";
import { PageHeader, Panel, Term } from "../components/app/primitives.js";
import { WorkloadTags, workloadTagHint } from "../components/app/performance.js";
import { SLO_PRESETS, nominalTtftCeilingMs } from "../../domain/metrics.js";
import type { BenchmarkRun } from "../../domain/types.js";
import { openWorkloads } from "../components/app/workloads.js";
import { navigate, useAppState } from "../state.js";
import { allocationLabel, isMeasured, num, workloadBudget } from "../lib/display.js";
import { atlasMeta, cardBenchmarks, intelligence } from "../lib/atlas.js";
import { ATLAS } from "../../domain/catalog.js";
import { VERSION_CLASSES, VERSION_CLASS_LABELS, isWeak } from "../../domain/external.js";
import { externalDataset } from "../lib/external.js";

/** Term → one-line definition. Long-form caveats live in the tooltips of the pages that use the term. */
function Glossary({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <dl className="divide-y">
      {items.map(([term, text]) => (
        <div key={term} className="grid gap-0.5 py-2 first:pt-0 last:pb-0 sm:grid-cols-[150px_1fr] sm:gap-4">
          <dt className="text-[13px] font-medium">{term}</dt>
          <dd className="text-ink-2 text-[13px]">{text}</dd>
        </div>
      ))}
    </dl>
  );
}

const mono = (text: string) => <code className="font-mono text-[12px]">{text}</code>;
const kbd = (text: string) => <kbd className="bg-subtle rounded border px-1.5 py-0.5 font-mono text-xs">{text}</kbd>;

const pipeline: { icon: React.ComponentType<{ className?: string }>; title: string; detail: React.ReactNode }[] = [
  { icon: Boxes, title: "Catalog", detail: "Models, exports and B300 configurations at pinned revisions" },
  { icon: FlaskConical, title: "Plan", detail: "One card per configuration, one run per dataset" },
  { icon: Gauge, title: "Run", detail: <>GuideLLM sweep on KServe + vLLM or SGLang</> },
  { icon: Upload, title: "Import", detail: <>{mono("bun run import:runs")}, one row per concurrency level</> },
  { icon: FileCheck2, title: "Evaluate", detail: "SLO verdicts computed here from raw values" },
];

const RUN_IDENTITY_KEYS = ["model_name", "gpu_type", "num_gpus", "max_system_replicas", "runtime_version", "dataset", "runtime_config"];

type DefinitionTab = "performance" | "intelligence" | "comparability" | "pipeline";
const DEFINITION_TABS: { value: DefinitionTab; label: string; description: string }[] = [
  { value: "performance", label: "Performance", description: "Computed here from raw GuideLLM rows" },
  { value: "intelligence", label: "Intelligence", description: "Model-level scores and publisher cards" },
  { value: "comparability", label: "Comparability", description: "Mismatched cohorts are never overlaid" },
  { value: "pipeline", label: "Pipeline", description: "From catalog to SLO verdict" },
];

/**
 * The four definition sets in one panel, one tab at a time (Performance first: it holds the sustainable definition).
 * Radix mounts only the active tab; nothing here is counted by tests outside the default tab.
 */
function Definitions() {
  const state = useAppState();
  const [tab, setTab] = React.useState<DefinitionTab>("performance");
  const active = DEFINITION_TABS.find((item) => item.value === tab) ?? DEFINITION_TABS[0]!;
  return (
    <Tabs value={tab} onValueChange={(value) => setTab(value as DefinitionTab)} className="gap-0" data-testid="methodology-definitions">
      <Panel
        title="Definitions"
        description={active.description}
        actions={
          <TabsList variant="pill" aria-label="Definition set" className="flex-wrap justify-start group-data-[orientation=horizontal]/tabs:h-auto">
            {DEFINITION_TABS.map((item) => <TabsTrigger key={item.value} value={item.value}>{item.label}</TabsTrigger>)}
          </TabsList>
        }
      >
        <TabsContent value="performance">
          <Glossary items={[
            ["Sustainable throughput", <><span className="font-medium">Total (input + output) tok/s at C_max × {num(state.slo.margin, 2)} × 60 ÷ GPUs</span>, in tok/min/GPU. <Term name="Sustainable throughput"><span className="text-muted-foreground">Assumed definition, not confirmed at source</span></Term></>],
            ["Output tok/min/GPU", <>Output tok/s at C_max × {num(state.slo.margin, 2)} × 60 ÷ GPUs; secondary, always labelled “output”</>],
            ["C_max", "Last measured concurrency level inside the SLO; never interpolated"],
            ["Per-user speed", "Output tok/s of one request, p50, at C_max (tok/s/user)"],
            ["Deployment-wide", "Total tok/s at C_max × margin × 60 across a known service allocation. Multi-replica runs must identify the GPUs participating in the aggregate."],
            ["TTFT ceiling", "V7 uses the measured mean prompt length, rounded to whole tokens, divided by the target prefill speed. If the mean is missing, the level cannot pass. Legacy rows use input tok/s ÷ requests/s as a proxy."],
            ["Joint attainment", "Separate passing p95s can hide different requests missing each objective. Joint latency or graded goodput requires per-request or per-task outcomes."],
            ["Success floor", <>V7 requires successful requests with zero errors and zero incomplete requests. Legacy console rows use a {num(state.slo.minSuccessRate * 100)}% success floor.</>],
            ["Ties", "Within ±3% of the best setup reads as a tie: assumed single-run noise, not a measured interval"],
          ]} />
        </TabsContent>
        <TabsContent value="intelligence">
          <Glossary items={[
            ["AA index (model)", "Highest score AA published across the model’s evaluated effort settings"],
            ["AA and the serving frontier", "Uses the AA endpoint score only for the weights repository linked by AA. The evaluated revision and precision are unknown."],
            ["Frontier", "Pairs the linked repository’s measured throughput with AA’s published model score. Each frontier point trades throughput against score."],
            ["Card tables", "Publisher or exporter results. Score differences use the named baseline, export and source units."],
            ["Display name", <>{mono("Model · Export · Engine · TPn · Knob")}</>],
          ]} />
        </TabsContent>
        <TabsContent value="comparability" className="space-y-4">
          <Glossary items={[
            ["Any comparison", "Same dataset"],
            ["Engine", "Same export, revision, GPUs, shape and knob"],
            ["Precision", "Same model, engine, shape and dataset"],
            ["Run identity", <span className="flex flex-wrap gap-1">{RUN_IDENTITY_KEYS.map((key) => <Badge key={key} variant="mono">{key}</Badge>)}</span>],
            ["runtime_version", <>{mono("<engine>[-<distribution>]-v<version>[-<flavor>]")}, e.g. {mono("vllm-openai-v0.33.0-cu130")}, kept verbatim</>],
            ["Stable ID", <>{mono("model.export.engine.knob")}, used in URLs and imports</>],
          ]} />
        </TabsContent>
        <TabsContent value="pipeline">
          <Timeline data-testid="methodology-pipeline">
            {pipeline.map(({ icon: Icon, title, detail }, index) => (
              <TimelineItem key={title} status={index === 0 ? "done" : "default"}>
                <TimelineRail><TimelineMarker><Icon /></TimelineMarker><TimelineConnector /></TimelineRail>
                <TimelineContent className="pb-3">
                  <span className="text-[13px] font-medium">{title}</span>
                  <span className="text-muted-foreground text-xs">{detail}</span>
                </TimelineContent>
              </TimelineItem>
            ))}
          </Timeline>
        </TabsContent>
      </Panel>
    </Tabs>
  );
}

/**
 * Datasets as chips (budget and nominal TTFT ceiling in each tooltip) with the full reference one click away;
 * the tag legend stays mounted inside a native <details> so its tags are in the DOM while collapsed.
 */
function DatasetsPanel() {
  const state = useAppState();
  const tags = [...new Set(state.snapshot.workloads.flatMap((workload) => workload.tags))];
  return (
    <Panel
      title="Datasets"
      description={`${state.snapshot.workloads.length} cohorts · never ranked together`}
      id="methodology-datasets"
      bodyClassName="p-0"
      actions={<Button variant="outline" size="sm" data-testid="methodology-workloads" onClick={openWorkloads}><BookOpen aria-hidden="true" />Dataset reference</Button>}
    >
      <ul className="flex flex-wrap gap-1.5 px-4 py-3" aria-label="Datasets">
        {state.snapshot.workloads.map((workload) => {
          const nominal = nominalTtftCeilingMs(workload, state.slo);
          return (
            <li key={workload.id} data-methodology-workload={workload.id}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="outline" size="sm" className="font-mono font-normal" onClick={openWorkloads}>{workload.id}</Button>
                </TooltipTrigger>
                <TooltipContent className="max-w-64 text-pretty tabular-nums">
                  {workloadBudget(workload)} · TTFT ceiling {nominal === null ? "per level" : `${num(nominal)} ms nominal`}
                </TooltipContent>
              </Tooltip>
            </li>
          );
        })}
      </ul>
      <details className="group border-t">
        <summary className="text-muted-foreground hover:text-foreground flex cursor-pointer list-none items-center gap-1.5 px-4 py-2.5 text-xs [&::-webkit-details-marker]:hidden">
          <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" aria-hidden="true" />Tag legend · {tags.length} tags
        </summary>
        <dl className="grid gap-x-4 gap-y-1.5 border-t px-4 py-3 text-xs sm:grid-cols-[auto_1fr]" data-testid="tag-legend">
          {tags.map((tag) => (
            <React.Fragment key={tag}>
              <dt><WorkloadTags tags={[tag]} /></dt>
              <dd className="text-ink-2 self-center">{workloadTagHint(tag)}</dd>
            </React.Fragment>
          ))}
        </dl>
      </details>
    </Panel>
  );
}

/**
 * External published results (evidence class "external", the Published page): what they are, the engine-version
 * audit classes and what they are excluded from. One short section; the per-flag descriptions sit in the tooltips.
 */
function ExternalDataPanel() {
  const data = externalDataset();
  const weak = data.records.filter(isWeak).length;
  return (
    <Panel
      title="External published results"
      id="methodology-external"
      description={`${data.records.length} records from ${Object.keys(data.sources).length} sources · retrieved ${data.retrievedOn}`}
      actions={<Button variant="outline" size="sm" onClick={() => navigate("published")} data-testid="methodology-published">Open Published</Button>}
    >
      <div data-testid="methodology-external">
        <Glossary items={[
          ["Evidence class", "External (published): ladders and points published by third parties, engine projects and vendors. Distinct from Measured (imported runs) and Catalog; never measured here"],
          ["Excluded from", "Rankings, sustainable throughput, C_max, Δ vs best, ties, frontier, Compare deltas and CSV measured columns. No SLO is applied"],
          ["Metrics", "The source's names and units (output or total tok/s/GPU, per-user tok/s, TTFT, TPOT/ITL); per-GPU values computed as aggregate ÷ GPUs are labelled derived"],
          ["Engine version", <span key="classes" className="flex flex-wrap gap-1">{VERSION_CLASSES.map((value) => (
            <Tooltip key={value}>
              <TooltipTrigger asChild><Badge variant="neutral" tabIndex={0} className="cursor-help" data-version-class={value}>{VERSION_CLASS_LABELS[value]}</Badge></TooltipTrigger>
              <TooltipContent className="max-w-72 text-pretty">{data.conventions.versionClasses[value]}</TooltipContent>
            </Tooltip>
          ))}<span className="text-ink-2 basis-full text-[13px]">Each published version string is checked against the engine's release lists; a version is never inferred from a date</span></span>],
          ["Hidden by default", `Invalid engine version, unverified extraction and superseded runs (${weak} records); “Show weak records” reveals them`],
          ["Deployment", data.conventions.kserve],
        ]} />
      </div>
    </Panel>
  );
}

/** Imported runs, matched or not: an unmatched run stays visible with its allocation instead of disappearing. */
function ImportedRunsPanel() {
  const state = useAppState();
  const runs = [...(state.snapshot.runs ?? [])].sort((a, b) => Date.parse(b.runDate) - Date.parse(a.runDate) || a.id.localeCompare(b.id));
  const matched = runs.filter((run) => run.configurationId !== null).length;
  const unmatched = runs.length - matched;
  const date = (run: BenchmarkRun) => run.runDate.slice(0, 10);
  const catalog = state.snapshot.configurations ?? state.snapshot.deployments;
  const catalogRevisionOf = (run: BenchmarkRun) =>
    catalog.find((item) => item.configurationId === run.configurationId)?.artifactRevision;
  return (
    <Panel
      title="Imported runs"
      id="methodology-imported-runs"
      description={runs.length ? `${runs.length} run${runs.length === 1 ? "" : "s"} · ${matched} matched · ${unmatched} unmatched` : "No runs imported"}
      bodyClassName="p-0"
    >
      {runs.length === 0 ? (
        <p className="text-muted-foreground px-4 py-3 text-[13px]" data-testid="imported-runs-empty">No imported runs. Throughput fields stay empty rather than estimated.</p>
      ) : (
        <Table data-testid="imported-runs">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Run date</TableHead>
              <TableHead>Model</TableHead>
              <TableHead>Allocation</TableHead>
              <TableHead>Runtime</TableHead>
              <TableHead>Dataset</TableHead>
              <TableHead>Weights revision</TableHead>
              <TableHead>Catalog match</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {runs.map((run) => (
              <TableRow key={run.id} data-imported-run={run.id} data-configuration-id={run.configurationId ?? ""}>
                <TableCell className="whitespace-nowrap tabular-nums">{date(run)}</TableCell>
                <TableCell className="font-medium">{run.identity.modelName}</TableCell>
                <TableCell className="whitespace-nowrap">{allocationLabel(run)}</TableCell>
                <TableCell className="font-mono text-[12px]">{run.identity.runtimeVersion}</TableCell>
                <TableCell>{run.identity.dataset}</TableCell>
                <TableCell className="font-mono text-[12px]" data-source-revision={run.sourceRevision ?? ""}>
                  {run.sourceRevision ? (
                    <span title={run.sourceRevision}>
                      {run.sourceRevision.slice(0, 12)}
                      {catalogRevisionOf(run) && catalogRevisionOf(run) !== run.sourceRevision ? (
                        <span className="text-muted-foreground"> · catalog {catalogRevisionOf(run)!.slice(0, 12)}</span>
                      ) : null}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">not recorded</span>
                  )}
                </TableCell>
                <TableCell>
                  {run.configurationId ? (
                    <span className="inline-flex flex-wrap items-center gap-1.5"><Badge variant="good">Matched</Badge><span className="font-mono text-[12px]">{run.configurationId}</span></span>
                  ) : (
                    <span className="inline-flex flex-wrap items-center gap-1.5"><Badge variant="warning">Unmatched</Badge><span className="text-muted-foreground">no catalog configuration</span></span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Panel>
  );
}

/** Raw metrics for runs whose hardware or runtime is absent from the catalog; never ranked or SLO-scored. */
function UnmatchedRunMetricsPanel() {
  const state = useAppState();
  const runs = (state.snapshot.runs ?? []).filter((run) => run.configurationId === null);
  if (runs.length === 0) return null;
  return (
    <Panel
      title="Unmatched run metrics"
      id="methodology-unmatched-runs"
      description="Hardware or runtime outside the catalog · raw measurements only · no SLO, ranking or cross-configuration comparison"
      bodyClassName="p-0"
    >
      <div data-testid="unmatched-run-metrics">
        {runs.map((run) => (
          <section key={run.id} className="border-b p-4 last:border-b-0" data-unmatched-run={run.id}>
            <h3 className="text-[13px] font-medium">{run.identity.modelName} · {allocationLabel(run)} · {run.identity.runtimeVersion}</h3>
            <p className="text-muted-foreground mb-2 text-[12px]">{run.identity.dataset} · {run.runDate.slice(0, 10)} · hardware not covered by the reference catalog</p>
            {run.identityWarning ? <p className="text-muted-foreground mb-2 text-[12px]" data-identity-warning>{run.identityWarning}</p> : null}
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="text-right">Concurrency</TableHead>
                  <TableHead className="text-right">TTFT p50 / p95 (ms)</TableHead>
                  <TableHead className="text-right">ITL p50 / p95 (ms)</TableHead>
                  <TableHead className="text-right">Output tok/s</TableHead>
                  <TableHead className="text-right">Total tok/s</TableHead>
                  <TableHead className="text-right">Requests</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...run.metrics].sort((a, b) => a.concurrency - b.concurrency).map((metric) => (
                  <TableRow key={metric.concurrency}>
                    <TableCell className="text-right tabular-nums">{metric.concurrency}</TableCell>
                    <TableCell className="text-right tabular-nums">{num(metric.ttftMs.p50)} / {num(metric.ttftMs.p95)}</TableCell>
                    <TableCell className="text-right tabular-nums">{num(metric.itlMs.p50, 1)} / {num(metric.itlMs.p95, 1)}</TableCell>
                    <TableCell className="text-right tabular-nums">{num(metric.outputTps)}</TableCell>
                    <TableCell className="text-right tabular-nums">{num(metric.totalTps)}</TableCell>
                    <TableCell className="text-right tabular-nums">{num(metric.successful)} / {num(metric.successful + metric.errored + metric.incomplete)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </section>
        ))}
      </div>
    </Panel>
  );
}

export function MethodologyPage() {
  const state = useAppState();
  const aa = intelligence;
  const runs = state.snapshot.deployments.filter(isMeasured).length;
  const imported = state.snapshot.runs?.length ?? runs;
  const matched = state.snapshot.runs ? state.snapshot.runs.filter((run) => run.configurationId !== null).length : runs;
  return (
    <div className="space-y-4">
      <PageHeader title="Methodology" description="Sources, definitions and limits." />
      <section aria-label="Data in this console" data-testid="data-statement" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard className="shadow-panel gap-2 rounded-lg py-4 [&_[data-slot=card-content]]:px-4 [&_[data-slot=card-header]]:px-4" icon={<Rows3 />} label="Catalog configurations" value={ATLAS.configurations.length}>
          {state.snapshot.models.length} models · {ATLAS.artifacts.length} exports · {atlasMeta.asOf}
        </KpiCard>
        <KpiCard className="shadow-panel gap-2 rounded-lg py-4 [&_[data-slot=card-content]]:px-4 [&_[data-slot=card-header]]:px-4" icon={<BookOpen />} label="Hugging Face cards" value={cardBenchmarks?.cards.length ?? 0}>
          Pinned revisions · tables verbatim
        </KpiCard>
        <KpiCard className="shadow-panel gap-2 rounded-lg py-4 [&_[data-slot=card-content]]:px-4 [&_[data-slot=card-header]]:px-4" icon={<ChartScatter />} label="AA releases" value={aa.releases.length}>
          {aa.version} · {aa.asOf} · model level
        </KpiCard>
        <KpiCard className="shadow-panel gap-2 rounded-lg py-4 [&_[data-slot=card-content]]:px-4 [&_[data-slot=card-header]]:px-4" icon={<DatabaseZap />} label={state.snapshot.runs ? "Imported runs" : "Measured configurations"} value={imported}>
          {runs || state.snapshot.runs ? (state.snapshot.runs ? `${matched} matched · ${imported - matched} unmatched` : "Configurations with a run; the run list is not loaded") : <Badge variant="neutral" className="max-w-full shrink truncate">Not connected</Badge>}
        </KpiCard>
      </section>
      <p className="text-muted-foreground text-xs">Missing values show “—”. Nothing is estimated, synthesized or borrowed from a neighbouring model.</p>
      <ImportedRunsPanel />
      <UnmatchedRunMetricsPanel />
      <Definitions />
      <ExternalDataPanel />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Panel title="SLO presets" bodyClassName="p-0" id="slo-presets">
          <Table data-testid="slo-presets">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Preset</TableHead>
                <TableHead className="text-right">Prefill ≥</TableHead>
                <TableHead className="text-right">ITL p95 ≤</TableHead>
                <TableHead className="text-right">Margin</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {([["Classic", SLO_PRESETS.classic], ["Low-latency", SLO_PRESETS["low-latency"]], ["Frontier", SLO_PRESETS.frontier]] as const).map(([name, preset]) => (
                <TableRow key={name} data-active={state.slo.preset === preset.preset || undefined} className="data-[active]:bg-selection">
                  <TableCell className="font-medium">{name}{state.slo.preset === preset.preset ? <Badge variant="info" className="ml-2">Active</Badge> : null}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(preset.prefillTps)} tok/s</TableCell>
                  <TableCell className="text-right tabular-nums">{num(preset.itlP95Ms)} ms</TableCell>
                  <TableCell className="text-right tabular-nums">×{preset.margin}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="text-muted-foreground border-t px-4 py-2.5 text-xs">TTFT p95 ≤ prompt tokens ÷ prefill · success 100% for v7 or ≥ {num(state.slo.minSuccessRate * 100)}% for legacy rows</p>
        </Panel>
        <DatasetsPanel />
      </div>
      <Panel title="Open questions" description="Unconfirmed parts of the measurement definition">
        <ul className="text-ink-2 grid gap-x-6 gap-y-1.5 text-[13px] md:grid-cols-2" data-testid="open-evidence">
          <li><span className="font-medium">Sustainable definition</span> · total-token numerator, rate window and handling of incomplete requests are assumed, not confirmed at source</li>
          <li><span className="font-medium">TTFT ceiling</span> · v7 uses the recorded prompt mean. The legacy proxy depends on matching measurement windows</li>
          <li><span className="font-medium">Concurrency ladder</span> · tested levels come only from imported runs; empty charts show no invented ticks</li>
          <li><span className="font-medium">Per-user speed</span> · the GuideLLM field behind it; p95 and rate p50/p95 not imported</li>
          <li><span className="font-medium">Multi-replica rates</span> · per-GPU and deployment-wide planning estimates require {mono("systemConfig.measuredDeploymentGpus")} from the measured service.</li>
          <li><span className="font-medium">Tie band</span> · ±3% single-run noise is assumed, not measured</li>
          <li><span className="font-medium">Success floor</span> · the legacy console uses 99%. V7 requires zero errored or incomplete requests</li>
        </ul>
      </Panel>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Boundaries">
          <ul className="text-ink-2 list-disc space-y-1 pl-4 text-[13px]">
            <li>KServe deploys; vLLM or SGLang executes. KServe version not recorded.</li>
            <li>Experiment cards are plans; they never launch a job.</li>
            <li>No authentication; the API binds to loopback.</li>
          </ul>
        </Panel>
        <Panel title="Keyboard">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[13px]">
            <dt>{kbd("⌘ K")}</dt><dd className="text-ink-2">Jump to a page, model or configuration</dd>
            <dt>{kbd("Tab")} {kbd("Enter")}</dt><dd className="text-ink-2">Move between chart points, select one</dd>
            <dt>{kbd("Esc")}</dt><dd className="text-ink-2">Close; focus returns to the opener</dd>
          </dl>
        </Panel>
      </div>
      <p className="text-muted-foreground text-xs">
        Built with <a className="text-link hover:underline" href="https://dashboardcn.com" target="_blank" rel="noreferrer">dashboardcn</a> and <a className="text-link hover:underline" href="https://ui.shadcn.com" target="_blank" rel="noreferrer">shadcn/ui</a> (MIT), Recharts and TanStack Table.
      </p>
    </div>
  );
}
