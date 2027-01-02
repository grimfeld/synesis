// The front matter list editor behind a Hub's tie sections (spec #362): an
// Event's `place` and `characters` on its Hub; a Character's or a Place's
// `place` / `places` plug in the same way. Pure, so it is tested
// without a Vault; the write itself is `editFrontmatter`.
//
// Adding or removing never loses another value of the same Property: every
// entry is kept as written, whether it names a page or not. A value this
// cannot read back safely (a map, a nested list, a block scalar, a list
// carrying a comment) is never rewritten: the editor answers `null` and the
// caller says why.
import type { DocSummary, DocType } from "./api";
import { resolveTarget, sourceLink } from "./docPicker";
import { hasComment, isBlockList, readLinkField, setField } from "./frontmatter";
import type { NameIndex } from "./names";

/** A Property's entries as written, or word that it cannot be read back safely. */
export type TieList = { readable: true; entries: string[] } | { readable: false };

/**
 * `key`'s entries as written in `fm`: a lone value is a list of one, none an
 * empty list. A value carrying a YAML comment is not read back: rewriting it
 * would drop the comment.
 */
export function readTies(fm: string, key: string): TieList {
  if (hasComment(fm, key)) return { readable: false };
  const v = readLinkField(fm, key);
  if (v === undefined) return { readable: false };
  return { readable: true, entries: v === null ? [] : Array.isArray(v) ? v : [v] };
}

/** How a tie Property is written. */
export interface TieShape {
  /**
   * Always a list (`characters`), even of one. Otherwise a lone entry is
   * written as one value (`place: "[[Jerusalem]]"`) and several as a list.
   */
  list?: boolean;
}

/**
 * `fm` with `key` holding `entries`, in the shape `shape` asks; none removes
 * the Property. A block list stays a block list.
 */
function writeTies(fm: string, key: string, entries: string[], shape: TieShape): string {
  if (entries.length === 0) return setField(fm, key, null);
  if (entries.length === 1 && !shape.list) return setField(fm, key, entries[0]);
  return setField(fm, key, entries, { block: isBlockList(fm, key) });
}

/**
 * Where `entry` stands in `entries`: at `index` when it is still there, else
 * its first place (the list moved since it was shown), else -1.
 */
function find(entries: string[], index: number, entry: string): number {
  return entries[index] === entry ? index : entries.indexOf(entry);
}

/**
 * `fm` with `entry` added to `key`, after the entries already there.
 * Unchanged when `entry` is already there (a pick repeated after a failed
 * save), `null` when the value cannot be read back safely: nothing is
 * written then.
 */
export function addTie(fm: string, key: string, entry: string, shape: TieShape = {}): string | null {
  const read = readTies(fm, key);
  if (!read.readable) return null;
  if (read.entries.includes(entry)) return fm;
  return writeTies(fm, key, [...read.entries, entry], shape);
}

/**
 * `fm` without the entry `entry`, shown at `index`; every other entry stays.
 * Unchanged when the entry is no longer there, `null` when the value cannot
 * be read back safely.
 */
export function removeTie(
  fm: string,
  key: string,
  index: number,
  entry: string,
  shape: TieShape = {},
): string | null {
  const read = readTies(fm, key);
  if (!read.readable) return null;
  const at = find(read.entries, index, entry);
  if (at < 0) return fm;
  return writeTies(fm, key, read.entries.filter((_, i) => i !== at), shape);
}

/**
 * `fm` without every entry of `tie`'s Property naming the page `pageId` (by
 * title, Alias or path, as `tieRows` resolves it), in one write: every other
 * entry stays as written. Unchanged when none names it; `null` when the
 * value cannot be read back safely, so nothing is ever written in part.
 */
export function removeTiesTo(
  fm: string,
  tie: TieProperty,
  pageId: string,
  docs: DocSummary[],
  names?: NameIndex,
): string | null {
  const read = readTies(fm, tie.key);
  if (!read.readable) return null;
  const kept = tieRows(read.entries, tie.type, docs, names).filter((r) => r.doc?.id !== pageId);
  if (kept.length === read.entries.length) return fm;
  return writeTies(fm, tie.key, kept.map((r) => r.entry), tie.shape);
}

/**
 * `fm` with `entry` (shown at `index`) changed to `next` in its place: an
 * Event's Place changed, the entries beside it kept. When `entry` is no
 * longer there, `next` is added at the end unless already there (a pick
 * repeated after a failed save); `null` when the value cannot be read back
 * safely.
 */
export function replaceTie(
  fm: string,
  key: string,
  index: number,
  entry: string,
  next: string,
  shape: TieShape = {},
): string | null {
  const read = readTies(fm, key);
  if (!read.readable) return null;
  const at = find(read.entries, index, entry);
  if (at < 0) {
    // Already changed: the same pick repeated after a failed save.
    if (read.entries.includes(next)) return fm;
    return writeTies(fm, key, [...read.entries, next], shape);
  }
  return writeTies(fm, key, read.entries.map((e, i) => (i === at ? next : e)), shape);
}

/** Why an entry is shown as written rather than as the page it ties. */
export type TieProblem = "not_a_link" | "no_page" | "wrong_type";

/** One entry of a tie Property, as a Hub's section lists it. */
export interface TieRow {
  /** The entry as written: what × removes. */
  entry: string;
  /** Where it stands in the Property's entries. */
  index: number;
  /** The page it names, as the engine resolves it (an Alias too). */
  doc: DocSummary | null;
  /** `null` when it ties a page of `type`. */
  problem: TieProblem | null;
}

const WIKILINK = /^\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]$/;

/**
 * Each entry with the page of `type` it ties, resolved as the engine does
 * (`resolveTarget`: a path, a title, an Alias in `names`, a file's stem).
 * The engine ties only what a wikilink names, so a bare name is not a tie.
 */
export function tieRows(entries: string[], type: DocType, docs: DocSummary[], names?: NameIndex): TieRow[] {
  return entries.map((entry, index) => {
    const m = WIKILINK.exec(entry.trim());
    if (!m) return { entry, index, doc: null, problem: "not_a_link" };
    const doc = resolveTarget(m[1], docs, names);
    return { entry, index, doc, problem: !doc ? "no_page" : doc.type !== type ? "wrong_type" : null };
  });
}

/**
 * The entry that ties `doc`, written as the Source picker writes a Source
 * (`sourceLink`): `[[Title]]`, or a path link when another page carries the
 * title. A page just created may not be in `docs` yet; it counts all the same.
 */
export function tieEntry(doc: DocSummary, docs: DocSummary[]): string {
  return sourceLink(doc, [...docs.filter((d) => d.id !== doc.id), doc]);
}

/** One tie section on a Hub: the Property it edits, and the type of page it ties. */
export interface TieProperty {
  key: string;
  type: DocType;
  shape: TieShape;
}

/** Where an Artifact was made and where it was found (spec #667), by Property. */
export const ARTIFACT_TIES: Record<"made_at" | "found_at", TieProperty> = {
  made_at: { key: "made_at", type: "place", shape: {} },
  found_at: { key: "found_at", type: "place", shape: {} },
};

/** A Translation's Made from (spec #686): its own section, `DescentSection`. */
export const MADE_FROM: TieProperty = { key: "made_from", type: "translation", shape: { list: true } };

/**
 * A Translation's Translators (spec #687): links to People, or plain text,
 * which is a translator too (`TieSection`'s `plainText`).
 */
export const TRANSLATORS: TieProperty = { key: "translators", type: "character", shape: { list: true } };

/**
 * The tie sections each type's Hub shows, in order: an Event's Place, then
 * its Characters; a Translation's Translators, then its Made from. Every
 * other type keeps these in Properties.
 */
export const HUB_TIES: Partial<Record<DocType, TieProperty[]>> = {
  event: [
    { key: "place", type: "place", shape: {} },
    { key: "characters", type: "character", shape: { list: true } },
  ],
  artifact: [ARTIFACT_TIES.made_at, ARTIFACT_TIES.found_at],
  translation: [TRANSLATORS, MADE_FROM],
};

/**
 * What a Hub's Properties leave to its tie sections: each Property a section
 * can show, never one it cannot read back (that stays in Properties). A
 * section lists the saved text and writes to the live front matter, so a
 * Property is left out only when it reads back in both, `live` and `saved`.
 */
export function tiesLeftOut(type: DocType, live: string, saved: string): string[] {
  return (HUB_TIES[type] ?? [])
    .filter((t) => readTies(live, t.key).readable && readTies(saved, t.key).readable)
    .map((t) => t.key);
}
