// Character↔Place ties as a Hub lists them (CONTEXT.md, Character): the
// engine answers one tie per source, the Hub shows one row per Character on a
// Place's page, or per Place on a Character's, with every way it holds.
import type { DocSummary, PlaceTie } from "./api";
import { splitFrontmatter } from "./frontmatter";
import type { NameIndex } from "./names";
import { addTie, readTies, removeTiesTo, tieEntry, type TieProperty } from "./tieList";

export interface HubTie {
  /** The Character on a Place's Hub, the Place on a Character's. */
  other: DocSummary;
  /** Named in the Character's own `places`: holds for their whole life. */
  lifelong: boolean;
  /** Events naming both, each holding for its own time, in the engine's order. */
  events: DocSummary[];
}

/**
 * What the Hub's ties answer for page `doc` depends on, as a `useQuery` key:
 * its mtime and its own saved `places`. A Character's own Hub writes their
 * `places` through the live document, whose save announces no change to the
 * queries, and the web build's in-memory files may keep the same mtime, so
 * the saved `places` themselves are part of the key. A save of the body alone
 * leaves it as it was.
 */
export function hubTiesKey(doc: { summary: Pick<DocSummary, "id" | "mtime">; text: string }): unknown[] {
  return [doc.summary.id, doc.summary.mtime, readTies(splitFrontmatter(doc.text).fm, PLACES)];
}

/** The ties touching `id`, merged by the other side, in first-seen order. */
export function hubTies(ties: PlaceTie[], id: string): HubTie[] {
  const rows = new Map<string, HubTie>();
  for (const t of ties) {
    const other =
      t.character.id === id ? t.place : t.place.id === id ? t.character : null;
    if (!other) continue;
    let row = rows.get(other.id);
    if (!row) {
      row = { other, lifelong: false, events: [] };
      rows.set(other.id, row);
    }
    if (t.event) {
      if (!row.events.some((e) => e.id === t.event!.id)) row.events.push(t.event);
    } else {
      row.lifelong = true;
    }
  }
  return [...rows.values()];
}

/**
 * Whether a row's × shows (spec #363): only a tie named in the Character's
 * own `places` is taken out from a Character's or a Place's Hub. A tie that
 * holds only through Events has no ×: it is changed on those Events.
 */
export function hubTieRemovable(row: HubTie): boolean {
  return row.lifelong;
}

/** The Property a Character names their Places in, and how it is written. */
const PLACES = "places";
const PLACES_TIE: TieProperty = { key: PLACES, type: "place", shape: { list: true } };

/**
 * A Character's front matter `fm` with `place` added to their `places`,
 * linked as `tieEntry` links it; `null` when `places` cannot be read back.
 */
export function withPlace(fm: string, place: DocSummary, docs: DocSummary[]): string | null {
  return addTie(fm, PLACES, tieEntry(place, docs), PLACES_TIE.shape);
}

/**
 * A Character's front matter `fm` without every `places` entry naming the
 * Place `placeId` (by path, title or Alias, as the engine resolves it); the
 * other entries stay as written (`removeTiesTo`). `null` when `places`
 * cannot be read back: nothing is written then, not even in part.
 */
export function withoutPlace(
  fm: string,
  placeId: string,
  docs: DocSummary[],
  names?: NameIndex,
): string | null {
  return removeTiesTo(fm, PLACES_TIE, placeId, docs, names);
}
