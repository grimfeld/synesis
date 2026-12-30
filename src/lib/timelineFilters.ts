// How the Timeline filters are set and saved (PLAN §16.5). The kinds, the
// in-view mode and Event lines are this Device's; the hidden Lanes are this
// Device's for one Vault (they name documents). The Tag, Property and search
// filters live for the session only.
import type { DocSummary, EventCharacters } from "./api";
import { showsForEveryone, type Filters } from "./timeline";
import type { TimelinePick } from "./timelinePick";

/** A new set of filters, or a change to apply to the latest ones. */
export type FiltersUpdate = Filters | ((f: Filters) => Filters);

/** Hide one Subject's Lane: an update, so several in one burst all stick. */
export function hideLane(id: string): (f: Filters) => Filters {
  return (f) =>
    f.hiddenLanes.includes(id) ? f : { ...f, hiddenLanes: [...f.hiddenLanes, id] };
}

/**
 * What "Open in Timeline" on a Hub does (PLAN §42). A Subject is picked
 * (CONTEXT.md, Pick) and the filters stay as they were: the pick shows its
 * Lane whatever they leave out, and the view moves to its years.
 *
 * An Event (until #383 part 2 picks Events) still gets the soft scope of
 * PLAN §16.10: its title in the search box, so "who else was alive then?"
 * stays answerable. Its Lane comes back first if it was hidden, so the search
 * finds it. An Event shown only on its Characters' Lanes (ADR 0028,
 * `characters` its count) sits on no Lane of its own: their Lanes come back
 * instead, so the search lands on it there.
 */
export function openInTimeline(
  doc: Pick<DocSummary, "id" | "title" | "type">,
  characters?: EventCharacters,
): TimelineOpening {
  if (doc.type !== "event") return { pick: { kind: "subject", id: doc.id } };
  const back = new Set([doc.id]);
  if (characters && !showsForEveryone(characters))
    for (const id of characters.characters) back.add(id);
  return {
    pick: null,
    filters: (f) => ({
      ...f,
      search: doc.title,
      hiddenLanes: f.hiddenLanes.filter((id) => !back.has(id)),
    }),
  };
}

/** A Subject picked, its filters untouched; or an Event's filters update. */
export type TimelineOpening =
  | { pick: TimelinePick }
  | { pick: null; filters: (f: Filters) => Filters };

/**
 * The filters as the Timeline should use them: hidden ids with no document
 * (a Subject deleted, or one from before a sync) are ignored, so they neither
 * hide anything nor count in the badge. The same object when nothing is dropped.
 */
export function withKnownLanes(f: Filters, known: ReadonlySet<string>): Filters {
  const kept = f.hiddenLanes.filter((id) => known.has(id));
  return kept.length === f.hiddenLanes.length ? f : { ...f, hiddenLanes: kept };
}

/**
 * Runs `save` one call at a time, each after the one before has finished, so
 * the latest list is always the last to land: two quick hides send two saves,
 * and the backend keeps whichever arrives last. A failed save goes to its own
 * caller and does not stop the next.
 */
export function inOrder<A extends unknown[]>(save: (...args: A) => Promise<void>): (...args: A) => Promise<void> {
  let last: Promise<unknown> = Promise.resolve();
  return (...args) => {
    const run = last.catch(() => {}).then(() => save(...args));
    last = run;
    return run;
  };
}

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * The store's `setTimelineFilters`. Each update is applied to the latest
 * filters at once (`current` must answer what `show` was last given), not to
 * the ones a render saw, so hiding several Lanes in a burst keeps them all.
 * A changed hidden list is saved without the ids `knownIds` no longer holds
 * (null: the documents are not known yet, so nothing is dropped). A failed
 * save leaves the filters as shown, for this session, and goes to `onError`.
 */
export function timelineFilterSetter(deps: {
  current: () => Filters;
  show: (f: Filters) => void;
  knownIds: () => ReadonlySet<string> | null;
  saveKinds: (f: Filters) => Promise<void>;
  saveHiddenLanes: (ids: string[]) => Promise<void>;
  onError: (e: unknown) => void;
}): (update: FiltersUpdate) => void {
  return (update) => {
    const prev = deps.current();
    let next = typeof update === "function" ? update(prev) : update;
    const lanesChanged = !sameList(prev.hiddenLanes, next.hiddenLanes);
    if (lanesChanged) {
      const known = deps.knownIds();
      if (known) next = withKnownLanes(next, known);
    }
    deps.show(next);
    if (lanesChanged) deps.saveHiddenLanes(next.hiddenLanes).catch(deps.onError);
    if (
      prev.inView !== next.inView ||
      prev.eventLines !== next.eventLines ||
      !sameList(prev.hiddenTypes, next.hiddenTypes)
    )
      deps.saveKinds(next).catch(deps.onError);
  };
}
