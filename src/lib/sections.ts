// Section entries under a document's row on a Hub (PLAN §35.2).
//
// The engine says which Section each occurrence sits in (a heading path,
// outermost first; empty for the whole Note). A document keeps one row; each
// Section it is found in becomes one entry under that row, carrying the
// excerpt of the first occurrence in it, which shows why it is listed. Works
// on any row the engine attributes: a Passage's Mentions, Backlinks and
// Unlinked mentions alike.
import type { SectionPath } from "./headings";

/** What a row needs to be placed in a Section. */
export interface Attributed {
  /** Absent on rows from before the engine attributed Sections. */
  section?: SectionPath;
  excerpt: string;
}

export interface SectionEntry {
  section: SectionPath;
  excerpt: string;
}

const inSection = (r: Attributed): boolean => (r.section?.length ?? 0) > 0;

/** One entry per distinct Section, in the order first met. */
export function sectionEntries(rows: Attributed[]): SectionEntry[] {
  const seen = new Set<string>();
  const out: SectionEntry[] = [];
  for (const r of rows) {
    if (!inSection(r)) continue;
    // JSON keeps ["a", "b"] apart from a heading that reads "a › b".
    const key = JSON.stringify(r.section);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ section: r.section!, excerpt: r.excerpt });
  }
  return out;
}

/**
 * The excerpt the document's own row shows: its first occurrence outside every
 * Section that has one (a front-matter Tag or link Property has none).
 */
export function wholeExcerpt(rows: Attributed[]): string {
  return rows.find((r) => !inSection(r) && r.excerpt)?.excerpt ?? "";
}

/** The separator between headings of a breadcrumb; not translated. */
export const CRUMB = " › ";

/**
 * A heading path made short enough to read: the outermost parents go first,
 * replaced by one ellipsis, and the deepest heading is always kept whole.
 * `budget` is in characters; the row still truncates what is left of the
 * parents with CSS, so this only decides which ones are worth showing.
 */
export function breadcrumb(
  path: SectionPath,
  budget = 40,
): { elided: boolean; parents: string[]; last: string } {
  const last = path[path.length - 1] ?? "";
  let parents = path.slice(0, -1);
  // "… › " counts once anything has been dropped.
  const length = (p: string[]) =>
    [...p, last].join(CRUMB).length +
    (p.length < path.length - 1 ? 1 + CRUMB.length : 0);
  while (parents.length > 0 && length(parents) > budget) {
    parents = parents.slice(1);
  }
  return { elided: parents.length < path.length - 1, parents, last };
}
