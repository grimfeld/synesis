// What `DocPicker` (src/components/Dialogs.tsx) offers for what was typed, and
// what its keys choose. Pure, so the choices are tested without a Vault.
import { linkTarget, type DocSummary, type NameEntry } from "./api";
import { linkText } from "./linkText";
import { fold, matchByName, norm, titleNames, type NameIndex, type NameMatch } from "./names";

export interface PickerSearch {
  /** The candidates shown, those the picker's filter allows. */
  matches: NameMatch[];
  /** An allowed candidate whose title (or Alias) is exactly what was typed. */
  exact: NameMatch | null;
  /**
   * A document of the picker's types named exactly so, but left out by its
   * filter (Esau, already Isaac's child, in Add child): "Create" would make a
   * second Esau, so it is not offered.
   */
  excluded: NameMatch | null;
  /**
   * Candidates the filter allows but that cannot be picked here, each with
   * the reason to show (an Event already in Babylon, on Jerusalem's Hub):
   * shown greyed after the matches, never chosen by a key or a click.
   */
  unavailable: UnavailableMatch[];
  /** What was typed is exactly an unavailable candidate's name: "Create" would make a twin. */
  exactUnavailable: boolean;
}

/** A candidate shown but not offered, with why (`searchPicker`'s `unavailable`). */
export interface UnavailableMatch extends NameMatch {
  reason: string;
}

/**
 * Search `docs` (every document of the picker's types) for `q`: by title,
 * case-insensitive, or with `entries` by title and Alias, accent-insensitive
 * (`matchByName`). Exactness is judged over every document, before `allowed`.
 */
export function searchPicker(
  docs: DocSummary[],
  q: string,
  o: {
    allowed?: (d: DocSummary) => boolean;
    /** Why an allowed candidate cannot be picked here, or `null` when it can. */
    unavailable?: (d: DocSummary) => string | null;
    entries?: NameEntry[] | null;
    limit?: number;
  } = {},
): PickerSearch {
  const allowed = o.allowed ?? (() => true);
  const limit = o.limit ?? 8;
  const query = q.trim();
  let all: NameMatch[];
  let isExact: (m: NameMatch) => boolean;
  if (o.entries) {
    all = matchByName(docs, o.entries, query, Infinity).matches;
    const f = fold(query);
    isExact = (m) => f !== "" && fold(m.alias ?? m.doc.title) === f;
  } else {
    const f = query.toLowerCase();
    all = docs.filter((d) => !f || d.title.toLowerCase().includes(f)).map((doc) => ({ doc, alias: null }));
    isExact = (m) => f !== "" && m.doc.title.toLowerCase() === f;
  }
  const shown: NameMatch[] = [];
  const unavailable: UnavailableMatch[] = [];
  for (const m of all) {
    if (!allowed(m.doc)) continue;
    const reason = o.unavailable?.(m.doc) ?? null;
    if (reason === null) shown.push(m);
    else unavailable.push({ ...m, reason });
  }
  const exact = shown.find(isExact) ?? null;
  const excluded = exact ? null : (all.find((m) => isExact(m) && !allowed(m.doc)) ?? null);
  return {
    matches: shown.slice(0, limit),
    exact,
    excluded,
    unavailable: unavailable.slice(0, limit),
    exactUnavailable: unavailable.some(isExact),
  };
}

/** The "Create" row is offered only for a name no document of the picker's types has. */
export function canCreate(s: PickerSearch, q: string, creates: boolean): boolean {
  return creates && q.trim() !== "" && !s.exact && !s.excluded && !s.exactUnavailable;
}

/**
 * The active option after an arrow key, over `count` options (the matches,
 * then the Create row): wraps at both ends. `null` is "not moved yet":
 * ArrowDown starts at the first, ArrowUp at the last.
 */
export function moveActive(active: number | null, count: number, dir: 1 | -1): number | null {
  if (count === 0) return null;
  if (active === null || active >= count) return dir === 1 ? 0 : count - 1;
  return (active + dir + count) % count;
}

export type PickerChoice =
  | { kind: "doc"; doc: DocSummary }
  | { kind: "extra"; index: number }
  | { kind: "create" }
  | null;

/**
 * Enter on a prefilled box nobody touched keeps the value: nothing is chosen.
 * The box shows a title, and another document may share it (#323), so picking
 * by it could swap the value for that other one. An option the arrows moved to
 * is a deliberate pick.
 */
export function keepsValue(draft: string, value: string, active: number | null): boolean {
  return active === null && value !== "" && draft === value;
}

/**
 * What Enter chooses, over the options in their order: the matches, then
 * `unavailable` rows shown greyed (reached by the arrows, never chosen), then
 * `extras` rows of the caller's own (a Bible place to look up), then Create.
 * The active option, when the arrows moved to one. Otherwise only what is
 * unambiguous: the one match, an exact title, or "Create" when nothing
 * matches and no extra row is offered. Several matches and no exact title
 * choose nothing; never a new document the user did not point at.
 */
export function enterChoice(
  matches: DocSummary[],
  exact: DocSummary | null,
  create: boolean,
  active: number | null,
  extras = 0,
  unavailable = 0,
): PickerChoice {
  if (active !== null) {
    if (active < matches.length) return { kind: "doc", doc: matches[active] };
    const after = matches.length + unavailable;
    if (active < after) return null;
    if (active < after + extras) return { kind: "extra", index: active - after };
    if (active === after + extras && create) return { kind: "create" };
  }
  if (matches.length === 1) return { kind: "doc", doc: matches[0] };
  if (exact) return { kind: "doc", doc: exact };
  if (matches.length === 0 && extras === 0 && create) return { kind: "create" };
  return null;
}

// ---- Add Source (spec #205): the picker offers only Sources, without the
// ones the Composition's `sources` Property already names.

/** The entries of a `sources` Property as written (`[[Title]]`, a bare name), as names. */
export function sourceNames(raw: string[]): string[] {
  return raw.map((v) => linkTarget(v)).filter((n): n is string => !!n);
}

/**
 * The document a link target names, resolved as the engine's `Index::resolve`
 * does: a vault path (case-insensitive), then the last segment's `norm`
 * against every title (the shortest path wins), then against an Alias in
 * `names`, then against a file's stem. Over every type, as the engine does.
 */
export function resolveTarget(target: string, docs: DocSummary[], names?: NameIndex): DocSummary | null {
  const t = target.trim();
  if (!t) return null;
  const shortest = (xs: DocSummary[]) =>
    xs.reduce<DocSummary | null>((a, d) => (!a || d.path.length < a.path.length ? d : a), null);
  if (t.includes("/")) {
    const p = `${t.replace(/\.md$/, "")}.md`.toLowerCase();
    const d = docs.find((x) => x.path.toLowerCase() === p);
    if (d) return d;
  }
  const last = t.split("/").pop()!;
  const n = norm(last);
  const byTitle = shortest(docs.filter((d) => norm(d.title) === n));
  if (byTitle) return byTitle;
  const alias = names?.entries.find((e) => e.alias && norm(e.name) === n);
  const byAlias = alias && docs.find((d) => d.id === alias.id);
  if (byAlias) return byAlias;
  const stem = last.trim().toLowerCase();
  return shortest(
    docs.filter((d) => {
      const p = d.path.toLowerCase();
      return p === `${stem}.md` || p.endsWith(`/${stem}.md`);
    }),
  );
}

/**
 * The Source a `sources` entry names: the document the engine resolves it to
 * (`resolveTarget`), only if that is a Source. A Note sharing the Source's
 * title, with a shorter path, takes `[[Title]]` in the engine, so it does
 * here too, and the entry names no Source.
 */
export function resolveSourceName(name: string, docs: DocSummary[], names?: NameIndex): DocSummary | null {
  const d = resolveTarget(name, docs, names);
  return d?.type === "source" ? d : null;
}

/** What the Add Source picker may offer: a Source, not one already attached. */
export function addSourceFilter(
  attached: string[],
  docs: DocSummary[],
  names?: NameIndex,
): (d: DocSummary) => boolean {
  const ids = new Set(
    attached.map((n) => resolveSourceName(n, docs, names)?.id).filter((x): x is string => !!x),
  );
  return (d) => d.type === "source" && !ids.has(d.id);
}

/**
 * The `sources` entry that attaches `source`: `[[Title]]`, or a path link
 * when another document carries the same title and `[[Title]]` could resolve
 * to it (`linkText`, as a dropped link is written).
 */
export function sourceEntry(source: DocSummary, names: NameIndex): string {
  return linkText(source, source.title, names.ambiguous(source.title));
}

/**
 * `sourceEntry` over the store's documents, for the writers that have no
 * name index of their own: a Source's capture box, Study note and new parts
 * (#323). The titles are all `ambiguous` needs, and they are there at once.
 */
export function sourceLink(source: DocSummary, docs: DocSummary[]): string {
  return sourceEntry(source, titleNames(docs));
}

/**
 * A `sources` Property's entries as written, read from the front matter text
 * (`readField`), or from the parsed front matter for a form that does not
 * read back (`parsed`, the document's `frontmatter.sources`).
 */
export function sourcesEntries(raw: string | string[] | null | undefined, parsed?: unknown): string[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === "string") return raw ? [raw] : [];
  if (raw === null) return [];
  if (Array.isArray(parsed)) return parsed.filter((x): x is string => typeof x === "string");
  return typeof parsed === "string" && parsed ? [parsed] : [];
}
