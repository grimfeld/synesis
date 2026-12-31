// What measuring on the Map says (spec #562): a line of help until the second
// point is chosen, then what the line joins, its length "in a straight line"
// in the unit Settings chose, and how much higher or lower the second point
// stands. ✕ ends it. A box at the top of the Map, beside its zoom buttons; on
// a phone a sheet on the bottom edge, just above a Cluster's list or the follow
// panel while one is open there, so neither covers the other. The Map owns it:
// the points, ending it and the focus after (`useMapMeasure`).
import { useId, useLayoutEffect, useRef } from "react";
import { Ruler, X } from "lucide-react";
import { useFormat, useT } from "@/i18n";
import type { MapMeasure as Measure } from "@/views/useMapMeasure";
import { Button } from "@/components/ui/button";
import { distanceText } from "@/lib/mapFollow";
import { cn } from "@/lib/utils";

export interface MapMeasureProps {
  measure: Measure;
  /** A sheet from the bottom (a phone), else a box at the top of the Map. */
  sheet: boolean;
  onClose: () => void;
}

/** The other sheets of the Map's bottom edge: a Cluster's list, the follow panel. */
const OTHER_SHEETS = "[data-testid=map-cluster-list], [data-testid=map-follow]";

export function MapMeasure({ measure, sheet, onClose }: MapMeasureProps) {
  const t = useT();
  const fmt = useFormat();
  const el = useRef<HTMLDivElement>(null);
  const said = useId();
  const { from, to, result } = measure;
  // The card that held the focus is gone: the focus comes here as it opens.
  useLayoutEffect(() => el.current?.focus({ preventScroll: true }), []);
  // Every render: a sheet opens or closes with the Map, which renders this again.
  useLayoutEffect(() => {
    const box = el.current;
    if (!box) return;
    const under = sheet ? [...(box.parentElement?.querySelectorAll<HTMLElement>(OTHER_SHEETS) ?? [])] : [];
    const stand = () => {
      box.style.bottom = under.length > 0 ? `${Math.max(...under.map((s) => s.offsetHeight))}px` : "";
    };
    stand();
    if (under.length === 0) return;
    // Again as that sheet grows or shrinks.
    const ro = new ResizeObserver(stand);
    for (const s of under) ro.observe(s);
    return () => ro.disconnect();
  });
  if (!from) return null;
  const h = result?.height;
  return (
    <div
      ref={el}
      role="group"
      aria-label={t.map_measure}
      // Focused as it opens: what it says (the help, then the result) is read with its name.
      aria-describedby={said}
      tabIndex={-1}
      data-testid="map-measure"
      data-state={to ? "measured" : "choosing"}
      data-layout={sheet ? "sheet" : "box"}
      className={cn(
        "absolute z-[1002] flex min-w-0 items-start gap-2 bg-popover p-3 text-xs text-popover-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
        sheet
          ? "inset-x-0 bottom-0 rounded-t-xl border-t shadow-[0_-4px_12px_rgb(0_0_0/0.08)]"
          : "top-2.5 left-12 w-72 max-w-[calc(100%-4rem)] rounded-md border shadow-md",
      )}
    >
      <Ruler className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
      <div id={said} className="flex min-w-0 flex-1 flex-col gap-0.5" aria-live="polite">
        {!to || !result ? (
          <p data-testid="map-measure-help" className="min-w-0 break-words">
            {t.map_measure_help(from.title)}
          </p>
        ) : (
          <>
            <p data-testid="map-measure-between" className="min-w-0 font-semibold break-words">
              {t.map_measure_between(from.title, to.title)}
            </p>
            <p
              data-testid="map-measure-distance"
              data-distance={result.amount}
              data-unit={result.unit}
              className="min-w-0 break-words"
            >
              {t.map_measure_distance(distanceText(t, fmt.number, result.amount, result.unit))}
            </p>
            {h && (
              <p
                data-testid="map-measure-height"
                data-way={h.way}
                data-metres={h.metres}
                className="min-w-0 break-words text-muted-foreground"
              >
                {h.way === "level"
                  ? t.map_measure_level
                  : (h.way === "higher" ? t.map_measure_higher : t.map_measure_lower)(fmt.number(h.metres))}
              </p>
            )}
          </>
        )}
      </div>
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label={t.map_measure_close}
        data-testid="map-measure-close"
        onClick={onClose}
      >
        <X />
      </Button>
    </div>
  );
}
