// Timeline geometry (spec #384, ADR 0031): the dated Subjects packed into
// shared rows, in sections by kind. Pure, so the view stays dumb SVG and the
// packing is tested once (`test:unit`).
//
// A row holds several Subjects when nothing either draws overlaps: a
// Character's row draws its own bar, its other Dates and the Events shown
// only on its Lane (`rowMarks`, ADR 0034). The packing reads the years each
// Subject's marks cover and its name's width at the current zoom (years per
// pixel) only, never where the view is,
// so moving through the years never changes a row; it runs over everything
// the filters leave, not only what is on screen.
import type { DocType } from "./api";
import { SPAN } from "./docTypes";
import {
  CLUSTER_PX,
  markEnd,
  placeMarks,
  RANGE_MIN_PX,
  spanParts,
  type Lane,
  type Mark,
  type Placed,
} from "./timeline";

/** The years one mark takes: a bar, or a point when `to` is null. */
export interface Extent {
  from: number;
  /** The bar's end; null for a point. */
  to: number | null;
  /** A bar with no end yet: it runs on to the plot's right edge. */
  runsOn?: boolean;
  /**
   * A Date that is a range: where its hatched bar ends, the end of its last
   * year (`Mark.rangeEnd`). `to` stays null: it is one Date, not a Span.
   */
  rangeEnd?: number;
  /** A Span whose start is a range: where it ends (`Mark.startRangeEnd`). */
  startRangeEnd?: number;
  /** A Span whose end is a range: where it begins (`Mark.endRangeStart`). */
  endRangeStart?: number;
}

/** The years an Extent takes, from the mark's own fields. */
function extentOf({ from, to, runsOn, rangeEnd, startRangeEnd, endRangeStart }: Extent): Extent {
  return {
    from,
    to,
    runsOn,
    ...(rangeEnd == null ? {} : { rangeEnd }),
    ...(startRangeEnd == null ? {} : { startRangeEnd }),
    ...(endRangeStart == null ? {} : { endRangeStart }),
  };
}

/**
 * Where a bar with a range end ends at `ypp`, in years: its hatched parts
 * widen it as they are drawn (`spanParts`); null for any other mark.
 */
function partsEnd(e: Extent, ypp: number): number | null {
  if (e.runsOn) return null;
  const parts = spanParts(e, (y) => (y - e.from) / ypp, Infinity);
  return parts ? e.from + parts[parts.length - 1].x2 * ypp : null;
}

/**
 * One Subject as the packing sees it: its first mark's years (the Subject's
 * own bar when it has one), the years of the other marks its row draws, and
 * its name's width.
 */
export interface PackItem extends Extent {
  id: string;
  type: DocType;
  /** The other marks its row draws, beside the first. */
  more?: Extent[];
  /** The name's width in pixels, as drawn (already cut to `NAME_MAX_PX`). */
  nameW: number;
}

/** Every mark a Subject's row draws, as years: the first, then `more`. */
function extentsOf(it: PackItem): Extent[] {
  return it.more?.length ? [it, ...it.more] : [it];
}

/** Where a Subject's marks start, in years: its earliest mark's. */
export function startOf(it: PackItem): number {
  let start = it.from;
  for (const e of it.more ?? []) if (e.from < start) start = e.from;
  return start;
}

/** One section: the rows of one kind, top to bottom. */
export interface Section<T extends PackItem = PackItem> {
  kind: DocType;
  rows: T[][];
  /**
   * Each row's number in its section in the full packing, so a row keeps its
   * number when the in-view cull leaves out rows above it (`rowsInView`).
   */
  numbers: number[];
  /** Folded to its title (`foldSections`): no rows, and how many Subjects it holds. */
  folded?: { count: number };
}

/** The room kept between two Subjects in a row, in pixels. */
export const ROW_GAP_PX = 12;
/** A bar is never drawn thinner than this, as `placeMarks` has it. */
export const MIN_BAR_PX = 3;
/** A point's radius, which reaches left of its Date. */
export const POINT_R_PX = 6;

/**
 * The years a Subject's footprint takes at `ypp` (years per pixel): from its
 * earliest mark's left edge (a point reaches `POINT_R_PX` left of its Date)
 * to its latest mark's right edge, or to the end of its name, drawn from the
 * footprint's start when longer. A bar is never thinner than `MIN_BAR_PX`,
 * a range's never thinner than `RANGE_MIN_PX`, nor a Span's hatched range
 * end (`spanParts`); one that runs on runs to the end.
 */
export function footprintYears(it: PackItem, ypp: number): [number, number] {
  let start = Infinity;
  let end = -Infinity;
  for (const e of extentsOf(it)) {
    const point = isPoint(e);
    start = Math.min(start, point ? e.from - POINT_R_PX * ypp : e.from);
    end = Math.max(end, rightEdge(e, ypp));
  }
  return [start, Math.max(end, start + it.nameW * ypp)];
}

/** A single Date drawn as a point: no end, no range, not running on. */
function isPoint(e: Extent): boolean {
  return e.to == null && !e.runsOn && e.rangeEnd == null;
}

/** Where one mark's drawn shape ends at `ypp`, in years (`footprintYears`). */
function rightEdge(e: Extent, ypp: number): number {
  if (e.runsOn) return Infinity;
  const parts = partsEnd(e, ypp);
  if (parts != null) return parts;
  if (e.rangeEnd != null) return Math.max(e.rangeEnd, e.from + RANGE_MIN_PX * ypp);
  if (isPoint(e)) return e.from + POINT_R_PX * ypp;
  return Math.max(e.to as number, e.from + MIN_BAR_PX * ypp);
}

/**
 * The zoom the packing reads: years per pixel across a plot `plotW` wide.
 * Rounded to six significant digits, so moving the view, whose width float
 * rounding nudges, never gives another zoom and so another packing.
 */
export function yearsPerPx(
  [from, to]: readonly [number, number],
  plotW: number,
): number {
  return Number(((to - from) / Math.max(plotW, 1)).toPrecision(6));
}

/** The years a Subject takes in its row at `ypp`, with the gap after it. */
function yearsTaken(it: PackItem, ypp: number): [number, number] {
  const [start, end] = footprintYears(it, ypp);
  return [start, end + ROW_GAP_PX * ypp];
}

/**
 * The sections' order: Characters, Places, Journeys, Concepts. Any other kind
 * carrying a Date comes after them, in the order of its name, then the
 * Translations and the Artifacts last of all (`LAST_KINDS`, specs #685, #669).
 */
export const SECTION_KINDS: DocType[] = [
  "character",
  "place",
  "journey",
  "concept",
];

/** The kinds whose sections sit below every other, in this order. */
export const LAST_KINDS: DocType[] = ["translation", "artifact"];

function kindRank(k: DocType): number {
  const last = LAST_KINDS.indexOf(k);
  if (last >= 0) return SECTION_KINDS.length + 1 + last;
  const i = SECTION_KINDS.indexOf(k);
  return i < 0 ? SECTION_KINDS.length : i;
}

/**
 * Pack Subjects into rows, in sections by kind (`SECTION_KINDS`); a kind
 * with nothing to show has no section. `ypp` is the zoom: years per pixel.
 * Within a section the earliest goes first, each into the first row from the
 * top it fits in.
 */
export function packRows<T extends PackItem>(
  items: T[],
  ypp: number,
): Section<T>[] {
  const byKind = new Map<DocType, T[]>();
  for (const it of items) {
    const group = byKind.get(it.type);
    if (group) group.push(it);
    else byKind.set(it.type, [it]);
  }
  return [...byKind.keys()]
    .sort((a, b) => kindRank(a) - kindRank(b) || a.localeCompare(b))
    .map((kind) => {
      const rows = packKind(byKind.get(kind) as T[], ypp);
      return { kind, rows, numbers: rows.map((_, i) => i) };
    });
}

/** One kind's rows: first fit, earliest first. */
function packKind<T extends PackItem>(items: T[], ypp: number): T[][] {
  const rows: T[][] = [];
  const ends: number[] = [];
  const sorted = [...items].sort(
    (a, b) => startOf(a) - startOf(b) || a.id.localeCompare(b.id),
  );
  for (const it of sorted) {
    const [start, end] = yearsTaken(it, ypp);
    let r = ends.findIndex((e) => e <= start);
    if (r < 0) {
      r = rows.length;
      rows.push([]);
    }
    rows[r].push(it);
    ends[r] = end;
  }
  return rows;
}

/** Whether a mark is drawn as a bar: a Span, or one that runs on. */
const isBar = (m: Mark) => m.to != null || m.runsOn === true;

/** The earliest of `ms`, or null. */
const earliest = (ms: Mark[]) =>
  ms.reduce<Mark | null>((a, m) => (!a || m.from < a.from ? m : a), null);

/**
 * The one mark a Subject shows in its row, named after it: its Span (the one
 * its kind is offered first, `SPAN`, when it has several), else its first
 * Date, else, known only by its Events, a point at its first Event. A
 * Character's row draws more beside it (`rowMarks`); a Place's, a Journey's
 * or a Concept's other Dates and Events are drawn in its Lane once it is
 * picked. Null for the Events Lane, or a Lane with nothing on it.
 */
export function subjectBar(lane: Lane): Mark | null {
  const doc = lane.doc;
  if (!doc) return null;
  const own = lane.marks.filter((m) => m.doc.id === lane.id);
  const pair = SPAN[lane.type];
  const preferred = pair
    ? [`${lane.id}:${pair[0]}-${pair[1]}`, `${lane.id}:${pair[0]}-`]
    : [];
  const bars = own.filter(isBar);
  const bar =
    bars.find((m) => preferred.includes(m.key)) ?? bars[0] ?? earliest(own);
  if (bar) return { ...bar, label: doc.title, echo: undefined };
  const first = earliest(lane.marks);
  if (!first) return null;
  return {
    key: `${lane.id}:first-event`,
    doc,
    label: doc.title,
    text: first.text,
    from: first.from,
    to: null,
    fromCertainty: first.fromCertainty,
    toCertainty: first.fromCertainty,
    type: lane.type,
  };
}

/** Whether any mark of a Subject has years in [from, to]: a bar that runs on, up to any end. */
function inYears(it: PackItem, from: number, to: number): boolean {
  return extentsOf(it).some((e) => e.from <= to && (e.runsOn ? Infinity : markEnd(e)) >= from);
}

/**
 * "Only what's on screen": the rows with a Subject in the years on screen, and
 * the sections left with any. A row stays whole or goes, with its number,
 * so nothing moves to another row while the view moves.
 */
export function rowsInView<T extends PackItem>(
  sections: Section<T>[],
  from: number,
  to: number,
): Section<T>[] {
  const out: Section<T>[] = [];
  for (const s of sections) {
    const rows: T[][] = [];
    const numbers: number[] = [];
    s.rows.forEach((r, i) => {
      if (!r.some((it) => inYears(it, from, to))) return;
      rows.push(r);
      numbers.push(s.numbers[i]);
    });
    if (rows.length) out.push({ kind: s.kind, rows, numbers });
  }
  return out;
}

/**
 * The sections `shown` with the kinds in `folded` folded to their title:
 * no rows, and the count of every Subject of that kind in `all` (the packing
 * before the in-view cull), such as "Places · 12". A section `shown` leaves
 * out stays out, folded or not.
 */
export function foldSections<T extends PackItem>(
  shown: Section<T>[],
  all: Section<T>[],
  folded: ReadonlySet<DocType>,
): Section<T>[] {
  if (folded.size === 0) return shown;
  return shown.map((s) => {
    if (!folded.has(s.kind)) return s;
    const whole = all.find((a) => a.kind === s.kind) ?? s;
    const count = whole.rows.reduce((n, r) => n + r.length, 0);
    return { kind: s.kind, rows: [], numbers: [], folded: { count } };
  });
}

/**
 * Where a Subject's name starts, in plot x, and the room it has there: at its
 * bar's start, or at the plot's `left` edge when the bar starts before it, so
 * the name stays in sight. The room runs to `end`, the end of the Subject's
 * own room (`footprintYears`), where a row-mate may follow; a name longer than
 * that is shortened to it, or dropped when not even a letter fits
 * (`nameAtRight`, given `x + room`).
 */
export function nameX(
  start: number,
  end: number,
  left: number,
): { x: number; room: number } {
  const x = Math.max(start, left);
  return { x, room: end - x };
}

/** The longest a name is drawn in a row, in pixels; the tooltip and the Lane have it in full. */
export const NAME_MAX_PX = 180;

/** `name` cut with an ellipsis to fit `max` pixels, as `widthOf` measures; whole when it fits. */
export function cutName(
  name: string,
  max: number,
  widthOf: (s: string) => number,
): string {
  if (widthOf(name) <= max) return name;
  let n = name.length;
  while (n > 1 && widthOf(`${name.slice(0, n).trimEnd()}…`) > max) n--;
  return `${name.slice(0, n).trimEnd()}…`;
}

/**
 * What a Subject's row draws, the Subject's own bar first (`subjectBar`).
 * A Character's row then draws its other Dates and the Events shown only on
 * its Lane, by Date (ADR 0034): the Lane's marks not echoed from the Events
 * Lane, so `showsForEveryone` stays the one place the rule is written. A
 * Character known only by Events draws those Events, with no point of its
 * own. Any other Subject draws its own bar alone. Empty for the Events Lane.
 */
export function rowMarks(lane: Lane): Mark[] {
  const bar = subjectBar(lane);
  if (!bar) return [];
  if (lane.type !== "character") return [bar];
  const hasOwn = lane.marks.some((m) => m.doc.id === lane.id);
  const rest = lane.marks
    .filter((m) => (m.doc.id === lane.id ? m.key !== bar.key : m.echo !== true))
    .sort((a, b) => a.from - b.from || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  if (!hasOwn) return rest.length ? rest : [bar];
  return [bar, ...rest];
}

/**
 * A Subject in a row: its Lane, the marks it draws (`rowMarks`, its own bar
 * first when it has one) and its name as drawn. As a `PackItem`, its first
 * mark is `from`/`to`, the others `more`.
 */
export interface RowSubject extends PackItem {
  lane: Lane;
  /** Its own bar or point (`subjectBar`); null for a Character known only by Events. */
  bar: Mark | null;
  /** Every mark its row draws, `bar` first when there is one. */
  marks: Mark[];
  /** The name as drawn, cut to `NAME_MAX_PX`. */
  name: string;
}

/** The Subjects of `lanes` as the rows draw them; the Events Lane is not one. */
export function rowSubjects(
  lanes: Lane[],
  widthOf: (s: string) => number,
): RowSubject[] {
  const out: RowSubject[] = [];
  for (const lane of lanes) {
    const marks = rowMarks(lane);
    if (marks.length === 0) continue;
    const [first, ...others] = marks;
    const name = cutName(lane.title, NAME_MAX_PX, widthOf);
    out.push({
      id: lane.id,
      type: lane.type,
      ...extentOf(first),
      more: others.length ? others.map(extentOf) : undefined,
      nameW: widthOf(name),
      lane,
      bar: first.doc.id === lane.id ? first : null,
      marks,
      name,
    });
  }
  return out;
}

/** Where the sections and their rows sit, from the top of the rows' plot. */
export interface RowsLayout<T extends PackItem = PackItem> {
  sections: {
    kind: DocType;
    top: number;
    /** Each row's top, and its number in its section in the full packing (`index`). */
    rows: { top: number; index: number; items: T[] }[];
    folded?: { count: number };
  }[];
  /** The rows' whole height, titles included. */
  height: number;
  /** How many rows, all sections together. */
  rows: number;
  /** One row's height. */
  rowH: number;
}

/**
 * Stack each section's title, `h.title` high, over its rows, `h.row` high
 * each. A row is numbered as in the full packing (`Section.numbers`), not by
 * its place among the rows given.
 */
export function rowsLayout<T extends PackItem>(
  sections: Section<T>[],
  h: { title: number; row: number },
): RowsLayout<T> {
  let y = 0;
  let rows = 0;
  const out = sections.map((s) => {
    const top = y;
    y += h.title;
    const placed = s.rows.map((items, i) => {
      const row = { top: y, index: s.numbers[i], items };
      y += h.row;
      return row;
    });
    rows += s.rows.length;
    return { kind: s.kind, top, rows: placed, folded: s.folded };
  });
  return { sections: out, height: y, rows, rowH: h.row };
}

/**
 * Only the rows a reader can see (spec #384): those reaching into the
 * scrolled viewport `[top, bottom]` of the rows' plot, widened by `margin`
 * pixels either side, and any row holding a Subject in `keep` (the one with
 * the keyboard focus, which must stay drawn). Every section stays, with its
 * title; the rows kept keep their place, their number and the whole height,
 * so scrolling only adds and removes rows, never moves one.
 */
export function rowsWindow<T extends PackItem>(
  layout: RowsLayout<T>,
  [top, bottom]: readonly [number, number],
  margin: number,
  keep: ReadonlySet<string>,
): RowsLayout<T> {
  const lo = top - margin;
  const hi = bottom + margin;
  return {
    ...layout,
    sections: layout.sections.map((s) => ({
      ...s,
      rows: s.rows.filter(
        (r) =>
          (r.top < hi && r.top + layout.rowH > lo) ||
          (keep.size > 0 && r.items.some((it) => keep.has(it.id))),
      ),
    })),
  };
}

/**
 * A name starting at plot x `x`, cut where it would run past the plot's
 * `right` edge (a Subject running on beyond the screen), or nothing when not
 * even a letter fits.
 */
export function nameAtRight(
  name: string,
  x: number,
  right: number,
  widthOf: (s: string) => number,
): string {
  const room = right - x;
  if (widthOf(name) <= room) return name;
  const cut = cutName(name, room, widthOf);
  return widthOf(cut) <= room ? cut : "";
}

/** A Tab stop in the rows: a section's title, or one mark of a Subject (its `data-mark`). */
export type RowStop = { kind: "section"; section: DocType } | { kind: "mark"; id: string; mark: string };

/**
 * The rows' Tab order over the whole layout, drawn or not (spec #384): each
 * section's title, then its Subjects row by row, by where each starts in a
 * row (then by id), and each Subject's marks in the order `marksOf` gives
 * them (the view gives those on screen, left to right). The page draws a
 * section's Subjects by start alone, so a repack slides them
 * (`TimelineRows`); Tab follows the rows instead, and the view draws the row
 * of the next stop before focusing it. A Subject `marksOf` gives no mark
 * (nothing of it on screen) has no stop, nor a folded section's.
 */
export function rowStops<T extends PackItem>(
  layout: RowsLayout<T>,
  marksOf: (it: T) => readonly string[],
): RowStop[] {
  const out: RowStop[] = [];
  for (const s of layout.sections) {
    out.push({ kind: "section", section: s.kind });
    for (const r of s.rows) {
      const items = [...r.items].sort(
        (a, b) => startOf(a) - startOf(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
      );
      for (const it of items) for (const mark of marksOf(it)) out.push({ kind: "mark", id: it.id, mark });
    }
  }
  return out;
}

/** Whether `a` and `b` are one stop. */
export const sameStop = (a: RowStop, b: RowStop) =>
  a.kind === "section"
    ? b.kind === "section" && a.section === b.section
    : b.kind === "mark" && a.id === b.id && a.mark === b.mark;

/**
 * The stop after `at` in `stops`, or before it when `back`: null past the
 * first or the last (Tab then leaves the rows as usual), or when `at` is none.
 */
export function stepStop(stops: readonly RowStop[], at: RowStop, back: boolean): RowStop | null {
  const i = stops.findIndex((s) => sameStop(s, at));
  if (i < 0) return null;
  return stops[back ? i - 1 : i + 1] ?? null;
}

/** A mark placed on a row: `barH` when a bar is drawn thinner over a longer one. */
export interface RowPlaced extends Placed {
  /** The bar's height in pixels when thinner than a full bar; unset at full height. */
  barH?: number;
}

/** A row's bar heights by how many bars it lies over: full, then thinner, then thinnest. */
export const ROW_BAR_H = [14, 8, 4] as const;

/**
 * How a Subject's row draws its marks at the view's `x` (spec #587): placed as
 * `placeMarks` does (points too close to draw apart in a Cluster; bars never
 * in one), with three readings of its own.
 *
 * - A point of the Subject's own Dates at a lasting Event's start or end is
 *   left out when the Event's bar is too short to show beside it
 *   (`CLUSTER_PX`): the lasting Event is what shows. Its own first mark (`bar`)
 *   always stays, so the keyboard can reach the Subject, and so does a range,
 *   drawn as a bar.
 * - The bars are drawn the own bar first, then the Events' longest first; a
 *   bar over an earlier one is thinner (`ROW_BAR_H`), so the own bar shows
 *   under every Event and the shorter of two overlapping Events over the
 *   longer, each still clickable, in a row as high as ever.
 * - `joins`: the plot x spans of a thin line joining its separate marks, so
 *   they read as one person, drawn only in the gaps between its bars: never
 *   where its own bar already joins them.
 *   It lies within the footprint (`footprintYears`), so packing counts it.
 */
export function placeRow(
  marks: Mark[],
  bar: Mark | null,
  x: (year: number) => number,
  right: number,
): { placed: RowPlaced[]; joins: [number, number][] } {
  const shortEvents = marks.filter(
    (m) => m.type === "event" && m.to != null && x(m.to) - x(m.from) < CLUSTER_PX,
  );
  const kept = marks.filter(
    (m) =>
      m === bar ||
      isBar(m) ||
      // A range is drawn as a bar too (`rangeBar`): it never gives way.
      m.rangeEnd != null ||
      m.type === "event" ||
      !shortEvents.some((e) => m.from === e.from || m.from === e.to),
  );
  const placed: RowPlaced[] = placeMarks(kept, x, right);
  const width = (p: Placed) => (p.x2 as number) - p.x;
  const spans = placed
    .filter((p) => p.x2 != null)
    .sort((a, b) => Number(b.marks[0] === bar) - Number(a.marks[0] === bar) || width(b) - width(a));
  const levels: number[] = [];
  spans.forEach((p, i) => {
    let level = 0;
    for (let j = 0; j < i; j++) {
      const q = spans[j];
      if (q.x < (p.x2 as number) && p.x < (q.x2 as number)) level = Math.max(level, levels[j] + 1);
    }
    levels.push(level);
    if (level > 0) p.barH = ROW_BAR_H[Math.min(level, ROW_BAR_H.length - 1)];
  });
  const out = [...spans, ...placed.filter((p) => p.x2 == null)];
  const joins: [number, number][] = [];
  if (out.length > 1) {
    const lo = Math.min(...out.map((p) => p.x));
    const hi = Math.max(...out.map((p) => p.x2 ?? p.x));
    // Only in the gaps: no line under a bar, the own bar above all.
    let at = lo;
    for (const b of [...spans].sort((p, q) => p.x - q.x)) {
      if (b.x > at) joins.push([at, b.x]);
      at = Math.max(at, b.x2 as number);
    }
    if (hi > at) joins.push([at, hi]);
  }
  return { placed: out, joins };
}

/**
 * A Subject's marks placed at the view's `x` and the line joining them
 * (`placeRow`: bars first, thinner over longer ones, then points, too close
 * ones in a Cluster), where its footprint (its marks and its name,
 * `footprintYears`) starts and ends, and whether any of it reaches the plot
 * `[left, right]`: one that does not is not drawn unless kept.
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
 * The stop of the name of a Character known only by Events (its `data-mark`):
 * every mark of its row picks an Event, so the name is what picks the
 * Character from the keyboard. No mark's key is one (they hold a colon).
 */
export const NAME_STOP = "name";

/**
 * A Subject's Tab stops, as `data-mark`s: for a Character known only by
 * Events its name first (`NAME_STOP`), then each of its placed marks on
 * screen, left to right, with the one holding the focus (`focused`) even off
 * screen. A Subject reaching the plot, or kept (`kept`: focused or picked,
 * drawn off screen), with no mark on screen still has one stop: its name, or
 * else its own mark. None when nothing of it reaches the plot and it is not
 * kept.
 */
export function subjectStops(
  it: RowSubject,
  x: (year: number) => number,
  plot: readonly [number, number],
  ypp: number,
  kept: boolean,
  focused: string | null = null,
): string[] {
  const [left, right] = plot;
  const { placed, reaches } = placeSubject(it, x, plot, ypp);
  if (!reaches && !kept) return [];
  const marks = placed
    .filter(
      (p) =>
        p.marks[0].key === focused ||
        ((p.x2 ?? p.x) + POINT_R_PX >= left && p.x - POINT_R_PX <= right),
    )
    .sort((a, b) => a.x - b.x)
    .map((p) => p.marks[0].key);
  const bar = it.bar;
  if (bar == null) return [NAME_STOP, ...marks];
  if (marks.length > 0) return marks;
  const own = placed.find((p) => p.marks.includes(bar)) ?? placed[0];
  return own ? [own.marks[0].key] : [];
}
