// Grouping the Unlinked mentions list by document (PLAN §35.2).
//
// The engine returns one row per occurrence: each is a place a link could be
// written. The list shows one row per document, like Backlinks, with one
// Section entry per Section the name is written in; the row and each entry
// link the first occurrence they stand for (ADR 0011: link the first, leave
// the rest as prose). `items` keeps every occurrence, which the row's
// expanded list offers one by one, so each can still be linked on its own.
import type { UnlinkedMention } from "./api";
import { sectionEntries, wholeExcerpt, type SectionEntry } from "./sections";

export interface UnlinkedSection extends SectionEntry {
  /** The first occurrence in this Section, which its link button links. */
  first: UnlinkedMention;
}

export interface UnlinkedGroup {
  /** The document's first occurrence: the one the row's link button links. */
  first: UnlinkedMention;
  items: UnlinkedMention[];
  /** The row's excerpt: its first occurrence outside every Section. */
  excerpt: string;
  sections: UnlinkedSection[];
}

const key = (m: { section?: string[] }) => JSON.stringify(m.section ?? []);

export function groupUnlinked(items: UnlinkedMention[]): UnlinkedGroup[] {
  const by = new Map<string, UnlinkedMention[]>();
  for (const m of items) {
    const list = by.get(m.doc.id);
    if (list) list.push(m);
    else by.set(m.doc.id, [m]);
  }
  return [...by.values()].map((list) => ({
    first: list[0],
    items: list,
    excerpt: wholeExcerpt(list),
    sections: sectionEntries(list).map((e) => ({
      ...e,
      first: list.find((m) => key(m) === key(e))!,
    })),
  }));
}
