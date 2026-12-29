// The note on the Dates outside the Timeline's drawing limits
// (`TIMELINE_LIMITS`), beside the written range and in the empty state: how
// many there are, and a list of them, each opening its Hub.
import { useState } from "react";
import { Info } from "lucide-react";
import type { DatedProperty } from "@/lib/api";
import { formatYear, TIMELINE_LIMITS } from "@/lib/timeline";
import { useStore } from "@/lib/store";
import { propertyLabel, useFormat, useT } from "@/i18n";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { TypeDot } from "@/components/DocLink";

/**
 * The note on the Dates outside the drawing limits, which nothing draws: how
 * many, and a list of them, each opening its Hub. No Date is changed.
 */
export function OutsideDates({ rows }: { rows: DatedProperty[] }) {
  const s = useStore();
  const t = useT();
  const fmt = useFormat();
  const [open, setOpen] = useState(false);
  const eras = { bce: t.bce, ce: t.ce };
  const from = formatYear(TIMELINE_LIMITS[0], eras);
  const to = formatYear(TIMELINE_LIMITS[1], eras);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          size="sm"
          variant="ghost"
          data-testid="tl-outside"
          data-count={rows.length}
          className="h-auto min-h-6 min-w-0 justify-start gap-1 px-1.5 py-0.5 text-left text-xs font-normal whitespace-normal text-muted-foreground"
        >
          <Info className="size-3.5 shrink-0" />
          <span className="min-w-0">{t.tl_outside(fmt.number(rows.length), rows.length, from, to)}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 max-w-[calc(100vw-1rem)]" data-testid="tl-outside-list">
        <p className="text-xs text-muted-foreground">{t.tl_outside_title(from, to)}</p>
        <ul className="thin-scroll max-h-64 overflow-auto">
          {rows.map((r, i) => (
            <li key={`${r.doc.id}:${r.name}:${i}`}>
              <button
                type="button"
                data-testid="tl-outside-item"
                data-doc={r.doc.id}
                className="flex w-full min-w-0 items-center gap-2 rounded px-1.5 py-1 text-left text-xs hover:bg-accent"
                onClick={() => {
                  setOpen(false);
                  s.openDoc(r.doc.id);
                }}
              >
                <TypeDot type={r.doc.type} />
                <span className="min-w-0 truncate">{r.doc.title}</span>
                {/* Shrinks and wraps, so a long label or Date never pushes past the row. */}
                <span
                  className="ml-auto min-w-0 max-w-[60%] text-right break-words text-muted-foreground"
                  title={r.name}
                >
                  {propertyLabel(r.name, t)} · {r.text}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
