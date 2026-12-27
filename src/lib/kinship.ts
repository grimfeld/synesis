// Kinship derived the other way (CONTEXT.md, Kinship; ADR 0024).
//
// The engine answers each tie as written: a Character names their `father`,
// their `mother`, their `spouses` and their `ancestors`, and nothing else. A
// parent's children, a Character's siblings, a spouse named only by the other
// side and an ancestor's descendants are never stored; they are read here,
// from the same edges, for the Hub's Family section and the Family tree. An
// ancestor (ADR 0027) is never a parent: it stays out of `father`, `mother`,
// `children` and `spouses`; the Family tree draws it as a dotted line where
// `drawnAncestors` and the tree's rows allow. Pure: no engine, no React.
import type { DocSummary, Kinship, KinshipWarning } from "./api";
import { readField, setField, wholeField } from "./frontmatter";

/** Every Character's ties, indexed both ways. */
export interface KinGraph {
  /** id → the Character: everyone with a tie, an ancestor link included. */
  docs: Map<string, DocSummary>;
  father: Map<string, string>;
  mother: Map<string, string>;
  /** id → the ids of their children, whichever parent names them. */
  children: Map<string, string[]>;
  /** id → spouses on both sides: those they name first, in the order written, then those naming them. */
  spouses: Map<string, string[]>;
  /** id → the Characters they name in `ancestors`, in the order written. */
  ancestors: Map<string, DocSummary[]>;
  /** id → the Characters naming them in `ancestors`, by title. */
  descendants: Map<string, DocSummary[]>;
  warnings: KinshipWarning[];
}

/** One parent's children who share the same other parent (`null`: not named). */
export interface ChildGroup {
  other: DocSummary | null;
  /** What the other parent is to these children: the mother on a father's Hub. */
  otherRole: "father" | "mother";
  children: DocSummary[];
}

/** Siblings sharing exactly these parents with the Character: both, or one. */
export interface SiblingGroup {
  parents: DocSummary[];
  siblings: DocSummary[];
}

/** What a Character's Hub shows in its Family section. */
export interface Family {
  father: DocSummary | null;
  mother: DocSummary | null;
  spouses: DocSummary[];
  children: ChildGroup[];
  siblings: SiblingGroup[];
  /** Those this Character names in `ancestors`, in the order written. */
  ancestors: DocSummary[];
  /** Those naming this Character in `ancestors`, by title: never children or grandchildren. */
  descendants: DocSummary[];
  /** Warnings about this Character's own Kinship Properties. */
  warnings: KinshipWarning[];
}

function push(m: Map<string, string[]>, key: string, value: string) {
  const list = m.get(key);
  if (!list) m.set(key, [value]);
  else if (!list.includes(value)) list.push(value);
}

/** Index the engine's edges both ways. */
export function kinGraph(k: Kinship): KinGraph {
  const g: KinGraph = {
    docs: new Map(),
    father: new Map(),
    mother: new Map(),
    children: new Map(),
    spouses: new Map(),
    ancestors: new Map(),
    descendants: new Map(),
    warnings: k.warnings,
  };
  const named: [string, string][] = [];
  const addDoc = (m: Map<string, DocSummary[]>, key: string, d: DocSummary) => {
    const list = m.get(key);
    if (!list) m.set(key, [d]);
    else if (!list.some((x) => x.id === d.id)) list.push(d);
  };
  for (const e of k.edges) {
    g.docs.set(e.character.id, e.character);
    g.docs.set(e.kin.id, e.kin);
    if (e.relation === "ancestor") {
      addDoc(g.ancestors, e.character.id, e.kin);
      addDoc(g.descendants, e.kin.id, e.character);
      continue;
    }
    if (e.relation === "spouse") {
      push(g.spouses, e.character.id, e.kin.id);
      named.push([e.kin.id, e.character.id]);
    } else {
      // The engine leaves out a second father or mother; the first stands.
      const parents = e.relation === "father" ? g.father : g.mother;
      if (!parents.has(e.character.id)) parents.set(e.character.id, e.kin.id);
      push(g.children, e.kin.id, e.character.id);
    }
  }
  // Named by the other side only: added after the ones each names.
  for (const [who, by] of named) push(g.spouses, who, by);
  for (const list of g.descendants.values()) list.sort(byTitle);
  return g;
}

function byTitle(a: DocSummary, b: DocSummary): number {
  return a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
}

/**
 * Whether `id` has kin: names a father, mother, spouse or ancestor, or is
 * named so by someone. The one rule for being in the Family tree, for the
 * Hub's tree button and for the Show in Family tree Command (#155). An
 * ancestor link the tree leaves out (`drawnAncestors`) still counts: another
 * way up then joins the two, so both have other kin. (A link closing a
 * circle never reaches the edges: the engine leaves it out.)
 */
export function hasKin(k: Kinship, id: string): boolean {
  return k.edges.some((e) => e.character.id === id || e.kin.id === id);
}

/**
 * The ancestor links no other way up joins (#352): descendant id → the ids of
 * those ancestors, in the order written. Judged on the graph given, through
 * parents and ancestor links together: a link is left out when another way up
 * already joins the two (every parent between filled in, or another ancestor
 * who descends from this one), and when it would make a Character their own
 * ancestor (the engine already leaves such a link out; this holds whatever the
 * edges). The Family tree draws these less those its rows contradict, decided
 * once on the whole graph (`judgeAncestorLinks` in `familyTree.ts`). The Hub
 * lists every link.
 */
export function drawnAncestors(g: KinGraph): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [d, list] of g.ancestors) {
    const ups = (skip: string) => [
      ...[g.father.get(d), g.mother.get(d)].filter((p): p is string => !!p),
      ...list.map((x) => x.id).filter((x) => x !== skip),
    ];
    const kept = list
      .map((x) => x.id)
      .filter(
        (a) => a !== d && !above(g, a).has(d) && !ups(a).some((u) => u === a || above(g, u).has(a)),
      );
    if (kept.length) out.set(d, kept);
  }
  return out;
}

/** The Family section of `id`'s Hub. */
export function familyOf(g: KinGraph, id: string): Family {
  const doc = (x: string | undefined) => (x ? (g.docs.get(x) ?? null) : null);
  const fatherId = g.father.get(id);
  const motherId = g.mother.get(id);
  const spouseIds = g.spouses.get(id) ?? [];

  // Children, grouped by the other parent each names: under the spouses in
  // their order, then any other parent by title, then those naming no one.
  const groups = new Map<string, ChildGroup>();
  for (const c of g.children.get(id) ?? []) {
    const otherRole = g.father.get(c) === id ? "mother" : "father";
    const other = (otherRole === "mother" ? g.mother : g.father).get(c) ?? null;
    const key = other ?? `\0${otherRole}`;
    const group = groups.get(key) ?? { other: doc(other ?? undefined), otherRole, children: [] };
    group.children.push(g.docs.get(c)!);
    groups.set(key, group);
  }
  const otherRank = (other: string | null) => {
    if (other === null) return Number.MAX_SAFE_INTEGER;
    const i = spouseIds.indexOf(other);
    return i < 0 ? spouseIds.length : i;
  };
  const children: ChildGroup[] = [...groups.values()]
    .map((c) => ({ ...c, children: c.children.sort(byTitle) }))
    .sort((a, b) => {
      const ra = otherRank(a.other?.id ?? null);
      const rb = otherRank(b.other?.id ?? null);
      if (ra !== rb) return ra - rb;
      return a.other && b.other ? byTitle(a.other, b.other) : 0;
    });

  // Siblings: anyone else sharing a father or a mother, grouped by which.
  const sibs = new Map<string, { parents: string[]; siblings: DocSummary[] }>();
  const candidates = new Set([
    ...(fatherId ? (g.children.get(fatherId) ?? []) : []),
    ...(motherId ? (g.children.get(motherId) ?? []) : []),
  ]);
  candidates.delete(id);
  for (const s of candidates) {
    const shared = [
      fatherId && g.father.get(s) === fatherId ? fatherId : null,
      motherId && g.mother.get(s) === motherId ? motherId : null,
    ].filter((x): x is string => x !== null);
    if (shared.length === 0) continue;
    const key = shared.join("|");
    const group = sibs.get(key) ?? { parents: shared, siblings: [] };
    group.siblings.push(g.docs.get(s)!);
    sibs.set(key, group);
  }
  // Both parents first, then the father's side, then the mother's.
  const rank = (parents: string[]) =>
    parents.length === 2 ? 0 : parents[0] === fatherId ? 1 : 2;
  const siblings: SiblingGroup[] = [...sibs.values()]
    .sort((a, b) => rank(a.parents) - rank(b.parents))
    .map((s) => ({
      parents: s.parents.map((p) => g.docs.get(p)!),
      siblings: s.siblings.sort(byTitle),
    }));

  return {
    father: doc(fatherId),
    mother: doc(motherId),
    spouses: spouseIds.map((s) => g.docs.get(s)!),
    children,
    siblings,
    ancestors: g.ancestors.get(id) ?? [],
    descendants: g.descendants.get(id) ?? [],
    warnings: g.warnings.filter((w) => w.character.id === id),
  };
}

// ------------------------------------------------------------- editing (#152)

/**
 * What this Character already is to their children, the default for "Add
 * child": the father of one, so the father of the next. `null` asks: no child
 * yet, or the father of one and the mother of another (bad data), every time.
 */
export function parentRoleOf(g: KinGraph, id: string): "father" | "mother" | null {
  let father = false;
  let mother = false;
  for (const c of g.children.get(id) ?? []) {
    if (g.father.get(c) === id) father = true;
    if (g.mother.get(c) === id) mother = true;
  }
  if (father === mother) return null;
  return father ? "father" : "mother";
}

/** A link of a Kinship Property as written, and the Character it names, if any. */
export interface WrittenLink {
  /** As written: `[[Isaac]]`. */
  text: string;
  doc: { id: string; title: string } | null;
}

/**
 * What "Add child" may do with the child's `father` (or `mother`) as written:
 * write it when unset, nothing when it already names this parent, and refuse,
 * naming what it holds, when it names anyone else. Never overwritten.
 */
export type AddChildCheck =
  | { kind: "write" }
  | { kind: "already" }
  | { kind: "refused"; existing: string };

export function checkAddChild(current: WrittenLink[], parentId: string): AddChildCheck {
  if (current.length === 0) return { kind: "write" };
  const others = current.filter((l) => l.doc?.id !== parentId);
  if (others.length === 0) return { kind: "already" };
  return { kind: "refused", existing: others.map((l) => l.doc?.title ?? bareLink(l.text)).join(", ") };
}

/** `[[Isaac|the son]]` → `Isaac`; anything else as written. */
export function bareLink(text: string): string {
  const m = /^\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]$/.exec(text.trim());
  return m ? m[1].trim() : text.trim();
}

/** A Kinship Property's value as a list of what it holds, as written: a list, or one value. */
export function writtenLinks(v: unknown): string[] {
  const all = Array.isArray(v) ? v : v == null ? [] : [v];
  return all
    .filter((x): x is string | number => typeof x === "string" || typeof x === "number")
    .map((x) => String(x).trim())
    .filter(Boolean);
}

/** `spouses` with `link` added at the end, unless one entry already names that Character. */
export function withSpouse(current: WrittenLink[], link: string, id: string): string[] | null {
  if (current.some((l) => l.doc?.id === id)) return null;
  return [...current.map((l) => l.text), link];
}

/** `spouses` without the entries naming `id`; `null` when none is left, so the Property goes. */
export function withoutSpouse(current: WrittenLink[], id: string): string[] | null {
  const kept = current.filter((l) => l.doc?.id !== id).map((l) => l.text);
  return kept.length ? kept : null;
}

// ------------------------------------------------- ancestors editing (#350)

/** `ancestors` with `link` added at the end, unless one entry already names that Character. */
export function withAncestor(current: WrittenLink[], link: string, id: string): string[] | null {
  return withSpouse(current, link, id);
}

/**
 * `ancestors` without the entries naming `id`, every other entry kept as
 * written (links to no Character included); `null` when none is left, so
 * the Property goes.
 */
export function withoutAncestor(current: WrittenLink[], id: string): string[] | null {
  return withoutSpouse(current, id);
}

/**
 * The entry of `id`'s own `ancestors` a warning leaves out of the Ancestors
 * row (not a Character, or closing a circle), which the Family section
 * offers to remove; `null` for any other warning.
 */
export function removableAncestor(w: KinshipWarning, id: string): DocSummary | null {
  if (w.character.id !== id || w.property !== "ancestors") return null;
  if (w.kind === "not_a_character") return w.target;
  if (w.kind === "cycle") return w.path[1] ?? null;
  return null;
}

/**
 * A Kinship list Property's value as the entries it can write back with
 * nothing lost or changed: `[]` when unset, `null` when any entry is not
 * text (a map, a nested list, a number, yes/no) or does not read back as
 * written once rewritten. Nothing is written from a `null`.
 */
export function writableLinks(v: unknown): string[] | null {
  if (v == null) return [];
  const all = Array.isArray(v) ? v : [v];
  if (!all.every((x): x is string => typeof x === "string")) return null;
  const kept = all.map((x) => x.trim()).filter(Boolean);
  const back = readField(setField("", "ancestors", kept), "ancestors");
  const read = back == null ? [] : Array.isArray(back) ? back : [back];
  return read.length === kept.length && read.every((x, i) => x === kept[i]) ? kept : null;
}

/**
 * A Character's `ancestors` to rewrite: as front matter text `fm` holds it
 * (typing not yet saved included), or as `saved` (the engine's parse of the
 * file) when the text is in a form `readField` does not take. `null`, so
 * nothing is written, when either cannot be written back unchanged: the
 * parse sees a map or a list where the text reader saw text, or the text
 * goes on past what would be replaced (`wholeField`).
 */
export function writableAncestors(fm: string, saved: unknown): string[] | null {
  if (writableLinks(saved) === null || !wholeField(fm, "ancestors")) return null;
  const raw = readField(fm, "ancestors");
  return writableLinks(raw === undefined ? saved : raw);
}

/** Everyone above `id`: fathers, mothers and ancestors, on and on. */
function above(g: KinGraph, id: string): Set<string> {
  const seen = new Set<string>();
  const todo = [id];
  while (todo.length) {
    const x = todo.pop()!;
    const up = [g.father.get(x), g.mother.get(x), ...(g.ancestors.get(x) ?? []).map((d) => d.id)];
    for (const u of up) if (u && !seen.has(u)) (seen.add(u), todo.push(u));
  }
  return seen;
}

/** Everyone below `id`: children and descendants, on and on. */
function below(g: KinGraph, id: string): Set<string> {
  const seen = new Set<string>();
  const todo = [id];
  while (todo.length) {
    const x = todo.pop()!;
    const down = [...(g.children.get(x) ?? []), ...(g.descendants.get(x) ?? []).map((d) => d.id)];
    for (const d of down) if (!seen.has(d)) (seen.add(d), todo.push(d));
  }
  return seen;
}

/**
 * Who is linked to `id` by `ancestors` either way: the graph's links, and
 * those written but left out of the family for closing a circle.
 */
function linkedByAncestors(g: KinGraph, id: string): string[] {
  const out = [...(g.ancestors.get(id) ?? []), ...(g.descendants.get(id) ?? [])].map((d) => d.id);
  for (const w of g.warnings) {
    if (w.kind !== "cycle" || w.property !== "ancestors" || !w.path[1]) continue;
    if (w.character.id === id) out.push(w.path[1].id);
    else if (w.path[1].id === id) out.push(w.character.id);
  }
  return out;
}

/** Who stays near `id` in both pickers: themself, their parents and children, and anyone linked by `ancestors`. */
function nearExclude(g: KinGraph, id: string): Set<string> {
  const ex = new Set([id, ...linkedByAncestors(g, id), ...(g.children.get(id) ?? [])]);
  for (const p of [g.father.get(id), g.mother.get(id)]) if (p) ex.add(p);
  return ex;
}

/**
 * Who Add ancestor does not offer on `id`'s Hub: the near ones, and anyone
 * below `id`, who as their ancestor would make a Character their own.
 */
export function ancestorPickerExclude(g: KinGraph, id: string): Set<string> {
  const ex = nearExclude(g, id);
  for (const d of below(g, id)) ex.add(d);
  return ex;
}

/**
 * Who Add descendant does not offer on `id`'s Hub: the near ones, and anyone
 * above `id`, who as their descendant would make a Character their own ancestor.
 */
export function descendantPickerExclude(g: KinGraph, id: string): Set<string> {
  const ex = nearExclude(g, id);
  for (const a of above(g, id)) ex.add(a);
  return ex;
}

// ---------------------------------------------------------- Relations (#153)

/**
 * One row of a Character's Relations section: "mentor: Elijah" on Elisha's
 * Hub (`inverse` false), "mentor of: Elisha" on Elijah's (`inverse` true).
 * `property` is the Property's name as the user wrote it.
 */
export interface RelationRow {
  property: string;
  inverse: boolean;
  other: DocSummary;
}

/**
 * The Relations of `id` (CONTEXT.md, Relation), both ways: the ones this
 * Character names, in the order written, then the ones naming them, by the
 * naming Character's title. Kinship never appears: the engine leaves it out.
 */
export function relationsOf(k: Kinship, id: string): RelationRow[] {
  const out: RelationRow[] = [];
  const back: RelationRow[] = [];
  for (const r of k.relations) {
    if (r.character.id === id) out.push({ property: r.property, inverse: false, other: r.other });
    else if (r.other.id === id) back.push({ property: r.property, inverse: true, other: r.character });
  }
  return [...out, ...back];
}
