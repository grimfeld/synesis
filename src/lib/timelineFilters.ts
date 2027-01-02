// How the Timeline filters are set and saved (PLAN §16.5). The kinds, the
// in-view mode and Event lines are this Device's; the hidden Lanes are this
// Device's for one Vault (they name documents). The Tag, Property and search
// filters live for the session only.
import type { DatedProperty, DocSummary, DocTag, DocType } from "./api";
import type { Filters } from "./timeline";
import type { TimelinePick } from "./timelinePick";

/** The Subject types that can carry a Date, and so can own a Lane. */
export const TIMELINE_TYPES: DocType[] = [
  "event",
  "character",
  "place",
  "concept",
  // A Journey's `start` / `end` make it a dated Subject, so it owns a Lane and
  // draws as a span like any other (PLAN §19.12).
  "journey",
  // A Translation's `start` / `end` (spec #685); last, as its section is.
  "translation",
];

/**
 * The kinds whose Dates draw no Lane yet: an Artifact's Made waits for its
 * own Timeline section (#669), so the Timeline opens as it did before.
 */
const OFF_TIMELINE: readonly DocType[] = ["artifact"];

/**
 * Every kind's Date rows but `OFF_TIMELINE`'s: what the Timeline draws, and
 * what the Map's Period slider spans, so both cover the same years.
 */
export function timelineRows(rows: DatedProperty[]): DatedProperty[] {
  return rows.filter((r) => !OFF_TIMELINE.includes(r.doc.type));
}

/**
 * What the Timeline draws from: `timelineRows`, and the Tags of what is left
 * (`api.timelineTags` holds dated documents only, so a kind left out would
 * still offer its Tags as chips).
 */
export function onTimeline<T extends { rows: DatedProperty[]; docTags: DocTag[] }>(data: T): T {
  const off = new Set(data.rows.filter((r) => OFF_TIMELINE.includes(r.doc.type)).map((r) => r.doc.id));
  return {
    ...data,
    rows: timelineRows(data.rows),
    docTags: data.docTags.filter((d) => !off.has(d.doc)),
  };
}

/** A new set of filters, or a change to apply to the latest ones. */
export type FiltersUpdate = Filters | ((f: Filters) => Filters);

/** Hide one Subject's Lane: an update, so several in one burst all stick. */
export function hideLane(id: string): (f: Filters) => Filters {
  return (f) =>
    f.hiddenLanes.includes(id) ? f : { ...f, hiddenLanes: [...f.hiddenLanes, id] };
}

/**
 * What "Open in Timeline" on a Hub does (PLAN §42): its Subject or Event is
 * picked (CONTEXT.md, Pick) and the filters stay as they were, the search
 * too. The pick is drawn from the unfiltered Lanes, so it shows whatever the
 * filters leave out, and the view moves to it (`timelineGoTo`).
 */
export function openInTimeline(doc: Pick<DocSummary, "id" | "type">): TimelineOpening {
  return { pick: doc.type === "event" ? { kind: "event", id: doc.id } : { kind: "subject", id: doc.id } };
}

/** What is picked: never a filter. */
export interface TimelineOpening {
  pick: TimelinePick;
}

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
