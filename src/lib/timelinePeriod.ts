// The Period and the Timeline's view (PLAN §51): the years on screen for a
// Period, and the Period for the years on screen.
import { ordered, type Period } from "./period";
import { clampView, TIMELINE_LIMITS, type View } from "./timeline";

/** The margin each side of a Period: a share of it, and at least a few years. */
const MARGIN = 0.05;
const MIN_MARGIN_YEARS = 5;

/**
 * The view showing a Period, with a margin at each end given. An open end is
 * the end of the Overview strip (`extent`), or the year given when the strip
 * ends before it. Only what lies inside the drawing limits is shown.
 */
export function periodView(period: Period, extent: View): View {
  const [lo, hi] = TIMELINE_LIMITS;
  const inside = (y: number) => Math.min(Math.max(y, lo), hi);
  const p = ordered(period);
  const from = inside(p?.from ?? Math.min(extent[0], p?.to ?? Infinity));
  const to = inside(p?.to ?? Math.max(extent[1], from));
  const margin = Math.max((to - from) * MARGIN, MIN_MARGIN_YEARS);
  // An open end already at the strip's end needs no margin past it.
  const left = p?.from == null && from === extent[0] ? from : from - margin;
  const right = p?.to == null && to === extent[1] ? to : to + margin;
  return clampView([inside(left), inside(right)]);
}

/** The Period of the years on screen: whole years, rounded as they are written (`formatYear`). */
export function periodOfView([from, to]: readonly [number, number]): Period {
  // `+ 0` turns -0, which rounding a year just before 1 BCE gives, into 0.
  return { from: Math.round(from) + 0, to: Math.round(to) + 0 };
}

/** Whether two Periods keep the same years, whichever end was typed first. */
export function samePeriod(a: Period | null, b: Period | null): boolean {
  const [p, q] = [ordered(a), ordered(b)];
  return p?.from === q?.from && p?.to === q?.to;
}
