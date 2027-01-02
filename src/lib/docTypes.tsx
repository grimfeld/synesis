// What the UI does with a document type, one entry per type.
//
// The engine says what a type *is* (`DocTypeInfo`, filled into the arrays in
// `api.ts`); this says how it *looks*: which sections its Hub shows, which
// fields its New dialog offers, and how a submitted form becomes frontmatter.
//
// It is a `Record<DocType, …>`, not a lookup with a fallback. The switch this
// replaces ended in `default: return null`, so a type whose case was never
// written rendered an empty Hub and typechecked cleanly. A total map makes the
// same omission a compile error naming the missing key — the compiler asks the
// question a person forgets, the way `Query`/`Answer` does in the engine.
//
// Scripture's book/chapter/verse arithmetic is deliberately absent. That is
// ScriptureSection's own logic and already sits in one place; splitting it
// across three descriptors would move complexity rather than concentrate it.
import type { ReactNode } from "react";
import type {
  DocSummary,
  DocType,
  DocumentPayload,
  Descent,
  EventCharacters,
  Frontmatter,
  PropertyType,
} from "@/lib/api";
import type { SaveStatus } from "@/lib/liveDocument";
import { tieEntry } from "@/lib/tieList";

/** Everything a Hub section might need, whatever the type turns out to be. */
export interface SectionProps {
  doc: DocumentPayload;
  book?: { number: number; name: string; chapters: number[] };
  title: string;
  fm: string;
  onFmChange: (fm: string) => void;
  /** Dates named on this page and not yet written (`AddedDates`). */
  added: AddedDates;
  /** Where the page's last save stands: a section that writes may report its failure. */
  status: SaveStatus;
  /** An Event's Character count (`api.eventCharacters`); undefined otherwise or while it loads. */
  eventCharacters?: EventCharacters;
  /** A Translation's Descent (`api.descent`); undefined otherwise or while it loads. */
  descent?: Descent;
  /** The Artifacts that carry a Translation (`api.artifactsCarrying`); undefined otherwise or while it loads. */
  carriers?: DocSummary[];
}

/**
 * The Dates a Hub's user has named and not yet typed into, and the one to
 * focus. Local to the page until a value is typed: a blank Date is not a Date,
 * so neither the file nor the Vault's schema hears of it. Shared by the Dates
 * section's "Add Date" and the Properties section's "Add property", which
 * hands a Date over rather than write it.
 */
export interface AddedDates {
  names: readonly string[];
  focus: string | null;
  add: (names: readonly string[]) => void;
  drop: (name: string) => void;
}

/** The form state of the New dialog, as the user has filled it in so far. */
export interface FieldProps {
  f: Record<string, string>;
  set: (k: string, v: string) => void;
  title: string;
  setTitle: (t: string) => void;
}

/** What a submitted New dialog becomes. */
export interface Built {
  /** The settled title. Empty only for a Clipping, which has none (ADR 0013). */
  title: string;
  fields: Frontmatter;
  /** The body to write, when the type makes one from the form. */
  body?: string;
}

export interface DocTypeUi {
  /** The Hub's type-specific sections, or null where a type shows none. */
  Sections?: (p: SectionProps) => ReactNode;
  /** The New dialog's type-specific fields. */
  Fields?: (p: FieldProps) => ReactNode;
}

/**
 * The pair of Date Properties a page of this type is offered for its Span
 * (CONTEXT.md), or null where the type has no date convention.
 *
 * A suggestion, never a constraint. Any document carrying a recognised pair
 * gets its Span drawn whatever its type (`SPAN_PAIRS` in lib/timeline.ts), so a
 * Character who also has `start`/`end` for a reign keeps that Span; this only
 * decides which pair the New dialog and the Hub put in front of the user.
 * A Place's `start`/`end` is when it existed — a city, a kingdom, a province
 * (CONTEXT.md, Place). Concept is null on purpose: an idea has no lifetime
 * the vault records.
 *
 * Lives here rather than in the engine because Span recognition lives in the
 * UI; splitting the concept across layers would be worse than either home. If
 * recognition ever moves into the engine — the Timeline asking for Spans rather
 * than deriving them — this belongs in `DocTypeInfo` and moves with it.
 */
export const SPAN: Record<DocType, readonly [string, string] | null> = {
  character: ["born", "died"],
  event: ["start", "end"],
  journey: ["start", "end"],
  translation: ["start", "end"],
  // One Date, `made`, not a Span: when it was found is text (ADR 0038).
  artifact: null,
  place: ["start", "end"],
  concept: null,
  source: null,
  note: null,
  clipping: null,
  composition: null,
  book: null,
  chapter: null,
  verse: null,
  dashboard: null,
  other: null,
};

/**
 * Whether a page of this type whose Span has a start and no end runs on: a
 * Place that began and has not ended is a city still standing (CONTEXT.md,
 * Place), drawn to the Timeline's edge and inside every later Period.
 *
 * Only a Place. A Character with `born` alone is not known to be alive, and an
 * Event's lone `start` is its moment. The one place this rule is written:
 * the Timeline (`buildLanes`) and anything narrowing to a Period read it here.
 */
export const RUNS_ON: Record<DocType, boolean> = {
  place: true,
  character: false,
  event: false,
  journey: false,
  translation: false,
  artifact: false,
  dashboard: false,
  concept: false,
  source: false,
  note: false,
  clipping: false,
  composition: false,
  book: false,
  chapter: false,
  verse: false,
  other: false,
};

/**
 * One thing the Hub's "Add Date" control offers (Dates section).
 *
 * `pair` is the whole Span the type suggests — "Add lifespan" for
 * `born`/`died`, "Add Span" for `start`/`end`; `half` is the one half missing
 * when the other is there; `named` is a Date the user names themselves.
 */
export type DateAdd =
  | { kind: "pair"; names: readonly [string, string]; label: "lifespan" | "span" }
  | { kind: "half"; name: string }
  | { kind: "named" };

/**
 * What "Add Date" offers a page of this type, given the Date Properties it
 * already has (or that were just added and not yet filled in).
 *
 * Only ever what is possible: the half that is missing, nothing of the pair
 * once both halves exist, so the control never makes a duplicate. A named
 * Date is always on offer.
 */
export function dateAdds(type: DocType, present: readonly string[]): DateAdd[] {
  const out: DateAdd[] = [];
  const span = SPAN[type];
  if (span) {
    const missing = span.filter((n) => !present.includes(n));
    if (missing.length === 2) {
      out.push({
        kind: "pair",
        names: span,
        label: span[0] === "born" ? "lifespan" : "span",
      });
    } else if (missing.length === 1) {
      out.push({ kind: "half", name: missing[0] });
    }
  }
  out.push({ kind: "named" });
  return out;
}

/**
 * The types whose Hub has a Dates section: `HubView` renders it from this
 * list. A Source's or a Scripture Hub's Dates stay in its Properties section.
 */
export const HAS_DATES_SECTION: readonly DocType[] = [
  "character",
  "event",
  "journey",
  "place",
  "concept",
  "translation",
];

/** What a Dates field can hold as one text: text, a number, or nothing yet. */
function dateText(v: unknown): string | null {
  if (v == null) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number") return String(v);
  return null;
}

/** What `dateRows` and `propertiesLeftOut` read about a Hub. */
export interface HubDates {
  type: DocType;
  /** The page's own front matter, as parsed: the rows follow it. */
  frontmatter: Frontmatter;
  /** The Vault's Property types (ADR 0006). */
  types: Readonly<Record<string, PropertyType>>;
  /** Properties the page edits with a control of its own (a Place's kind, Aliases). */
  owned: readonly string[];
}

/** The page's Dates in the file's order: typed Date, one text or number or empty, not owned. */
function datesInFile({ frontmatter, types, owned }: HubDates): string[] {
  return Object.entries(frontmatter)
    .filter(
      ([k, v]) => types[k] === "date" && dateText(v) != null && !owned.includes(k),
    )
    .map(([k]) => k);
}

/**
 * The rows of a Hub's Dates section, every one an editable field.
 *
 * The rows follow the page's front matter and the Vault's schema rather than
 * the engine's list of Dates (`dates`), which skips an empty value and is not
 * refetched when a type changes; `dates` only says whether a saved value reads
 * as a Date. Order: the Span the type suggests, in the Span's order, then the
 * other Dates in the file's order, then the names just added through "Add
 * Date" and not yet typed into (`added`). An added name counts only while the
 * front matter lacks it and the schema types it Date or not at all: once
 * written or retyped, the file and the schema alone say where it is shown.
 * `present` is every name the page has
 * or was just given, once each — what `dateAdds` reads.
 *
 * `placed` names the Dates whose Place is shown beside them (a Character's
 * Born and Died, spec #355): such a row shows, with an empty Date, even when
 * the file holds no Date of that name, as an added one does.
 */
export function dateRows<R extends { name: string }>(
  hub: HubDates & { dates: readonly R[]; added: readonly string[]; placed?: readonly string[] },
): {
  present: string[];
  rows: { name: string; value: string; row: R | null }[];
} {
  const span: readonly string[] = SPAN[hub.type] ?? [];
  const inFile = datesInFile(hub);
  const pending = [...hub.added, ...(hub.placed ?? [])].filter(
    (n) =>
      !Object.hasOwn(hub.frontmatter, n) && (hub.types[n] ?? "date") === "date",
  );
  const names = [
    ...span.filter((n) => inFile.includes(n) || pending.includes(n)),
    ...inFile.filter((n) => !span.includes(n)),
    ...pending.filter((n) => !span.includes(n)),
  ];
  const present = [...new Set(names)];
  const byName = new Map(hub.dates.map((d) => [d.name, d]));
  const rows = present.map((name) => ({
    name,
    value: dateText(hub.frontmatter[name]) ?? "",
    row: byName.get(name) ?? null,
  }));
  return { present, rows };
}

/**
 * What a Hub's Properties section leaves out: what the page edits with a
 * control of its own, and exactly the Dates its Dates section shows, so no
 * value is offered twice and none is offered nowhere. A Hub without a Dates
 * section keeps its Dates in Properties.
 */
export function propertiesLeftOut(hub: HubDates): string[] {
  return [
    ...hub.owned,
    ...(HAS_DATES_SECTION.includes(hub.type) ? datesInFile(hub) : []),
  ];
}

/** Whichever halves of a type's Span the user filled in. */
function spanOf(type: DocType, f: Record<string, string>): Frontmatter {
  const out: Frontmatter = {};
  for (const name of SPAN[type] ?? []) {
    if (f[name]?.trim()) out[name] = f[name].trim();
  }
  return out;
}

/**
 * A page picked into one of the New dialog's list fields (an Event's
 * Characters): the page, and the link it is written as (`tieEntry`, made when
 * it was picked, so a page created by the picker counts).
 */
export interface PickedTie {
  id: string;
  title: string;
  entry: string;
}

/**
 * The pages a list field holds. The dialog's fields are all strings, so the
 * list travels as JSON in one of them; anything else it holds is nothing
 * picked, never a link.
 */
export function pickedTies(value: string | undefined): PickedTie[] {
  if (!value) return [];
  try {
    const list: unknown = JSON.parse(value);
    if (!Array.isArray(list)) return [];
    return list.filter(
      (x): x is PickedTie =>
        !!x &&
        typeof x === "object" &&
        typeof x.id === "string" &&
        typeof x.title === "string" &&
        typeof x.entry === "string",
    );
  } catch {
    return [];
  }
}

/** The field with `tie` added at the end, unless that page is already picked. */
export function pickTie(value: string | undefined, tie: PickedTie): string {
  const list = pickedTies(value);
  if (list.some((x) => x.id === tie.id)) return JSON.stringify(list);
  return JSON.stringify([...list, tie]);
}

/** The New dialog's Aliases, kept in its form as a JSON list of strings; anything else is none. */
export function formAliases(value: string | undefined): string[] {
  try {
    const list: unknown = JSON.parse(value ?? "[]");
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** The field without the page `id`, the others kept in order. */
export function unpickTie(value: string | undefined, id: string): string {
  return JSON.stringify(pickedTies(value).filter((x) => x.id !== id));
}

/**
 * The New Event dialog's Place fields for the Place picked, or none when the
 * pick is cleared: its title and its id.
 */
export function eventPlaceFields(doc: DocSummary | undefined): Record<string, string> {
  return { place: doc?.title ?? "", place_id: doc?.id ?? "" };
}

/**
 * The New Event form at Create, its Place picked linked against `docs` as they
 * are then (`tieEntry`, a path link when another page shares its title).
 */
export function withPlaceLink(f: Record<string, string>, docs: DocSummary[]): Record<string, string> {
  const place = docs.find((d) => d.id === f.place_id);
  return place ? { ...f, place_link: tieEntry(place, docs) } : f;
}

/**
 * Turn a filled-in New dialog into frontmatter, per type.
 *
 * Pure, and kept out of the dialog's submit handler so it can be read and
 * tested without a vault: the handler around it resolves a Source, copies a
 * Cover and calls the engine, and these rules were only ever reachable by
 * driving the app.
 *
 * A Clipping is absent on purpose — its Source may have to be created before
 * its frontmatter can name one, which is not a pure decision. Its title rule
 * lives in `titleFor` below, which is the part that is.
 */
export const FRONTMATTER: Record<
  DocType,
  ((f: Record<string, string>) => Frontmatter) | null
> = {
  source: (f) => {
    const out: Frontmatter = { kind: f.kind || "article" };
    if (f.url) out.url = f.url;
    if (f.date) out.date = f.date;
    if (f.cover) out.cover = f.cover;
    // Only ever a Source the picker resolved, so the link cannot dangle;
    // `parent_link` is the link it chose (a path link when the title is shared).
    if (f.parent_link) out.parent = f.parent_link;
    else if (f.parent) out.parent = `[[${f.parent}]]`;
    return out;
  },
  place: (f) => {
    const out: Frontmatter = {};
    // `place_kind` in the dialog, so a Source's default `kind` cannot leak in.
    if (f.place_kind) out.kind = f.place_kind;
    if (f.lat) out.lat = Number(f.lat);
    if (f.lon) out.lon = Number(f.lon);
    if (f.modern_name) out.modern_name = f.modern_name;
    // From a Bible place picked in the dialog (ADR 0029, PLAN §43).
    if (f.bible_place) out.bible_place = f.bible_place;
    const aliases = [...new Set(formAliases(f.aliases).map((a) => a.trim()).filter(Boolean))];
    if (aliases.length) out.aliases = aliases;
    Object.assign(out, spanOf("place", f));
    return out;
  },
  event: (f) => {
    const out: Frontmatter = spanOf("event", f);
    // `place_link` is the link to the Place picked (`withPlaceLink` at Create,
    // or the Timeline's Lane, `spotEventFields`: a path link when its title is
    // shared); a bare title is linked by name.
    if (f.place_link) out.place = f.place_link;
    else if (f.place) out.place = `[[${f.place}]]`;
    // Always a list, even of one: the shape an Event's `characters` keeps.
    const characters = pickedTies(f.characters).map((c) => c.entry);
    if (characters.length) out.characters = characters;
    return out;
  },
  // `source_link` is what the Source picker wrote for the Source picked
  // (`sourceLink`: a path link when its title is shared); a bare title, as
  // "New Note from" a Source passes, is linked by name.
  note: (f) => {
    if (f.source_link) return { source: f.source_link };
    if (f.source) return { source: `[[${f.source}]]` };
    return {};
  },
  composition: (f) => {
    const out: Frontmatter = {};
    if (f.occasion) out.occasion = f.occasion;
    if (f.date) out.date = f.date;
    return out;
  },
  clipping: null,
  // Both carry a Span and nothing else the dialog collects. `spanOf` keeps the
  // two from drifting apart from the pair `SPAN` offers.
  character: (f) => spanOf("character", f),
  concept: null,
  journey: (f) => spanOf("journey", f),
  translation: (f) => spanOf("translation", f),
  artifact: null,
  book: null,
  chapter: null,
  verse: null,
  dashboard: null,
  other: null,
};

/**
 * The title a new document is created with.
 *
 * A Clipping gets none at all: the engine names its file from the Citation in
 * its frontmatter, and a machine-made title is still a title (ADR 0013). A
 * Note left blank is stamped with the moment it was captured, because quick
 * capture is for a thought that has not been named yet; every other type falls
 * back to a placeholder the user can see and change.
 */
export function titleFor(
  type: DocType,
  typed: string,
  now: () => string,
  untitled: string,
): string {
  const title = typed.trim();
  if (type === "clipping") return "";
  if (title) return title;
  return type === "note" ? now() : untitled;
}
