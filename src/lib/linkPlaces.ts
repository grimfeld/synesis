// "Link my Places to the Bible places list" (PLAN §50): what the review has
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

// The app mentions the linking Command at most once per Vault on a Device,
// and never starts it by itself. Kept beside the Pane layout (`panes.ts`):
// UI state, never Vault content.
const mentionKey = (vault: string) => `synesis.place-links-mentioned:${vault}`;

/**
 * Whether the linking Command was mentioned in this Vault on this Device. A
 * Device that cannot remember reads as seen: a mention it could not record
 * would come back on every page.
 */
export function mentionSeen(vault: string, storage: Pick<Storage, "getItem"> | undefined = globalThis.localStorage): boolean {
  try {
    return !storage || storage.getItem(mentionKey(vault)) === "1";
  } catch {
    return true;
  }
}

/** Record that the linking Command was mentioned in this Vault on this Device. */
export function markMentionSeen(vault: string, storage: Pick<Storage, "setItem"> | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(mentionKey(vault), "1");
  } catch {
    // Private mode or a full disk: then it reads as seen anyway.
  }
}
