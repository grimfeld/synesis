// The chip row both filter popovers are built from: a labelled multi-select
// that disappears when there is nothing to choose between.
//
// It was written out twice, in MapFilters and TimelineFilters, and a diff of
// the two came to three lines — the optional `dot`. One of them had to be the
// superset, so it is this one.
import type { ReactNode } from "react";
import { cn } from "cn";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

export function Chips({
  label,
  values,
  selected,
  onChange,
  dot,
  name = (v: string) => v,
  hint,
  testid,
  wrap = false,
}: {
  label: string;
  values: string[];
  selected: string[];
  onChange: (v: string[]) => void;
  dot?: (v: string) => ReactNode;
  name?: (v: string) => string;
  /** A chip's tooltip, such as the raw Property key behind a humanized name. */
  hint?: (v: string) => string;
  testid?: string;
  /** Let a long value wrap inside its chip rather than widen the row (a narrow card). */
  wrap?: boolean;
}) {
  if (values.length === 0) return null;
  return (
    <div data-testid={testid}>
      <Label className="mb-1.5 text-xs text-muted-foreground">{label}</Label>
      <ToggleGroup
        type="multiple"
        value={selected}
        onValueChange={onChange}
        variant="outline"
        size="sm"
        spacing={1}
        className="flex-wrap justify-start"
      >
        {values.map((v) => (
          <ToggleGroupItem
            key={v}
            value={v}
            data-value={v}
            title={hint?.(v)}
            className={cn(
              "h-7 gap-1.5 text-xs data-[state=off]:opacity-45",
              wrap && "h-auto min-h-7 max-w-full min-w-0 shrink text-left whitespace-normal [overflow-wrap:anywhere]",
            )}
          >
            {dot?.(v)}
            {name(v)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}

