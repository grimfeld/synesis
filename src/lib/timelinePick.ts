// The Timeline's Pick (CONTEXT.md, spec #444): the pure geometry behind the
// picked Subject's Lane, pinned under the Events Lane, and the band and
// dimming its years give every other Lane. The view stays dumb SVG.
import type { DocSummary, PlaceTie } from "./api";
import {
  clampView,
  MIN_VIEW_YEARS,
  TIMELINE_LIMITS,
  type Lane,
  type Mark,
  type Placed,
  type View,
} from "./timeline";

/**
 * What is picked on the Timeline: a Subject now; an Event joins it as another
 * `kind` (#383 part 2). A view of one thing, never a filter (CONTEXT.md, Pick).
 */
export type TimelinePick = { kind: "subject"; id: string };

/**
 * The picked Subject's whole Lane, built with no filter, its Events all
 * labelled (none echoed small): null when it has no Lane any more, its
 * document deleted or its Dates removed, which closes the pick.
 */
export function pickedLane(lanes: Lane[], pick: TimelinePick): Lane | null {
  const lane = lanes.find((l) => l.doc != null && l.id === pick.id);
  if (!lane) return null;
  return { ...lane, marks: lane.marks.map((m) => (m.echo ? { ...m, echo: false } : m)) };
}

/** The years `marks` cover, a Span that runs on up to the drawing limit. */
function yearsOf(marks: Mark[]): View | null {
  if (marks.length === 0) return null;
  const lo = Math.min(...marks.map((m) => m.from));
  const hi = Math.max(...marks.map((m) => (m.runsOn ? TIMELINE_LIMITS[1] : (m.to ?? m.from))));
  return [lo, hi];
}

/**
 * A Subject's years, which the pick's band marks: from its first Date to its
 * last. A Lane made of Events alone has theirs.
 */
export function laneYears(lane: Lane): View | null {
  const own = lane.marks.filter((m) => m.doc.id === lane.id);
  return yearsOf(own.length > 0 ? own : lane.marks);
}

/**
 * The view that shows `years` whole, a tenth of them to spare either side
 * and at least five years, so a single year is not one year across.
 */
export function pickView([lo, hi]: View): View {
  const pad = Math.max((hi - lo) / 10, 5);
  return [lo - pad, hi + pad];
}

/**
 * The Subject Lanes sharing no year with `years`: dimmed, never hidden. A
 * Lane's years here are all it draws, the Events on it too, so a Lane with a
 * mark inside the band is never dimmed.
 */
export function dimmedLanes(lanes: Lane[], years: View): Set<string> {
  const out = new Set<string>();
  for (const l of lanes) {
    if (!l.doc) continue;
    const y = yearsOf(l.marks);
    if (y && (y[1] < years[0] || y[0] > years[1])) out.add(l.id);
  }
  return out;
}

/** One label the picked Lane wants to draw, before it is given a line. */
export interface LabelItem {
  key: string;
  /** Plot x the label hangs from: its start, or its end when `anchor` is "end". */
  x: number;
  text: string;
  anchor?: "start" | "end";
  /** The Place's id, on a birth or death Place's label. */
  place?: string;
}

/** A label given its line: `x` is where its text starts. */
export interface StackedLabel extends LabelItem {
  line: number;
}

/** The room left between two labels on one line, in pixels. */
export const LABEL_GAP = 8;

/**
 * Give each label the first line, from the top, where it overlaps no label
 * already there, in the order they start across the plot; a label that fits
 * no line under `maxLines` is left out (its mark keeps its tooltip), and so is
 * one hanging from outside `plot`. A label that would run past an edge of
 * `plot` slides in to it instead.
 */
export function stackLabels(
  items: LabelItem[],
  widthOf: (text: string) => number,
  plot: [number, number],
  maxLines: number,
): StackedLabel[] {
  const [left, right] = plot;
  const boxes = items.filter((it) => it.x >= left && it.x <= right).map((it) => {
    const w = widthOf(it.text);
    const start = it.anchor === "end" ? it.x - w : it.x;
    const x = Math.max(left, Math.min(start, right - w));
    return { it, x, end: x + w };
  });
  boxes.sort((a, b) => a.x - b.x);
  // Where each line's last label ends.
  const ends: number[] = [];
  const out: StackedLabel[] = [];
  for (const b of boxes) {
    let line = ends.findIndex((e) => b.x >= e + LABEL_GAP);
    if (line < 0) {
      if (ends.length >= maxLines) continue;
      line = ends.length;
    }
    ends[line] = b.end;
    out.push({ ...b.it, x: b.x, line });
  }
  return out;
}

/** A Character's birth and death Places (spec #355), from the Place ties. */
export interface LifePlaces {
  born?: DocSummary;
  died?: DocSummary;
}

/** `id`'s birth and death Places among `ties` (`api.placeTies`). */
export function lifePlaces(ties: PlaceTie[], id: string): LifePlaces {
  const out: LifePlaces = {};
  for (const t of ties)
    if (t.character.id === id && (t.kind === "born" || t.kind === "died")) out[t.kind] ??= t.place;
  return out;
}

/** Which life Date a Subject's own mark is: Born, Died, both ends of a Span, or neither. */
function lifeDate(m: Mark): "born" | "died" | "both" | null {
  if (m.type === "event") return null;
  if (m.to != null && m.key.endsWith(":born-died")) return "both";
  if (m.to == null && (m.name === "born" || m.name === "died")) return m.name;
  return null;
}

/**
 * What the picked Lane labels: each mark by its label from where it starts (a
 * Cluster has its count instead), and a Character's birth and death Places
 * beside those Dates, the death Place ending at a Span's end. A Span begun
 * before `plot`'s left edge has its label where its bar comes into view.
 */
export function pickedLabelItems(
  placed: Placed[],
  places: LifePlaces,
  plot: [number, number],
): LabelItem[] {
  const out: LabelItem[] = [];
  for (const p of placed) {
    const cluster = p.marks.length > 1;
    const seen = p.x2 != null && p.x < plot[0] && p.x2 >= plot[0] ? plot[0] : p.x;
    if (!cluster) out.push({ key: p.key, x: seen, text: p.marks[0].label });
    for (const m of p.marks) {
      const which = lifeDate(m);
      const born = which === "born" || which === "both" ? places.born : undefined;
      const died = which === "died" || which === "both" ? places.died : undefined;
      if (born) out.push({ key: `${m.key}:born-place`, x: p.x, text: born.title, place: born.id });
      if (died)
        out.push(
          which === "both"
            ? { key: `${m.key}:died-place`, x: p.x2 as number, text: died.title, place: died.id, anchor: "end" }
            : { key: `${m.key}:died-place`, x: p.x, text: died.title, place: died.id },
        );
    }
  }
  return out;
}

/**
 * Where Zoom to its years moves: the picked Subject's years (`laneYears`)
 * with a tenth of them to spare on each side, and at least five years, so a
 * lone Date is not shown as a single year. Kept inside the drawing limits.
 */
export function pickZoomView([lo, hi]: View): View {
  const pad = Math.max((hi - lo) * 0.1, 5);
  return clampView([lo - pad, hi + pad]);
}

/**
 * What a click on a Cluster does: zoom to its own extent, which splits it,
 * or list its members when no zoom can: its Dates are identical, or the view
 * is already as close as it goes (`MIN_VIEW_YEARS`).
 */
export function clusterGesture(p: Placed, [from, to]: View): "zoom" | "list" {
  const first = p.marks[0]?.from;
  if (p.marks.every((m) => m.from === first)) return "list";
  return to - from <= MIN_VIEW_YEARS + 1e-9 ? "list" : "zoom";
}

/** A mark's Date as said: which Date it is, unless it is the title itself, then when. */
function dateSaid(m: Mark): string {
  return m.label && m.label !== m.doc.title ? `${m.label} ${m.text}` : m.text;
}

/** What a screen reader hears on a mark: its document's title and its Date. */
export function markName(m: Mark): string {
  return `${m.doc.title}, ${dateSaid(m)}`;
}

/**
 * What a screen reader hears on a Lane's name: the Subject's title and its
 * own Dates; the Events on its Lane have their own marks.
 */
export function laneName(lane: Lane): string {
  const own = lane.marks.filter((m) => m.doc.id === lane.id);
  return [lane.title, ...own.map(dateSaid)].join(", ");
}
