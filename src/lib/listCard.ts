// The List card (spec #616): its choices, read from the card's free `choices`
// map in the cards file, and which state it shows. The query itself is the
// engine's (`api.listCard`, `crates/engine/src/list_card.rs`), which already
// orders what matches: nothing here sorts again.
import type { DocType, ListCard, ListChoices, ListItem } from "./api";

/**
 * The kinds of page a List card can ask for: what the engine lists. Not
 * Dashboards, nor the Bible's Books, Chapters and Verses.
 */
export const LIST_KINDS: readonly DocType[] = [
  "note",
  "clipping",
  "composition",
  "source",
  "place",
  "character",
  "concept",
  "event",
  "journey",
  "translation",
  "other",
];

/** What a Subject can be in a List card's Set up: a Topical Subject. */
export const LIST_SUBJECT_TYPES: DocType[] = ["place", "character", "concept", "event", "journey", "translation"];

/**
 * A List card's choices as kept, blanks dropped, with the titles a chosen
 * Source and Subject had, so a deleted one can still be named.
 */
export interface ListCardChoices extends Required<ListChoices> {
  sourceTitle: string;
  subjectTitle: string;
}

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

export function listChoices(choices: Record<string, unknown> | undefined): ListCardChoices {
  const c = choices ?? {};
  const tags = Array.isArray(c.tags) ? c.tags.map((t) => text(t).replace(/^#/, "")).filter(Boolean) : [];
  const kinds = Array.isArray(c.kinds) ? (c.kinds.filter((k) => LIST_KINDS.includes(k as DocType)) as DocType[]) : [];
  return {
    source: text(c.source),
    sourceTitle: text(c.sourceTitle),
    tags,
    subject: text(c.subject),
    subjectTitle: text(c.subjectTitle),
    kinds,
  };
}

/** Whether the choices name anything to show. */
export const listIsSetUp = (c: ListCardChoices): boolean =>
  c.source !== "" || c.subject !== "" || c.tags.length > 0 || c.kinds.length > 0;

/**
 * Whether the card has the Source page's quick box (spec #635): it is set to
 * one Source, and nothing else chosen could leave out a Note or a Clipping
 * written there (a Subject or Tags the new page would not carry, kinds without
 * Notes or Clippings).
 */
export const listHasQuickBox = (c: ListCardChoices): boolean =>
  c.source !== "" &&
  c.subject === "" &&
  c.tags.length === 0 &&
  (c.kinds.length === 0 || (c.kinds.includes("note") && c.kinds.includes("clipping")));

export type ListCardState =
  | { kind: "not-set-up" }
  | { kind: "loading" }
  | { kind: "missing"; source: string | null; subject: string | null }
  | { kind: "nothing" }
  | { kind: "items"; items: ListItem[] };

export function listCardState(c: ListCardChoices, answer: ListCard | null): ListCardState {
  if (!listIsSetUp(c)) return { kind: "not-set-up" };
  if (!answer) return { kind: "loading" };
  if (answer.missingSource || answer.missingSubject)
    return {
      kind: "missing",
      source: answer.missingSource ? c.sourceTitle : null,
      subject: answer.missingSubject ? c.subjectTitle : null,
    };
  if (answer.items.length === 0) return { kind: "nothing" };
  return { kind: "items", items: answer.items };
}
