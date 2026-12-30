// One Lane of the Timeline (PLAN §14): its name in the gutter, with the
// button that hides it, and its placed marks in the plot: a bar for a span, a
// point, or a Cluster's count. An Event echoed on a Subject's Lane is drawn
// small (ADR 0028). The view places the marks (`placeMarks`, `resolveLabels`)
// and owns the hover and the Cluster card; this only draws them. One mark is
// `LaneMark`, which the picked Lane draws too (`TimelinePickedLane`).
//
// A click on a Subject's mark or name picks it (CONTEXT.md, Pick), and a
// click on an Event picks that Event (spec #445). A double-click
// opens the Hub of what its first click picked, which the view remembers
// (the picked Lane opening moves what is under the pointer); the view stops
// that second click before it reaches anything here, and only that one, so
// a quick second hide or Cluster zoom still works. A Subject's marks and
// name, a Cluster and an Event on the Events Lane are reached with Tab too,
// Enter doing what a click does, and a screen reader hears the title and
// Date (`markName`, `laneName`). No gesture here changes a Date.
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from "react";
import { EyeOff } from "lucide-react";
import { markTitle, runsOnAttr, type Emphasis, type Lane, type Mark, type Placed } from "@/lib/timeline";
import { hideLane } from "@/lib/timelineFilters";
import { laneName, markName, type TimelinePick } from "@/lib/timelinePick";
import { useStore } from "@/lib/store";
import { useT } from "@/i18n";
import { certaintyAttrs, pointLook, spanFill } from "@/components/CertaintyShapes";

/** A Lane's height, in pixels. */
export const LANE_H = 34;

/** How faint a Lane sharing no year with the picked Subject is drawn. */
export const DIMMED_OPACITY = 0.35;

/** A mark's colour: its document type's. */
const color = (m: Mark) => `var(--c-${m.type === "other" ? "note" : m.type})`;

/** The test ids a mark carries: the Lanes' own, or the picked Lane's. */
export interface MarkTestIds {
  mark: string;
  cluster: string;
}

const LANE_IDS: MarkTestIds = { mark: "tl-mark", cluster: "tl-cluster" };

/** Where a Cluster was opened from: the pointer's place or the focused mark's, and how. */
export interface ClusterAt {
  x: number;
  y: number;
  on: Emphasis;
  /** The Cluster's own element, for the focus to come back to. */
  el: Element;
  /** Opened with Enter: its list takes the focus. */
  keyboard: boolean;
}

/** Enter or Space on a focused mark or name: what a click there does. */
const activates = (e: ReactKeyboardEvent) => e.key === "Enter" || e.key === " ";

/**
 * One placed mark: a bar for a span, a point, or a Cluster's count, centred
 * on `mid`. Its inline label is drawn after it unless `inlineLabel` is off
 * (the picked Lane stacks its labels below instead).
 */
export function LaneMark({
  p,
  laneId,
  mid,
  fadeId,
  inlineLabel = true,
  ids = LANE_IDS,
  onCluster,
  onPick,
  onEnter,
  onLeave,
}: {
  p: Placed;
  /** The Lane it sits on, for the Event lines' emphasis. */
  laneId: string;
  mid: number;
  /** This mark's own fade gradient id. */
  fadeId: string;
  inlineLabel?: boolean;
  ids?: MarkTestIds;
  onCluster: (p: Placed, at: ClusterAt) => void;
  /** A mark clicked: pick its Subject or Event; `keyboard` when with Enter. */
  onPick: (pick: TimelinePick, keyboard?: boolean) => void;
  onEnter: (p: Placed, on: Emphasis, x: number, y: number) => void;
  onLeave: () => void;
}) {
  const t = useT();
  const [m] = p.marks;
  const cluster = p.marks.length > 1;
  const look = pointLook(m.fromCertainty);
  const bar =
    p.x2 != null ? spanFill(fadeId, color(m), p.x2 - p.x, m.fromCertainty, m.toCertainty) : null;
  const tint = color(m);
  // An Event also on the Events Lane is echoed small
  // here; one shown only on these Lanes reads like
  // the Lane's own Dates (ADR 0028).
  const onLane = m.echo === true;
  // A point over a span rides above the bar rather than on it.
  const cy = mid - (p.overSpan ? 7 : 0);
  const act = (el: Element, x: number, y: number, pointer: string, keyboard: boolean) => {
    if (cluster) onCluster(p, { x, y, el, keyboard, on: { lane: laneId, pointer, marks: p.marks } });
    else onPick({ kind: m.type === "event" ? "event" : "subject", id: m.doc.id }, keyboard);
  };
  const click = (e: ReactMouseEvent) => {
    e.stopPropagation();
    act(e.currentTarget, e.clientX, e.clientY, "mouse", false);
  };
  const key = (e: ReactKeyboardEvent<SVGGElement>) => {
    if (!activates(e)) return;
    e.preventDefault();
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    act(e.currentTarget, r.left + r.width / 2, r.bottom, "keyboard", true);
  };
  // Shown while the mark holds the keyboard focus, around its bar, point or count.
  const ringClass = "pointer-events-none hidden fill-none stroke-ring group-focus-visible/mark:inline";
  const ring =
    p.x2 != null ? (
      <rect
        data-testid="tl-focus-ring"
        x={p.x - 3}
        y={mid - (onLane ? 4 : 7) - 3}
        width={p.x2 - p.x + 6}
        height={(onLane ? 8 : 14) + 6}
        rx={6}
        strokeWidth={2}
        className={ringClass}
      />
    ) : (
      <circle
        data-testid="tl-focus-ring"
        cx={p.x}
        cy={cy}
        r={(cluster ? 9 : onLane ? 4 : 6) + 4}
        strokeWidth={2}
        className={ringClass}
      />
    );
  return (
    <g
      data-testid={cluster ? ids.cluster : ids.mark}
      data-doc={cluster ? undefined : m.doc.id}
      data-count={cluster ? p.marks.length : undefined}
      // A Cluster's members, so a test can find the one an Event is in.
      data-docs={cluster ? p.marks.map((x) => x.doc.id).join(" ") : undefined}
      // Its first member, which keeps the focus when a zoom splits a Cluster.
      data-mark={m.key}
      {...(cluster ? {} : certaintyAttrs(m, p.x2 != null))}
      data-runs-on={runsOnAttr(p)}
      // An Event echoed small is reached on the Events Lane instead.
      tabIndex={onLane ? undefined : 0}
      role="button"
      aria-label={
        cluster ? t.tl_cluster_label(p.marks.length, p.marks.map(markName).join("; ")) : markName(m)
      }
      // The focus ring is drawn (`ring` below): an outline on an SVG group
      // is not painted everywhere.
      className="group/mark cursor-pointer outline-none"
      onClick={click}
      onKeyDown={key}
      onPointerEnter={(e) =>
        onEnter(p, { lane: laneId, pointer: e.pointerType, marks: p.marks }, e.clientX, e.clientY)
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
          <circle cx={p.x} cy={cy} r={9} fill="var(--background)" stroke={tint} strokeWidth={2} />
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
      {ring}
      {inlineLabel && p.label != null && !cluster && !onLane && (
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
}

export function TimelineLane({
  lane,
  placed,
  top,
  clip,
  gutter,
  fadeId,
  dimmed = false,
  picked = false,
  onCluster,
  onPick,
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
  /** It shares no year with the picked Subject: drawn faint, never hidden. */
  dimmed?: boolean;
  /** It is the picked Subject's own Lane. */
  picked?: boolean;
  /** A Cluster clicked: zoom it apart, or list it. */
  onCluster: (p: Placed, at: ClusterAt) => void;
  /** A mark or a Subject's name clicked: pick it; `keyboard` when with Enter. */
  onPick: (pick: TimelinePick, keyboard?: boolean) => void;
  /** The pointer entered a mark or Cluster at (x, y). */
  onEnter: (p: Placed, on: Emphasis, x: number, y: number) => void;
  onLeave: () => void;
}) {
  const s = useStore();
  const t = useT();
  const mid = top + LANE_H / 2;
  return (
    <g
      data-testid="tl-lane"
      data-lane={lane.id}
      data-type={lane.type}
      data-dimmed={dimmed ? "true" : undefined}
      data-picked={picked ? "true" : undefined}
      opacity={dimmed ? DIMMED_OPACITY : undefined}
      className="group/lane"
    >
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
            {...(lane.doc
              ? { tabIndex: 0, role: "button", "aria-label": laneName(lane) }
              : {})}
            className={
              lane.doc
                ? `min-w-0 cursor-pointer truncate rounded-sm text-xs text-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring${picked ? " font-semibold" : ""}`
                : "min-w-0 truncate text-[11px] font-semibold uppercase text-muted-foreground"
            }
            onClick={() => lane.doc && onPick({ kind: "subject", id: lane.doc.id })}
            onKeyDown={(e) => {
              if (!lane.doc || !activates(e)) return;
              e.preventDefault();
              e.stopPropagation();
              onPick({ kind: "subject", id: lane.doc.id }, true);
            }}
          >
            {lane.title}
          </span>
        </div>
      </foreignObject>
      <g clipPath={`url(#${clip})`}>
        {placed.map((p, j) => (
          <LaneMark
            key={p.key}
            p={p}
            laneId={lane.id}
            mid={mid}
            fadeId={`${fadeId}-${j}`}
            onCluster={onCluster}
            onPick={onPick}
            onEnter={onEnter}
            onLeave={onLeave}
          />
        ))}
      </g>
    </g>
  );
}
