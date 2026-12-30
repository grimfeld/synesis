// One Lane of the Timeline (PLAN §14): its name in the gutter, with the
// button that hides it, and its placed marks in the plot: a bar for a span, a
// point, or a Cluster's count. An Event echoed on a Subject's Lane is drawn
// small (ADR 0028). The view places the marks (`placeMarks`, `resolveLabels`)
// and owns the hover and the Cluster card; this only draws them.
import type { MouseEvent as ReactMouseEvent } from "react";
import { EyeOff } from "lucide-react";
import { markTitle, runsOnAttr, type Emphasis, type Lane, type Mark, type Placed } from "@/lib/timeline";
import { hideLane } from "@/lib/timelineFilters";
import { useStore } from "@/lib/store";
import { useT } from "@/i18n";
import { certaintyAttrs, pointLook, spanFill } from "@/components/CertaintyShapes";

/** A Lane's height, in pixels. */
export const LANE_H = 34;

/** A mark's colour: its document type's. */
const color = (m: Mark) => `var(--c-${m.type === "other" ? "note" : m.type})`;

export function TimelineLane({
  lane,
  placed,
  top,
  clip,
  gutter,
  fadeId,
  onCluster,
  onEnter,
  onLeave,
}: {
  lane: Lane;
  /** The Lane's marks, placed in plot space. */
  placed: Placed[];
  /** Where the row starts in its SVG. */
  top: number;
  /** The plot clip of the SVG it is drawn in. */
  clip: string;
  gutter: number;
  /** A prefix for the bars' fade gradients, unique to this Lane in the view. */
  fadeId: string;
  /** A Cluster clicked: zoom it apart. */
  onCluster: (p: Placed) => void;
  /** The pointer entered a mark or Cluster at (x, y). */
  onEnter: (p: Placed, on: Emphasis, x: number, y: number) => void;
  onLeave: () => void;
}) {
  const s = useStore();
  const t = useT();
  const mid = top + LANE_H / 2;
  return (
    <g data-testid="tl-lane" data-lane={lane.id} data-type={lane.type} className="group/lane">
      {/* HTML in the gutter, so the name truncates to whatever
          the hide button leaves it, in any language. */}
      <foreignObject x={0} y={top} width={gutter} height={LANE_H}>
        <div className="flex h-full min-w-0 items-center justify-end gap-0.5 pr-2">
          {lane.doc && (
            <button
              type="button"
              data-testid="tl-lane-hide"
              aria-label={t.tl_lane_hide(lane.title)}
              title={t.tl_lane_hide(lane.title)}
              className="flex h-8 w-6 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-fine:opacity-0 pointer-fine:group-hover/lane:opacity-100 pointer-fine:focus-visible:opacity-100"
              // The plot pans on a press anywhere in the SVG; not here.
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                // An update, not `f`: a burst of hides all sticks.
                s.setTimelineFilters(hideLane(lane.id));
              }}
            >
              <EyeOff className="size-3.5" />
            </button>
          )}
          <span
            data-testid="tl-lane-name"
            className={
              lane.doc
                ? "min-w-0 cursor-pointer truncate text-xs text-foreground hover:underline"
                : "min-w-0 truncate text-[11px] font-semibold uppercase text-muted-foreground"
            }
            onClick={() => lane.doc && s.openDoc(lane.doc.id)}
          >
            {lane.title}
          </span>
        </div>
      </foreignObject>
      <g clipPath={`url(#${clip})`}>
        {placed.map((p, j) => {
          const [m] = p.marks;
          const cluster = p.marks.length > 1;
          const look = pointLook(m.fromCertainty);
          const bar =
            p.x2 != null
              ? spanFill(`${fadeId}-${j}`, color(m), p.x2 - p.x, m.fromCertainty, m.toCertainty)
              : null;
          const tint = color(m);
          // An Event also on the Events Lane is echoed small
          // here; one shown only on these Lanes reads like
          // the Lane's own Dates (ADR 0028).
          const onLane = m.echo === true;
          // A point over a span rides above the bar rather than on it.
          const cy = mid - (p.overSpan ? 7 : 0);
          const open = (e: ReactMouseEvent) => {
            e.stopPropagation();
            if (cluster) onCluster(p);
            else s.openDoc(m.doc.id);
          };
          return (
            <g
              key={p.key}
              data-testid={cluster ? "tl-cluster" : "tl-mark"}
              data-doc={cluster ? undefined : m.doc.id}
              data-count={cluster ? p.marks.length : undefined}
              {...(cluster ? {} : certaintyAttrs(m, p.x2 != null))}
              data-runs-on={runsOnAttr(p)}
              className="cursor-pointer"
              onClick={open}
              onPointerEnter={(e) =>
                onEnter(
                  p,
                  { lane: lane.id, pointer: e.pointerType, marks: p.marks },
                  e.clientX,
                  e.clientY,
                )
              }
              onPointerLeave={onLeave}
              // A span fades along its bar instead (`bar`).
              opacity={cluster || p.x2 != null ? 1 : look.opacity}
            >
              {!cluster && <title>{markTitle(m)}</title>}
              {bar?.def}
              {p.x2 != null ? (
                <rect
                  x={p.x}
                  y={mid - (onLane ? 4 : 7)}
                  width={p.x2 - p.x}
                  height={onLane ? 8 : 14}
                  rx={4}
                  fill={bar?.fill}
                />
              ) : cluster ? (
                <>
                  <circle
                    cx={p.x}
                    cy={cy}
                    r={9}
                    fill="var(--background)"
                    stroke={tint}
                    strokeWidth={2}
                  />
                  <text
                    x={p.x}
                    y={cy + 3.5}
                    textAnchor="middle"
                    className="fill-foreground text-[10px] font-semibold tabular-nums"
                  >
                    {p.marks.length}
                  </text>
                </>
              ) : (
                <circle
                  cx={p.x}
                  cy={cy}
                  r={onLane ? 4 : 6}
                  fill={onLane || look.hollow ? "var(--background)" : tint}
                  stroke={tint}
                  strokeWidth={2}
                  strokeLinecap={look.hollow ? "round" : undefined}
                  strokeDasharray={look.dash}
                />
              )}
              {p.label != null && !cluster && !onLane && (
                <text
                  x={(p.x2 ?? p.x) + 8}
                  y={mid + 4}
                  className="pointer-events-none fill-foreground text-[11px]"
                >
                  {p.label}
                </text>
              )}
            </g>
          );
        })}
      </g>
    </g>
  );
}
