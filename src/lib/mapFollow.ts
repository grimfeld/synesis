// Following on the Map (spec #544): one panel takes the reader from step to
// step of a story told in Places. A Journey is the first such story; a
// Character's (#415) comes next, so the panel is fed a list of steps and
// knows nothing of where they came from. Kept pure so it is tested once
// (`test:unit`), as `src/lib/map.ts` is.
import type { StopStatus } from "./api";
import type { LatLon, MapFilters } from "./map";
import type { PeriodFilter } from "./period";

/**
 * What the Map follows (the Journey, by id), the step it is on, and what
 * closing the panel puts back: the filters, the Period and the view as they
 * were when following began.
 */
export interface MapFollow {
  journey: string;
  /** The index of the current step. */
  at: number;
  before: {
    filters: MapFilters;
    period: PeriodFilter;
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
