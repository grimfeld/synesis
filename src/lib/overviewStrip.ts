// The Overview strip (CONTEXT.md) and the written range: the pure maths the
// Timeline's strip draws and drags with, and the years on screen written out.
// The limits and the view maths they keep to are the Timeline's (`./timeline`).
import type { DatedProperty } from "./api";
import type { Period } from "./period";
import {
  clampView,
  formatYear,
  inLimits,
  MIN_VIEW_YEARS,
  panView,
  rangeEndOf,
  TIMELINE_LIMITS,
  type View,
  yearOf,
  yearTicks,
} from "./timeline";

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

/**
 * The stretches of the strip outside the Period (its ends in order), left
 * then right, cut to the strip; none when it covers the strip or is null. Its
 * last year counts whole, as in the filter.
 */
export function stripOutside(period: Period | null, s: Strip): { x: number; width: number }[] {
  const cut = (year: number) => Math.min(Math.max(stripX(year, s), 0), s.width);
  const a = period?.from == null ? 0 : cut(period.from);
  const b = period?.to == null ? s.width : cut(period.to + 1);
  return [
    { x: 0, width: a },
    { x: b, width: s.width - b },
  ].filter((r) => r.width > 0);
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
  // Too narrow for both edges and a middle: the inside moves it.
  if (inside && width < STRIP_EDGE_PX * 3) return "window";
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
 * cannot read, or one outside the drawing limits, has no mark. A range is
 * drawn over its years instead (`stripRanges`).
 */
export function stripMarks(rows: DatedProperty[], s: Strip): { x: number; count: number }[] {
  const bins = new Map<number, number>();
  for (const r of rows) {
    if (r.date == null || r.date.last_year != null) continue;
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

/** The narrowest a range is drawn on the strip, so its hatching shows. */
export const STRIP_RANGE_MIN_PX = 6;

/**
 * Where the Dates that are ranges (ADR 0036) lie on the strip: each from its
 * first year to the end of its last, cut to the drawing limits and the
 * strip, never thinner than `STRIP_RANGE_MIN_PX`; ranges that overlap there
 * are one stretch. Left to right, from the rows before any filter.
 */
export function stripRanges(rows: DatedProperty[], s: Strip): { x: number; width: number }[] {
  const [lo, hi] = TIMELINE_LIMITS;
  const spans: [number, number][] = [];
  for (const r of rows) {
    if (r.date == null) continue;
    const end = rangeEndOf(r.date);
    if (end == null) continue;
    const from = yearOf(r.date);
    if (from > hi || end < lo) continue;
    const a = Math.max(stripX(Math.max(from, lo), s), 0);
    const b = Math.min(stripX(Math.min(end, hi), s), s.width);
    if (b < 0 || a > s.width) continue;
    const left = Math.min(a, Math.max(s.width - STRIP_RANGE_MIN_PX, 0));
    spans.push([left, Math.max(b, left + STRIP_RANGE_MIN_PX)]);
  }
  spans.sort((p, q) => p[0] - q[0]);
  const out: { x: number; width: number }[] = [];
  let cur: [number, number] | null = null;
  for (const sp of spans) {
    if (cur && sp[0] <= cur[1]) cur[1] = Math.max(cur[1], sp[1]);
    else {
      if (cur) out.push({ x: cur[0], width: cur[1] - cur[0] });
      cur = [sp[0], sp[1]];
    }
  }
  if (cur) out.push({ x: cur[0], width: cur[1] - cur[0] });
  return out;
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
