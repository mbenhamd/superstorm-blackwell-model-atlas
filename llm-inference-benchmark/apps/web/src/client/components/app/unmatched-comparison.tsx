import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { consoleDatasetName, isEvaluationDataset } from "../../../domain/catalog.js";
import { unmatchedVariants } from "../../../domain/variants.js";
import { num } from "../../lib/display.js";
import { useAppState } from "../../state.js";
import { Panel } from "./primitives.js";

/** Evidence-only leaderboard for unmatched measured identities on the active workload. */
export function UnmatchedMeasuredComparison() {
  const state = useAppState();
  const [selection, select] = useState("");
  const runs = (state.snapshot.runs ?? []).filter((run) =>
    run.configurationId === null && !isEvaluationDataset(run.sourceDataset ?? run.identity.dataset)
    && consoleDatasetName(run.identity.dataset) === state.workload);
  const datasets = [...new Set(runs.map((run) => run.sourceDataset ?? run.identity.dataset))].sort();
  const dataset = datasets.includes(selection) ? selection : datasets.includes(state.workload) ? state.workload : datasets[0];
  const variants = unmatchedVariants(state.snapshot, state.slo, undefined,
    runs.filter((run) => (run.sourceDataset ?? run.identity.dataset) === dataset));
  if (!variants.length) return null;
  return (
    <Panel title="Measured-only leaderboard" id="unmatched-measured-comparison" description="Unmatched measured identities on this workload · same SLO lens as measured variants · never added to catalog rankings or planning" actions={<Badge variant="warning">Evidence only</Badge>} bodyClassName="p-0">
      {datasets.length > 1 && <label className="flex items-center gap-2 p-2 text-xs">
        Source dataset
        <select className="bg-background rounded border p-1" value={dataset} onChange={(event) => select(event.target.value)}>
          {datasets.map((name) => <option key={name}>{name}</option>)}
        </select>
      </label>}
      <div className="overflow-x-auto" data-testid="unmatched-comparison-values">
        <Table className="min-w-[980px]"><TableHeader><TableRow className="hover:bg-transparent">
          <TableHead>Observed identity</TableHead><TableHead>Runtime / hardware</TableHead><TableHead>Recorded config</TableHead>
          <TableHead className="text-right">C_max</TableHead><TableHead className="text-right">Sustainable total<br /><span className="font-normal">tok/min/GPU</span></TableHead>
          <TableHead className="text-right">TTFT p50 / p95<br /><span className="font-normal">ms</span></TableHead>
          <TableHead className="text-right">Output/user<br /><span className="font-normal">tok/s</span></TableHead><TableHead className="text-right">Runs</TableHead>
        </TableRow></TableHeader><TableBody>{variants.map((variant) => {
          const point = variant.best.capacity.selectedPoint;
          return <TableRow key={variant.key} data-comparison-variant={variant.key}>
            <TableCell className="font-medium">{variant.artifactSlug}<span className="text-muted-foreground block font-mono text-[11px]">{dataset}</span></TableCell>
            <TableCell className="font-mono text-[11px]">{variant.runtimeVersions.join(" · ")}<span className="text-muted-foreground block">{variant.numGpus} GPU{variant.numGpus === 1 ? "" : "s"} · {variant.gpuType}</span></TableCell>
            <TableCell className="max-w-[260px] font-mono text-[11px]">{variant.chips.length ? variant.chips.join(" · ") : "No explicit settings"}</TableCell>
            <TableCell className="text-right tabular-nums">{num(variant.best.capacity.highestPassingConcurrency)}</TableCell>
            <TableCell className="text-right tabular-nums">{num(variant.best.capacity.sustainableTpmPerGpu)}</TableCell><TableCell className="text-right tabular-nums">{num(point?.ttftP50Ms)} / {num(point?.ttftP95Ms)}</TableCell><TableCell className="text-right tabular-nums">{num(point?.outputTpsPerUser, 1)}</TableCell><TableCell className="text-right tabular-nums">{variant.runCount}</TableCell>
          </TableRow>;
        })}</TableBody></Table>
      </div>
    </Panel>
  );
}
