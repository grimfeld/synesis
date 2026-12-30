// The dated Subjects of the Timeline in packed rows (spec #384, ADR 0031):
// sections by kind, each with its title, over rows several Subjects share.
// Each Subject shows one mark (`subjectBar`), its name above it from its
// start, kept in sight at the plot's left edge (`nameX`). The view packs and
// lays them out (`packRows`, `rowsLayout`); this only draws them. A click on a
// Subject's mark or name picks it, Enter on its mark too; its other Dates and
// its Events are drawn in its Lane once picked (`TimelinePickedLane`).
import type { Emphasis, Placed } from "@/lib/timeline";
import { placeMarks } from "@/lib/timeline";
import { laneName, type TimelinePick } from "@/lib/timelinePick";
import {
  footprintPx,
  nameAtRight,
  nameX,
  POINT_R_PX,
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
/** Where a name's baseline sits in its row, and its bar's middle. */
const NAME_Y = 12;
const BAR_MID = 22;

/** One Subject in its row: its mark and its name. */
function RowSubjectMark({
  it,
  p,
  nx,
  name,
  top,
  fadeId,
  row,
  dimmed,
  picked,
  onCluster,
  onPick,
  onEnter,
  onLeave,
}: {
  it: RowSubject;
  /** Its mark, placed in plot space. */
  p: Placed;
  /** Where its name starts, and the name as it fits there. */
  nx: number;
  name: string;
  top: number;
  fadeId: string;
  row: number;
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
      data-dimmed={dimmed ? "true" : undefined}
      data-picked={picked ? "true" : undefined}
      opacity={dimmed ? DIMMED_OPACITY : undefined}
    >
      <LaneMark
        p={p}
        laneId={it.id}
        mid={top + BAR_MID}
        fadeId={fadeId}
        inlineLabel={false}
        // Its title and all its own Dates: the row shows one of them.
        name={laneName(it.lane)}
        onCluster={onCluster}
        onPick={onPick}
        onEnter={onEnter}
        onLeave={onLeave}
      />
      <text
        data-testid="tl-subject-name"
        x={nx}
        y={top + NAME_Y}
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
    </g>
  );
}

export function TimelineRows({
  layout,
  x,
  plot,
  ypp,
  width,
  clip,
  fadeId,
  sectionTitle,
  count,
  onFold,
  widthOf,
  dimmed,
  pickedId,
  onCluster,
  onPick,
  onEnter,
  onLeave,
}: {
  layout: RowsLayout<RowSubject>;
  x: (year: number) => number;
  /** The plot's [left, right] in its SVG. */
  plot: [number, number];
  /** The zoom the rows were packed at: years per pixel. */
  ypp: number;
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
  onCluster: (p: Placed, at: ClusterAt) => void;
  onPick: (pick: TimelinePick, keyboard?: boolean) => void;
  onEnter: (p: Placed, on: Emphasis, x: number, y: number) => void;
  onLeave: () => void;
}) {
  const t = useT();
  let n = 0;
  const [left, right] = plot;
  /**
   * One Subject placed: its mark, and its name in sight at the left edge and
   * cut at the right one. Null when nothing of it reaches the plot: a row
   * stays whole, only what is off screen is not drawn.
   */
  const place = (it: RowSubject) => {
    const [p] = placeMarks([it.bar], x, right);
    const start = p.x2 == null ? p.x - POINT_R_PX : p.x;
    const end = start + footprintPx(it, ypp);
    if (end < left || start > right) return null;
    const nx = nameX(start, end, it.nameW, left + 2);
    return { p, nx, name: nameAtRight(it.name, nx, right, widthOf) };
  };
  return (
    <>
      {layout.sections.map((s) => (
        <g key={s.kind} data-testid="tl-section" data-kind={s.kind}>
          {/* stripes: every other row of the section */}
          {s.rows.map((r, i) =>
            i % 2 === 1 ? (
              <rect
                key={i}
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
          <g clipPath={`url(#${clip})`}>
            {s.rows.map((r, i) => (
              <g
                key={i}
                data-testid="tl-row"
                data-row={i}
                // Every Subject of the row, drawn or off screen: what shares it.
                data-subjects={r.items.map((it) => it.id).join(" ")}
              >
                {r.items.map((it) => {
                  const at = place(it);
                  return (
                    at && (
                      <RowSubjectMark
                        key={it.id}
                        it={it}
                        {...at}
                        top={r.top}
                        fadeId={`${fadeId}-${n++}`}
                        row={i}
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
            ))}
          </g>
        </g>
      ))}
    </>
  );
}
