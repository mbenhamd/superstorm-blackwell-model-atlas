import * as React from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** One selectable setup, identified by the configuration id used in compare URLs. */
export interface SetupOption {
  id: string;
  label: string;
  detail?: string;
  measured?: boolean;
  disabled?: boolean;
}

export interface SetupSelectorsProps {
  options: readonly SetupOption[];
  selected: readonly string[];
  max?: number;
  className?: string;
  emptyLabel?: string;
  onChange: (selected: string[]) => void;
}

/**
 * Multi-select over catalog setups. The control preserves the caller's option
 * order, refuses duplicates, and exposes the selection limit instead of
 * silently dropping the last pick. It renders no score: selection is a view
 * concern, not a ranking.
 */
export function SetupSelectors({ options, selected, max = 4, className, emptyLabel = "No setup selected", onChange }: SetupSelectorsProps) {
  const chosen = selected.filter((id) => options.some((option) => option.id === id));
  const full = chosen.length >= max;
  const toggle = (id: string) => {
    if (chosen.includes(id)) {
      onChange(chosen.filter((item) => item !== id));
      return;
    }
    if (full) return;
    onChange([...chosen, id]);
  };
  return (
    <div className={cn("flex min-w-0 flex-col gap-2", className)} data-testid="setup-selectors">
      <div className="flex flex-wrap items-center gap-1.5">
        {options.map((option) => {
          const active = chosen.includes(option.id);
          return (
            <Button
              key={option.id}
              type="button"
              size="sm"
              variant={active ? "secondary" : "outline"}
              className="h-7 max-w-full gap-1.5"
              aria-pressed={active}
              disabled={option.disabled || (!active && full)}
              title={option.detail}
              onClick={() => toggle(option.id)}
            >
              <span className="truncate">{option.label}</span>
              {option.measured === false ? <Badge variant="neutral" className="px-1 py-0 text-[10px]">catalog</Badge> : null}
            </Button>
          );
        })}
      </div>
      <p className="text-muted-foreground text-[11.5px]">
        {chosen.length === 0 ? emptyLabel : `${chosen.length} of ${max} setups`}
        {full ? " · limit reached" : ""}
      </p>
    </div>
  );
}
