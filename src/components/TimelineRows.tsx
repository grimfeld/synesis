// The dated Subjects of the Timeline in packed rows (spec #384, ADR 0031):
// sections by kind, each with its title, over rows several Subjects share.
// Each Subject draws its marks (`rowMarks`: its own bar, and for a Character
// its other Dates and the Events shown only on its Lane, ADR 0034), its name
// above them from its earliest mark, kept in sight at the plot's left edge
// (`nameX`), shortened to the room it has there. An Event's bar over a longer
// bar is drawn thinner, so the own bar shows under every mark, and a thin line
// joins marks apart (`placeRow`). The view packs and lays them
// out (`packRows`, `rowsLayout`); this only draws them. A click on the name,
// the Subject's bar or one of its Dates picks the Subject; on an Event's mark,
// the Event (`LaneMark`); Enter on a mark does what a click does. A Place's,
// Journey's or Concept's other Dates and Events are drawn in its Lane once
// picked (`TimelinePickedLane`).
import { useEffect, useState } from "react";
import type { Emphasis, Placed } from "@/lib/timeline";
import { laneName, type TimelinePick } from "@/lib/timelinePick";
import {
  footprintYears,
  nameAtRight,
  nameX,
  placeRow,
  POINT_R_PX,
  type RowPlaced,
  startOf,
  type RowSubject,
  type RowsLayout,
} from "@/lib/timelineRows";
import { useT } from "@/i18n";
import {
  DIMMED_OPACITY,
  LaneMark,
  type ClusterAt,
} from "@/components/TimelineLane";

/** A row's height, in pixels: the names above, the bars below. */
export const ROW_H = 32;
/** A section's title's height, in pixels. */
export const SECTION_H = 24;
/**
 * Where a name's baseline sits in its row, and its bar's middle. The name sits
 * high, so a point riding above a bar (7px) mostly clears its letters.
 */
const NAME_Y = 10;
const BAR_MID = 22;
/** The least room the focus ring around a name takes, when no letter of it fits. */
const NAME_RING_MIN_PX = 8;
/** How long a Subject takes to slide to its new row after a repack (`duration-200`). */
export const SLIDE_MS = 200;

/** One Subject in its row: its marks and its name. */
function RowSubjectMark({
  it,
  placed,
  joins,
  nx,
  name,
  ringW,
  top,
  fadeId,
  row,
  sliding,
  dimmed,
  picked,
  onCluster,
  onPick,
  onEnter,
  onLeave,
}: {
  it: RowSubject;
  /** Its marks, placed in plot space, its own bar first (`placeRow`). */
  placed: RowPlaced[];
  /** The plot x spans of the thin line joining its separate marks. */
  joins: [number, number][];
  /** Where its name starts, and the name as it fits there. */
  nx: number;
  name: string;
  /**
   * The width of the focus ring its name shows, when kept in sight at the
   * left edge: its mark, and the ring around it, may be left of the plot.
   */
  ringW: number | null;
  top: number;
  fadeId: string;
  row: number;
  /** Just repacked: it slides to its row rather than jumping (never under reduced motion). */
  sliding: boolean;
  dimmed: boolean;
  picked: boolean;
  onCluster: (p: Placed, at: ClusterAt) => void;
  onPick: (pick: TimelinePick, keyboard?: boolean) => void;
  onEnter: (p: Placed, on: Emphasis, x: number, y: number) => void;
  onLeave: () => void;
}) {
  return (
    <g
      data-testid="tl-subject"
      data-subject={it.id}
      data-type={it.type}
      data-row={row}
      data-top={top}
      data-dimmed={dimmed ? "true" : undefined}
      data-picked={picked ? "true" : undefined}
      opacity={dimmed ? DIMMED_OPACITY : undefined}
      // Drawn at the row's top by a transform, so a repack can slide it there.
      style={{ transform: `translateY(${top}px)` }}
      className={`group/subject${sliding ? " motion-safe:transition-transform motion-safe:duration-200" : ""}`}
    >
      {/* Under its marks: the line that makes them read as one person. */}
      {joins.map(([x1, x2]) => (
        <line
          key={x1}
          data-testid="tl-join"
          x1={x1}
          x2={x2}
          y1={BAR_MID}
          y2={BAR_MID}
          stroke={`var(--c-${it.type})`}
          strokeOpacity={0.45}
          strokeWidth={1}
          aria-hidden="true"
          className="pointer-events-none"
        />
      ))}
      {placed.map((p, j) => (
        <LaneMark
          key={p.key}
          p={p}
          laneId={it.id}
          mid={BAR_MID}
          fadeId={`${fadeId}-${j}`}
          // Its own bar says its title and all its own Dates; every other
          // mark its own title and Date (`markName`).
          name={p.marks.length === 1 && p.marks[0] === it.bar ? laneName(it.lane) : undefined}
          own={p.marks.length === 1 && p.marks[0] === it.bar}
          barH={p.barH}
          onCluster={onCluster}
          onPick={onPick}
          onEnter={onEnter}
          onLeave={onLeave}
        />
      ))}
      <text
        data-testid="tl-subject-name"
        // It picks its Subject: no empty spot to add an Event on.
        data-nospot
        // The mark names the Subject to a screen reader (`laneName`) already.
        aria-hidden="true"
        x={nx}
        y={NAME_Y}
        className={`cursor-pointer fill-foreground text-[11px] hover:underline${picked ? " font-semibold" : ""}`}
        onClick={(e) => {
          e.stopPropagation();
          onPick({ kind: "subject", id: it.id });
        }}
      >
        {/* The whole title, however much of it the row has room for. */}
        <title>{it.lane.title}</title>
        {name}
      </text>
      {ringW != null && (
        <rect
          data-testid="tl-name-focus-ring"
          x={nx - 1}
          y={0}
          width={ringW}
          height={14}
          rx={3}
          strokeWidth={2}
          className="pointer-events-none hidden fill-none stroke-ring group-has-[:focus-visible]/subject:inline"
        />
      )}
    </g>
  );
}

type LaidRow = RowsLayout<RowSubject>["sections"][number]["rows"][number];

/**
 * A Subject's marks placed at the view's `x` and the line joining them
 * (`placeRow`: bars first, thinner over longer ones, then points, too close
 * ones in a Cluster), where its footprint (its marks and
 * its name, `footprintYears`) starts and ends, and whether any of it reaches
 * the plot `[left, right]`: one that does not is not drawn unless kept.
 */
export function placeSubject(
  it: RowSubject,
  x: (year: number) => number,
  [left, right]: readonly [number, number],
  ypp: number,
) {
  const { placed, joins } = placeRow(it.marks, it.bar, x, right);
  const [y0, y1] = footprintYears(it, ypp);
  const start = x(y0);
  const end = y1 === Infinity ? Infinity : x(y1);
  return { placed, joins, start, end, reaches: end >= left && start <= right };
}

/**
 * A Subject's Tab stops: the `data-mark` of each of its placed marks reaching
 * the plot, left to right; every one when it is kept (`keep`), none when
 * nothing of it reaches the plot.
 */
export function subjectStops(
  it: RowSubject,
  x: (year: number) => number,
  plot: readonly [number, number],
  ypp: number,
  kept: boolean,
): string[] {
  const [left, right] = plot;
  const { placed, reaches } = placeSubject(it, x, plot, ypp);
  if (!reaches && !kept) return [];
  return placed
    .filter((p) => kept || ((p.x2 ?? p.x) + POINT_R_PX >= left && p.x - POINT_R_PX <= right))
    .sort((a, b) => a.x - b.x)
    .map((p) => p.marks[0].key);
}

/**
 * A section's Subjects, each with its row, in an order no packing changes:
 * by where its earliest mark starts, then by id. Drawn in the rows' order
 * instead, a repack would move their elements in the page, and a moved
 * element jumps to its new row rather than sliding there.
 */
function bySpot(rows: LaidRow[]): { it: RowSubject; r: LaidRow }[] {
  return rows
    .flatMap((r) => r.items.map((it) => ({ it, r })))
    .sort((a, b) => startOf(a.it) - startOf(b.it) || (a.it.id < b.it.id ? -1 : a.it.id > b.it.id ? 1 : 0));
}

export function TimelineRows({
  layout,
  x,
  plot,
  ypp,
  packedAt,
  width,
  clip,
  fadeId,
  sectionTitle,
  count,
  onFold,
  widthOf,
  dimmed,
  pickedId,
  keep,
  onCluster,
  onPick,
  onEnter,
  onLeave,
}: {
  layout: RowsLayout<RowSubject>;
  x: (year: number) => number;
  /** The plot's [left, right] in its SVG. */
  plot: [number, number];
  /** The view's zoom, as drawn: years per pixel. */
  ypp: number;
  /**
   * The zoom the rows were packed at (`packYpp`): when it changes, the
   * Subjects slide to their new rows for `SLIDE_MS`.
   */
  packedAt: number;
  width: number;
  /** The plot clip of the SVG the rows are drawn in. */
  clip: string;
  /** A prefix for the bars' fade gradients, unique in the view. */
  fadeId: string;
  sectionTitle: (kind: RowSubject["type"]) => string;
  /** A section's count as the app language writes it. */
  count: (n: number) => string;
  /** The title's button: fold the section to its title, or unfold it. */
  onFold: (kind: RowSubject["type"], folded: boolean) => void;
  /** How wide a name draws, as the packing measured it. */
  widthOf: (s: string) => number;
  /** The Subjects sharing no year with the picked one: drawn faint. */
  dimmed: ReadonlySet<string> | null;
  pickedId: string | null;
  /**
   * The Subjects drawn even off screen (clipped): the focused one and the
   * picked one, so moving through the years never takes the keyboard focus
   * away with its mark.
   */
  keep: ReadonlySet<string>;
  onCluster: (p: Placed, at: ClusterAt) => void;
  onPick: (pick: TimelinePick, keyboard?: boolean) => void;
  onEnter: (p: Placed, on: Emphasis, x: number, y: number) => void;
  onLeave: () => void;
}) {
  const t = useT();
  let n = 0;
  // Only a repack slides the Subjects; a fold, or a row the cull drops while
  // moving, moves them at once. Set in the render that repacks, so the
  // transition is there as the rows change.
  const [packed, setPacked] = useState(packedAt);
  const [sliding, setSliding] = useState(false);
  if (packed !== packedAt) {
    setPacked(packedAt);
    setSliding(true);
  }
  useEffect(() => {
    if (!sliding) return;
    const done = window.setTimeout(() => setSliding(false), SLIDE_MS + 50);
    return () => window.clearTimeout(done);
  }, [sliding, packed]);
  const [left, right] = plot;
  /**
   * One Subject placed: its marks, and its name in sight at the left edge, cut
   * to its own room and at the plot's right edge. Null when nothing of it
   * reaches the plot, unless it is kept (`keep`, drawn clipped): a row stays
   * whole, only what is off screen is not drawn.
   */
  const place = (it: RowSubject) => {
    const { placed, joins, start, end, reaches } = placeSubject(it, x, plot, ypp);
    if (!reaches && !keep.has(it.id)) return null;
    const { x: nx, room } = nameX(start, end, left + 2);
    const name = nameAtRight(it.name, nx, Math.min(nx + room, right), widthOf);
    const ringW = reaches && nx > start ? Math.max(widthOf(name), NAME_RING_MIN_PX) + 4 : null;
    return { placed, joins, nx, name, ringW };
  };
  return (
    <>
      {layout.sections.map((s) => (
        <g key={s.kind} data-testid="tl-section" data-kind={s.kind}>
          {/* stripes: every other row of the section */}
          {s.rows.map((r) =>
            r.index % 2 === 1 ? (
              <rect
                key={r.index}
                x={0}
                y={r.top}
                width={width}
                height={ROW_H}
                className="fill-muted/40"
              />
            ) : null,
          )}
          {/* HTML, so the title truncates in any language. A button: it
              folds the section to this one line, with its count, and back;
              it stays in place, so the focus stays on it. */}
          <foreignObject x={0} y={s.top} width={width} height={SECTION_H}>
            <div className="flex h-full min-w-0 items-end px-1 pb-0.5">
              <button
                type="button"
                data-testid="tl-section-title"
                aria-expanded={!s.folded}
                title={(s.folded ? t.tl_section_unfold : t.tl_section_fold)(sectionTitle(s.kind))}
                onClick={(e) => {
                  e.stopPropagation();
                  onFold(s.kind, !s.folded);
                }}
                className="min-w-0 truncate rounded px-1 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                {s.folded
                  ? t.tl_section_folded(sectionTitle(s.kind), count(s.folded.count))
                  : sectionTitle(s.kind)}
              </button>
            </div>
          </foreignObject>
          {/* Each row: what shares it, drawn or off screen. Its Subjects are
              drawn after the rows, in an order no packing changes (`bySpot`),
              so a repack moves none of them in the page and each slides to
              its new row. */}
          {s.rows.map((r) => (
            <g
              key={r.index}
              data-testid="tl-row"
              data-row={r.index}
              data-subjects={r.items.map((it) => it.id).join(" ")}
            />
          ))}
          <g clipPath={`url(#${clip})`}>
            {bySpot(s.rows).map(({ it, r }) => {
              const at = place(it);
              return (
                at && (
                  <RowSubjectMark
                    key={it.id}
                    it={it}
                    {...at}
                    top={r.top}
                    fadeId={`${fadeId}-${n++}`}
                    row={r.index}
                    sliding={sliding}
                    dimmed={dimmed?.has(it.id) ?? false}
                    picked={pickedId === it.id}
                    onCluster={onCluster}
                    onPick={onPick}
                    onEnter={onEnter}
                    onLeave={onLeave}
                  />
                )
              );
            })}
          </g>
        </g>
      ))}
    </>
  );
}
