// Map filtering (PLAN §19): the pure predicate behind the Map view's own
// filter axes, kept here so it is tested once (`test:unit`) and the view stays
// a dumb map shell — the `src/lib/timeline.ts` (§16.13) precedent.
//
// The axes are AND across, OR within (§19.5). The Timeline's type axis is dead
// here (everything is a Place) and its viewport cull is meaningless (the map is
// a viewport; panning already culls), so the Map's own are title search, the
// Book a Place is mentioned in, and whether anything mentions it at all. Tags
// are the shared filter's, the one the Timeline has too (lib/mapPeriod, spec
// #533).
import { unpackVerse, type BookMeta, type DocSummary, type Frontmatter, type GazetteerHit, type Lang, type NameEntry, type SiteCertainty } from "./api";
import { spanText } from "./events";
import { fold } from "./names";

/** What the Map's own filters currently restrict to (PLAN §19.5). */
export interface MapFilters {
  /** Substring of the title, folded; empty means no search restriction. */
  search: string;
  /** Book numbers a Place must be mentioned in one of; empty means no restriction. */
  books: number[];
  /** When true, hide Places nothing mentions (§19.5: the gazetteer rescue). */
  mentionedOnly: boolean;
  /**
   * Journeys drawn as routes, by document id. Off by default (§19.3); one switched
   * on in the Journeys list (MapJourneys) draws the whole route and shows every Stop, whatever the other
   * filters say (§19.7).
   */
  journeys: string[];
  /**
   * What a pin's colour answers (PLAN §27.5). Not a filter: it hides nothing,
   * so it lives here only to share the store and the round trip to a Hub.
   */
  colorBy: ColorBy;
  /**
   * The Tags (by name) or Books (as numbers in text) the Tag or Book rule
   * colours, in chip order, at most `MAX_COLORED` (PLAN §27.6). Emptied when
   * the rule changes: a Tag is not a Book.
   */
  colored: string[];
}

export const NO_MAP_FILTERS: MapFilters = {
  search: "",
  books: [],
  mentionedOnly: false,
  journeys: [],
  colorBy: "kind",
  colored: [],
};

/**
 * How many restrictions the user added. `mentionedOnly` counts: unlike the
 * Timeline's viewport cull (§16, a mode), it hides Places outright.
 *
 * Journeys switched on deliberately do not count. They add Places to the map rather
 * than removing any, so counting them would read as "4 filters narrowing this"
 * while the map got busier.
 */
export function activeCount(f: MapFilters): number {
  return (
    f.books.length +
    (f.search.trim() ? 1 : 0) +
    (f.mentionedOnly ? 1 : 0)
  );
}


/** What the axes, and the colours, need to know about each Place beyond its summary. */
export interface PlaceFacts {
  /** Tags on the Place itself: what Colour by Tag reads, and the Tags the shared filter offers. */
  tags: Map<string, string[]>;
  /** Book numbers the Place is mentioned in, from documents that link to it. */
  books: Map<string, number[]>;
  /** How many documents mention the Place. */
  mentions: Map<string, number>;
}

export const NO_FACTS: PlaceFacts = {
  tags: new Map(),
  books: new Map(),
  mentions: new Map(),
};

/**
 * The Places left after the Map's own filters. Facts are injected rather than
 * fetched so this stays pure; the view supplies them from the engine.
 */
export function filterPlaces(
  places: DocSummary[],
  f: MapFilters,
  facts: PlaceFacts = NO_FACTS,
): DocSummary[] {
  const books = new Set(f.books);
  const needle = fold(f.search.trim());
  return places.filter((p) => {
    if (needle && !fold(p.title).includes(needle)) return false;
    if (books.size > 0) {
      const own = facts.books.get(p.id) ?? [];
      if (!own.some((b) => books.has(b))) return false;
    }
    if (f.mentionedOnly && (facts.mentions.get(p.id) ?? 0) === 0) return false;
    return true;
  });
}

/**
 * The Tags Colour by Tag offers: only those present on Places, so a colour can
 * never match nothing (the §16.12 rule).
 */
export function placeTags(places: DocSummary[], facts: PlaceFacts): string[] {
  const seen = new Map<string, string>();
  for (const p of places)
    for (const tg of facts.tags.get(p.id) ?? []) seen.set(fold(tg), tg);
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

/** The Book numbers offered as chips, ascending in canon order. */
export function placeBooks(places: DocSummary[], facts: PlaceFacts): number[] {
  const seen = new Set<number>();
  for (const p of places)
    for (const b of facts.books.get(p.id) ?? []) seen.add(b);
  return [...seen].sort((a, b) => a - b);
}

// ---------------------------------------------------------------------------
// Routes (PLAN §19.10)
// ---------------------------------------------------------------------------

/**
 * Route colours, cycled by index rather than chosen per Journey (§19.10): a
 * palette means nothing has to be picked before anything is visible. These are
 * CSS custom properties so dark mode swaps them like every other type colour.
 */
export const ROUTE_TOKENS = [
  "--c-route-1",
  "--c-route-2",
  "--c-route-3",
  "--c-route-4",
  "--c-route-5",
] as const;

/** The CSS variable naming the colour of the nth drawn Journey. */
export function routeToken(i: number): string {
  return ROUTE_TOKENS[((i % ROUTE_TOKENS.length) + ROUTE_TOKENS.length) % ROUTE_TOKENS.length];
}

/**
 * A Journey's Dates as its row in the Journeys list says them: its `start`
 * and `end` as written, joined as an Event's are, or null when it has none.
 * DocSummary carries Dates for Events only, so they come from the Date rows.
 */
export function journeyDates(id: string, rows: { doc: { id: string }; name: string; text: string }[]): string | null {
  const own = (name: string) => rows.find((r) => r.doc.id === id && r.name === name)?.text;
  return spanText(own("start"), own("end"));
}

/** A Character's birth and death as written, joined as an Event's Dates are, or null (spec #545). */
export function characterDates(id: string, rows: { doc: { id: string }; name: string; text: string }[]): string | null {
  const own = (name: string) => rows.find((r) => r.doc.id === id && r.name === name)?.text;
  return spanText(own("born"), own("died"));
}

/** A point on the map, in [lat, lon]. */
export type LatLon = [number, number];

/** Where the Places with both coordinates stand. */
export function positionsOf(places: { lat?: number | null; lon?: number | null }[]): LatLon[] {
  return places.flatMap(({ lat, lon }): LatLon[] => (lat != null && lon != null ? [[lat, lon]] : []));
}

/**
 * How far a leg bows away from the straight line, as a fraction of its length.
 * Small enough to read as "A then B", large enough to separate an outbound leg
 * from the return between the same two Places.
 */
export const BULGE = 0.15;

/**
 * The control point of the quadratic Bézier drawn for one leg.
 *
 * The bulge is always to the same side *relative to travel* (the left-hand
 * normal of a→b), which is what keeps a return leg clear of its outbound twin:
 * b→a has the opposite travel direction, so its bulge lands on the other side
 * of the line. A fixed compass direction would put both bulges together and
 * defeat the point.
 */
export function controlPoint(a: LatLon, b: LatLon): LatLon {
  const [alat, alon] = a;
  const [blat, blon] = b;
  const mid: LatLon = [(alat + blat) / 2, (alon + blon) / 2];
  const dlat = blat - alat;
  const dlon = blon - alon;
  // Left-hand normal of the direction of travel.
  return [mid[0] - dlon * BULGE, mid[1] + dlat * BULGE];
}

/** Sample a quadratic Bézier, so the curve can be drawn as a polyline. */
export function bezierLeg(a: LatLon, b: LatLon, steps = 24): LatLon[] {
  const c = controlPoint(a, b);
  const out: LatLon[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    out.push([
      u * u * a[0] + 2 * u * t * c[0] + t * t * b[0],
      u * u * a[1] + 2 * u * t * c[1] + t * t * b[1],
    ]);
  }
  return out;
}

/**
 * The drawable Stops of a Journey, in travel order, each carrying the position
 * it occupies in the *full* route. Numbering counts every Stop the user wrote,
 * so a Stop that cannot be drawn leaves a gap in the numbers rather than
 * renumbering the ones after it (§19.8: skipped, never silently dropped).
 */
export interface RoutePoint {
  id: string;
  title: string;
  at: LatLon;
  /** 1-based position in the whole route, undrawable Stops included. */
  n: number;
}

interface StopLike {
  status: string;
  doc: { id: string; title: string; lat: number | null; lon: number | null } | null;
}

export function routePoints(stops: StopLike[]): RoutePoint[] {
  const out: RoutePoint[] = [];
  stops.forEach((s, i) => {
    const d = s.doc;
    if (s.status !== "ok" || !d || d.lat == null || d.lon == null) return;
    out.push({ id: d.id, title: d.title, at: [d.lat, d.lon], n: i + 1 });
  });
  return out;
}

/** How many Stops of a Journey cannot be drawn, for the Hub's warning. */
export function undrawable(stops: StopLike[]): number {
  return stops.filter((s) => s.status !== "ok").length;
}

// ---- the Stop picker on a Journey's Hub (PLAN §19.11)

/** Disambiguated gazetteer names ("Bethlehem 1") become plain titles. */
export function gazetteerTitle(name: string): string {
  return name.replace(/ \d+$/, "");
}

/**
 * The name a Bible place is shown and titled under, in the app's language:
 * its French name in French, else the English one without its number (PLAN
 * §40). Every picker's row and the title a pick gives go through here.
 */
export function hitName(hit: GazetteerHit, lang: Lang): string {
  return (lang === "fr" && hit.name_fr) || gazetteerTitle(hit.name);
}

/** What a Bible place's row reads (PLAN §40, rows), so that two places of one name read differently. */
export interface PlaceRow {
  name: string;
  /** What tells it apart when its name is shared ("in Pisidia", "de Pisidie"), or null. */
  note: string | null;
  /** The note's language where it is not the row's: an English note in a French row. */
  noteLang?: Lang;
  /** Its modern name, when that is not the name itself. */
  modern: string | null;
  /** The modern name's language where it is not the row's: it is the English source's. */
  modernLang?: Lang;
  /** Its first verses as Passages, the book named again only when it changes. */
  verses: string[];
  /** How many verses name it in all. */
  count: number;
}

/** The books' names in the app's language, as `api.books` gives them. */
export type BookNames = Pick<BookMeta, "number" | "name">[];

/** Packed VerseIds as Passages ("Acts 13:14", "14:19", "2 Timothy 3:11"). */
function verseLabels(verses: number[], books: BookNames): string[] {
  let last: number | null = null;
  return verses.map((packed) => {
    const { book, chapter, verse } = unpackVerse(packed);
    const ref = `${chapter}:${verse}`;
    const same = book === last;
    last = book;
    return same ? ref : `${books.find((b) => b.number === book)?.name ?? String(book)} ${ref}`;
  });
}

/**
 * The verses a row shows: its first ones, led by the one the page's Passages
 * matched when there is one (PLAN §40), as many as the first ones.
 */
function shownVerses(hit: GazetteerHit): number[] {
  const cited = hit.cited_verse;
  if (cited == null) return hit.first_verses;
  const n = Math.max(hit.first_verses.length, 1);
  return [cited, ...hit.first_verses.filter((x) => x !== cited)].slice(0, n);
}

/**
 * A Bible place's row in the app's language. In French its note is ACAI's
 * French one, else the English note; the English note and the modern name
 * say they are English there, so a screen reader reads them as English.
 */
export function placeRow(hit: GazetteerHit, books: BookNames, lang: Lang): PlaceRow {
  const name = hitName(hit, lang);
  const frNote = lang === "fr" ? hit.note_fr : null;
  const note = frNote || hit.note || null;
  const modern = hit.modern_name && hit.modern_name !== name ? hit.modern_name : null;
  const inFrench = lang === "fr";
  return {
    name,
    note,
    noteLang: inFrench && note && note !== frNote ? "en" : undefined,
    modern,
    modernLang: inFrench && modern ? "en" : undefined,
    verses: verseLabels(shownVerses(hit), books),
    count: hit.verses,
  };
}

/**
 * A choice in the Stop picker: a Place the Vault holds, or one to create from
 * a Bible place. A Place the engine recognized as a Bible place carries that
 * place's row under its own title, so the picker marks it as the user's own
 * with what the list knows of it (PLAN §43). A Bible place the Vault may
 * already hold, near another of its name, carries the question to ask first.
 */
export type StopChoice = HeldChoice | BiblePlaceChoice;

/** A Place the Vault holds, in a picker; `row` when it is a recognized Bible place. */
export type HeldChoice = { kind: "place"; doc: DocSummary; row?: PlaceRow };

/** A Bible place to make a Place from, in a picker; `ask` when the Vault's Place of its name may be it. */
export type BiblePlaceChoice = { kind: "gazetteer"; hit: GazetteerHit; title: string; row: PlaceRow; ask?: PlaceQuestion };

/**
 * "Which one is your Jericho?" (PLAN §43): the Vault's Place lies within 50 km
 * of two or more Bible places of its name, so the app asks rather than guess.
 */
export interface PlaceQuestion {
  doc: DocSummary;
  /** The Bible places it may be, the most-mentioned first, each shown with its verses. */
  near: GazetteerHit[];
}

/**
 * The front matter a Place made from a gazetteer entry starts with: its
 * position, modern name and kind, so it is on the Map at once (§19.11), and
 * the ID of its entry in the list (`bible_place`, ADR 0029).
 */
export function placeFields(hit: GazetteerHit): Frontmatter {
  return {
    lat: hit.lat,
    lon: hit.lon,
    modern_name: hit.modern_name,
    ...(hit.kind ? { kind: hit.kind } : {}),
    bible_place: hit.id,
  };
}

/** The names a Place picked from the Bible places gets (PLAN §43). */
export interface PickedPlace {
  /** In the app's language; "Antioch (of Pisidia)" where the name is shared and the plain one is not its own. */
  title: string;
  /** The plain name when the title says which it is, then its name in the other language; never a modern name. */
  aliases: string[];
  /** Its plain name and its name in the other language, whatever the title: what it is called in a text. */
  names: string[];
  /** `placeFields`, with the Aliases when there are any. */
  fields: Frontmatter;
}

/**
 * What tells a Bible place apart in a title, in `lang` (PLAN §43): its note
 * when that is a short label in the title's language, else its modern name
 * when it differs from the plain name, else nothing. In English a label is a
 * note starting "in " or "of ", and "in Pisidia" reads "of Pisidia" after a
 * name, as "Antioch of Pisidia" does; a sentence of commentary never reaches
 * a title. In French only the French note is one, never the English.
 */
function qualifier(hit: GazetteerHit, lang: Lang, plain: string): string | null {
  if (lang === "fr" && hit.note_fr) return hit.note_fr;
  if (lang === "en" && hit.note && /^(in|of) /.test(hit.note)) return hit.note.replace(/^in /, "of ");
  return hit.modern_name && fold(hit.modern_name) !== fold(plain) ? hit.modern_name : null;
}

/**
 * The title, Aliases and front matter a Bible place picked in `lang` gives a
 * new Place. Titled in the app's language, its name in the other language an
 * Alias (none when they are the same). Among places sharing a name the
 * most-mentioned takes the plain title and the others say which they are,
 * with the plain name as an Alias; so does the most-mentioned when one of
 * the Vault's `places` already has the plain title, which is never renamed.
 */
export function pickedPlace(hit: GazetteerHit, lang: Lang, places: DocSummary[]): PickedPlace {
  const plain = hitName(hit, lang);
  const other = hitName(hit, lang === "fr" ? "en" : "fr");
  const share = lang === "fr" ? hit.share_fr : hit.share_en;
  const taken = places.some((p) => fold(p.title) === fold(plain));
  const which = share === "other" || (share === "most_mentioned" && taken) ? qualifier(hit, lang, plain) : null;
  const title = which ? `${plain} (${which})` : plain;
  const names = [...new Set([plain, other])];
  const aliases = names.filter((n) => n !== title);
  return { title, aliases, names, fields: { ...placeFields(hit), ...(aliases.length ? { aliases } : {}) } };
}

/**
 * The Aliases a Bible place picked for a page titled `title` gets (the New
 * Place dialog, and a missing page made a Place, PLAN §43): the pick's names, its plain one and
 * the other language's, other than `title`, case aside (accents count). A title that says which place it
 * is ("Antioch (of Pisidia)") is not among them: no text names it so, and
 * its plain name already is one.
 */
export function aliasesUnder(picked: PickedPlace, title: string): string[] {
  // The pick's own title: its Aliases as they are, a French spelling in another case too.
  if (title === picked.title) return picked.aliases;
  const kept = title.toLowerCase();
  return picked.names.filter((n) => n.toLowerCase() !== kept);
}

/**
 * The New Place form a Bible place picked fills, with `aliases` as its
 * Aliases: the fields `FRONTMATTER.place` turns into `placeFields`. No kind in
 * the list sets none, so a kind already chosen stays.
 */
export function pickedPlaceForm(hit: GazetteerHit, aliases: string[]): Record<string, string> {
  return {
    bible_place: hit.id,
    aliases: JSON.stringify(aliases),
    lat: String(hit.lat),
    lon: String(hit.lon),
    modern_name: hit.modern_name,
    ...(hit.kind ? { place_kind: hit.kind } : {}),
  };
}

/**
 * A query's choices in three runs: the Vault's Places whose title matches,
 * best match first; the Places the Vault holds that the search found by
 * something else (by ID or a Passage: "Acts 13" names Cyprus), in the
 * search's order; then the Bible places the engine did not recognize in the
 * Vault (PLAN §43). A Place it recognized carries the Bible place's row; one
 * that only shares the name is listed beside the list's row, which asks
 * first when the Place lies near two of that name.
 */
function choiceRuns(query: string, places: DocSummary[], hits: GazetteerHit[], books: BookNames, lang: Lang) {
  const q = fold(query.trim());
  if (!q) return { own: [], held: [], found: [] };
  const score = (title: string) => {
    const n = fold(title);
    return n.startsWith(q) ? 3 : n.includes(" " + q) ? 2 : n.includes(q) ? 1 : 0;
  };
  const byId = new Map(places.map((p) => [p.id, p]));
  // The Bible place each recognized Place is, as its row under the Place's title.
  const rows = new Map<string, PlaceRow>();
  for (const hit of hits)
    for (const t of hit.vault) {
      const doc = byId.get(t.doc);
      if (t.tie === "same" && doc && !rows.has(doc.id)) rows.set(doc.id, { ...placeRow(hit, books, lang), name: doc.title });
    }
  const choice = (doc: DocSummary): HeldChoice => {
    const row = rows.get(doc.id);
    return row ? { kind: "place", doc, row } : { kind: "place", doc };
  };
  const own = places
    .map((doc) => ({ doc, s: score(doc.title) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.doc.title.length - b.doc.title.length || a.doc.title.localeCompare(b.doc.title))
    .map((x) => choice(x.doc));
  const listed = new Set(own.map((c) => c.doc.id));
  const held: HeldChoice[] = [];
  const seen = new Set<string>();
  const found: BiblePlaceChoice[] = [];
  for (const hit of hits) {
    // The ties to the Vault's Places, each with its Place.
    const ties = hit.vault.flatMap((t) => {
      const doc = byId.get(t.doc);
      return doc ? [{ ...t, place: doc }] : [];
    });
    // Every Place tied to it is listed, once: the user's own come before the list's.
    for (const t of ties)
      if (!listed.has(t.doc)) {
        listed.add(t.doc);
        held.push(choice(t.place));
      }
    // Recognized: the Vault's Place is this one, never offered as new.
    if (ties.some((t) => t.tie === "same")) continue;
    const title = hitName(hit, lang);
    const key = `${fold(title)}|${hit.lat}|${hit.lon}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const unsure = ties.find((t) => t.tie === "unsure");
    const row = placeRow(hit, books, lang);
    found.push(
      unsure
        ? { kind: "gazetteer", hit, title, row, ask: { doc: unsure.place, near: unsure.near } }
        : { kind: "gazetteer", hit, title, row },
    );
  }
  return { own, held, found };
}

/**
 * What the Stop picker offers for a query: the Vault's Places first, best
 * match first, then the Places it holds that the search found by a Passage,
 * then the Bible places the engine did not recognize in the Vault. A
 * twelve-Stop Journey must not mean twelve trips to the New Place dialog, and
 * picking a Bible place makes the Place (§19.11).
 */
export function stopChoices(
  query: string,
  places: DocSummary[],
  hits: GazetteerHit[],
  books: BookNames,
  lang: Lang,
  limit = 8,
): StopChoice[] {
  const { own, held, found } = choiceRuns(query, places, hits, books, lang);
  return [...own, ...held, ...found].slice(0, limit);
}

/**
 * What the shared Place picker (Character, Event, Born / Died) offers after
 * the Vault's own matches, which it finds itself by title or Alias: the
 * Places the Vault holds that the search found otherwise (by ID or a
 * Passage), then every Bible place the engine did not recognize in the
 * Vault. A recognized Place its own matches list comes too, with its row,
 * for the picker to mark that match as the Bible place.
 */
export function lookupChoices(
  query: string,
  places: DocSummary[],
  hits: GazetteerHit[],
  books: BookNames,
  lang: Lang,
): StopChoice[] {
  const { own, held, found } = choiceRuns(query, places, hits, books, lang);
  return [...own.filter((c) => c.row), ...held, ...found];
}

/** What the New Place dialog's notice says of a typed name (PLAN §43). */
export interface KnownPlaces {
  /** The Vault's Places known by that name, those titled or Aliased so first. */
  docs: DocSummary[];
  /** Whether Bible places share the name, so the Vault has one of them. */
  shared: boolean;
}

/** A name as typed, for comparing whole names: accents, case and spacing aside. */
const nameKey = (s: string) => fold(s).trim().replace(/\s+/g, " ");

/** Every name a Bible place is known by: its title in each language, other Bible spellings, its modern name. */
function hitNames(hit: GazetteerHit): string[] {
  return [gazetteerTitle(hit.name), hit.name_fr ?? "", hit.modern_name, ...hit.names].filter(Boolean);
}

/**
 * The Vault's Places that `name` is a whole name of (PLAN §43): a Place's
 * title or Alias (`names`), or any name of a Bible place the engine
 * recognized as one of them in `hits` (its other language, its modern name,
 * another Bible spelling). A Place that only shares the name with the Bible
 * place is not one; a name the typed one only starts is not either. Several
 * Bible places of the name make it `shared`.
 */
export function knownPlaces(name: string, places: DocSummary[], names: NameEntry[], hits: GazetteerHit[]): KnownPlaces {
  const k = nameKey(name);
  if (!k) return { docs: [], shared: false };
  const byId = new Map(places.map((p) => [p.id, p]));
  const ids = new Set<string>();
  for (const p of places) if (nameKey(p.title) === k) ids.add(p.id);
  for (const e of names) if (e.type === "place" && nameKey(e.name) === k) ids.add(e.id);
  const named = hits.filter((h) => hitNames(h).some((n) => nameKey(n) === k));
  for (const h of named) for (const t of h.vault) if (t.tie === "same") ids.add(t.doc);
  const docs = [...ids].flatMap((id) => byId.get(id) ?? []);
  return { docs, shared: new Set(named.map((h) => h.id)).size > 1 };
}

// ---------------------------------------------------------------------------
// Place kinds (PLAN §27.2–4)
// ---------------------------------------------------------------------------

/** The kinds that come with the app, in legend order (PLAN §27.3). */
export const BUILTIN_KINDS = ["settlement", "mountain", "water", "region", "site"] as const;
export type BuiltinKind = (typeof BUILTIN_KINDS)[number];

/**
 * A kind the user added (PLAN §27.4): the `kind:` text it answers to, the
 * label the legend shows, and one icon from the curated set. Stored in the
 * Vault, so every Paired Device draws the same pins.
 */
export interface CustomKind {
  name: string;
  label: string;
  icon: string;
}

/** A kind as the Map draws it, built-in or custom. */
export interface KindDef {
  name: string;
  /** The user's label for a custom kind; null for a built-in, which the UI translates. */
  label: string | null;
  /** A name from `PIN_ICONS`. */
  icon: string;
  /** CSS custom property of the kind's colour. */
  token: string;
  builtin: boolean;
}

/** Icons of the built-in kinds. A region has one for the legend, never a pin (§27.11). */
export const BUILTIN_ICONS: Record<BuiltinKind, string> = {
  settlement: "castle",
  mountain: "mountain",
  water: "waves",
  region: "map",
  site: "landmark",
};

/**
 * Colours for custom kinds, taken in turn (PLAN §27.4): no colour picker, so
 * nothing has to be chosen before the pin looks right.
 */
export const CUSTOM_KIND_TOKENS = [
  "--c-kind-custom-1",
  "--c-kind-custom-2",
  "--c-kind-custom-3",
  "--c-kind-custom-4",
] as const;

/**
 * The kinds this Vault knows: the five built-ins, then its custom kinds in
 * the order they were made. A custom kind that reuses a built-in's name, or an
 * earlier custom kind's, is shadowed: one name, one pin.
 */
export function kindCatalogue(custom: CustomKind[]): KindDef[] {
  const out: KindDef[] = BUILTIN_KINDS.map((k) => ({
    name: k,
    label: null,
    icon: BUILTIN_ICONS[k],
    token: `--c-kind-${k}`,
    builtin: true,
  }));
  const taken = new Set<string>(BUILTIN_KINDS);
  let n = 0;
  for (const c of custom) {
    const key = fold(c.name.trim());
    if (!key || taken.has(key)) continue;
    taken.add(key);
    out.push({
      name: c.name.trim(),
      label: c.label.trim() || c.name.trim(),
      icon: c.icon,
      token: CUSTOM_KIND_TOKENS[n++ % CUSTOM_KIND_TOKENS.length],
      builtin: false,
    });
  }
  return out;
}

/**
 * The kind a Place's `kind:` text names, matched ignoring case and accents so
 * a hand-typed `Mountain` is still a mountain. Null for no kind or one nobody
 * defined: the plain pin (PLAN §27.2).
 */
export function kindOf(raw: string | null | undefined, catalogue: KindDef[]): KindDef | null {
  const key = fold((raw ?? "").trim());
  if (!key) return null;
  return catalogue.find((k) => fold(k.name) === key) ?? null;
}

// ---------------------------------------------------------------------------
// Colour (PLAN §27.5–7)
// ---------------------------------------------------------------------------

/** What a pin's colour answers (PLAN §27.5). */
export type ColorBy = "kind" | "tag" | "book" | "none";
export const COLOR_BY: ColorBy[] = ["kind", "tag", "book", "none"];

/** How many values a Tag or Book rule may colour at once (PLAN §27.6). */
export const MAX_COLORED = 5;

/** How many colours one split pin shows before it says "+" (PLAN §27.6). */
export const MAX_SEGMENTS = 3;

/**
 * Add or remove a value from the coloured set. Adding past `MAX_COLORED` does
 * nothing: five colours is what a reader can hold apart, and silently dropping
 * the oldest would change a colour under the reader's eye.
 */
export function toggleColored(colored: string[], v: string): string[] {
  if (colored.includes(v)) return colored.filter((x) => x !== v);
  if (colored.length >= MAX_COLORED) return colored;
  return [...colored, v];
}

/** The colour of the nth coloured value: the route palette, in chip order. */
export function colorToken(i: number): string {
  return routeToken(i);
}

/** What one pin wears. */
export interface PinPaint {
  /** Colours, as CSS custom properties: one for a plain pin, several for a split one. */
  tokens: string[];
  /** Matched more coloured values than a split pin shows. */
  more: boolean;
  /** Outside the chosen values: grey, and quieter (PLAN §27.6). */
  muted: boolean;
}

/**
 * The paint of one Place's pin under the current rule. Colour highlights and
 * never hides: a Place the rule does not pick out is muted, not removed —
 * removing is the filters' job (PLAN §27.6).
 *
 * Under Tag or Book with nothing chosen yet, nothing is muted: an empty
 * choice is "not comparing anything", not "everything is Other".
 */
export function pinPaint(
  id: string,
  kind: KindDef | null,
  colorBy: ColorBy,
  colored: string[],
  facts: PlaceFacts,
): PinPaint {
  const plain = (token: string): PinPaint => ({ tokens: [token], more: false, muted: false });
  if (colorBy === "kind") return plain(kind?.token ?? "--c-place");
  if (colorBy === "none" || colored.length === 0) return plain("--c-place");
  const own =
    colorBy === "tag"
      ? new Set((facts.tags.get(id) ?? []).map(fold))
      : new Set((facts.books.get(id) ?? []).map(String));
  const hits: string[] = [];
  colored.forEach((v, i) => {
    if (own.has(colorBy === "tag" ? fold(v) : v)) hits.push(colorToken(i));
  });
  if (hits.length === 0) return { tokens: ["--c-place-muted"], more: false, muted: true };
  return { tokens: hits.slice(0, MAX_SEGMENTS), more: hits.length > MAX_SEGMENTS, muted: false };
}

/** How a pin's outline is drawn. */
export type PinOutline = "solid" | "dashed";

/**
 * The outline of a Place's pin, from how sure its main site is (ADR 0033):
 * dashed when uncertain, whoever says so. Doubt is the outline's, never the
 * colour's, which answers the reader's question (PLAN §27.1), so a dashed pin
 * keeps its paint under every Colour by rule.
 */
export function pinOutline(certainty: SiteCertainty | null | undefined): PinOutline {
  return certainty?.level === "uncertain" ? "dashed" : "solid";
}

/**
 * SVG paths dividing a disc of radius `r` centred on (r, r) into `n` equal
 * wedges, the first starting at twelve o'clock and running clockwise. One
 * wedge is the whole disc, drawn as a circle path so it has no seam.
 */
export function splitWedges(n: number, r: number): string[] {
  if (n <= 1) return [`M ${r} 0 A ${r} ${r} 0 1 1 ${r} ${2 * r} A ${r} ${r} 0 1 1 ${r} 0 Z`];
  const at = (i: number) => {
    const a = (i / n) * 2 * Math.PI - Math.PI / 2;
    const x = r + r * Math.cos(a);
    const y = r + r * Math.sin(a);
    return `${round(x)} ${round(y)}`;
  };
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const large = 1 / n > 0.5 ? 1 : 0;
    out.push(`M ${r} ${r} L ${at(i)} A ${r} ${r} 0 ${large} 1 ${at(i + 1)} Z`);
  }
  return out;
}

function round(x: number): number {
  return Math.round(x * 1000) / 1000;
}

// ---------------------------------------------------------------------------
// Labels (PLAN §27.10–11)
// ---------------------------------------------------------------------------

/** How a Place's name is set, by its kind, as printed atlases do (PLAN §27.10). */
export type LabelStyle = "place" | "water" | "mountain" | "region";

export function labelStyle(kind: KindDef | null): LabelStyle {
  switch (kind?.name) {
    case "water":
      return "water";
    case "mountain":
      return "mountain";
    case "region":
      return "region";
    default:
      return "place";
  }
}

/** A region is an area, shown by its name alone (PLAN §27.11). */
export function hasPin(kind: KindDef | null): boolean {
  return kind?.name !== "region";
}

/** A rectangle on screen, in pixels. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A Place's name on screen, and how much it matters. */
export interface LabelBox extends Box {
  id: string;
  /**
   * A Journey's Stop: its name wins every collision with an ordinary Place's.
   * It can still hide — its number is in the badge on the pin, which never
   * does (§27.7) — so a route never covers someone else's pin with a name.
   */
  pinned?: boolean;
  /** Higher wins a collision: how many documents mention the Place. */
  weight: number;
  title: string;
}

/** A Place's pin on screen. Pins are never hidden; they are what names avoid. */
export interface PinBox extends Box {
  /** The Place it belongs to, matching its label's `id`. */
  id: string;
  weight: number;
  title: string;
  pinned?: boolean;
}

type Ranked = { id: string; weight: number; title: string; pinned?: boolean };

/** Importance order: Stops, then the most-mentioned, then by title and id so the answer is stable. */
function byRank(a: Ranked, b: Ranked): number {
  return (
    Number(!!b.pinned) - Number(!!a.pinned) ||
    b.weight - a.weight ||
    a.title.localeCompare(b.title) ||
    a.id.localeCompare(b.id)
  );
}

function overlaps(a: Box, b: Box, gap: number): boolean {
  return a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
}

function overlapArea(a: Box, b: Box): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * The names to hide so that none overlaps another name or someone else's pin,
 * and none labels a pin that cannot be seen (PLAN §27.10).
 *
 * A pin mostly buried under a more important one (Gethsemane under
 * Jerusalem, at a zoom that puts them 2px apart) loses its name first: a name
 * beside the visible pin would label the wrong Place. Then, greedy in order
 * of importance — Stops first — a name that would cover a pin or a name
 * already kept hides. Pins never hide, so a Stop never loses its number.
 */
export function hiddenLabels(labels: LabelBox[], pins: PinBox[] = [], gap = 2): Set<string> {
  const hidden = new Set<string>();
  const pinOf = new Map(pins.map((p) => [p.id, p]));
  for (const label of labels) {
    const own = pinOf.get(label.id);
    if (!own) continue;
    const buried = pins.some(
      (p) => p.id !== own.id && byRank(p, own) < 0 && overlapArea(p, own) > 0.4 * own.w * own.h,
    );
    if (buried) hidden.add(label.id);
  }
  const kept: Box[] = [];
  for (const label of [...labels].sort(byRank)) {
    if (hidden.has(label.id)) continue;
    const blocked =
      pins.some((p) => p.id !== label.id && overlaps(label, p, 0)) || kept.some((k) => overlaps(label, k, gap));
    if (blocked) hidden.add(label.id);
    else kept.push(label);
  }
  return hidden;
}

// ---------------------------------------------------------------------------
// Legend (PLAN §27.14)
// ---------------------------------------------------------------------------

/**
 * The kinds the legend lists: those with at least one Place on screen, in
 * catalogue order, and whether any Place on screen draws the plain pin.
 * Never the whole catalogue — it grows with custom kinds and would list
 * shapes that are nowhere on the map.
 */
export function legendKinds(
  kindsOnScreen: (KindDef | null)[],
  catalogue: KindDef[],
): { kinds: KindDef[]; plain: boolean } {
  const names = new Set(kindsOnScreen.filter(Boolean).map((k) => k!.name));
  return {
    kinds: catalogue.filter((k) => names.has(k.name)),
    plain: kindsOnScreen.some((k) => k === null),
  };
}

// ---------------------------------------------------------------------------
// Projection (MapLibre's Web Mercator, any zoom, whole or not)
// ---------------------------------------------------------------------------

/** MapLibre's tile size: the world is `TILE_SIZE · 2^zoom` pixels wide. */
export const TILE_SIZE = 512;

/** A point on screen, in CSS pixels from the top left of the map's box. */
export interface Point {
  x: number;
  y: number;
}

/**
 * What the map shows: its centre, its zoom (fractional, since the Map rests
 * between whole levels) and its box. North is up; the Map never rotates.
 */
export interface Viewport {
  center: LatLon;
  zoom: number;
  width: number;
  height: number;
}

/** Mercator stops short of the poles, like MapLibre. */
const MAX_LAT = 85.0511287798;

/** Where `at` falls on the whole world drawn at `zoom`, in pixels. */
export function worldPoint([lat, lon]: LatLon, zoom: number): Point {
  const size = TILE_SIZE * 2 ** zoom;
  const phi = (Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * Math.PI) / 180;
  return {
    x: ((lon + 180) / 360) * size,
    y: (0.5 - Math.log(Math.tan(Math.PI / 4 + phi / 2)) / (2 * Math.PI)) * size,
  };
}

/**
 * A leg's arrowhead (PLAN §19.10): where it sits, past the middle of the leg,
 * and which way it points, in CSS degrees clockwise from east. Measured on the
 * projected map rather than in raw degrees, so it follows the line as drawn
 * away from the equator too; the Map never rotates, so it holds at every zoom.
 */
export function legArrow(leg: LatLon[]): { at: LatLon; angle: number } | null {
  const i = Math.floor(leg.length * 0.6);
  const a = leg[i];
  const b = leg[i + 1];
  if (!a || !b) return null;
  const p = worldPoint(a, 0);
  const q = worldPoint(b, 0);
  return { at: a, angle: (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI };
}

/** Where `at` is drawn in the map's box. */
export function toScreen(at: LatLon, v: Viewport): Point {
  const p = worldPoint(at, v.zoom);
  const c = worldPoint(v.center, v.zoom);
  return { x: p.x - c.x + v.width / 2, y: p.y - c.y + v.height / 2 };
}

/**
 * Whether a pin at `at` is worth drawing: in the box, or within `margin`
 * pixels of it, so a pin is already there when a small pan brings it in.
 * Pins off screen are not drawn (#418: 1,300 drawn pins drop a pan to 23
 * frames a second).
 */
export function onScreen(at: LatLon, v: Viewport, margin = 64): boolean {
  const p = toScreen(at, v);
  return p.x >= -margin && p.x <= v.width + margin && p.y >= -margin && p.y <= v.height + margin;
}

/** The box a set of points spans, in degrees. */
export interface Extent {
  south: number;
  north: number;
  west: number;
  east: number;
}

/**
 * The extent of `points`, or null when there are none. One pass, without
 * spreading them into `Math.min`, which an imported Border of hundreds of
 * thousands of corners would run out of stack on.
 */
export function extentOf(points: LatLon[]): Extent | null {
  if (!points.length) return null;
  let [south, west] = points[0];
  let [north, east] = points[0];
  for (const [lat, lon] of points) {
    if (lat < south) south = lat;
    else if (lat > north) north = lat;
    if (lon < west) west = lon;
    else if (lon > east) east = lon;
  }
  return { south, north, west, east };
}

/** How much more than the Places the view shows on every side, so no pin sits on the edge. */
const VIEW_MARGIN = 0.3;
/** The least a view spans, in degrees, so one Place is seen with what is around it. */
const VIEW_MIN_SPAN = 0.2;

/**
 * The view that shows every one of `points` (Show all, a filter's matches):
 * their extent with 30% more on every side, at least `VIEW_MIN_SPAN` across,
 * or null when there are none and the view should stay where it is.
 */
export function viewOf(points: LatLon[], minSpan = VIEW_MIN_SPAN): Extent | null {
  const box = extentOf(points);
  if (!box) return null;
  const pad = (lo: number, hi: number): [number, number] => {
    const d = Math.max((hi - lo) * VIEW_MARGIN, (minSpan - (hi - lo)) / 2, 0);
    return [lo - d, hi + d];
  };
  const [south, north] = pad(box.south, box.north);
  const [west, east] = pad(box.west, box.east);
  return { south, north, west, east };
}

/** What Show on map shows around one Place, in degrees: its neighbours, a day's walk or two away. */
const PLACE_VIEW_SPAN = 1;
/** Around a region with no Border, which is wider than a Place: its name and what lies about it. */
const REGION_VIEW_SPAN = 4;

/**
 * Where Show on map goes for one Place (#441): a region's Border fitted as
 * Show all fits it; a region with no Border, a wide view around its name; any
 * other Place, a view close enough to see what is around it. Null when the
 * Place has neither a position nor a Border, and the view stays.
 */
export function placeView(o: { at: LatLon | null; border: LatLon[] | null; region: boolean }): Extent | null {
  if (o.border?.length) return viewOf(o.border);
  if (!o.at) return null;
  return viewOf([o.at], o.region ? REGION_VIEW_SPAN : PLACE_VIEW_SPAN);
}

/**
 * Where a change of filter takes the view (PLAN §48): nowhere while one of
 * `matches` is in the box (no margin: a pin just past the edge is not seen),
 * nowhere when nothing matches (the view is kept and the empty message
 * says why), else to the view of every match.
 */
export function viewAfterFilter(matches: LatLon[], v: Viewport): Extent | null {
  if (matches.some((at) => onScreen(at, v, 0))) return null;
  return viewOf(matches);
}

/** The Map's first view in a Vault: Israel and the Jordan valley, Dan to Eilat. */
export const FIRST_VIEW: Extent = { south: 29.4, north: 33.4, west: 34.2, east: 36.1 };

/** Where the Map looks: its centre and zoom, as kept between visits. */
export interface MapCamera {
  center: LatLon;
  zoom: number;
}

/** A kept view, or null when `raw` is not a view on Earth. */
export function restoreMapView(raw: unknown): MapCamera | null {
  if (!raw || typeof raw !== "object") return null;
  const { center, zoom } = raw as { center?: unknown; zoom?: unknown };
  if (!Array.isArray(center) || center.length !== 2) return null;
  const [lat, lon] = center as unknown[];
  const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
  if (!finite(lat) || !finite(lon) || !finite(zoom)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180 || zoom < 0) return null;
  return { center: [lat, lon], zoom };
}

/** Where a Vault's Map view is kept on this Device: per Vault, by its root, never in the Vault. */
const mapViewKey = (root: string) => `synesis.mapView:${root}`;

/** The view the Map was left on in the Vault at `root`, or null (the first view). */
export function readMapView(root: string, storage?: Pick<Storage, "getItem">): MapCamera | null {
  try {
    // `localStorage` is read inside the try: a sandboxed page throws on it.
    const raw = (storage ?? localStorage).getItem(mapViewKey(root));
    return raw ? restoreMapView(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

/** Keep `v` as the Map's view in the Vault at `root`: the view left last wins. */
export function keepMapView(root: string, v: MapCamera, storage?: Pick<Storage, "setItem">): void {
  try {
    (storage ?? localStorage).setItem(mapViewKey(root), JSON.stringify(v));
  } catch {
    /* a preference only */
  }
}

/** A pin's diameter in CSS pixels (PLAN §27.8), as `.map-pin` draws it. */
export const PIN_SIZE = 22;
/** How far a name starts east of its pin's centre, as `.map-name` sets it. */
export const NAME_OFFSET = 15;

/** A drawn Place, for laying out names: where it is, and its name's measured size. */
export interface PlacedName {
  id: string;
  title: string;
  at: LatLon;
  weight: number;
  pinned?: boolean;
  /** Whether a pin is drawn: a region shows its name alone (§27.11). */
  pin: boolean;
  /** The name's size in pixels, which no zoom changes; null until measured. */
  name: { w: number; h: number } | null;
}

/**
 * The boxes of names and pins at a view, from the projection rather than the
 * page, so names can be laid out at any zoom, mid-gesture included. A name
 * sits beside its pin, vertically centred; a pinless one is centred on its
 * point, as the styles in `index.css` place them.
 */
export function placeBoxes(places: PlacedName[], v: Viewport): { labels: LabelBox[]; pins: PinBox[] } {
  const labels: LabelBox[] = [];
  const pins: PinBox[] = [];
  const half = PIN_SIZE / 2;
  for (const p of places) {
    const { x, y } = toScreen(p.at, v);
    const rank = { id: p.id, title: p.title, weight: p.weight, pinned: p.pinned };
    if (p.pin) pins.push({ ...rank, x: x - half, y: y - half, w: PIN_SIZE, h: PIN_SIZE });
    if (!p.name) continue;
    const { w, h } = p.name;
    labels.push({ ...rank, x: p.pin ? x + NAME_OFFSET : x - w / 2, y: y - h / 2, w, h });
  }
  return { labels, pins };
}

/** The names to hide at a view (PLAN §27.10): `hiddenLabels` on `placeBoxes`. */
export function hiddenAt(places: PlacedName[], v: Viewport): Set<string> {
  const { labels, pins } = placeBoxes(places, v);
  return hiddenLabels(labels, pins);
}
