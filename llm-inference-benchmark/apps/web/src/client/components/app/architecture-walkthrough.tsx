import * as React from "react";
import { ArrowUpRight, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import records from "../../../data/architecture-readings.json";
import type { ArchEntry } from "./architecture-data.js";

interface Reading {
  revision: string;
  title: string;
  alt: string;
  html: string;
  frame: number[];
  regions: { label: string; description: string; box: number[] }[];
  image: string;
}

const readings: Record<string, Reading> = records;
function readingFor(entry: ArchEntry) {
  const reading = readings[entry.model.id];
  return reading?.revision === entry.model.revision ? reading : undefined;
}

export function WalkthroughIndex({ entries, onOpen }: { entries: ArchEntry[]; onOpen: (id: string) => void }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label="Illustrated model walkthroughs">
      {entries.map((entry) => {
        const reading = readingFor(entry);
        if (!reading) return null;
        return (
          <li key={entry.model.id} className="min-w-0">
            <button type="button" onClick={() => onOpen(entry.model.id)}
              className="group bg-card shadow-panel hover:border-border-strong focus-visible:ring-ring flex h-full w-full flex-col overflow-hidden rounded-lg border text-left outline-none focus-visible:ring-2"
              data-walkthrough-model={entry.model.id}>
              <img src={reading.image} alt="" className="bg-subtle h-auto max-h-44 min-h-28 w-full border-b object-contain" />
              <span className="flex w-full items-start justify-between gap-2 p-3">
                <span>
                  <span className="block text-[13px] font-semibold">{entry.model.name}</span>
                  <span className="text-muted-foreground mt-0.5 block text-xs">{reading.title}</span>
                </span>
                <ArrowUpRight aria-hidden="true" className="text-muted-foreground group-hover:text-link mt-0.5 size-4 shrink-0" />
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function Diagram({ reading }: { reading: Reading }) {
  const [detail, setDetail] = React.useState(-1);
  const [enlarged, setEnlarged] = React.useState(false);
  const controls = React.useId();
  const caption = React.useId();
  const region = reading.regions[detail];
  const [x = 0, y = 0, width = 1, height = 1] = reading.frame;
  const [left = 0, top = 0, across = 100, down = 100] = region?.box ?? [];
  const frame = [x + width * left / 100, y + height * top / 100, width * across / 100, height * down / 100];
  const label = region?.label ?? "Full diagram";
  return (
    <figure className="min-w-0 overflow-hidden rounded-lg border" data-testid="arch-flow-figure">
      <div className="bg-subtle flex flex-wrap items-center justify-between gap-2 border-b px-2.5 py-1.5">
        <label className="flex min-w-0 flex-1 items-center gap-2 text-xs">
          <span className="text-muted-foreground">View</span>
          <select value={detail} aria-label="Diagram detail" aria-controls={controls}
            onChange={(event) => { setDetail(Number(event.target.value)); setEnlarged(false); }}
            className="bg-card focus-visible:ring-ring h-11 min-w-0 max-w-full flex-1 rounded-md border px-1.5 text-xs font-medium outline-none focus-visible:ring-2 sm:h-8 sm:max-w-80">
            <option value={-1}>Full diagram</option>
            {reading.regions.map(({ label }, i) => <option value={i} key={label}>{label}</option>)}
          </select>
        </label>
        <Button type="button" variant="outline" size="sm" className="size-11 sm:h-8 sm:w-auto" aria-controls={controls}
          aria-label={enlarged ? "Fit diagram to width" : "Enlarge diagram"} title={enlarged ? "Fit diagram to width" : "Enlarge diagram"}
          onClick={() => setEnlarged(!enlarged)}>
          {enlarged ? <ZoomOut aria-hidden="true" /> : <ZoomIn aria-hidden="true" />}
          <span className="hidden sm:inline">{enlarged ? "Fit to width" : "Enlarge"}</span>
        </Button>
      </div>
      <div id={controls} key={`${detail}-${enlarged}`} role="region" aria-label={enlarged ? `${label}, scroll to inspect` : label}
        tabIndex={enlarged || region ? 0 : undefined}
        className="bg-subtle focus-visible:outline-ring max-h-[60dvh] overflow-auto overscroll-contain focus-visible:-outline-offset-2 focus-visible:outline-2">
        <svg role="img" aria-label={region ? label : `${label}. ${reading.alt}`} aria-describedby={region ? caption : undefined} viewBox={frame.join(" ")}
          className="block h-auto w-full" style={enlarged ? { width: `max(150%, ${frame[2]}px)`, maxWidth: "none" } : undefined}>
          <image href={reading.image} x={x} y={y} width={width} height={height} />
        </svg>
      </div>
      <figcaption id={caption} aria-live="polite" aria-atomic="true"
        className={region ? "bg-card text-ink-2 border-t px-3 py-2.5 text-[13px] leading-relaxed" : "sr-only"}>
        {region?.description}
      </figcaption>
    </figure>
  );
}

export function ArchitectureWalkthrough({ entry }: { entry: ArchEntry }) {
  const reading = readingFor(entry);
  if (!reading) return null;
  return (
    <section aria-labelledby="token-walkthrough" className="space-y-3" data-testid="arch-walkthrough">
      <h3 id="token-walkthrough" className="text-[16px] leading-snug font-semibold tracking-tight">{reading.title}</h3>
      <Diagram key={entry.model.id} reading={reading} />
      {/* Import limits the HTML to report prose, lists, and HTTPS citations. */}
      <div className="walkthrough-prose" dangerouslySetInnerHTML={{ __html: reading.html }} />
    </section>
  );
}
