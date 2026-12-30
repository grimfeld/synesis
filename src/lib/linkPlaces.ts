// "Link my Places to the Bible places list" (PLAN §48): what the review has
// picked for each Place. The engine finds the matches and writes; this only
// keeps the user's answers between the two.
import type { PlaceLink, PlacePick } from "./api";

/** Each Place's picked Bible place, by the Place's ID; null for none. */
export type Picks = Record<string, string | null>;

/** The review as it opens: only the Places whose name and position are sure are ticked. */
export function initialPicks(links: PlaceLink[]): Picks {
  return Object.fromEntries(links.map((l) => [l.id, l.ticked]));
}

/** Tick or untick a Place: ticked, it is the choice picked, else the most-mentioned one. */
export function tickPlace(picks: Picks, link: PlaceLink, on: boolean): Picks {
  return { ...picks, [link.id]: on ? (picks[link.id] ?? link.choices[0]?.id ?? null) : null };
}

/** Pick one of a Place's choices, which ticks it. */
export function pickChoice(picks: Picks, link: PlaceLink, id: string): Picks {
  return { ...picks, [link.id]: id };
}

/** What the confirm writes, in the review's order. */
export function chosenPicks(links: PlaceLink[], picks: Picks): PlacePick[] {
  return links.flatMap((l) => {
    const id = picks[l.id];
    return id ? [{ id: l.id, bible_place: id }] : [];
  });
}
