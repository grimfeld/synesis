// What `SourcePicker` (src/components/SourcePicker.tsx) lists for what was
// typed, what Enter chooses, and the line that tells two Sources apart
// (spec #324). Pure, so it is tested without a Vault.
//
// The generic `DocPicker` (src/lib/docPicker.ts) stays for the other types;
// this one knows Sources only: their kinds and parents, from the Library
// query the sidebar uses.
import type { DocSummary, DocType, Frontmatter, LibraryEntry, NameEntry } from "./api";
import {
  addSourceFilter,
  enterChoice,
  resolveSourceName,
  sourceEntry,
  sourceLink,
  sourceNames,
  type PickerChoice,
} from "./docPicker";
import { ancestorsIn, descendantIds, holderKindFor, isSourceKind, type SourceKind } from "./library";
import { fold, NameIndex, titleNames } from "./names";

/** How a row was found: its own title, one of its Aliases, or a parent's title. */
export type SourceVia = "title" | "alias" | "parent";

export interface SourceRow {
  doc: DocSummary;
  /** The Alias it was found by, when found by one. */
  alias: string | null;
  via: SourceVia;
}

export interface SourceSearch {
  /** The rows shown, the allowed ones, in order. */
  matches: SourceRow[];
  /** The allowed Sources whose title or Alias is exactly what was typed. */
  exact: DocSummary[];
  /** A Source named exactly so but not allowed here, shown greyed, when no allowed one is. */
  excluded: DocSummary | null;
  /** Whether a Source, allowed or not, already has the title typed. */
  taken: boolean;
}

/**
 * The Library, built once per answer of its query: its entries by id, and
 * each Source's parents' titles, outermost first. Every row's line and every
 * keystroke's search by parent reads it, rather than walking the whole
 * Library per Source. `null` until the Library is known.
 */
export interface LibraryIndex {
  byId: ReadonlyMap<string, LibraryEntry>;
  parents: (id: string) => string[];
}

export function libraryIndex(library: LibraryEntry[] | null | undefined): LibraryIndex | null {
  if (!library) return null;
  const byId = new Map(library.map((e) => [e.id, e]));
  const cache = new Map<string, string[]>();
  const parents = (id: string) => {
    let p = cache.get(id);
    if (!p) cache.set(id, (p = ancestorsIn(byId, id).map((e) => e.title)));
    return p;
  };
  return { byId, parents };
}

const byRecency = (a: { doc: DocSummary }, b: { doc: DocSummary }) => b.doc.mtime - a.doc.mtime;

/**
 * Search `docs` (every Source) for `q`, ignoring case and accents: by own
 * title, then by Alias (`entries`), then by a parent's title (`library`),
 * each group most recently edited first. With nothing typed, every allowed
 * Source, most recently edited first. Never cut: the list scrolls.
 */
export function searchSources(
  docs: DocSummary[],
  q: string,
  o: {
    allowed?: (d: DocSummary) => boolean;
    entries?: NameEntry[] | null;
    library?: LibraryIndex | null;
  } = {},
): SourceSearch {
  const allowed = o.allowed ?? (() => true);
  const f = fold(q.trim());
  const sources = docs.filter((d) => d.type === "source");
  if (!f) {
    const matches = sources
      .filter(allowed)
      .map((doc): SourceRow => ({ doc, alias: null, via: "title" }))
      .sort(byRecency);
    return { matches, exact: [], excluded: null, taken: false };
  }
  const byId = new Map(sources.map((d) => [d.id, d]));
  const parents = o.library?.parents ?? (() => []);
  const titled: SourceRow[] = [];
  const aliased: SourceRow[] = [];
  const nested: SourceRow[] = [];
  const exactIds = new Set<string>();
  const seen = new Set<string>();
  for (const d of sources) {
    const t = fold(d.title);
    if (t === f) exactIds.add(d.id);
    if (t.includes(f)) {
      titled.push({ doc: d, alias: null, via: "title" });
      seen.add(d.id);
    }
  }
  const taken = exactIds.size > 0;
  for (const e of o.entries ?? []) {
    if (!e.alias) continue;
    const d = byId.get(e.id);
    const a = fold(e.name);
    if (!d || !a.includes(f)) continue;
    if (a === f) exactIds.add(d.id);
    if (seen.has(d.id)) continue;
    aliased.push({ doc: d, alias: e.name, via: "alias" });
    seen.add(d.id);
  }
  for (const d of sources) {
    if (!seen.has(d.id) && parents(d.id).some((p) => fold(p).includes(f))) {
      nested.push({ doc: d, alias: null, via: "parent" });
    }
  }
  const all = [...titled.sort(byRecency), ...aliased.sort(byRecency), ...nested.sort(byRecency)];
  const matches = all.filter((m) => allowed(m.doc));
  const exact = matches.filter((m) => exactIds.has(m.doc.id)).map((m) => m.doc);
  const excluded = exact.length
    ? null
    : (all.find((m) => exactIds.has(m.doc.id) && !allowed(m.doc))?.doc ?? null);
  return { matches, exact, excluded, taken };
}

/** The last row's offer: "Create '<name>'", "Create another '<name>'", or none. */
export type SourceCreate = "new" | "another" | null;

/**
 * Whether the last row offers to create a Source named `q`: "another" when a
 * Source already has that title, even one hidden here, so a second
 * "Introduction" is a deliberate choice.
 */
export function sourceCreate(s: SourceSearch, q: string, creates: boolean): SourceCreate {
  if (!creates || q.trim() === "") return null;
  return s.taken ? "another" : "new";
}

/**
 * What Enter chooses: the option the arrows moved to, else only what is
 * unambiguous, the one match, or Create when nothing matches. Several
 * matches and none pointed at choose nothing, even when one of them, or two,
 * has the very title typed (spec #324; `enterChoice` without its exact pick).
 * "Create another" is never chosen without pointing at it.
 */
export function sourceEnter(s: SourceSearch, create: SourceCreate, active: number | null): PickerChoice {
  const docs = s.matches.map((m) => m.doc);
  const choice = enterChoice(docs, null, create !== null, active);
  if (choice?.kind === "create" && create === "another" && active !== docs.length) return null;
  return choice;
}

/** The words of the second line, in the app's language. */
export interface SourceLineWords {
  /** The nine kinds' names (`t.kinds`). */
  kinds: Partial<Record<string, string>>;
  /** "in Book › Part", given the parents joined. */
  within: (parents: string) => string;
}

/**
 * The muted line under a Source's title: its kind, then "in" and its parents,
 * outermost first ("Chapter · in Keep Enduring with Joy › Part 2"). A kind
 * the app does not know is shown as written, a missing one is left out.
 * `null` while the Library does not know the Source: the row shows its title
 * alone.
 */
export function sourceLine(library: LibraryIndex | null, id: string, words: SourceLineWords): string | null {
  const entry = library?.byId.get(id);
  if (!library || !entry) return null;
  const kind = entry.kind.trim();
  const lower = kind.toLowerCase();
  const kindWord = isSourceKind(lower) ? (words.kinds[lower] ?? kind) : kind;
  const parents = library.parents(id);
  return [kindWord, parents.length ? words.within(parents.join(" › ")) : ""].filter(Boolean).join(" · ");
}

/**
 * What a place that chooses a Source sets, and nothing else (spec #324): the
 * picker is the same everywhere. Later places (a Clipping's Source, the
 * `source` Property) add an entry.
 */
export interface SourcePlace {
  /** Sources this place never offers (a Source inside itself, one already attached). */
  hide?: (d: DocSummary) => boolean;
  /** Offers only Sources of this kind (the create panel's Part of: books, or periodicals). */
  only?: SourceKind;
  /** The kind a Source created here starts as, chosen already in the create panel. */
  defaultKind: SourceKind;
  /** Whether the create panel asks which book or periodical a new chapter or issue is part of. */
  partOf: boolean;
  /** Whether a chosen Source can be taken back, leaving the field empty. */
  clearable: boolean;
  /**
   * Whether a pick, or a Source created, empties the box for the next one
   * rather than showing what was chosen (Add Source, which stays open).
   */
  repeats?: boolean;
}

/** New dialog → Note → Source. */
export const NOTE_SOURCE: SourcePlace = { defaultKind: "article", partOf: true, clearable: true };

/**
 * New dialog → Clipping → Source. Its create panel also holds the date and
 * the Cover, which the dialog adds (the page's, after a Fetch).
 */
export const CLIPPING_SOURCE: SourcePlace = { defaultKind: "article", partOf: true, clearable: true };

/**
 * New dialog → Source → Part of. A new Source made here is what the one being
 * made sits inside, so its own panel does not ask for a Part of again. A
 * Source's page has its own place, `sourcePagePartOf`.
 */
export const PART_OF_SOURCE: SourcePlace = { defaultKind: "book", partOf: false, clearable: true };

/**
 * A Source's page → Part of (spec #325): the breadcrumb's popover, the
 * Properties of a Source that stands alone, and the question asked after
 * picking chapter or issue as its kind (`holder`). Never the Source `id`
 * itself or anything inside it, which would make a loop. A Source created
 * here is what this one sits inside: a book, or the holder's kind when the
 * question narrows it, and its panel asks no Part of of its own, so a
 * chapter or issue made there waits on Unshelved.
 */
export function sourcePagePartOf(library: LibraryEntry[], id: string, holder: SourceKind | null): SourcePlace {
  const inside = descendantIds(library, id);
  return {
    hide: (d) => inside.has(d.id),
    ...(holder ? { only: holder } : {}),
    defaultKind: holder ?? "book",
    partOf: false,
    clearable: false,
  };
}

/**
 * The `parent` a Source's page writes for the Source picked as its Part of:
 * `sourceLink`'s `[[Title]]`, or a path link when the title is shared. A
 * Source just created from the picker may not be among `docs` yet, so it is
 * counted, and a second "Introduction" is linked by its path at once.
 */
export function partOfLink(picked: DocSummary, docs: DocSummary[]): string {
  return sourceLink(picked, docs.some((d) => d.id === picked.id) ? docs : [...docs, picked]);
}

/**
 * A Composition → Sources → Add Source (spec #325): the Sources its `sources`
 * Property already names (`attached`, its entries as written) are hidden; a
 * new Source starts as a book; the dialog stays open, so a pick empties the
 * box for the next.
 */
export function addSourcePlace(attached: string[], docs: DocSummary[], names?: NameIndex): SourcePlace {
  const allowed = addSourceFilter(sourceNames(attached), docs, names);
  return { hide: (d) => !allowed(d), defaultKind: "book", partOf: true, clearable: false, repeats: true };
}

/**
 * The `sources` entries with `doc` attached at the end, as `sourceEntry`
 * writes it. A Source created this instant is in neither `names` nor `docs`
 * yet, so it is counted here: a second "Introduction" gets a path link.
 */
export function attachSource(list: string[], doc: DocSummary, names: NameIndex, docs: DocSummary[]): string[] {
  const known = names.entries.length ? names.entries : titleNames(docs).entries;
  const mine = known.some((e) => e.id === doc.id) ? [] : titleNames([doc]).entries;
  return [...list, sourceEntry(doc, new NameIndex([...known, ...mine]))];
}

/**
 * A Note's page → its `source` Property (spec #326, F). The choice is taken
 * back by the row's own Remove, which writes an empty value, not by the
 * picker: the picker's "nothing chosen" also means "typed over", which never
 * writes.
 */
export const NOTE_SOURCE_PROPERTY: SourcePlace = { defaultKind: "article", partOf: true, clearable: false };

/**
 * A Clipping's page → its `source` Property (spec #326, F). The same picker
 * as a Note's, without Remove: a Clipping always has a Source
 * (`propertyRemovable`). Changing it leaves the file name, its Citation stem,
 * as it was (ADR 0013's accepted drift).
 */
export const CLIPPING_SOURCE_PROPERTY: SourcePlace = { defaultKind: "article", partOf: true, clearable: false };

/**
 * The documents whose `source` Property row is the Source picker, by type.
 * Every other document, and every other Property, keeps the plain field.
 */
const SOURCE_PROPERTY_PLACES: Partial<Record<DocType, SourcePlace>> = {
  note: NOTE_SOURCE_PROPERTY,
  clipping: CLIPPING_SOURCE_PROPERTY,
};

/** The picker's place for Property `name` on a document of `type`, or `null` for the plain field. */
export function sourcePropertyPlace(type: DocType, name: string): SourcePlace | null {
  return name === "source" ? (SOURCE_PROPERTY_PLACES[type] ?? null) : null;
}

/**
 * Whether Property `name` can be removed from a document of `type` in the
 * app: its label menu's "Remove property", and the Source row's Remove. Every
 * Property can, but a Clipping's Source (spec #326): a Clipping is cut from a
 * Source. Changing the Property's type stays either way.
 */
export function propertyRemovable(type: DocType, name: string): boolean {
  return !(type === "clipping" && name === "source");
}

/**
 * The create panel's Part of, for a new Source of a kind that sits inside
 * `holder`: existing books, or existing periodicals, and no Create of its own.
 */
export function holderPlace(holder: SourceKind): SourcePlace {
  return { only: holder, defaultKind: holder, partOf: false, clearable: true };
}

/**
 * The kind of Source the create panel offers as Part of for a new Source of
 * `kind`: a book for a chapter, a periodical for an issue. `null` when the
 * kind stands on its own, or the place does not ask.
 */
export function holderFor(place: SourcePlace, kind: SourceKind): SourceKind | null {
  return place.partOf ? holderKindFor(kind) : null;
}

/**
 * Which Sources a place offers: not what it hides and, when it asks for one
 * kind, only Sources the Library knows to be of that kind. Until the Library
 * loads, such a place offers nothing rather than something of the wrong kind.
 */
export function placeAllows(place: SourcePlace, library: LibraryEntry[] | null | undefined): (d: DocSummary) => boolean {
  const kinds = place.only ? new Map((library ?? []).map((e) => [e.id, e.kind.trim().toLowerCase()])) : null;
  return (d) => !place.hide?.(d) && (!kinds || kinds.get(d.id) === place.only);
}

/** A Source to create, as the create panel hands it to its place. */
export interface SourceDraft {
  title: string;
  kind: SourceKind;
  /** The book or periodical it is part of; written only for a kind that takes one. */
  parent?: DocSummary | null;
  /** The page it was clipped from, its date and its Cover: a Clipping's Source only. */
  url?: string;
  date?: string;
  cover?: string;
}

/**
 * The front matter of the Source a draft becomes: its kind and, for a chapter
 * or an issue, the Source it is part of, linked as `sourceLink` links (a path
 * link when the title is shared). Without a parent it stands on Unshelved.
 * A Clipping's Source also carries the page's address, date and Cover, when
 * given.
 */
export function newSourceFields(draft: SourceDraft, docs: DocSummary[]): Frontmatter {
  const out: Frontmatter = { kind: draft.kind };
  if (draft.parent && holderKindFor(draft.kind)) out.parent = sourceLink(draft.parent, docs);
  for (const k of ["url", "date", "cover"] as const) {
    const v = draft[k]?.trim();
    if (v) out[k] = v;
  }
  return out;
}

/**
 * What a `source` Property holds, as its row in the Properties panel reads it
 * (spec #326, F): nothing chosen; one link to a Source in this Vault; one link
 * to something that is not one (a Character, a page never written), shown as
 * written until the user picks a Source to replace it; or something that is
 * not one link at all (a list, plain text), which keeps the plain field.
 */
export type SourceProperty =
  | { state: "empty" }
  | { state: "source"; doc: DocSummary; target: string }
  | { state: "elsewhere"; written: string; target: string }
  | { state: "plain" };

/** One wiki link and nothing else: `[[Target]]`, `[[Target#Heading|Text]]`. */
const ONE_LINK = /^\[\[([^[\]|#]+)(?:#[^[\]|]*)?(?:\|[^[\]]*)?\]\]$/;

/**
 * Read a `source` Property's value (`value` as parsed from the front matter)
 * against the Vault's documents, resolving its link as the engine does
 * (`resolveSourceName`).
 */
export function readSourceProperty(value: unknown, docs: DocSummary[], names?: NameIndex): SourceProperty {
  if (value === null || value === undefined) return { state: "empty" };
  if (typeof value !== "string") return { state: "plain" };
  const written = value.trim();
  if (!written) return { state: "empty" };
  const m = ONE_LINK.exec(written);
  if (!m) return { state: "plain" };
  const target = m[1].trim();
  const doc = resolveSourceName(target, docs, names);
  return doc ? { state: "source", doc, target } : { state: "elsewhere", written, target };
}
