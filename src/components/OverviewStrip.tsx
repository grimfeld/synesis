// The Overview strip (CONTEXT.md): the Vault's whole chronology above the
// Timeline's axis, with where the Dates are and the years on screen as a
// window. Drag the window to move the view, drag an edge to zoom, press
// elsewhere to centre the view there (and keep dragging to move on from it).
// The maths is in `src/lib/overviewStrip.ts` (`stripWindow`, `stripGrip`,
// `stripDrag`, `centreOn`, `stripMarks`, `stripTicks`); this only draws it
// and turns presses into views.
import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { DatedProperty } from "@/lib/api";
import { formatYear, TIMELINE_LIMITS, type View } from "@/lib/timeline";
import {
  centreOn,
  STRIP_BIN_PX,
  stripDrag,
  stripGrip,
  stripMarks,
  stripTicks,
  stripWindow,
  stripYear,
  type Strip,
  type StripGrip,
} from "@/lib/overviewStrip";
import { Info } from "lucide-react";
import { useStore } from "@/lib/store";
import { propertyLabel, useFormat, useT } from "@/i18n";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { TypeDot } from "@/components/DocLink";

/** The band the marks and the window sit in. */
const BAND_H = 18;
/** The band and the year labels under it. */
export const STRIP_H = 32;

const CURSOR: Record<StripGrip, string> = {
  window: "cursor-grab",
  from: "cursor-ew-resize",
  to: "cursor-ew-resize",
  elsewhere: "cursor-pointer",
};

export function OverviewStrip({
  extent,
  view,
  rows,
  width,
  onMove,
  nextGesture,
}: {
  /** The Vault extent (`vaultExtent` of the unfiltered Lanes). */
  extent: View;
  /** The years on screen. */
  view: View;
  /** Every Date row, before any filter: where the marks go. */
  rows: DatedProperty[];
  width: number;
  /** Show a view; every change of one press shares its gesture id (one step Back). */
  onMove: (next: View, gesture: string) => void;
  nextGesture: (kind: string) => string;
}) {
  const t = useT();
  const strip: Strip = { extent, width };
  const win = stripWindow(view, strip);
  const marks = stripMarks(rows, strip);
  const ticks = stripTicks(strip);
  const eras = { bce: t.bce, ce: t.ce };
  const press = useRef<{
    x: number;
    start: View;
    grip: Exclude<StripGrip, "elsewhere">;
    gesture: string;
  } | null>(null);
  const [hover, setHover] = useState<StripGrip>("elsewhere");
  const [dragging, setDragging] = useState(false);

  const pxOf = (e: ReactPointerEvent<SVGSVGElement>) =>
    e.clientX - e.currentTarget.getBoundingClientRect().left;
  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    // The plot's own pan and pinch never see a press on the strip.
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic pointer */
    }
    const px = pxOf(e);
    const grip = stripGrip(px, view, strip);
    const gesture = nextGesture("strip");
    let start = view;
    if (grip === "elsewhere") {
      start = centreOn(view, stripYear(px, strip));
      onMove(start, gesture);
    }
    press.current = { x: e.clientX, start, grip: grip === "elsewhere" ? "window" : grip, gesture };
    setDragging(true);
  };
  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const p = press.current;
    if (!p) {
      setHover(stripGrip(pxOf(e), view, strip));
      return;
    }
    const dx = e.clientX - p.x;
    if (dx !== 0) onMove(stripDrag(p.start, p.grip, dx, strip), p.gesture);
  };
  const onPointerUp = () => {
    press.current = null;
    setDragging(false);
  };
  const tallest = Math.max(1, ...marks.map((m) => m.count));

  return (
    <svg
      data-testid="tl-strip"
      data-from={Math.round(extent[0])}
      data-to={Math.round(extent[1])}
      role="group"
      aria-label={t.tl_strip_label}
      width={width}
      height={STRIP_H}
      className={`block touch-none select-none ${dragging ? "cursor-grabbing" : CURSOR[hover]}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onPointerLeave={() => setHover("elsewhere")}
    >
      <rect x={0} y={0} width={width} height={BAND_H} rx={4} className="fill-muted" />
      {/* At full opacity: 0.7 fell below 3:1 against the band in light theme. */}
      <g className="fill-muted-foreground">
        {marks.map((m) => {
          // Taller where more Dates fall together, never past the band.
          const h = 4 + ((BAND_H - 8) * Math.log2(m.count + 1)) / Math.log2(tallest + 1);
          return (
            <rect
              key={m.x}
              data-testid="tl-strip-mark"
              data-count={m.count}
              x={m.x}
              y={BAND_H - 2 - h}
              width={STRIP_BIN_PX - 1}
              height={h}
            />
          );
        })}
      </g>
      <rect
        data-testid="tl-strip-window"
        x={win.x}
        y={0.5}
        width={win.width}
        height={BAND_H - 1}
        rx={3}
        className="fill-primary/15 stroke-primary"
        strokeWidth={1}
      />
      {/* Grips on both edges, where a press zooms. */}
      {[win.x, win.x + win.width].map((gx, i) => (
        <rect
          key={i}
          data-testid={i === 0 ? "tl-strip-from" : "tl-strip-to"}
          // Kept on the strip at Fit all, where the window fills it.
          x={Math.min(Math.max(gx - 1.5, 0), width - 3)}
          y={4}
          width={3}
          height={BAND_H - 8}
          rx={1.5}
          className="pointer-events-none fill-primary"
        />
      ))}
      <g className="pointer-events-none fill-muted-foreground text-[10px]">
        {ticks.map((l) => (
          <text
            key={l.year}
            data-testid="tl-strip-year"
            x={l.x}
            y={STRIP_H - 3}
            textAnchor={l.anchor}
            className="tabular-nums"
          >
            {formatYear(l.year, eras)}
          </text>
        ))}
      </g>
    </svg>
  );
}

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
