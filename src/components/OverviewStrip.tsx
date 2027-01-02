// The Overview strip (CONTEXT.md): the Vault's whole chronology above the
// Timeline's axis, with where the Dates are and the years on screen as a
// window. Drag the window to move the view, drag an edge to zoom, press
// elsewhere to centre the view there (and keep dragging to move on from it).
// The maths is in `src/lib/overviewStrip.ts` (`stripWindow`, `stripGrip`,
// `stripDrag`, `centreOn`, `stripMarks`, `stripRanges`, `stripTicks`); this
// only draws it and turns presses into views.
import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { DatedProperty } from "@/lib/api";
import type { Period } from "@/lib/period";
import { formatYear, type View } from "@/lib/timeline";
import {
  centreOn,
  STRIP_BIN_PX,
  stripDrag,
  stripGrip,
  stripMarks,
  stripOutside,
  stripRanges,
  stripTicks,
  stripWindow,
  stripYear,
  type Strip,
  type StripGrip,
} from "@/lib/overviewStrip";
import { capture } from "@/lib/usePanZoom";
import { useT } from "@/i18n";
import { rangeFill, useFadeIds } from "@/components/CertaintyShapes";

/** The band the marks and the window sit in. */
const BAND_H = 18;
/** How tall a range's hatched stretch is, at the bottom of the band. */
const RANGE_H = 6;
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
  period,
  width,
  onMove,
  nextGesture,
  onZoom,
}: {
  /** The Vault extent (`vaultExtent` of the unfiltered Lanes). */
  extent: View;
  /** The years on screen. */
  view: View;
  /** Every Date row, before any filter: where the marks go. */
  rows: DatedProperty[];
  /** The Period, its ends in order: the years outside it are greyed out. */
  period: Period | null;
  width: number;
  /** Show a view; every change of one press shares its gesture id (one step Back). */
  onMove: (next: View, gesture: string) => void;
  nextGesture: (kind: string) => string;
  /** An edge is dragged (true), a zoom, or let go (false): the rows wait for its end. */
  onZoom?: (zooming: boolean) => void;
}) {
  const t = useT();
  const strip: Strip = { extent, width };
  const win = stripWindow(view, strip);
  const marks = stripMarks(rows, strip);
  const ranges = stripRanges(rows, strip);
  const hatch = rangeFill(`${useFadeIds()}-range`, "var(--muted-foreground)");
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
    capture(e.currentTarget, e.pointerId);
    const px = pxOf(e);
    const grip = stripGrip(px, view, strip);
    const gesture = nextGesture("strip");
    let start = view;
    if (grip === "elsewhere") {
      start = centreOn(view, stripYear(px, strip));
      onMove(start, gesture);
    }
    press.current = { x: e.clientX, start, grip: grip === "elsewhere" ? "window" : grip, gesture };
    if (grip === "from" || grip === "to") onZoom?.(true);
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
    if (press.current && press.current.grip !== "window") onZoom?.(false);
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
      {/* The Dates that are ranges, hatched over their years (ADR 0036). */}
      {ranges.length > 0 && hatch.def}
      {ranges.map((r) => (
        <rect
          key={r.x}
          data-testid="tl-strip-range"
          x={r.x}
          y={BAND_H - 2 - RANGE_H}
          width={r.width}
          height={RANGE_H}
          fill={hatch.fill}
          stroke="var(--muted-foreground)"
          strokeWidth={1}
        />
      ))}
      {stripOutside(period, strip).map((r) => (
        <rect
          key={r.x}
          data-testid="tl-strip-outside"
          x={r.x}
          y={0}
          width={r.width}
          height={BAND_H}
          className="pointer-events-none fill-muted-foreground/35"
        />
      ))}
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
