// Timeline geometry (PLAN §16): the pure maths behind the Timeline view and the
// Hub mini-timeline. Lanes, year projection, label collision and Clusters live
// here so both shells stay dumb SVG and the logic is tested once (`test:unit`).
import type {
  BibleDate,
  Certainty,
  DatedProperty,
  DocSummary,
  DocType,
  EventCharacters,
  EventLink,
} from "./api";
import { RUNS_ON, SPAN } from "./docTypes";
import { fold } from "./names";

/** One thing drawn on a Lane: a point Date, or a span when it has a `to`. */
export interface Mark {
  key: string;
  doc: DocSummary;
  /** Property name for a point, "span" for a bar, the Event title on a Subject Lane. */
  label: string;
  /**
   * The Property name as the file stores it, on a point Date only: what the
   * tooltip shows beside a humanized label (`markTitle`).
   */
  name?: string;
  text: string;
  from: number;
  to: number | null;
  /**
   * A span with no end yet: a Place with `start` and no `end`, a city still
   * standing. `to` stays null so the extent is not stretched to some year;
   * the bar runs to the plot's right edge instead (`placeMarks`).
   */
  runsOn?: boolean;
  /**
   * How sure each end is (ADR 0025): a span fades at an uncertain end only.
   * A point carries its one Date's certainty at both ends.
   */
  fromCertainty: Certainty;
  toCertainty: Certainty;
  type: DocType;
  /**
   * On an Event's copy on a Subject Lane: true when the Event also sits on the
   * Events Lane (it shows for everyone), so the copy is drawn small and
   * unlabelled. An Event shown only on its Characters' Lanes is not an echo:
   * it reads like the Lane's own Dates (ADR 0028).
   */
  echo?: boolean;
}

/**
 * A mark's tooltip: its label and Date, then the stored name when the label
 * is not it already, so what to search the Vault for is a hover away.
 */
export function markTitle(m: Mark): string {
  const base = `${m.label} · ${m.text}`;
  return m.name && m.name !== m.label ? `${base} (${m.name})` : base;
}

/** One row of the Timeline: the Events Lane, or a dated Subject. */
export interface Lane {
  id: string;
  title: string;
  type: DocType;
  doc: DocSummary | null;
  first: number;
  marks: Mark[];
}

export function yearOf(d: BibleDate): number {
  const m = d.month ? (d.month - 1) / 12 : 0;
  const day = d.day ? (d.day - 1) / 365 : 0;
  return d.year + m + day;
}

/** The year as people say it: astronomical 0 is 1 BCE. */
export function formatYear(y: number, t: { bce: string; ce: string }): string {
  const r = Math.round(y);
  return r <= 0 ? `${1 - r} ${t.bce}` : `${r} ${t.ce}`;
}

/**
 * The Property pairs that make a Span (CONTEXT.md): a Character's lifespan, an
 * Event's or a Journey's duration.
 *
 * Recognised on any document carrying such a pair, whatever its type — a
 * Character who also has `start`/`end` for a reign gets that Span drawn too.
 * Which pair a *new* page is offered is a separate, per-type matter and lives
 * with the rest of the UI's per-type table (`SPAN` in lib/docTypes.tsx); a
 * suggestion is not a constraint.
 */
export const SPAN_PAIRS: [string, string][] = [
  ["start", "end"],
  ["born", "died"],
];

/**
 * Whether an Event shows on everyone's Timeline, the Events Lane and its line
 * (ADR 0028): when it names no Character, or two and more; when it names one,
 * only on that Character's Lane. `on_all_timelines` overrules the count both
 * ways, except on an Event naming no Character. When none of the named
 * Characters has a page there is no Lane to keep it to, so it shows for
 * everyone. An Event the engine did not count shows for everyone, as before.
 *
 * The one place this rule is written: the Timeline and the Event's Hub read it.
 */
export function showsForEveryone(e: EventCharacters | undefined): boolean {
  if (!e || e.count === 0) return true;
  if (e.on_all_timelines === true) return true;
  if (e.characters.length === 0) return true;
  if (e.on_all_timelines === false) return false;
  return e.count >= 2;
}

/**
 * What `buildLanes` needs to apply the Lane rule (ADR 0028). Left out, every
 * Event shows for everyone: the Hub's small Timeline, whose Events row lists
 * every Event naming its Subject whatever the rule says.
 */
export interface LaneRule {
  /** Each Event's Character count and overrule (`api.eventCharacters`). */
  characters: EventCharacters[];
  /**
   * The Characters that may get a Lane from Events alone, when they have no
   * Date of their own (or none left by the filters). A Character missing here
   * gets none, and the Events shown only on its Lane go with it.
   */
  docs: DocSummary[];
}

export function buildLanes(
  rows: DatedProperty[],
  links: EventLink[],
  eventsTitle: string,
  /**
   * What to call a Property on a Lane. Passed in rather than looked up here so
   * this stays pure and testable; the views hand it `propertyLabel`, so a
   * Character's bare `born` reads "Born" and not its front-matter key.
   */
  propertyLabel: (name: string) => string = (n) => n,
  rule?: LaneRule,
): Lane[] {
  const events: Lane = {
    id: "events",
    title: eventsTitle,
    type: "event",
    doc: null,
    first: Infinity,
    marks: [],
  };
  const subjects: Lane[] = [];
  const eventMarks = new Map<string, Mark>();
  const counts = new Map((rule?.characters ?? []).map((c) => [c.event, c]));
  for (const { doc, dates } of byDocument(rows)) {
    if (doc.type === "event") {
      const mark = eventMark(doc, dates);
      if (!mark) continue;
      const everyone = showsForEveryone(counts.get(doc.id));
      eventMarks.set(doc.id, { ...mark, echo: everyone });
      if (!everyone) continue;
      events.marks.push(mark);
      events.first = Math.min(events.first, mark.from);
    } else {
      const lane = subjectLane(doc, dates, propertyLabel);
      if (lane) subjects.push(lane);
    }
  }
  if (rule) eventOnlyLanes(subjects, eventMarks, counts, rule.docs);
  onSubjectLanes(subjects, eventMarks, links);
  // A Lane made from Events alone starts at its first one.
  for (const l of subjects)
    if (l.first === Infinity) l.first = Math.min(...l.marks.map((m) => m.from));
  subjects.sort((a, b) => a.first - b.first || a.title.localeCompare(b.title));
  return [
    ...(events.marks.length ? [events] : []),
    ...subjects.filter((l) => l.marks.length > 0),
  ];
}

/**
 * A Character with no Lane of its own gets one, empty for now, when a dated
 * Event shows only on its Characters' Lanes and names it; `onSubjectLanes`
 * then fills it. A Place gets none: the Event shows on its Lane when it has one.
 */
function eventOnlyLanes(
  subjects: Lane[],
  eventMarks: Map<string, Mark>,
  counts: Map<string, EventCharacters>,
  docs: DocSummary[],
): void {
  const byId = new Map(docs.map((d) => [d.id, d]));
  const have = new Set(subjects.map((l) => l.id));
  for (const [event, mark] of eventMarks) {
    if (mark.echo) continue;
    for (const id of counts.get(event)?.characters ?? []) {
      const doc = byId.get(id);
      if (!doc || have.has(id)) continue;
      have.add(id);
      subjects.push({ id, title: doc.title, type: doc.type, doc, first: Infinity, marks: [] });
    }
  }
}

/** Events also sit on the lanes of the Subjects they name. */
function onSubjectLanes(
  subjects: Lane[],
  eventMarks: Map<string, Mark>,
  links: EventLink[],
): void {
  for (const l of links) {
    const lane = subjects.find((x) => x.id === l.subject);
    const mark = eventMarks.get(l.event);
    if (lane && mark)
      lane.marks.push({ ...mark, key: `${lane.id}:${mark.key}` });
  }
}

/**
 * Each document's Date rows, in first-seen order. Unread Dates too: they draw
 * nothing, but an end that is written and unreadable still means the Span has
 * an end (`openSpan`).
 */
function byDocument(rows: DatedProperty[]): { doc: DocSummary; dates: DatedProperty[] }[] {
  const byDoc = new Map<string, { doc: DocSummary; dates: DatedProperty[] }>();
  for (const r of rows) {
    const g = byDoc.get(r.doc.id) ?? { doc: r.doc, dates: [] };
    g.dates.push(r);
    byDoc.set(r.doc.id, g);
  }
  return [...byDoc.values()];
}

/** An Event is one mark: its span, or its start alone, labelled with its title. */
function eventMark(doc: DocSummary, dates: DatedProperty[]): Mark | null {
  const ms = marksFor(doc, dates, () => doc.title);
  const m =
    ms.find((x) => x.to != null) ??
    ms.find((x) => x.key.endsWith(":start")) ??
    ms[0];
  return m ? { ...m, label: doc.title, name: undefined } : null;
}

/** A Subject's own Lane, or null when none of its Dates reads. */
function subjectLane(
  doc: DocSummary,
  dates: DatedProperty[],
  propertyLabel: (name: string) => string,
): Lane | null {
  const marks = marksFor(doc, dates, (name) =>
    name === "span" ? doc.title : propertyLabel(name),
  );
  if (marks.length === 0) return null;
  return {
    id: doc.id,
    title: doc.title,
    type: doc.type,
    doc,
    first: Math.min(...marks.map((m) => m.from)),
    marks,
  };
}

/** One document's marks: its Spans, a Span that runs on, then its other Dates as points. */
function marksFor(
  doc: DocSummary,
  dates: DatedProperty[],
  label: (name: string) => string,
): Mark[] {
  const named = new Map(dates.map((d) => [d.name, d]));
  const used = new Set<string>();
  const out = closedSpans(doc, named, label, used);
  const open = openSpan(doc, named, label, used);
  if (open) out.push(open);
  for (const d of dates) {
    if (used.has(d.name) || !d.date) continue;
    out.push({
      key: `${doc.id}:${d.name}`,
      doc,
      label: label(d.name),
      name: d.name,
      text: d.text,
      from: yearOf(d.date),
      to: null,
      fromCertainty: d.date.certainty,
      toCertainty: d.date.certainty,
      type: doc.type,
    });
  }
  return out;
}

/** Every `SPAN_PAIRS` pair with both halves read; their names go into `used`. */
function closedSpans(
  doc: DocSummary,
  named: Map<string, DatedProperty>,
  label: (name: string) => string,
  used: Set<string>,
): Mark[] {
  const out: Mark[] = [];
  for (const [a, b] of SPAN_PAIRS) {
    const ta = named.get(a);
    const tb = named.get(b);
    if (!ta?.date || !tb?.date) continue;
    const da = ta.date;
    const db = tb.date;
    out.push({
      key: `${doc.id}:${a}-${b}`,
      doc,
      label: label("span"),
      text: `${ta.text} – ${tb.text}`,
      from: yearOf(da),
      to: yearOf(db),
      fromCertainty: da.certainty,
      toCertainty: db.certainty,
      type: doc.type,
    });
    used.add(a);
    used.add(b);
  }
  return out;
}

/**
 * A Span that began and has no end runs on where its type says so
 * (`RUNS_ON`): a city still standing. An end that is written but unreadable
 * is a mistake to fix, not an open end. Its start goes into `used`.
 */
function openSpan(
  doc: DocSummary,
  named: Map<string, DatedProperty>,
  label: (name: string) => string,
  used: Set<string>,
): Mark | null {
  const pair = SPAN[doc.type];
  if (!RUNS_ON[doc.type] || !pair) return null;
  const [a, b] = pair;
  const start = named.get(a);
  if (!start?.date || used.has(a) || named.has(b)) return null;
  used.add(a);
  return {
    key: `${doc.id}:${a}-`,
    doc,
    label: label("span"),
    text: `${start.text} –`,
    from: yearOf(start.date),
    to: null,
    runsOn: true,
    fromCertainty: start.date.certainty,
    // No end is written: the bar runs on to the edge, it does not fade there.
    toCertainty: "exact",
    type: doc.type,
  };
}

/** A stretch of years on the Timeline, [from, to], in astronomical years. */
export type View = [number, number];

/**
 * The drawing limits: 5000 BCE (astronomical -4999) to 2500 CE. No view
 * reaches past them and nothing outside them is drawn. They limit the drawing
 * only: the engine reads and stores any Date, and the Period still counts it.
 */
export const TIMELINE_LIMITS: Readonly<View> = [-4999, 2500];

/** The closest zoom: one year across. */
export const MIN_VIEW_YEARS = 1;

/** A year inside the limits. */
export function inLimits(y: number): boolean {
  return y >= TIMELINE_LIMITS[0] && y <= TIMELINE_LIMITS[1];
}

/**
 * The view moved inside the limits: no wider than they are, no narrower than
 * one year (around its own centre), and slid back in when it runs past one.
 */
export function clampView([from, to]: readonly [number, number]): View {
  const [lo, hi] = TIMELINE_LIMITS;
  const span = Math.min(Math.max(to - from, MIN_VIEW_YEARS), hi - lo);
  // A view resized to fit keeps its centre; one already the right size, its start.
  const start = span === to - from ? from : (from + to) / 2 - span / 2;
  const left = Math.min(Math.max(start, lo), hi - span);
  return [left, left + span];
}

/**
 * Zoom by `factor` (under 1 zooms in) around `year`, the view's centre when
 * none is given: that year stays where it was across the view, unless the
 * limits push the view back in.
 */
export function zoomAround(view: readonly [number, number], factor: number, year?: number): View {
  const [from, to] = view;
  const [lo, hi] = TIMELINE_LIMITS;
  const at = year ?? (from + to) / 2;
  const span = Math.min(Math.max((to - from) * factor, MIN_VIEW_YEARS), hi - lo);
  const left = at - ((at - from) * span) / (to - from);
  return clampView([left, left + span]);
}

/** Move the view by `years` (later when positive), its width kept, stopping at a limit. */
export function panView([from, to]: readonly [number, number], years: number): View {
  return clampView([from + years, to + years]);
}

/**
 * The views to go Back to, latest last, held in memory only like the zoom.
 * `gesture` is the id of the gesture that recorded the latest step, so the
 * rest of that gesture adds nothing.
 */
export interface ViewHistory {
  readonly past: readonly View[];
  readonly gesture: string | null;
}

export const NO_HISTORY: ViewHistory = { past: [], gesture: null };

/** How many steps Back keeps; older ones are forgotten. */
export const HISTORY_MAX = 50;

/** Views closer than this, in years at either end, are the same: float rounding. */
const SAME_VIEW_YEARS = 1e-6;

/** Whether two views show the same years, float rounding aside. */
export function sameView(a: readonly [number, number], b: readonly [number, number]): boolean {
  return Math.abs(a[0] - b[0]) < SAME_VIEW_YEARS && Math.abs(a[1] - b[1]) < SAME_VIEW_YEARS;
}

/**
 * Record `before`, the view a move or zoom is leaving for `after` (already
 * kept inside the limits), as one step Back. A move that leaves the view as
 * it was (Zoom out at the limits, Zoom in at one year, a pan against a limit)
 * records nothing, so Back never does nothing. One continuous gesture is one
 * step: the caller gives every change of one gesture the same `gesture` id (a
 * drag: one id per press; the wheel: one id per burst, renewed after a
 * pause), and only its first change records. A change with no id (a button,
 * a key) is always a step of its own.
 */
export function recordView(
  h: ViewHistory,
  before: View,
  after: View,
  gesture?: string,
): ViewHistory {
  if (sameView(before, after)) return h;
  if (gesture != null && gesture === h.gesture) return h;
  const past = [...h.past, before];
  return { past: past.slice(-HISTORY_MAX), gesture: gesture ?? null };
}

/** Whether Back has a view to return to. */
export function canGoBack(h: ViewHistory): boolean {
  return h.past.length > 0;
}

/**
 * Back: the view before the last move, and the history without it; `view`
 * is null when there is nothing to go back to. A gesture still going on after
 * Back records afresh.
 */
export function goBack(h: ViewHistory): { history: ViewHistory; view: View | null } {
  if (h.past.length === 0) return { history: h, view: null };
  return {
    history: { past: h.past.slice(0, -1), gesture: null },
    view: h.past[h.past.length - 1],
  };
}

/** Room one axis label needs: "1513 av. n. è." at 11px, with a gap. */
export const TICK_LABEL_PX = 90;

/**
 * The largest round step giving at least five ticks across the span, then
 * coarser until the labels fit the plot: on a phone five years side by side
 * run into each other.
 */
export function niceStep(span: number, plotW = Infinity): number {
  const steps = [10000, 5000, 2000, 1000, 500, 200, 100, 50, 20, 10, 5, 2, 1];
  let i = steps.findIndex((s) => span / s >= 5);
  if (i < 0) i = steps.length - 1;
  const fits = Math.max(2, Math.floor(plotW / TICK_LABEL_PX));
  while (i > 0 && Math.floor(span / steps[i]) + 1 > fits) i--;
  return steps[i];
}

/**
 * The axis years for a view, round as people say them (PLAN §16): 4000 BCE,
 * 3500 BCE … 500 CE, never "4001 BCE". A BCE year counts back from 1 BCE
 * (astronomical 0), so a round BCE year sits at `1 - k·step`, a round CE one
 * at `k·step`. With steps over one year "1 CE" marks the change of era, and a
 * round year closer to it than three quarters of a step is left out so their
 * labels do not run together. There is no year 0.
 */
export function yearTicks(from: number, to: number, plotW = Infinity): number[] {
  const step = niceStep(to - from, plotW);
  const out = new Set<number>();
  // Round BCE years: 1 - k·step for k ≥ 1 (k = 0 would be 1 CE, added below).
  for (let k = Math.max(1, Math.ceil((1 - Math.min(to, 0)) / step)); 1 - k * step >= from; k++)
    out.add(1 - k * step);
  for (let k = Math.max(1, Math.ceil(Math.max(from, 1) / step)); k * step <= to; k++)
    out.add(k * step);
  if (step > 1) {
    for (const y of out) if (y > 1 && y - 1 < step * 0.75) out.delete(y);
    if (from <= 1 && 1 <= to) out.add(1);
  }
  return [...out].sort((a, b) => a - b);
}

/** The extent a set of Lanes covers, padded, with a floor so a lone point still has width. */
export function extentOf(lanes: Lane[], fallback: [number, number] = [-2000, 100]): [number, number] {
  const ys = lanes.flatMap((l) => l.marks.flatMap((m) => [m.from, m.to ?? m.from]));
  return ys.length === 0 ? fallback : padded(Math.min(...ys), Math.max(...ys));
}

/** A range of years widened to ten when narrower, then by 6% on each side. */
function padded(lo: number, hi: number): [number, number] {
  if (hi - lo < 10) {
    lo -= 5;
    hi += 5;
  }
  const pad = (hi - lo) * 0.06;
  return [lo - pad, hi + pad];
}

/** Whether a mark has anything to draw inside the limits. */
function drawable(m: Mark): boolean {
  const [lo, hi] = TIMELINE_LIMITS;
  const end = m.runsOn ? Infinity : (m.to ?? m.from);
  return m.from <= hi && end >= lo;
}

/**
 * The Vault extent, which the Overview strip and Fit all share: the years the
 * readable Dates inside the limits cover, padded as `extentOf` pads, never
 * past a limit. Build it from the Lanes before any filter, so narrowing never
 * changes it. A Date outside the limits does not stretch it; a Span with one
 * end outside counts up to the limit, where it is drawn to.
 */
export function vaultExtent(lanes: Lane[], fallback: View = [-2000, 100]): View {
  const [lo, hi] = TIMELINE_LIMITS;
  const clamp = (y: number) => Math.min(Math.max(y, lo), hi);
  const ys = lanes.flatMap((l) =>
    l.marks.filter(drawable).flatMap((m) => [clamp(m.from), clamp(m.to ?? m.from)]),
  );
  if (ys.length === 0) return fallback;
  const [a, b] = padded(Math.min(...ys), Math.max(...ys));
  return [Math.max(a, lo), Math.min(b, hi)];
}

/**
 * The Lanes with what lies outside the limits left out: a point outside, a
 * Span wholly outside, and a Lane left with nothing. A Span with one end
 * outside stays as it is, so it is drawn up to the limit and its Dates are
 * never changed.
 */
export function drawableLanes(lanes: Lane[]): Lane[] {
  const out: Lane[] = [];
  for (const l of lanes) {
    const marks = l.marks.filter(drawable);
    if (marks.length === l.marks.length) out.push(l);
    else if (marks.length > 0) out.push({ ...l, marks });
  }
  return out;
}

/**
 * The readable Dates outside the limits, which nothing draws: the rows as the
 * engine gave them, in their order, for the note that counts and lists them.
 */
export function outsideLimits(rows: DatedProperty[]): DatedProperty[] {
  return rows.filter((r) => r.date != null && !inLimits(yearOf(r.date)));
}

/** What the written range needs from the app language (`useFormat().number`). */
export interface RangeWords {
  bce: string;
  ce: string;
  number: (n: number) => string;
  /** "100 years": the count already formatted, and the count to choose the plural by. */
  years: (n: string, count: number) => string;
}

/**
 * The years on screen written out: "1100 BCE – 1000 BCE · 100 years". The
 * ends as `formatYear` writes them; the count, at least one, grouped as the
 * app language groups numbers.
 */
export function writtenRange([from, to]: readonly [number, number], w: RangeWords): string {
  const count = Math.max(1, Math.round(to - from));
  return `${formatYear(from, w)} – ${formatYear(to, w)} · ${w.years(w.number(count), count)}`;
}

/**
 * The Overview strip (CONTEXT.md): the Vault extent (`vaultExtent`, never the
 * filtered Lanes) laid over `width` pixels, 0 at its left edge.
 */
export interface Strip {
  extent: View;
  width: number;
}

/** The narrowest the window is drawn, so a view of a few years can still be grabbed. */
export const STRIP_MIN_WINDOW_PX = 8;
/** How near an edge of the window a press grabs that edge. */
export const STRIP_EDGE_PX = 6;

const yearsPerPx = (s: Strip) => (s.extent[1] - s.extent[0]) / s.width;

/** The strip x of a year. */
export function stripX(year: number, s: Strip): number {
  return (year - s.extent[0]) / yearsPerPx(s);
}

/** The year under a strip x. */
export function stripYear(px: number, s: Strip): number {
  return s.extent[0] + px * yearsPerPx(s);
}

/**
 * The window showing the view on the strip: cut to the strip where the view
 * runs past the Vault's years, and never narrower than `STRIP_MIN_WINDOW_PX`,
 * widened around the view's centre.
 */
export function stripWindow([from, to]: readonly [number, number], s: Strip): {
  x: number;
  width: number;
} {
  let a = Math.max(0, stripX(from, s));
  let b = Math.min(s.width, stripX(to, s));
  const min = Math.min(STRIP_MIN_WINDOW_PX, s.width);
  if (b - a < min) {
    const mid = Math.min(Math.max((a + b) / 2, min / 2), s.width - min / 2);
    a = mid - min / 2;
    b = mid + min / 2;
  }
  return { x: a, width: b - a };
}

/** What a press on the strip takes hold of. */
export type StripGrip = "window" | "from" | "to" | "elsewhere";

/**
 * What a press at strip x `px` takes hold of: an edge of the window when it
 * is within `STRIP_EDGE_PX` of it, the window inside it, or elsewhere. A
 * window too narrow for both edges and a middle keeps its inside to move it,
 * its edges grabbed just outside.
 */
export function stripGrip(px: number, view: readonly [number, number], s: Strip): StripGrip {
  const { x, width } = stripWindow(view, s);
  const inside = px >= x && px <= x + width;
  if (width < STRIP_EDGE_PX * 3) {
    if (inside) return "window";
    if (px >= x - STRIP_EDGE_PX && px < x) return "from";
    if (px > x + width && px <= x + width + STRIP_EDGE_PX) return "to";
    return "elsewhere";
  }
  if (Math.abs(px - x) <= STRIP_EDGE_PX) return "from";
  if (Math.abs(px - (x + width)) <= STRIP_EDGE_PX) return "to";
  return inside ? "window" : "elsewhere";
}

/**
 * The view after dragging `dx` pixels from `start`: the window moves the
 * view, its width kept; an edge moves that end only, never closer to the
 * other than the closest zoom nor past a drawing limit.
 */
export function stripDrag(
  start: readonly [number, number],
  grip: Exclude<StripGrip, "elsewhere">,
  dx: number,
  s: Strip,
): View {
  const years = dx * yearsPerPx(s);
  const [from, to] = start;
  const [lo, hi] = TIMELINE_LIMITS;
  if (grip === "window") return panView(start, years);
  if (grip === "from")
    return clampView([Math.max(lo, Math.min(from + years, to - MIN_VIEW_YEARS)), to]);
  return clampView([from, Math.min(hi, Math.max(to + years, from + MIN_VIEW_YEARS))]);
}

/** How wide one Date mark on the strip is: Dates closer than this are one mark. */
export const STRIP_BIN_PX = 3;

/**
 * Where the Dates are on the strip: one mark per `STRIP_BIN_PX` of strip
 * holding any, with how many Dates fell in it, left to right. From the rows
 * before any filter, so the marks never change with them; a Date the app
 * cannot read, or one outside the drawing limits, has no mark.
 */
export function stripMarks(rows: DatedProperty[], s: Strip): { x: number; count: number }[] {
  const bins = new Map<number, number>();
  for (const r of rows) {
    if (r.date == null) continue;
    const y = yearOf(r.date);
    if (!inLimits(y)) continue;
    const px = stripX(y, s);
    if (px < 0 || px > s.width) continue;
    const bin = Math.min(Math.floor(px / STRIP_BIN_PX), Math.floor((s.width - 1) / STRIP_BIN_PX));
    bins.set(bin, (bins.get(bin) ?? 0) + 1);
  }
  return [...bins]
    .sort(([a], [b]) => a - b)
    .map(([bin, count]) => ({ x: bin * STRIP_BIN_PX, count }));
}

/** Room one strip label takes: "4000 av. n. è." at 10px. */
export const STRIP_LABEL_PX = 76;
/** The least gap between two strip labels. */
const STRIP_LABEL_GAP = 8;

/** A year written along the strip, its text anchored so it stays on the strip. */
export interface StripLabel {
  year: number;
  x: number;
  anchor: "start" | "middle" | "end";
}

/**
 * The years written along the strip: round as on the axis (`yearTicks`), as
 * many as fit its width. A year near an edge turns its label inwards rather
 * than running off, and a label that would run into the one before is left out.
 */
export function stripTicks(s: Strip): StripLabel[] {
  const half = STRIP_LABEL_PX / 2;
  const out: StripLabel[] = [];
  let end = -Infinity;
  for (const year of yearTicks(s.extent[0], s.extent[1], s.width)) {
    const x = stripX(year, s);
    const anchor = x - half < 0 ? "start" : x + half > s.width ? "end" : "middle";
    const left = anchor === "start" ? x : anchor === "end" ? x - STRIP_LABEL_PX : x - half;
    if (left < 0 || left + STRIP_LABEL_PX > s.width || left < end + STRIP_LABEL_GAP) continue;
    out.push({ year, x, anchor });
    end = left + STRIP_LABEL_PX;
  }
  return out;
}

/** The view, its width kept, centred on `year` as far as the limits let it. */
export function centreOn([from, to]: readonly [number, number], year: number): View {
  const half = (to - from) / 2;
  return clampView([year - half, year + half]);
}

/** A point mark, or several that fell too close to draw apart (PLAN §16). */
export interface Placed {
  key: string;
  /** The marks this stands for: one, unless it is a Cluster. */
  marks: Mark[];
  /** Plot x of the mark, or of a Cluster's centre. */
  x: number;
  /** Plot x of a span's end; null for a point or a Cluster. */
  x2: number | null;
  /** Label to draw, once collisions are resolved; null when it would overlap. */
  label: string | null;
  /** True when a point sits over a span on its own Lane, and must ride above it. */
  overSpan?: boolean;
}

/**
 * `data-runs-on` for a placed mark: "true" on a bar that runs on, nothing
 * otherwise. A Cluster never runs on, whatever its first member is.
 */
export function runsOnAttr(p: Placed): "true" | undefined {
  return p.marks.length === 1 && p.marks[0].runsOn ? "true" : undefined;
}

/** One stop of a span's fade: `offset` along the bar (0 to 1), and its opacity there. */
export interface FadeStop {
  offset: number;
  opacity: number;
}

/** Share of the bar an uncertain end fades over, from that end (ADR 0025). */
const FADE_SHARE: Record<Certainty, number> = { exact: 0, approximate: 0.15, guess: 0.4 };
/** Opacity at the very tip of an end: a guess starts lighter, so it dissolves. */
const FADE_TIP: Record<Certainty, number> = { exact: 1, approximate: 0.35, guess: 0.08 };
/** The solid core no fade may eat into, so a short bar stays visible and clickable. */
export const MIN_CORE_PX = 4;

/**
 * How a span's bar fades, as gradient stops left to right; null when both ends
 * are exact and the bar is simply solid. Each uncertain end fades over its
 * share of the bar; when the fades would leave less than MIN_CORE_PX solid,
 * they shrink together to leave it.
 */
export function spanFade(width: number, from: Certainty, to: Certainty): FadeStop[] | null {
  if (from === "exact" && to === "exact") return null;
  const w = Math.max(width, 0);
  const room = w > 0 ? Math.max(0, 1 - MIN_CORE_PX / w) : 0;
  const want = FADE_SHARE[from] + FADE_SHARE[to];
  const scale = want > room ? room / want : 1;
  const a = FADE_SHARE[from] * scale;
  const b = FADE_SHARE[to] * scale;
  return [
    { offset: 0, opacity: a > 0 ? FADE_TIP[from] : 1 },
    { offset: a, opacity: 1 },
    { offset: 1 - b, opacity: 1 },
    { offset: 1, opacity: b > 0 ? FADE_TIP[to] : 1 },
  ];
}

const RANK: Record<Certainty, number> = { exact: 0, approximate: 1, guess: 2 };

/** The weaker of two certainties: a mark's one-word certainty (`data-certainty`). */
export function leastCertain(a: Certainty, b: Certainty): Certainty {
  return RANK[a] >= RANK[b] ? a : b;
}

/** Points closer than this merge into one Cluster: a mark's diameter plus a gap. */
export const CLUSTER_PX = 14;

/**
 * Lay one Lane's marks out in plot space. Spans keep their width and never
 * Cluster, since the bar is the thing they show; points within CLUSTER_PX of
 * each other merge into one mark carrying a count.
 *
 * `right` is the plot's right edge, where a span that runs on ends.
 */
export function placeMarks(
  marks: Mark[],
  x: (year: number) => number,
  right: number,
): Placed[] {
  const isSpan = (m: Mark) => m.to != null || m.runsOn === true;
  const points = marks.filter((m) => !isSpan(m)).sort((a, b) => a.from - b.from);
  const out = [
    ...marks.filter(isSpan).map((m) => placeSpan(m, x, right)),
    ...clusterPoints(points, x),
  ];
  const bars = out.filter((p) => p.x2 != null);
  return out.map((p) =>
    p.x2 == null && bars.some((b) => p.x >= b.x - 2 && p.x <= (b.x2 as number) + 2)
      ? { ...p, overSpan: true }
      : p,
  );
}

/** A span's bar: to its end, or to `right` when it runs on. */
function placeSpan(m: Mark, x: (year: number) => number, right: number): Placed {
  return {
    key: m.key,
    marks: [m],
    x: x(m.from),
    // A span thinner than a point reads as a mark that lost its width.
    x2: Math.max(m.runsOn ? right : x(m.to as number), x(m.from) + 3),
    label: m.label,
  };
}

/** Points in year order, merged into Clusters where they fall within CLUSTER_PX. */
function clusterPoints(points: Mark[], x: (year: number) => number): Placed[] {
  const groups: Mark[][] = [];
  for (const m of points) {
    const group = groups[groups.length - 1];
    if (group && x(m.from) - x(group[group.length - 1].from) <= CLUSTER_PX) group.push(m);
    else groups.push([m]);
  }
  return groups.map((group) => {
    const xs = group.map((m) => x(m.from));
    return {
      key: group.length === 1 ? group[0].key : `cluster:${group[0].key}`,
      marks: group,
      x: (Math.min(...xs) + Math.max(...xs)) / 2,
      x2: null,
      label: group.length === 1 ? group[0].label : String(group.length),
    };
  });
}

/**
 * The faint line (or band, for a Span) an Event draws down through every Lane
 * below the Events Lane, so the reader sees what else stood at that moment.
 */
export interface EventLine {
  /** The Event mark's key: stable while the view pans. */
  key: string;
  /** The Event's document id. */
  doc: string;
  /** Plot x of the line, or of the band's start. */
  x: number;
  /** Plot x of the band's end; null for a line. */
  x2: number | null;
  /** The Event's certainty at each end: a band fades as its bar does. */
  fromCertainty: Certainty;
  toCertainty: Certainty;
}

/**
 * The Event lines for the Events Lane's placed marks. Derived from the very
 * marks the Lane draws, after filters, the Period and the cull, so the two
 * can never disagree; a Cluster gives one line per member, at its own Date.
 * `plot` is the plot's [left, right]: a line wholly outside it is dropped.
 */
export function eventLines(
  placed: Placed[],
  x: (year: number) => number,
  plot: [number, number],
): EventLine[] {
  const [left, right] = plot;
  const out: EventLine[] = [];
  for (const p of placed)
    for (const m of p.marks) {
      const line = {
        key: m.key,
        doc: m.doc.id,
        x: p.marks.length > 1 ? x(m.from) : p.x,
        x2: p.x2,
        fromCertainty: m.fromCertainty,
        toCertainty: m.toCertainty,
      };
      // Culled to the view like the marks: nothing is drawn only to be clipped.
      if ((line.x2 ?? line.x) >= left && line.x <= right) out.push(line);
    }
  return out;
}

/** What the pointer is on: a mark or Cluster, the Lane it sits on, and how it got there. */
export interface Emphasis {
  lane: string;
  /** `PointerEvent.pointerType`: only "mouse" hovers. */
  pointer: string;
  marks: { key: string }[];
}

/**
 * The keys of the Event lines to strengthen (PLAN §14): those of an Event mark
 * or Cluster on the Events Lane that a mouse is over, or whose card is open.
 * Touch and pen get none, and a Subject Lane's marks carry their own keys, not
 * line keys, so they light nothing. View state only, never remembered.
 */
export function emphasizedLines(on: (Emphasis | null)[]): Set<string> {
  const out = new Set<string>();
  for (const e of on)
    if (e && e.lane === "events" && e.pointer === "mouse")
      for (const m of e.marks) out.add(m.key);
  return out;
}

/** How much horizontal room a mark's own shape takes, label aside. */
function footprint(p: Placed): [number, number] {
  if (p.x2 != null) return [p.x, p.x2];
  const r = p.marks.length > 1 ? 9 : 6;
  return [p.x - r, p.x + r];
}

/**
 * Blank the labels that would overlap something already drawn: another label,
 * or any mark's own shape, so a Cluster's badge never lands on a neighbour's
 * text. Spans win over points and earlier wins over later, so which label
 * survives never depends on the order Properties sit in the frontmatter.
 */
export function resolveLabels(
  placed: Placed[],
  widthOf: (label: string) => number,
  /** Plot right edge; a label that would run past it is dropped rather than clipped. */
  right = Infinity,
  /** Where a span's label starts: after the bar by default, inside it for the mini. */
  spanLabelAt: (p: Placed) => number = (p) => (p.x2 as number) + 8,
): Placed[] {
  const order = [...placed]
    .map((p, i) => ({ p, i }))
    .sort((a, b) => {
      const span = (z: Placed) => (z.x2 != null ? 0 : 1);
      return span(a.p) - span(b.p) || a.p.x - b.p.x || a.i - b.i;
    });
  // Every mark holds its own ground before any label is placed.
  const taken: [number, number][] = placed.map(footprint);
  const kept = new Set<string>();
  for (const { p } of order) {
    if (p.label == null) continue;
    // A Cluster's count is drawn inside its circle, which it already owns.
    if (p.marks.length > 1) {
      kept.add(p.key);
      continue;
    }
    const start = p.x2 != null ? spanLabelAt(p) : p.x + 14;
    const box: [number, number] = [start, start + widthOf(p.label)];
    if (box[1] > right) continue;
    const own = footprint(p);
    // A mark never blocks its own label; a span may even carry it inside its bar.
    const clash = taken.some(
      ([a, b]) =>
        box[0] < b && a < box[1] && !(a === own[0] && b === own[1]),
    );
    if (clash) continue;
    taken.push(box);
    kept.add(p.key);
  }
  return placed.map((p) => (kept.has(p.key) ? p : { ...p, label: null }));
}

/**
 * What the Timeline's own filters currently restrict to (PLAN §16.2). Tags
 * are not here: they belong to the Period filter the Map shares (lib/period).
 */
export interface Filters {
  hiddenTypes: DocType[];
  props: string[];
  search: string;
  inView: boolean;
  /** Draw a faint line through every Lane at each Event shown: a display option, not a restriction. */
  eventLines: boolean;
  /**
   * Subjects whose Lane the user hid by hand, as document ids (the front-matter
   * ULID, so a rename keeps them hidden). Events are never hidden this way.
   */
  hiddenLanes: string[];
}

export const NO_FILTERS: Filters = {
  hiddenTypes: [],
  props: [],
  search: "",
  inView: true,
  eventLines: true,
  hiddenLanes: [],
};

/**
 * How many restrictions the user added; the viewport cull is a mode and Event
 * lines a display option, neither a restriction. Hidden Lanes count as one,
 * however many, so the badge stays small.
 */
export function activeCount(f: Filters): number {
  return (
    f.hiddenTypes.length +
    f.props.length +
    (f.search.trim() ? 1 : 0) +
    (f.hiddenLanes.length ? 1 : 0)
  );
}

/**
 * What Clear leaves: no restriction, hidden Lanes back, while the in-view mode
 * and Event lines (a mode and a display option) stay as the user set them.
 */
export function clearFilters(f: Filters): Filters {
  return { ...f, hiddenTypes: [], props: [], search: "", hiddenLanes: [] };
}

/**
 * Narrow the rows a Lane is built from. Property names filter *before* spans are
 * paired, so asking for `born` alone leaves a point rather than a `born`/`died`
 * bar (PLAN §16.2).
 */
export function filterRows(rows: DatedProperty[], f: Filters): DatedProperty[] {
  const hidden = new Set(f.hiddenTypes);
  const hiddenLanes = new Set(f.hiddenLanes);
  const wanted = new Set(f.props.map(fold));
  const needle = fold(f.search.trim());
  return rows.filter((r) => {
    if (hidden.has(r.doc.type)) return false;
    // A hidden Subject's Lane goes; the Events naming it stay on the Events
    // Lane and on other Subjects' Lanes, since those rows are the Event's own.
    // One shown only on its Characters' Lanes goes with theirs (`laneRule`).
    if (r.doc.type !== "event" && hiddenLanes.has(r.doc.id)) return false;
    if (wanted.size > 0 && !wanted.has(fold(r.name))) return false;
    if (needle && !fold(r.doc.title).includes(needle)) return false;
    return true;
  });
}

/** What the Timeline's Lanes are built from, before its own filters. */
export interface LaneInput {
  /** The Date rows the Period filter left (`filterByPeriod`), or every row. */
  rows: DatedProperty[];
  links: EventLink[];
  /** Each Event's Character count and overrule (`api.eventCharacters`). */
  characters: EventCharacters[];
  /** Every document: the Characters among them may get a Lane from Events alone. */
  docs: DocSummary[];
  eventsTitle: string;
  propertyLabel?: (name: string) => string;
}

/**
 * The Lane rule under the Timeline's filters (ADR 0028): a Character may get
 * a Lane from the Events shown only on its Lane unless its kind is turned off
 * or its Lane is hidden by hand. So an Event's own search, Tag, Date or Period
 * match brings its Character's Lane, though the Character does not match, and
 * never brings back a Lane hidden by hand.
 */
export function laneRule(input: LaneInput, f: Filters): LaneRule {
  const hidden = new Set(f.hiddenLanes);
  return {
    characters: input.characters,
    docs: f.hiddenTypes.includes("character")
      ? []
      : input.docs.filter((d) => d.type === "character" && !hidden.has(d.id)),
  };
}

/** The Lanes the Timeline's own filters leave, before the viewport cull. */
export function matchedLanes(input: LaneInput, f: Filters): Lane[] {
  return buildLanes(
    filterRows(input.rows, f),
    input.links,
    input.eventsTitle,
    input.propertyLabel,
    laneRule(input, f),
  );
}

/**
 * Which hidden Subjects' Lanes would show, given Lanes built (and culled) with
 * every other filter but nothing hidden: the empty state's "N matching Lanes
 * are hidden", and the ids its Show brings back.
 */
export function hiddenMatches(unhidden: Lane[], hiddenLanes: string[]): string[] {
  if (hiddenLanes.length === 0) return [];
  const hidden = new Set(hiddenLanes);
  return unhidden.filter((l) => hidden.has(l.id)).map((l) => l.id);
}

/**
 * The hidden Subjects as documents, sorted by title, for the Filter popover's
 * Hidden Lanes list. An id with no document (a deleted Subject) is skipped.
 */
export function hiddenLaneList(hiddenLanes: string[], docs: DocSummary[]): DocSummary[] {
  if (hiddenLanes.length === 0) return [];
  const byId = new Map(docs.map((d) => [d.id, d]));
  return hiddenLanes
    .map((id) => byId.get(id))
    .filter((d): d is DocSummary => d !== undefined)
    .sort((a, b) => a.title.localeCompare(b.title));
}

/**
 * Drop the Lanes the current view does not reach. Order is left alone, so a Lane
 * that survives never jumps past another while the view is panned.
 */
export function cullToView(lanes: Lane[], from: number, to: number): Lane[] {
  return lanes.filter((l) =>
    l.marks.some(
      (m) => m.from <= to && (m.runsOn ? Infinity : (m.to ?? m.from)) >= from,
    ),
  );
}

/** Every Date Property name in play, for the filter's chips. */
export function propertyNames(rows: DatedProperty[]): string[] {
  const seen = new Map<string, string>();
  for (const r of rows) if (r.date) seen.set(fold(r.name), r.name);
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}
