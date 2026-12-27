// Character↔Place ties as a Hub lists them (CONTEXT.md, Character): the
// engine answers one tie per source, the Hub shows one row per Character on a
// Place's page, or per Place on a Character's, with every way it holds.
import type { DocSummary, PlaceTie } from "./api";
import { setField } from "./frontmatter";
import type { NameIndex } from "./names";
import { addTie, readTies, removeTiesTo, tieEntry, tieRows, type TieProperty } from "./tieList";

/** Born or died there (`born_place` / `died_place`), at the Date as written. */
export interface LifeTie {
  kind: "born" | "died";
  /** The `born` / `died` Date as written; null when there is none. */
  date: string | null;
}

export interface HubTie {
  /** The Character on a Place's Hub, the Place on a Character's. */
  other: DocSummary;
  /** Named in the Character's own `places`: holds for their whole life. */
  lifelong: boolean;
  /** Born there, then died there, each at its Date. */
  life: LifeTie[];
  /** Events naming both, each holding for its own time, in the engine's order. */
  events: DocSummary[];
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
      row = { other, lifelong: false, life: [], events: [] };
      rows.set(other.id, row);
    }
    if (t.kind === "event" && t.event) {
      if (!row.events.some((e) => e.id === t.event!.id)) row.events.push(t.event);
    } else if (t.kind === "born" || t.kind === "died") {
      row.life.push({ kind: t.kind, date: t.date });
    } else {
      row.lifelong = true;
    }
  }
  return [...rows.values()];
}

/**
 * Whether a row's × shows (spec #363): only a tie named in the Character's
 * own `places` is taken out from a Character's or a Place's Hub. A tie that
 * holds only through Events has no ×: it is changed on those Events; nor has
 * one that holds only by a birth or a death: that is changed in the Dates row.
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

/** Where a Character was born and where they died: link Properties, a Tie each. */
export const LIFE_PLACES = ["born_place", "died_place"] as const;

/**
 * What a Character's Hub does with `born_place` and `died_place` in its
 * Properties: `leftOut` when the value is one link to a Place (as the engine
 * resolves it, an Alias too) and reads back in both the live front matter
 * `live` and the saved one `saved`, since it is shown beside its Date then;
 * `hinted` otherwise, shown as written with a hint and still editable. A
 * Property the page does not hold is in neither.
 */
export function lifePlacesInProperties(
  live: string,
  saved: string,
  docs: DocSummary[],
  names?: NameIndex,
): { leftOut: string[]; hinted: string[] } {
  const leftOut: string[] = [];
  const hinted: string[] = [];
  for (const key of LIFE_PLACES) {
    const read = readTies(live, key);
    if (read.readable && read.entries.length === 0) continue;
    const isPlace =
      read.readable &&
      readTies(saved, key).readable &&
      read.entries.length === 1 &&
      tieRows(read.entries, "place", docs, names)[0].problem === null;
    (isPlace ? leftOut : hinted).push(key);
  }
  return { leftOut, hinted };
}

/** The Dates a Place sits beside, and the link Property each one's Place is. */
export const LIFE_DATES = { born: "born_place", died: "died_place" } as const;
export type LifeDate = keyof typeof LIFE_DATES;

/**
 * A Character's front matter `fm` with the Place where they were born or died
 * (`date`) set to `place`, as one link (`tieEntry`), or the Property removed
 * when `place` is null. The Date itself is never touched (ADR 0005).
 */
export function withLifePlace(
  fm: string,
  date: LifeDate,
  place: DocSummary | null,
  docs: DocSummary[],
): string {
  return setField(fm, LIFE_DATES[date], place ? tieEntry(place, docs) : null);
}

/**
 * Which Dates rows show a Place (`placed`: it is one link to a Place, so its
 * row shows even with no Date) and which offer the picker (`editable`: all
 * but a Place kept in Properties as written, which a pick would overwrite),
 * from `lifePlacesInProperties`.
 */
export function lifePlaceDates(p: { leftOut: string[]; hinted: string[] }): {
  placed: LifeDate[];
  editable: LifeDate[];
} {
  const dates = Object.keys(LIFE_DATES) as LifeDate[];
  return {
    placed: dates.filter((d) => p.leftOut.includes(LIFE_DATES[d])),
    editable: dates.filter((d) => !p.hinted.includes(LIFE_DATES[d])),
  };
}
