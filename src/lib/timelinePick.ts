// The Timeline's Pick (CONTEXT.md, spec #444): the pure geometry behind the
// picked Subject's Lane, pinned under the Events Lane, and the band and
// dimming its years give every other Lane. The view stays dumb SVG.
import type { DocSummary, PlaceTie } from "./api";
import { pickTie } from "./docTypes";
import { tieEntry } from "./tieList";
import {
  clampView,
  markEnd,
  MIN_VIEW_YEARS,
  TIMELINE_LIMITS,
  type Lane,
  type Mark,
  type Placed,
  type View,
} from "./timeline";

/**
 * What is picked on the Timeline: a Subject, or an Event (spec #445). An
 * Event picked from a picked Subject's Lane keeps that Lane open beside its
 * card: `subject` (`pickEvent` in `timelineEventPick`). A view of one thing,
 * never a filter (CONTEXT.md, Pick).
 */
export type TimelinePick =
  | { kind: "subject"; id: string }
  | { kind: "event"; id: string; subject?: string };

/** The Subject whose Lane the pick has open, if any. */
export function pickedSubject(pick: TimelinePick): string | undefined {
  return pick.kind === "subject" ? pick.id : pick.subject;
}

/**
 * The picked Subject's whole Lane, built with no filter, its Events all
 * labelled (none echoed small): null when it has no Lane any more, its
 * document deleted or its Dates removed, which closes the pick; null too
 * for an Event picked with no Subject's Lane open.
 */
export function pickedLane(lanes: Lane[], pick: TimelinePick): Lane | null {
  const id = pickedSubject(pick);
  if (id == null) return null;
  const lane = lanes.find((l) => l.doc != null && l.id === id);
  if (!lane) return null;
  return { ...lane, marks: lane.marks.map((m) => (m.echo ? { ...m, echo: false } : m)) };
}

/** The years `marks` cover, a range to the end of its last year, a Span that runs on up to the drawing limit. */
function yearsOf(marks: Mark[]): View | null {
  if (marks.length === 0) return null;
  const lo = Math.min(...marks.map((m) => m.from));
  const hi = Math.max(...marks.map((m) => (m.runsOn ? TIMELINE_LIMITS[1] : markEnd(m))));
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
  /** True on a Span's own label: its line comes before a point's. */
  bar?: boolean;
}

/** A label given its line: `x` is where its text starts. */
export interface StackedLabel extends LabelItem {
  line: number;
}

/** The room left between two labels on one line, in pixels. */
export const LABEL_GAP = 8;

/**
 * Give each label the first line, from the top, where it overlaps no label
 * already there, in the order they start across the plot: a Span's label
 * first (after the points' when `barsFirst` is false), then a point's, then
 * a Place's; a label that fits no line under `maxLines` is left out, and so
 * is one hanging from outside `plot`. The picked Lane never leaves a point's label out: it
 * merges that point into a Cluster (`layoutPickedLane`); a Span left without
 * one keeps its bar. A label that would run past an edge of `plot` slides in
 * to it instead.
 */
export function stackLabels(
  items: LabelItem[],
  widthOf: (text: string) => number,
  plot: [number, number],
  maxLines: number,
  barsFirst = true,
): StackedLabel[] {
  const [left, right] = plot;
  const boxes = items.filter((it) => it.x >= left && it.x <= right).map((it) => {
    const w = widthOf(it.text);
    const start = it.anchor === "end" ? it.x - w : it.x;
    const x = Math.max(left, Math.min(start, right - w));
    return { it, x, end: x + w };
  });
  // Spans' labels first (or after the points'), then the points', then the
  // Places', each in the order they start.
  const rank = (it: LabelItem) => (it.place != null ? 3 : !it.bar ? 1 : barsFirst ? 0 : 2);
  boxes.sort((a, b) => rank(a.it) - rank(b.it) || a.x - b.x);
  // What each line already holds.
  const lines: { x: number; end: number }[][] = [];
  const out: StackedLabel[] = [];
  const clear = (line: { x: number; end: number }[], b: { x: number; end: number }) =>
    line.every((o) => b.x >= o.end + LABEL_GAP || b.end + LABEL_GAP <= o.x);
  for (const b of boxes) {
    let line = lines.findIndex((l) => clear(l, b));
    if (line < 0) {
      if (lines.length >= maxLines) continue;
      line = lines.length;
      lines.push([]);
    }
    lines[line].push(b);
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
    const seen = labelX(p, plot);
    if (!cluster)
      out.push(
        p.x2 != null
          ? { key: p.key, x: seen, text: p.marks[0].label, bar: true }
          : { key: p.key, x: seen, text: p.marks[0].label },
      );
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

/** The picked Lane laid out: its marks, Clusters merged in, and their labels on lines. */
export interface PickedLayout {
  placed: Placed[];
  labels: StackedLabel[];
}

/** Where a placed mark's label hangs: its x, or where a Span begun before `plot` comes into view. */
function labelX(p: Placed, plot: [number, number]): number {
  return p.x2 != null && p.x < plot[0] && p.x2 >= plot[0] ? plot[0] : p.x;
}

/**
 * Lay out the picked Lane: many Events take more lines, up to `maxLines`,
 * then Clusters (spec #444). Its labels are stacked (`stackLabels`), the
 * Spans' first; a point in view whose label fits no line merges into a
 * Cluster with the nearest point, and the labels are stacked again, until
 * every point that isn't a Cluster has its label. Spans are never Clustered
 * (CONTEXT.md, Cluster): one whose label fits no line keeps its bar,
 * unlabelled. When a point has no other point in view to merge with, the
 * Spans' labels give it their lines and take what is left.
 */
export function layoutPickedLane(
  placed: Placed[],
  places: LifePlaces,
  plot: [number, number],
  widthOf: (text: string) => number,
  maxLines: number,
): PickedLayout {
  const inPlot = (p: Placed) => {
    const x = labelX(p, plot);
    return x >= plot[0] && x <= plot[1];
  };
  // The plot x each Placed spans, so a Cluster sits at the middle of its members.
  const extent = new Map<Placed, [number, number]>(
    placed.map((p) => [p, [labelX(p, plot), labelX(p, plot)]]),
  );
  // A lone range has its hatched bar's ends (`placeMarks`): it is a bar here,
  // as in the rows, never merged into a Cluster once placed.
  const isPoint = (p: Placed) => p.x2 == null;
  let cur = placed;
  let barsFirst = true;
  for (;;) {
    const labels = stackLabels(pickedLabelItems(cur, places, plot), widthOf, plot, maxLines, barsFirst);
    const has = new Set(labels.map((l) => l.key));
    const lost = cur
      .filter((p) => isPoint(p) && p.marks.length === 1 && inPlot(p) && !has.has(p.key))
      .sort((a, b) => labelX(a, plot) - labelX(b, plot))[0];
    if (!lost) return { placed: cur, labels };
    const at = labelX(lost, plot);
    const near = cur
      .filter((p) => p !== lost && isPoint(p) && inPlot(p))
      .sort((a, b) => Math.abs(labelX(a, plot) - at) - Math.abs(labelX(b, plot) - at))[0];
    if (!near) {
      // A Span's label holds the only point's line: the points go first instead.
      if (barsFirst) {
        barsFirst = false;
        continue;
      }
      // Alone among the points, one always has the first line: only a cap under one line ends here.
      return { placed: cur, labels };
    }
    const [lo1, hi1] = extent.get(lost) as [number, number];
    const [lo2, hi2] = extent.get(near) as [number, number];
    const marks = [...lost.marks, ...near.marks].sort((a, b) => a.from - b.from);
    const merged: Placed = {
      key: `cluster:${marks[0].key}`,
      marks,
      x: (Math.min(lo1, lo2) + Math.max(hi1, hi2)) / 2,
      x2: null,
      label: String(marks.length),
    };
    extent.set(merged, [Math.min(lo1, lo2), Math.max(hi1, hi2)]);
    const rest = cur.filter((p) => p !== lost && p !== near);
    const bars = rest.filter((p) => p.x2 != null);
    // A point rides above a bar it sits over, as `placeMarks` has it.
    cur = [...rest, merged].map((p) => {
      if (p.x2 != null) return p;
      const overSpan = bars.some((b) => p.x >= b.x - 2 && p.x <= (b.x2 as number) + 2);
      if (Boolean(p.overSpan) === overSpan) return p;
      const q = { ...p, overSpan };
      extent.set(q, extent.get(p) as [number, number]);
      return q;
    });
  }
}

/**
 * What the New Event window opens with after a double-click or a press and
 * hold on an empty spot (#446): the Start Date, `start` as the engine wrote
 * it, and on the picked Subject's Lane that Character or Place, as the New
 * dialog's fields hold them (a Place by its title and id, with `place_link` the link
 * to that very Place, a path link when its title is shared; the Characters
 * as their list). Nothing is written until Create.
 */
export function spotEventFields(
  start: string,
  subject: Lane | null,
  docs: DocSummary[],
): Record<string, string> {
  const fields: Record<string, string> = { start };
  const doc = subject?.doc;
  if (doc?.type === "place") {
    fields.place = doc.title;
    fields.place_id = doc.id;
    fields.place_link = tieEntry(doc, docs);
  }
  if (doc?.type === "character")
    fields.characters = pickTie(undefined, {
      id: doc.id,
      title: doc.title,
      entry: tieEntry(doc, docs),
    });
  return fields;
}
