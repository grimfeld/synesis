import type { Backlink, DocSummary, TrailEntry } from "./api";

/**
 * A Source's Study note (spec #244, PLAN §35.1): a Note whose `source` is that
 * very Source and which has no Locator. Several may qualify; the most recently
 * edited is the one the Source's page opens, and on a tie the one created
 * last (ids are ULIDs, so they sort by creation).
 *
 * The reading trail holds everything that links to the Source, a link in the
 * text included, so `backlinks` (the Source's own) narrows it to what cites
 * the Source through the `source` Property. Entries on one of its parts never
 * count: the trail names the part they cite.
 */
export function chooseStudyNote(
  trail: TrailEntry[],
  backlinks: Backlink[],
  sourceId: string,
): DocSummary | null {
  const bySource = new Set(backlinks.filter((b) => b.property === "source").map((b) => b.doc.id));
  const found = trail
    .filter(
      (e) =>
        e.doc.type === "note" &&
        e.source.id === sourceId &&
        !e.locator?.trim() &&
        bySource.has(e.doc.id),
    )
    .map((e) => e.doc)
    .sort((a, b) => b.mtime - a.mtime || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
  return found[0] ?? null;
}
