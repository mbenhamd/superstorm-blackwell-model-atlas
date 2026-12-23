import * as React from "react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { Capacity, Deployment } from "../../../domain/types.js";
import { num } from "../../lib/display.js";

/**
 * One engine's best measured configuration for a workload. The cell keeps the
 * evidence labels visible: a missing measurement is stated, never rendered as
 * a zero, and the capacity figures are the computed sustainable values.
 */
export interface EngineCellProps {
  deployment: Deployment | null;
  capacity: Capacity | null;
  engine?: string;
  className?: string;
  onOpen?: (deployment: Deployment) => void;
}

export function EngineCell({ deployment, capacity, engine, className, onOpen }: EngineCellProps) {
  if (!deployment || !capacity) {
    return (
      <div className={cn("text-muted-foreground flex min-w-0 items-center gap-1.5 rounded-md border border-dashed px-3 py-2 text-xs", className)} data-measured="false">
        <span className="font-medium">{engine ?? "Engine"}</span>
        <span>· not measured</span>
      </div>
    );
  }
  const point = capacity.selectedPoint;
  const label = [engine ?? deployment.runtime, deployment.exportLabel, deployment.knob ?? "Baseline"].filter(Boolean).join(" · ");
  return (
    <div className={cn("flex min-w-0 flex-col gap-2 rounded-md border px-3 py-2.5", className)} data-measured="true" data-engine={engine ?? deployment.runtime}>
      <div className="flex min-w-0 items-center justify-between gap-2">
        {onOpen ? (
          <button type="button" className="hover:text-link min-w-0 truncate text-left text-xs font-medium hover:underline" title="Open the configuration evidence" onClick={() => onOpen(deployment)}>
            {label}
          </button>
        ) : (
          <span className="min-w-0 truncate text-xs font-medium" title={label}>{label}</span>
        )}
        {capacity.incomplete || capacity.errored ? (
          <Badge variant="warning" title={`${capacity.incomplete} incomplete request(s), ${capacity.errored} errored level(s)`}>partial</Badge>
        ) : null}
      </div>
      {deployment.runtimeTag ? <span className="text-muted-foreground truncate font-mono text-[11px]">{deployment.runtimeTag}</span> : null}
      <div className="flex flex-wrap items-baseline gap-x-1.5">
        <span className="text-lg leading-6 font-semibold tracking-tight tabular-nums">{num(capacity.sustainableTpmPerGpu)}</span>
        <span className="text-muted-foreground text-xs">tok/min/GPU</span>
      </div>
      <dl className="grid grid-cols-3 gap-x-3 gap-y-1 text-[13px]">
        <div className="min-w-0"><dt className="text-muted-foreground text-[11.5px]">C_max</dt><dd className="tabular-nums">{num(capacity.highestPassingConcurrency)}</dd></div>
        <div className="min-w-0"><dt className="text-muted-foreground text-[11.5px]">ITL p95</dt><dd className="tabular-nums">{num(point?.itlP95Ms, 1)}<span className="text-muted-foreground text-[11.5px]"> ms</span></dd></div>
        <div className="min-w-0"><dt className="text-muted-foreground text-[11.5px]">TTFT p95</dt><dd className="tabular-nums">{num(point?.ttftP95Ms)}<span className="text-muted-foreground text-[11.5px]"> ms</span></dd></div>
      </dl>
      <p className="text-muted-foreground text-[11.5px] tabular-nums">{capacity.passingLevels} of {capacity.totalLevels} levels in SLO</p>
    </div>
  );
}
