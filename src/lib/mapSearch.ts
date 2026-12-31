// The Map's search (spec #534): the Places whose title or an Alias holds what
// was typed, best first, and what the Map makes of each. Like the Timeline's
// (lib/timelineSearch) it hides nothing; only "Show only matches" sets the
// title filter (`MapFilters.search`), which keeps what is found by title.
import type { DocSummary, NameEntry } from "./api";
import { fold } from "./names";
import { rank } from "./timelineSearch";

/** A Place found, and the Alias it was found by (null: by its title). */
export interface PlaceMatch {
  doc: DocSummary;
  alias: string | null;
}

const byTitle = new Intl.Collator();

/**
 * Every Place in `docs` whose title or one of whose Aliases (in `names`) holds
 * `q`, accent- and case-folded, each once by its best name: a name starting
 * with the text, then a word starting with it, then anywhere; at the same
 * rank, by title before by Alias, then by title.
 */
export function searchPlaces(docs: DocSummary[], names: NameEntry[], q: string): PlaceMatch[] {
  const needle = fold(q.trim());
  if (!needle) return [];
  const best = new Map<string, { m: PlaceMatch; rank: number }>();
  const offer = (doc: DocSummary, name: string, alias: string | null) => {
    const f = fold(name);
    if (!f.includes(needle)) return;
    // By title first, then by Alias, so an Alias wins only by a better rank.
    const r = rank(f, needle) + (alias === null ? 0 : 0.5);
    const was = best.get(doc.id);
    if (!was || r < was.rank) best.set(doc.id, { m: { doc, alias }, rank: r });
  };
  const places = new Map<string, DocSummary>();
  for (const d of docs) {
    if (d.type !== "place") continue;
    places.set(d.id, d);
    offer(d, d.title, null);
  }
  for (const e of names) {
    const d = e.alias ? places.get(e.id) : undefined;
    if (d) offer(d, e.name, e.name);
  }
  return [...best.values()]
    .sort((a, b) => a.rank - b.rank || byTitle.compare(a.m.doc.title, b.m.doc.title))
    .map((x) => x.m);
}

/**
 * - `shown`: on the Map now.
 * - `filtered`: it has a position or a Border, but the filters (or the Period) leave it out.
 * - `unplaced`: neither: choosing it opens its Hub.
 */
export type MapMatchState = "shown" | "filtered" | "unplaced";

export function mapMatchState(
  doc: DocSummary,
  f: {
    /** The Places the Map draws now, by pin or by their Border's name. */
    drawn: Set<string>;
    /** The Places with no position and a Border the Map can draw. */
    bordered: Set<string>;
  },
): MapMatchState {
  if (f.drawn.has(doc.id)) return "shown";
  return (doc.lat != null && doc.lon != null) || f.bordered.has(doc.id) ? "filtered" : "unplaced";
}
