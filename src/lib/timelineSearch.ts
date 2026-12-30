// The Timeline's search (PLAN §51): the Subjects and Events whose title holds
// what was typed, best first, and what each says about itself. It hides
// nothing: only "Show only matches" sets the title filter, and both match by
// the same rule (`titleMatcher`), so they always agree.
import type { DatedProperty, DocSummary } from "./api";
import { fold } from "./names";
import { titleMatcher, writtenDates, type Lane } from "./timeline";
import { TIMELINE_TYPES } from "./timelineFilters";

/** The matches listed at once; the list says how many more there are. */
export const MATCHES_SHOWN = 50;

const byTitle = new Intl.Collator();

/** A title starting with the text, then a word starting with it, then anywhere. */
function rank(title: string, needle: string): number {
  if (title.startsWith(needle)) return 0;
  for (let i = title.indexOf(needle); i >= 0; i = title.indexOf(needle, i + 1))
    if (!/[\p{L}\p{N}]/u.test(title[i - 1])) return 1;
  return 2;
}

/** Every Subject and Event whose title holds `q`, best matches first, ties by title. */
export function searchTimeline(docs: DocSummary[], q: string): DocSummary[] {
  const needle = fold(q.trim());
  if (!needle) return [];
  const matches = titleMatcher(q);
  return docs
    .filter((d) => TIMELINE_TYPES.includes(d.type) && matches(d.title))
    .map((doc) => ({ doc, rank: rank(fold(doc.title), needle) }))
    .sort((a, b) => a.rank - b.rank || byTitle.compare(a.doc.title, b.doc.title))
    .map((m) => m.doc);
}

/**
 * - `shown`: the filters leave it in, whatever years are on screen.
 * - `hidden`: hidden by hand, or an Event shown only on Lanes hidden so.
 * - `filtered`: left out by another filter.
 * - `undrawn`: it has no Date the Timeline can draw, whatever the filters.
 */
export type MatchState = "shown" | "hidden" | "filtered" | "undrawn";

/** What a match shows beside its title and kind. */
export interface MatchFacts {
  /** Its own Dates as written; empty for a Subject shown by its Events alone. */
  dates: string[];
  state: MatchState;
}

/** What `matchFacts` looks a match up in, built once per change of the Lanes. */
export interface TimelineFacts {
  dates: Map<string, DatedProperty[]>;
  /** What has a Lane or a mark with no filter. */
  drawn: Set<string>;
  /** What has one under the filters. */
  matched: Set<string>;
  /** What is drawn on some Lane not hidden by hand. */
  unhidden: Set<string>;
}

/** The Subjects with a Lane in `lanes`, and the Events with a mark on one. */
function onLanes(lanes: Lane[]): Set<string> {
  const ids = new Set<string>();
  for (const l of lanes) {
    if (l.doc) ids.add(l.id);
    for (const m of l.marks) ids.add(m.doc.id);
  }
  return ids;
}

export function timelineFacts(o: {
  /** Every Date row, unfiltered. */
  rows: DatedProperty[];
  /** The Lanes with no filter, drawable ones only. */
  lanes: Lane[];
  /** The Lanes the filters leave, before "only what's on screen". */
  matched: Lane[];
  hiddenLanes: string[];
}): TimelineFacts {
  const dates = new Map<string, DatedProperty[]>();
  for (const r of o.rows) {
    const own = dates.get(r.doc.id);
    if (own) own.push(r);
    else dates.set(r.doc.id, [r]);
  }
  const hidden = new Set(o.hiddenLanes);
  return {
    dates,
    drawn: onLanes(o.lanes),
    matched: onLanes(o.matched),
    unhidden: onLanes(o.lanes.filter((l) => !hidden.has(l.id))),
  };
}

export function matchFacts(doc: DocSummary, f: TimelineFacts): MatchFacts {
  const state = !f.drawn.has(doc.id)
    ? "undrawn"
    : f.matched.has(doc.id)
      ? "shown"
      : f.unhidden.has(doc.id)
        ? "filtered"
        : "hidden";
  // The rows hold no Date that does not read; an Event's own are on the document.
  const rows = f.dates.get(doc.id);
  const dates = rows ? writtenDates(doc, rows) : [doc.start, doc.end].filter((d): d is string => !!d);
  return { dates, state };
}
