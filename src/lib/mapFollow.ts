// Following on the Map (spec #544): one panel takes the reader from step to
// step of a story told in Places. A Journey is the first such story; a
// Character's (#415) comes next, so the panel is fed a list of steps and
// knows nothing of where they came from. Kept pure so it is tested once
// (`test:unit`), as `src/lib/map.ts` is.
import type { Dict } from "@/i18n/en";
import type { DatedProperty, DistanceUnit, DocSummary, EventLink, StopStatus } from "./api";
import { heightLine } from "./mapCard";
import { yearOf } from "./timeline";
import type { LatLon, MapFilters } from "./map";

/**
 * What the Map follows (the Journey, by id), the step it is on, and what
 * closing the panel puts back: the Map's filters and the view as they were
 * when following began. Not the Period, which the Timeline shares and
 * following never changes.
 */
export interface MapFollow {
  journey: string;
  /** The index of the current step. */
  at: number;
  before: {
    filters: MapFilters;
    /** The Map's centre and zoom, or null when it had none yet. */
    view: { center: LatLon; zoom: number } | null;
  };
}

/** One step of what is followed: a Stop of a Journey, in its turn. */
export interface FollowStep {
  /** Unique in the list: a Place visited twice is two steps. */
  key: string;
  /** 1-based position in the whole story, steps with no position included. */
  n: number;
  /** The Place's id, or null when no page answers the link. */
  place: string | null;
  /** The Place's title, else the link as written. */
  title: string;
  /** Where the Map goes for it, or null when it cannot be drawn. */
  at: LatLon | null;
  /** Why it cannot be drawn, when it cannot (`ok` when it can). */
  status: StopStatus;
}

/** What a step is made from: a Journey's Stop (`JourneyStop`). */
interface StopOf {
  target: string;
  status: StopStatus;
  doc: { id: string; title: string; lat: number | null; lon: number | null } | null;
}

/**
 * Every Stop of a Journey in travel order, drawable or not: a Stop with no
 * position stays in the list, so the numbers match the ones on the pins
 * (`routePoints`) and the reader is told what is missing.
 */
export function journeySteps(stops: StopOf[]): FollowStep[] {
  return stops.map((s, i) => {
    const d = s.doc;
    const at: LatLon | null = s.status === "ok" && d && d.lat != null && d.lon != null ? [d.lat, d.lon] : null;
    return {
      key: `${i}:${d?.id ?? s.target}`,
      n: i + 1,
      place: d?.id ?? null,
      title: d?.title ?? s.target,
      at,
      status: s.status,
    };
  });
}

/**
 * The step a key moves to from step `i` of `count`, or null when it moves
 * nowhere: Left and Up go back, Right and Down go on, Home and End go to the
 * first and the last. Never before the first nor past the last.
 */
export function stepAfterKey(key: string, i: number, count: number): number | null {
  const to =
    key === "ArrowLeft" || key === "ArrowUp"
      ? i - 1
      : key === "ArrowRight" || key === "ArrowDown"
        ? i + 1
        : key === "Home"
          ? 0
          : key === "End"
            ? count - 1
            : null;
  return to == null || to < 0 || to >= count || to === i ? null : to;
}

export type { DistanceUnit };

/** The setting as saved, else kilometres: an older settings file has none. */
export function distanceUnitOf(raw: string | null | undefined): DistanceUnit {
  return raw === "miles" ? "miles" : "kilometres";
}

/** The Earth's mean radius, in kilometres. */
const EARTH_KM = 6371;

/**
 * The straight-line distance between two positions over the Earth's surface
 * (the great circle), in kilometres: never a road or a walk, which would be a
 * guess (spec #544).
 */
export function distanceKm([lat1, lon1]: LatLon, [lat2, lon2]: LatLon): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Kilometres in the unit chosen. */
export function inUnit(km: number, unit: DistanceUnit): number {
  return unit === "miles" ? km / 1.609344 : km;
}

/** A distance said in the unit chosen: "344 km", "213 mi"; `amount` already in that unit and rounded. */
export function distanceText(t: Dict, num: (n: number) => string, amount: number, unit: DistanceUnit): string {
  return (unit === "miles" ? t.map_follow_mi : t.map_follow_km)(num(amount));
}

/** How much higher or lower one point stands than another. */
export interface HeightDifference {
  way: "higher" | "lower" | "level";
  /** Whole metres, rounded as the card rounds a height; 0 when level. */
  metres: number;
}

/**
 * The difference in height, in metres up (negative: down), as the Map says
 * it when measuring and when following: null when not known, else rounded as
 * the card rounds a height, to ten metres, to the metre on low ground.
 */
export function heightDifference(diff: number | null): HeightDifference | null {
  if (diff == null) return null;
  const d = Math.round(diff);
  const metres = heightLine(d)?.metres ?? 0;
  return { way: metres === 0 ? "level" : d > 0 ? "higher" : "lower", metres };
}

/** How a step was reached: from which step, how far, and how much higher. */
export interface StepLeg {
  /** The index of the step it is counted from: the last one before with a position. */
  from: number;
  km: number;
  /** Counted past one or more steps that cannot be drawn. */
  past: boolean;
  /** Metres up (negative: down) from that step, or null when a height is not known. */
  climb: number | null;
}

/**
 * Each step's leg, or null where there is none: the first step with a
 * position, and every step without one. A step after one that cannot be
 * drawn is counted from the last that can, and says so (`past`). `heights`
 * are the steps' heights in metres, by index, null where not known.
 */
export function stepLegs(steps: FollowStep[], heights: (number | null)[]): (StepLeg | null)[] {
  let last = -1;
  return steps.map((st, i) => {
    if (!st.at) return null;
    const from = last;
    last = i;
    if (from < 0) return null;
    const a = heights[from];
    const b = heights[i];
    return {
      from,
      km: distanceKm(steps[from].at!, st.at),
      past: from < i - 1,
      climb: a == null || b == null ? null : b - a,
    };
  });
}

/** An Event at a step's Place, and whether it names one of the Characters followed. */
export interface StepEvent {
  doc: DocSummary;
  names: boolean;
}

export interface StepEventsInput {
  /** The Journey's id: its Dates are read from `rows`. */
  journey: string;
  /** The ids of the Characters it names (`Journey.characters`). */
  characters: string[];
  links: EventLink[];
  /** Every Date row the Vault holds (`api.timeline()`). */
  rows: DatedProperty[];
  docs: Map<string, DocSummary>;
}

/**
 * The Events at each Place of a Journey, by Place id (spec #544): those its
 * `place` names that fall in the Journey's Dates (in whole years: "52 CE" is
 * all of 52) or name one of its Characters. Those naming its Characters come
 * first, then the others of its years, each group in date order, undated
 * last. A Period takes none out: following shows the whole story.
 */
export function stepEvents(i: StepEventsInput): Map<string, StepEvent[]> {
  // Each document's whole years, and where an Event sorts: its `start`, else its `end`.
  const years = new Map<string, { from: number; to: number; start?: number; end?: number }>();
  for (const r of i.rows) {
    if (!r.date) continue;
    const y = yearOf(r.date);
    const had = years.get(r.doc.id) ?? { from: Math.floor(y), to: Math.floor(y) };
    had.from = Math.min(had.from, Math.floor(y));
    had.to = Math.max(had.to, Math.floor(y));
    if (r.name === "start") had.start = y;
    if (r.name === "end") had.end = y;
    years.set(r.doc.id, had);
  }
  const span = years.get(i.journey) ?? null;
  const who = new Set(i.characters);
  const naming = new Set(i.links.filter((l) => l.tie === "character" && who.has(l.subject)).map((l) => l.event));
  const out = new Map<string, StepEvent[]>();
  for (const l of i.links) {
    if (l.tie !== "place") continue;
    const doc = i.docs.get(l.event);
    if (doc?.type !== "event") continue;
    const names = naming.has(doc.id);
    const own = years.get(doc.id);
    const inYears = !!span && !!own && own.from <= span.to && own.to >= span.from;
    if (!names && !inYears) continue;
    const list = out.get(l.subject) ?? [];
    if (!list.some((e) => e.doc.id === doc.id)) list.push({ doc, names });
    out.set(l.subject, list);
  }
  const sortYear = (e: StepEvent) => {
    const y = years.get(e.doc.id);
    return y?.start ?? y?.end ?? Infinity;
  };
  for (const list of out.values())
    list.sort((a, b) => Number(b.names) - Number(a.names) || sortYear(a) - sortYear(b) || a.doc.title.localeCompare(b.doc.title));
  return out;
}
