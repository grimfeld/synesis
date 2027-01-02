// The Events Lane of the Timeline (PLAN §14): its name, small at the plot's
// left edge, and its placed marks: a bar for a span, a point, or a Cluster's
// count. Under the marks, each Event's title on up to three lines; two or
// three Events too close to separate list their titles together, more show
// a count ("8 Events") that opens as a Cluster does (`eventTitles`, spec
// #384). The Subjects are drawn in packed rows instead (`TimelineRows`), and
// a picked Subject's whole Lane by `TimelinePickedLane`, where an Event also
// on the Events Lane is drawn small (ADR 0028). The view places the marks
// (`placeMarks`, `resolveLabels`) and owns the hover and the Cluster card;
// this only draws them. One mark is `LaneMark`, which the rows and the picked
// Lane draw too.
//
// A click on a Subject's mark picks it (CONTEXT.md, Pick), and a click on an
// Event picks that Event (spec #445). A double-click opens the Hub of what
// its first click picked, which the view remembers (the picked Lane opening
// moves what is under the pointer); the view stops that second click before
// it reaches anything here, and only that one, so a quick Cluster zoom still
// works. Marks and Clusters are reached with Tab too, Enter doing what a
// click does, and a screen reader hears the title and Date (`markName`). No
// gesture here changes a Date.
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from "react";
import { markTitle, runsOnAttr, type Emphasis, type Lane, type Mark, type Placed } from "@/lib/timeline";
import { TITLE_W, type TitleGroup } from "@/lib/timelineEventTitles";
import { markName, type TimelinePick } from "@/lib/timelinePick";
import { ROW_BAR_H } from "@/lib/timelineRows";
import { useT } from "@/i18n";
import { BarParts, certaintyAttrs, pointLook, rangeFill, spanFill } from "@/components/CertaintyShapes";

/** A Lane's height, in pixels. */
export const LANE_H = 34;

/** Where the Events Lane's marks sit, from its top. */
export const EVENTS_MARK_Y = 17;
/** The first title line's baseline under the marks, and each line's height. */
const TITLE_Y = 36;
const TITLE_LINE_H = 12;
/** The Events Lane's height: its marks, then three lines of titles. */
export const EVENTS_LANE_H = TITLE_Y + 2 * TITLE_LINE_H + 8;

/** How faint a Subject sharing no year with the picked one is drawn (`TimelineRows`). */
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
export const activates = (e: ReactKeyboardEvent) => e.key === "Enter" || e.key === " ";

/**
 * One placed mark: a bar for a span, a point, or a Cluster's count, centred
 * on `mid`. Its label is drawn by whoever places it (the Events Lane's titles,
 * the picked Lane's lines, a Subject's name on its row).
 */
export function LaneMark({
  p,
  laneId,
  mid,
  fadeId,
  ids = LANE_IDS,
  name,
  own,
  barH,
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
  ids?: MarkTestIds;
  /** What a screen reader hears, when not the mark's own title and Date (`markName`). */
  name?: string;
  /** A Subject's own bar or point on its packed row, among its other marks (`data-own`). */
  own?: boolean;
  /** A bar's height when drawn thinner over a longer one on a packed row (`placeRow`). */
  barH?: number;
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
  // A range is hatched over its years (ADR 0036); a Span's bar is solid, faded at an uncertain end,
  // and hatched over the years of a range end (`BarParts`).
  const bar =
    p.x2 == null || p.parts
      ? null
      : p.range
        ? rangeFill(fadeId, color(m))
        : spanFill(fadeId, color(m), p.x2 - p.x, m.fromCertainty, m.toCertainty);
  const tint = color(m);
  // An Event also on the Events Lane is echoed small
  // here; one shown only on these Lanes reads like
  // the Lane's own Dates (ADR 0028).
  const onLane = m.echo === true;
  // A bar's height: an echo's small, or thinner over a longer bar on a row.
  const h = barH ?? (onLane ? 8 : ROW_BAR_H[0]);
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
        y={mid - h / 2 - 3}
        width={p.x2 - p.x + 6}
        height={h + 6}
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
      data-own={own ? "true" : undefined}
      {...(cluster ? {} : certaintyAttrs(m, p.x2 != null && !p.range))}
      data-runs-on={runsOnAttr(p)}
      // An Event echoed small is reached on the Events Lane instead.
      tabIndex={onLane ? undefined : 0}
      role="button"
      aria-label={
        cluster ? t.tl_cluster_label(p.marks.length, p.marks.map(markName).join("; ")) : (name ?? markName(m))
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
      {p.parts ? (
        <BarParts
          parts={p.parts}
          id={fadeId}
          color={tint}
          y={mid - h / 2}
          h={h}
          rx={Math.min(4, h / 2)}
          from={m.fromCertainty}
          to={m.toCertainty}
        />
      ) : p.x2 != null ? (
        <rect
          x={p.x}
          y={mid - h / 2}
          width={p.x2 - p.x}
          height={h}
          rx={Math.min(4, h / 2)}
          fill={bar?.fill}
          stroke={p.range ? tint : undefined}
          strokeWidth={p.range ? 1 : undefined}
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
    </g>
  );
}

export function TimelineLane({
  lane,
  placed,
  titles,
  countLabel,
  top,
  clip,
  left,
  fadeId,
  onCluster,
  onPick,
  onEnter,
  onLeave,
}: {
  lane: Lane;
  /** The Lane's marks, placed in plot space. */
  placed: Placed[];
  /** The titles under the marks (`eventTitles`). */
  titles: TitleGroup[];
  /** "8 Events": what a block of too many Events to list says. */
  countLabel: (n: number) => string;
  /** Where the row starts in its SVG. */
  top: number;
  /** The plot clip of the SVG it is drawn in. */
  clip: string;
  /** The plot's left edge in its SVG. */
  left: number;
  /** A prefix for the bars' fade gradients, unique to this Lane in the view. */
  fadeId: string;
  /** A Cluster clicked: zoom it apart, or list it. */
  onCluster: (p: Placed, at: ClusterAt) => void;
  /** A mark or an Event's title clicked: pick what it shows; `keyboard` when with Enter. */
  onPick: (pick: TimelinePick, keyboard?: boolean) => void;
  /** The pointer entered a mark or Cluster at (x, y). */
  onEnter: (p: Placed, on: Emphasis, x: number, y: number) => void;
  onLeave: () => void;
}) {
  const mid = top + EVENTS_MARK_Y;
  return (
    <g
      data-testid="tl-lane"
      data-lane={lane.id}
      data-type={lane.type}
    >
      {/* Its name, small at the plot's left edge: the plot has no margin. */}
      <text
        data-testid="tl-lane-name"
        x={left + 2}
        y={top + 9}
        className="pointer-events-none fill-muted-foreground text-[9px] font-semibold uppercase tracking-wide"
      >
        {lane.title}
      </text>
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
        {titles.map((g) => (
          <EventTitles
            key={g.key}
            g={g}
            laneId={lane.id}
            top={top}
            countLabel={countLabel}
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

/**
 * One title block under the Events Lane's marks: one Event's title on up to
 * three lines, two or three listed one line each, or the count of more. A
 * title picks its Event and points at it as its mark does; the marks carry
 * the names a screen reader hears, so the titles are not read twice. The
 * count is reached with Tab and opens as a Cluster does.
 */
function EventTitles({
  g,
  laneId,
  top,
  countLabel,
  onCluster,
  onPick,
  onEnter,
  onLeave,
}: {
  g: TitleGroup;
  laneId: string;
  top: number;
  countLabel: (n: number) => string;
  onCluster: (p: Placed, at: ClusterAt) => void;
  onPick: (pick: TimelinePick, keyboard?: boolean) => void;
  onEnter: (p: Placed, on: Emphasis, x: number, y: number) => void;
  onLeave: () => void;
}) {
  const t = useT();
  const y0 = top + TITLE_Y;
  if (g.count != null) {
    // The block as one Cluster of its Events.
    const p: Placed = { key: g.key, marks: g.marks, x: g.x, x2: null, label: null };
    const on = (pointer: string): Emphasis => ({ lane: laneId, pointer, marks: g.marks });
    const open = (el: Element, x: number, y: number, pointer: string, keyboard: boolean) =>
      onCluster(p, { x, y, el, keyboard, on: on(pointer) });
    return (
      <g
        data-testid="tl-event-count"
        data-count={g.count}
        data-docs={g.marks.map((m) => m.doc.id).join(" ")}
        data-mark={g.marks[0].key}
        tabIndex={0}
        role="button"
        // What it shows first, then its Events.
        aria-label={t.tl_event_count_label(countLabel(g.count), g.marks.map(markName).join("; "))}
        className="group/mark cursor-pointer outline-none"
        onClick={(e) => {
          e.stopPropagation();
          open(e.currentTarget, e.clientX, e.clientY, "mouse", false);
        }}
        onKeyDown={(e) => {
          if (!activates(e)) return;
          e.preventDefault();
          e.stopPropagation();
          const r = e.currentTarget.getBoundingClientRect();
          open(e.currentTarget, r.left + r.width / 2, r.bottom, "keyboard", true);
        }}
        onPointerEnter={(e) => onEnter(p, on(e.pointerType), e.clientX, e.clientY)}
        onPointerLeave={onLeave}
      >
        {/* The room it takes, so a pointer anywhere on it finds it. */}
        <rect x={g.x - 2} y={y0 - 11} width={TITLE_W} height={TITLE_LINE_H + 4} fill="transparent" />
        <rect
          data-testid="tl-focus-ring"
          x={g.x - 4}
          y={y0 - 13}
          width={TITLE_W + 4}
          height={TITLE_LINE_H + 8}
          rx={4}
          strokeWidth={2}
          className="pointer-events-none hidden fill-none stroke-ring group-focus-visible/mark:inline"
        />
        <text x={g.x} y={y0} className="fill-foreground text-[11px] font-semibold tabular-nums">
          {countLabel(g.count)}
        </text>
      </g>
    );
  }
  let line = 0;
  return (
    <g data-testid="tl-event-titles" data-together={g.titles.length} aria-hidden="true">
      {g.titles.map(({ mark, lines }) => {
        const first = line;
        line += lines.length;
        const p: Placed = { key: mark.key, marks: [mark], x: g.x, x2: null, label: null };
        return (
          <g
            key={mark.key}
            data-testid="tl-events-title"
            // It picks its Event: no empty spot to add an Event on.
            data-nospot
            data-doc={mark.doc.id}
            className="cursor-pointer"
            onClick={(e) => {
              e.stopPropagation();
              onPick({ kind: "event", id: mark.doc.id });
            }}
            onPointerEnter={(e) =>
              onEnter(p, { lane: laneId, pointer: e.pointerType, marks: [mark] }, e.clientX, e.clientY)
            }
            onPointerLeave={onLeave}
          >
            <title>{mark.doc.title}</title>
            <rect
              x={g.x - 2}
              y={y0 - 10 + first * TITLE_LINE_H}
              width={TITLE_W}
              height={lines.length * TITLE_LINE_H}
              fill="transparent"
            />
            <text x={g.x} y={y0 + first * TITLE_LINE_H} className="fill-foreground text-[10px]">
              {lines.map((l, i) => (
                <tspan
                  key={i}
                  data-testid="tl-events-title-line"
                  x={g.x}
                  dy={i === 0 ? 0 : TITLE_LINE_H}
                >
                  {l}
                </tspan>
              ))}
            </text>
          </g>
        );
      })}
    </g>
  );
}
