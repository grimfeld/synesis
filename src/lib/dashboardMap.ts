// A Map card on a Dashboard (spec #627, ticket #629): its own filters, kept
// in the Dashboard's cards file as the card's `choices`, and the rule for
// which Places it shows. The main Map's filters (Period, Places, Tags, Books,
// Only Places something mentions, Journeys) plus Characters; the map type and
// the pin colours are the main Map's, never a card's.
//
// Unlike the main views, where nothing chosen means everything, nothing
// chosen shows nothing, and any one choice is enough (a Period alone too).
// Different kinds must all match; several choices of one kind mean any. A
// Journey shows its whole route and every Stop whatever the rest say. Places
// picked one by one stay exactly those (no Place inside a picked region). A
// Character shows the Places Show on map draws for them (`characterSteps`),
// as pins with no line; with a Period, only the ties that hold in it. The
// same rule gives everything a card draws: its Places, its Journeys, its
// regions with a Border and no pin, and its Event marks (`DashboardMapMatch`),
// so the Map reads them in card mode rather than its own filters.
import type { DatedProperty, DocSummary, EventLink, Journey, PlaceTie, RegionMember } from "./api";
import { filterPlaces, NO_MAP_FILTERS, restoreMapView, routePoints, type MapCamera, type PlaceFacts } from "./map";
import { characterPlaceIds, characterSteps } from "./mapFollow";
import { mapInPeriod, type EventMark } from "./mapPeriod";
import { ordered, overlaps, spanOf, type Period } from "./period";
import { lastYearOf, yearOf } from "./timeline";

/** A Map card's filters, as its `choices` hold them. */
export interface DashboardMapFilters {
  period: Period | null;
  /** Place ids, picked one by one: exactly these. */
  places: string[];
  /** The Tags, by name, any of them (the shared Tag rule: a Place, or who is tied to it). */
  tags: string[];
  /** Book numbers a Place is mentioned in, any of them. */
  books: number[];
  mentionedOnly: boolean;
  /** Journeys drawn whole, by id. */
  journeys: string[];
  /** Characters whose Places show, by id. */
  characters: string[];
}

export const NO_DASHBOARD_MAP_FILTERS: DashboardMapFilters = {
  period: null,
  places: [],
  tags: [],
  books: [],
  mentionedOnly: false,
  journeys: [],
  characters: [],
};

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const year = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** A card's filters from its `choices`, whatever a newer app or a hand edit left there. */
export function dashboardMapFiltersOf(choices: Record<string, unknown> | undefined): DashboardMapFilters {
  const c = choices ?? {};
  const p = c.period;
  const period =
    p && typeof p === "object" && !Array.isArray(p)
      ? { from: year((p as Record<string, unknown>).from), to: year((p as Record<string, unknown>).to) }
      : null;
  return {
    period: period && (period.from != null || period.to != null) ? period : null,
    places: strings(c.places),
    tags: strings(c.tags),
    books: Array.isArray(c.books) ? c.books.filter((x): x is number => typeof x === "number" && Number.isInteger(x)) : [],
    mentionedOnly: c.mentionedOnly === true,
    journeys: strings(c.journeys),
    characters: strings(c.characters),
  };
}

/**
 * The view set for a card in Edit (`choices.view`, centre as latitude then
 * longitude, as the main Map keeps its own), or null: the card opens with
 * everything it shows in view. Never one of its filters.
 */
export function dashboardMapViewOf(choices: Record<string, unknown> | undefined): MapCamera | null {
  return restoreMapView(choices?.view);
}

/** Whether anything is chosen: a card with nothing chosen is not set up. */
export function anyChosen(f: DashboardMapFilters): boolean {
  return (
    ordered(f.period) != null ||
    f.places.length + f.tags.length + f.books.length + f.journeys.length + f.characters.length > 0 ||
    f.mentionedOnly
  );
}

export interface DashboardMapInput {
  filters: DashboardMapFilters;
  /** Every Place the Map can draw. */
  places: DocSummary[];
  /** Regions with a Border and no pin (no coordinates): their Border and name are drawn instead. */
  regions?: DocSummary[];
  journeys: Journey[];
  facts: PlaceFacts;
  /** What the Period and the Tags weigh, as the main Map gives `mapInPeriod`. */
  events?: DocSummary[];
  characters?: DocSummary[];
  rows?: DatedProperty[];
  eventLinks?: EventLink[];
  placeTies?: PlaceTie[];
  regionMembers?: RegionMember[];
  tagsByDoc?: Map<string, string[]>;
}

export interface DashboardMapMatch {
  /** The Places drawn: those every kind chosen keeps, and the drawn Journeys' Stops. */
  places: DocSummary[];
  /** The Journeys drawn whole. */
  journeys: Journey[];
  /**
   * The regions with a Border and no pin drawn: only those its Places, Period
   * or Tags keep, and that every other kind chosen keeps too.
   */
  regions: DocSummary[];
  /** The Event marks, at the Places drawn: only with a Period, as on the main Map. */
  events: EventMark[];
  /** The chosen Characters with no Place that can be drawn, by id. */
  placeless: string[];
}

/** Whether a Character's tie to a Place holds in the Period (`tiesOf`'s rule). */
function tieHolds(t: PlaceTie, p: Period | null, lifeOf: (id: string) => ReturnType<typeof spanOf>): boolean {
  if (!p) return true;
  if (t.kind === "places") {
    const life = lifeOf(t.character.id);
    return !!life && overlaps(life, p);
  }
  const a = t.start ?? t.end;
  const b = t.end ?? t.start;
  return !!a && !!b && overlaps({ from: yearOf(a), to: lastYearOf(b) }, p);
}

export function dashboardMapMatch(input: DashboardMapInput): DashboardMapMatch {
  const f = input.filters;
  const period = ordered(f.period);
  const ties = input.placeTies ?? [];
  const rows = input.rows ?? [];

  const journeys = input.journeys.filter((j) => f.journeys.includes(j.doc.id));
  const stops = new Set(journeys.flatMap((j) => routePoints(j.stops).map((pt) => pt.id)));

  // Each Character's Places, as Show on map takes them, and those with none.
  const placeless: string[] = [];
  let byCharacters: Set<string> | null = null;
  if (f.characters.length > 0) {
    byCharacters = new Set();
    const lifeOf = (id: string) => spanOf("character", rows.filter((r) => r.doc.id === id));
    for (const id of f.characters) {
      const drawable = characterPlaceIds(characterSteps(ties, id));
      if (drawable.length === 0) placeless.push(id);
      const held = new Set(ties.filter((t) => t.character.id === id && tieHolds(t, period, lifeOf)).map((t) => t.place.id));
      for (const place of drawable) if (held.has(place)) byCharacters.add(place);
    }
  }

  const browsing =
    period != null || f.tags.length + f.places.length + f.books.length > 0 || f.mentionedOnly || byCharacters != null;
  // A region with no pin has no Book, mention or Character to be chosen by: it
  // is kept only where its Places, Period or Tags keep it.
  const regionsChosen = period != null || f.tags.length + f.places.length > 0;
  let kept: DocSummary[] = [];
  let regions: DocSummary[] = [];
  let events: EventMark[] = [];
  if (browsing) {
    kept = input.places;
    regions = regionsChosen ? (input.regions ?? []) : [];
    if (period != null || f.tags.length > 0) {
      const inPeriod = mapInPeriod({
        places: kept,
        regions,
        journeys: [],
        events: input.events ?? [],
        characters: input.characters ?? [],
        rows,
        eventLinks: input.eventLinks ?? [],
        placeTies: ties,
        regionMembers: input.regionMembers ?? [],
        period,
        tags: f.tags,
        tagsByDoc: input.tagsByDoc,
      });
      kept = inPeriod.places;
      regions = inPeriod.regions;
      events = inPeriod.events;
    }
    const others = (docs: DocSummary[]) => {
      let out = docs;
      if (f.places.length > 0) {
        const picked = new Set(f.places);
        out = out.filter((p) => picked.has(p.id));
      }
      out = filterPlaces(out, { ...NO_MAP_FILTERS, books: f.books, mentionedOnly: f.mentionedOnly }, input.facts);
      if (byCharacters) {
        const theirs = byCharacters;
        out = out.filter((p) => theirs.has(p.id));
      }
      return out;
    };
    kept = others(kept);
    regions = others(regions);
  }

  const shown = new Set(kept.map((p) => p.id));
  const places = [...kept, ...input.places.filter((p) => stops.has(p.id) && !shown.has(p.id))];
  const drawn = new Set(places.map((p) => p.id));
  return { places, journeys, regions, events: events.filter((m) => drawn.has(m.place)), placeless };
}
