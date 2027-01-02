// A Timeline card on a Dashboard (spec #628, ticket #632): its own filters,
// kept in the Dashboard's cards file as the card's `choices`, and the rule
// for which Subjects and Events it shows. The main Timeline's filters (the
// Period, Places and Tags it shares with the Map, its Kinds, Dates and title)
// plus Characters; never what is hidden by hand on the main Timeline, nor its
// display options.
//
// Unlike the main views, where nothing chosen means everything, nothing
// chosen shows nothing, and any one choice is enough (a Period alone too).
// Different kinds must all match; several choices of one kind mean any. A
// Character shows their life, their other Dates and every Event that names
// them, whether or not that Event is on everyone's Timeline: the Lanes drawn
// from the rows this rule keeps put those Events on the Character's row
// (ADR 0028, ADR 0034), so the rule only keeps the rows.
import type { DatedProperty, DocSummary, DocType, EventCharacters, EventLink, PlaceTie, RegionMember } from "./api";
import { filterByPeriod, itemsOf, ordered, tiesOf, type Period } from "./period";
import { NO_FILTERS, type Filters } from "./timeline";
import { TIMELINE_TYPES } from "./timelineFilters";

/** A Timeline card's filters, as its `choices` hold them. */
export interface DashboardTimelineFilters {
  period: Period | null;
  /** Place ids, any of them: the Places, and who and what is tied to one in the Period (the shared rule). */
  places: string[];
  /** The Tags, by name, any of them (the shared Tag rule). */
  tags: string[];
  /** The kinds of Subject shown, any of them. */
  kinds: DocType[];
  /** The Date names shown (`born`, `start`…), any of them. */
  dates: string[];
  /** What a title holds, accents and case folded. */
  search: string;
  /** Characters whose life, other Dates and Events show, by id. */
  characters: string[];
}

export const NO_DASHBOARD_TIMELINE_FILTERS: DashboardTimelineFilters = {
  period: null,
  places: [],
  tags: [],
  kinds: [],
  dates: [],
  search: "",
  characters: [],
};

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const year = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** A card's filters from its `choices`, whatever a newer app or a hand edit left there. */
export function dashboardTimelineFiltersOf(choices: Record<string, unknown> | undefined): DashboardTimelineFilters {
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
    kinds: strings(c.kinds).filter((k): k is DocType => (TIMELINE_TYPES as string[]).includes(k)),
    dates: strings(c.dates),
    search: typeof c.search === "string" ? c.search : "",
    characters: strings(c.characters),
  };
}

/** Whether anything is chosen: a card with nothing chosen is not set up. */
export function anyTimelineChosen(f: DashboardTimelineFilters): boolean {
  return (
    ordered(f.period) != null ||
    f.places.length + f.tags.length + f.kinds.length + f.dates.length + f.characters.length > 0 ||
    f.search.trim() !== ""
  );
}

export interface DashboardTimelineInput {
  filters: DashboardTimelineFilters;
  /** Every Date row the Timeline draws from (`fetchTimelineData`). */
  rows: DatedProperty[];
  links: EventLink[];
  /** Each Event's Character count and overrule (`api.eventCharacters`). */
  characters: EventCharacters[];
  /** Every document: the undated Characters, Events and Places the Period, Places and Tags weigh. */
  docs: DocSummary[];
  placeTies: PlaceTie[];
  /** The Places inside each region's Border. */
  members: RegionMember[];
  /** The Tags each document carries, as far as the chosen Tags go (`useTagsByDoc`). */
  tagsByDoc: Map<string, string[]>;
}

export interface DashboardTimelineMatch {
  /** The Date rows the card's Lanes are built from. */
  rows: DatedProperty[];
  /** The Timeline's own filters that finish the rule when the Lanes are built (`matchedLanes`): Kinds, Dates, title; nothing hidden by hand. */
  filters: Filters;
}

export function dashboardTimelineMatch(input: DashboardTimelineInput): DashboardTimelineMatch {
  const f = input.filters;
  const filters: Filters = {
    ...NO_FILTERS,
    // The kinds not chosen are hidden, as the main Timeline's Kinds hide them;
    // but a chosen Character's row stays, to carry the Events naming them alone.
    hiddenTypes:
      f.kinds.length === 0
        ? []
        : TIMELINE_TYPES.filter((k) => !f.kinds.includes(k) && !(k === "character" && f.characters.length > 0)),
    props: f.dates,
    search: f.search,
  };
  if (!anyTimelineChosen(f)) return { rows: [], filters };
  let rows = f.kinds.length === 0 ? input.rows : input.rows.filter((r) => f.kinds.includes(r.doc.type));
  // The Period, Places and Tags: the rule the main Timeline and the Map share,
  // per document, undated Characters, Events and Places weighed too.
  if (ordered(f.period) != null || f.places.length + f.tags.length > 0) {
    const undated = input.docs.filter((d) => d.type === "character" || d.type === "event" || d.type === "place");
    const items = itemsOf(rows, undated, input.tagsByDoc);
    const { visible } = filterByPeriod(
      items,
      { period: f.period, places: f.places, tags: f.tags },
      tiesOf(input.placeTies, input.links),
      input.members,
    );
    const keep = new Set(visible.map((it) => it.doc.id));
    rows = rows.filter((r) => keep.has(r.doc.id));
  }
  // The Characters, any of them: their own Dates, and every Event naming one.
  if (f.characters.length > 0) {
    const chosen = new Set(f.characters);
    const theirs = new Set(chosen);
    for (const l of input.links) if (chosen.has(l.subject)) theirs.add(l.event);
    rows = rows.filter((r) => theirs.has(r.doc.id));
  }
  return { rows, filters };
}
