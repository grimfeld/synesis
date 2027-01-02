// Typed wrappers over the Tauri commands. Mirrors the Rust types in
// crates/engine and src-tauri/src/lib.rs. The UI never touches files.
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { AppearanceMode, Skin } from "./skin";
import type { CustomKind } from "./map";

export type DocType =
  | "note"
  | "clipping"
  | "composition"
  | "source"
  | "book"
  | "chapter"
  | "verse"
  | "place"
  | "character"
  | "concept"
  | "event"
  | "journey"
  | "translation"
  | "artifact"
  | "dashboard"
  | "other";

/**
 * What the engine says one document type is (`DocTypeInfo` in vault.rs).
 *
 * These used to be six arrays written out here by hand, mirroring predicates
 * the engine already computed — the `is_linkable_target` comment said so out
 * loud. Now the engine sends its answer with `VaultInfo` and the arrays below
 * are derived from it, so a new type cannot be a Subject on one side of the
 * boundary and not the other.
 */
export interface DocTypeInfo {
  type: DocType;
  is_scripture: boolean;
  is_subject: boolean;
  is_hub: boolean;
  is_writing: boolean;
  is_creatable: boolean;
  is_linkable_target: boolean;
  folder: string;
}

/** Types the user can make, in the order the New dialog offers them. */
export let CREATABLE_TYPES: DocType[] = [];
/** Scripture and the Topical Subjects. */
export let SUBJECT_TYPES: DocType[] = [];
export let SCRIPTURE_TYPES: DocType[] = [];
/** Documents whose name may be matched in prose (ADR 0011). */
export let LINKABLE_TARGET_TYPES: DocType[] = [];
/** Pages whose body is the point; they open in the editor. */
export let WRITING_TYPES: DocType[] = [];
/** Pages that gather what points at them; they open as a view. */
export let HUB_TYPES: DocType[] = [];

/**
 * Fill the type tables from what the engine sent.
 *
 * Called once as a vault opens, before any view renders, so every call site
 * stays synchronous — routing asks `HUB_TYPES.includes(type)` during render
 * and cannot wait for a fetch.
 */
export function setDocTypes(info: DocTypeInfo[]): void {
  const of = (p: (d: DocTypeInfo) => boolean) =>
    info.filter(p).map((d) => d.type);
  CREATABLE_TYPES = of((d) => d.is_creatable);
  SUBJECT_TYPES = of((d) => d.is_subject);
  SCRIPTURE_TYPES = of((d) => d.is_scripture);
  LINKABLE_TARGET_TYPES = of((d) => d.is_linkable_target);
  WRITING_TYPES = of((d) => d.is_writing);
  HUB_TYPES = of((d) => d.is_hub);
}

export type Lang = "en" | "fr";
export type GraphLevel = "book" | "chapter" | "verse";
export type Unit = "book" | "chapter" | "verse" | "range";

export interface DocSummary {
  id: string;
  path: string;
  title: string;
  /**
   * What to show where only one line fits: a Clipping's own words, every other
   * type's title (ADR 0013). Never empty, so it needs no fallback — prefer it
   * over `title` anywhere a document is rendered as a row, a node or a card.
   */
  label: string;
  type: DocType;
  mtime: number;
  book: number | null;
  chapter: number | null;
  verse: number | null;
  lat: number | null;
  lon: number | null;
  first_verse: number | null;
  /** An Event's `start` Date as written (ADR 0005); null on every other type. */
  start: string | null;
  /** An Event's `end` Date as written; null when absent or on every other type. */
  end: string | null;
  /** An Artifact's `kind` text as written (spec #669); null when blank or on every other type. */
  artifact_kind: string | null;
}

/** One `file` node's identity: which document, and which part of it. */
export interface BoardRef {
  path: string;
  subpath: string | null;
}

/** The text one Board card shows for its document (PLAN §17.12). */
export interface BoardExcerpt {
  /** Opening body text, plain and capped. Empty when there is no prose. */
  text: string;
  /** The node's `subpath` no longer resolves; the card says so rather than
   *  silently showing something other than what was pinned. */
  subpath_missing: boolean;
  /** Inbound link count, for a Subject Hub whose body says nothing. */
  mentions: number | null;
}

export interface PassageInfo {
  display: string;
  book: number;
  start_chapter: number;
  start_verse: number | null;
  end_chapter: number;
  end_verse: number | null;
  unit: Unit;
}

export interface DetectedRange {
  from: number;
  to: number;
  passages: PassageInfo[];
  inferred: boolean;
}

export interface LinkRange {
  from: number;
  to: number;
  target: string;
  alias: string | null;
  embed: boolean;
  property: string | null;
  resolved: DocSummary | null;
}

export interface TagRange {
  from: number;
  to: number;
  name: string;
  in_frontmatter: boolean;
  resolved: DocSummary | null;
}

export type Frontmatter = Record<string, unknown>;

/** Property types (ADR 0006): one per name, vault-wide. */
export type PropertyType =
  "text" | "number" | "date" | "calendar" | "link" | "list" | "checkbox";
export const PROPERTY_TYPES: PropertyType[] = [
  "text",
  "number",
  "date",
  "calendar",
  "link",
  "list",
  "checkbox",
];
/** Names the app owns; never retyped by the user. */
export const RESERVED_PROPERTIES = ["id", "type", "title", "tags"];

export interface PropertySchema {
  types: Record<string, PropertyType>;
}

export interface DocumentPayload {
  summary: DocSummary;
  text: string;
  frontmatter: Frontmatter;
  body_offset: number;
  links: LinkRange[];
  tags: TagRange[];
  references: DetectedRange[];
}

export type BacklinkKind = "link" | "embed" | "tag" | "property" | "mention";

export interface Backlink {
  doc: DocSummary;
  kind: BacklinkKind;
  via: string | null;
  property: string | null;
  excerpt: string;
  start: number;
  inferred: boolean;
  /**
   * The Section the occurrence sits in, as a heading path (outermost first);
   * empty when it belongs to the whole document (PLAN §35.2).
   */
  section: string[];
}

export interface UnlinkedMention {
  doc: DocSummary;
  /** Byte offsets into the document's body, handed straight back to the engine. */
  start: number;
  end: number;
  /** The text as written, which the inserted link preserves. */
  matched: string;
  excerpt: string;
  /** The Section the occurrence sits in, as on `Backlink.section`. */
  section: string[];
}

export interface UnlinkedMentions {
  items: UnlinkedMention[];
  /** The real count, which may exceed `items.length`. */
  total: number;
}

export interface Linkable {
  doc: DocSummary;
  count: number;
  /** UTF-16 offsets over the whole editor text, for selecting in CodeMirror. */
  start: number;
  end: number;
  matched: string;
  /** Non-empty when the title is shared: the user picks before anything is written. */
  ambiguous: DocSummary[];
}

/**
 * A Bible place name in the text being written that no page of the Vault
 * holds (PLAN §51): offered beside the Linkables, one per name.
 */
export interface NamedPlace {
  /** The name as the list spells it ("Philippes"). */
  name: string;
  /** UTF-16 offsets of its first occurrence written with a capital, as for a Linkable. */
  start: number;
  end: number;
  /** That occurrence as written. */
  matched: string;
  /** How many times it is written with a capital. */
  count: number;
  /** The Bible places of that name, those the text's Passages cite first, each with the verse that ranked it. */
  places: GazetteerHit[];
}

/** What `named_places` answers for one text. */
export interface NamedPlaces {
  /** The names offered, in the order first written. */
  places: NamedPlace[];
  /** The names it would offer but that are hidden for the Vault, as the list spells them, in the order first written. */
  hidden: string[];
}

export interface AmbiguousTitle {
  title: string;
  docs: DocSummary[];
}

/** Two Places that look like one: the same Bible place, by ID or by names and position. */
export interface PlacePair {
  /** The two pages, by title then path. */
  a: DocSummary;
  b: DocSummary;
  /** The ID of the Bible place both are. */
  bible_place: string;
}

/** What a linking edit changed, so a batch can be undone. */
export interface LinkedEdit {
  id: string;
  before: string;
}

export interface LinkResult {
  linked: LinkedEdit[];
  /** Ids skipped because the file had changed since it was indexed. */
  skipped: string[];
}

/** Which page's value a Property takes in a Merge (ADR 0032). */
export type MergeSide = "kept" | "other";

/** What a Merge does to one file: the kept page, the removed one, or links. */
export type MergeChange = "kept" | "removed" | "links";

export interface MergeFile {
  id: string;
  path: string;
  title: string;
  change: MergeChange;
}

/** A Property both pages set differently; `location` stands for lat and lon. */
export interface MergeConflict {
  name: string;
  kept: string;
  other: string;
}

export interface MergePreview {
  keep: DocSummary;
  other: DocSummary;
  conflicts: MergeConflict[];
  /** Every file that changes, the kept page first, then the removed one. Empty when refused. */
  files: MergeFile[];
  /** Why the Merge cannot be done as the pages are written; nothing is merged then. */
  refused: MergeRefusal | null;
}

/**
 * A Property a Merge cannot write so that it reads back (a list it cannot add
 * to, a value naming an anchor): the user corrects it by hand. `property` is
 * the Property's name as written in the file, or `location` for lat and lon.
 */
export interface MergeRefusal {
  id: string;
  title: string;
  property: string;
}

export interface WrittenFile {
  file: MergeFile;
  before: string;
  after: string;
}

/** What Undo needs, held by the message that offers it. */
export interface MergeUndo {
  removed: WrittenFile;
  written: WrittenFile[];
  /** The Boards whose cards followed the kept page; a file's id is its Composition's. */
  boards: WrittenFile[];
  /** The Border files deleted, with their text (ADR 0023). */
  borders: WrittenFile[];
}

export interface MergeDone {
  kept: DocSummary;
  undo: MergeUndo;
}

/**
 * What came of a Merge: `partly` when it failed and the files in `left` could
 * not be put back as they were. Any other failure rejects: nothing was merged.
 */
export type MergeOutcome =
  | ({ kind: "merged" } & MergeDone)
  | { kind: "partly"; error: string; left: MergeFile[] };

export interface MergeUndone {
  restored: MergeFile[];
  /** Files changed since the Merge, left alone. */
  skipped: MergeFile[];
  /** Files that could not be written back. */
  failed: MergeFile[];
}

export interface VerseCount {
  verse: number;
  count: number;
}

export interface CoverageCell {
  book: number;
  chapter: number;
  count: number;
}

export interface GraphNode {
  id: string;
  label: string;
  type: DocType;
  doc_id: string | null;
  degree: number;
}

export interface GraphEdge {
  source: string;
  target: string;
}

export interface Graph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface SearchHit {
  doc: DocSummary;
  snippet: string;
  /** Where `snippet` comes from: the page's text, or an Artifact's Kept at when only that matched. */
  field: "text" | "kept_at";
}

/**
 * How sure a Date is (ADR 0025, crates/engine/src/dates.rs `Certainty`):
 * exact ("1513 BCE"), approximate ("c. 1513 BCE") or a guess ("2000? BCE").
 * It never moves a Date: Periods, Lane order and the Map ignore it.
 */
export type Certainty = "exact" | "approximate" | "guess";

/**
 * A Date in the Bible's chronology (ADR 0005). Astronomical year: 1 BCE is 0.
 * A range or a century (ADR 0036) is one Date: `year` is its first year, where
 * it sorts, and `last_year` its last; null for a single Date.
 */
export interface BibleDate {
  year: number;
  month: number | null;
  day: number | null;
  certainty: Certainty;
  last_year: number | null;
}

/** A Hebrew month under the one name the engine gives it, whatever spelling was typed. */
export type HebrewMonth =
  | "nisan"
  | "iyyar"
  | "sivan"
  | "tammuz"
  | "ab"
  | "elul"
  | "tishri"
  | "heshvan"
  | "chislev"
  | "tebeth"
  | "shebat"
  | "adar"
  | "adar_i"
  | "adar_ii";

/**
 * The Reckoning a Date is written in: BCE/CE or av./de n. è. ("common"),
 * BC/AD or av./ap. J.-C. ("christian").
 */
export type Reckoning = "common" | "christian";

/** Why a text is not a Date (crates/engine/src/dates.rs `DateError`). */
export type DateErrorKind =
  | "no_era"
  | "unknown_month"
  /** A range of days or months ("14-15 Nisan 33 CE"): a range is of years. */
  | "range_of_days"
  /** A range whose first year comes after its last ("100–180 BCE"). */
  | "backwards_range"
  | "unreadable";

/**
 * How the engine reads a Date field's text, for the live preview under it.
 * The UI formats these parts; it never parses a Date itself (ADR 0005).
 */
export type DatePreview =
  | {
      ok: true;
      /**
       * The Date in the picker's form for the app language, in the Reckoning
       * typed: what the preview shows, and what a pick of it writes.
       */
      words: string;
      /** The year as people say it, in the era `bce` names; a range's first. */
      era_year: number;
      bce: boolean;
      /** A range's last year as people say it; null for a single Date. */
      last: { era_year: number; bce: boolean } | null;
      /** The Reckoning the text was written in; the preview answers in it. */
      reckoning: Reckoning;
      month: number | null;
      /** Set when the text named a Hebrew month; null for a civil one. */
      hebrew_month: HebrewMonth | null;
      day: number | null;
      certainty: Certainty;
      precision: "year" | "month" | "day";
    }
  | { ok: false; error: DateErrorKind };

/**
 * A Date as the picker sets it (crates/engine/src/dates.rs `DatePick`): the
 * year as people say it (never 0), its era, its certainty, and
 * optionally a civil month (1–12) or a Hebrew month, and a day (1–31,
 * written only with a month).
 */
export interface DatePick {
  era_year: number;
  bce: boolean;
  certainty: Certainty;
  month?: number | null;
  /** A Hebrew month instead of a civil one; it wins over `month`. */
  hebrew_month?: HebrewMonth | null;
  day?: number | null;
}

/**
 * One Hebrew month as the Date picker lists it (crates/engine/src/api.rs
 * `date_words`): its name in the language, as a pick writes it, and the
 * civil month it usually begins in.
 */
export interface HebrewMonthEntry {
  hebrew_month: HebrewMonth;
  name: string;
  civil_month: number;
}

/**
 * Every word the Date picker labels a segment with, in one language
 * (crates/engine/src/api.rs `date_words`): each is the word a pick writes.
 */
export interface DateWords {
  /** The civil months, January first. */
  civil_months: string[];
  /** The Hebrew months in the order of the sacred year, Adar I and II last. */
  hebrew_months: HebrewMonthEntry[];
  /** The era markers of each Reckoning. */
  eras: Record<Reckoning, { bce: string; ce: string }>;
}

/** One Date-typed Property on a document; `date` is null when the text did not parse. */
export interface DatedProperty {
  doc: DocSummary;
  name: string;
  text: string;
  date: BibleDate | null;
  precision: "year" | "month" | "day" | null;
}

/**
 * An Event naming a Subject through its `place` or `characters` Property;
 * `tie` says which (read from the Property, whatever the page's type).
 */
export interface EventLink {
  event: string;
  subject: string;
  tie: "place" | "character";
}

/**
 * How many Characters an Event names, and the user's overrule (ADR 0028):
 * what `showsForEveryone` (lib/timeline) decides from. Derived by the engine
 * at query time, never stored.
 */
export interface EventCharacters {
  event: string;
  /**
   * The distinct names in `characters`: a name with no page counts, once; a
   * title and an Alias of one Character are one; a page that is not a
   * Character does not count.
   */
  count: number;
  /** The ids of the named Characters that have a page, in the file's order. */
  characters: string[];
  /** `on_all_timelines` when it is a yes or no, else null. */
  on_all_timelines: boolean | null;
}

/**
 * How a Character is in a Place (CONTEXT.md, Tie), in the order the engine
 * sorts one Character's ties: their own `places` (for life), born there and
 * died there (`born_place`, `died_place`: at that Date), an Event naming both
 * (for its time).
 */
export type TieKind = "places" | "born" | "died" | "event";

/**
 * A Character in a Place (CONTEXT.md, Tie). From the Character's own
 * `places`: `event`, `date`, `start` and `end` are null, and the Character's
 * Span applies. Born or died there: `date` is the `born` / `died` Date as
 * written (null when there is none), and `start` and `end` are both that Date
 * when it reads as one. From an Event naming both: the Event, and its
 * `start`/`end` when they are Dates.
 */
export interface PlaceTie {
  character: DocSummary;
  place: DocSummary;
  kind: TieKind;
  /** Set exactly when `kind` is "event". */
  event: DocSummary | null;
  /** The Born or Died Date as written; null for the other kinds. */
  date: string | null;
  start: BibleDate | null;
  end: BibleDate | null;
}

/**
 * What the Character naming a Kinship tie says the other one is (ADR 0024).
 * `ancestor`: descends from them, the generations between unknown (ADR 0027);
 * never a parent.
 */
export type KinRelation = "father" | "mother" | "spouse" | "ancestor";

/** One Kinship tie as written: `character` names `kin` as its `relation`. */
export interface KinshipEdge {
  character: DocSummary;
  relation: KinRelation;
  kin: DocSummary;
}

/**
 * Kinship data the engine cannot read as a tie, reported on `character`'s
 * Hub. The tie is left out of the edges; the file is never touched.
 */
export type KinshipWarning =
  | {
      kind: "not_a_character";
      character: DocSummary;
      property: string;
      target: DocSummary;
    }
  | {
      kind: "two_values";
      character: DocSummary;
      property: string;
      targets: string[];
    }
  | {
      kind: "cycle";
      character: DocSummary;
      path: DocSummary[];
      /**
       * Absent: parents alone form the cycle, and its parent ties are left
       * out. `ancestors`: the link from `character` to `path[1]` is left
       * out; the parent ties on the path stay (ADR 0027).
       */
      property?: "ancestors";
    };

/**
 * One Relation as written (CONTEXT.md, Relation; PLAN §32): `character`'s
 * `property`, in the user's own word, names `other` ("Elisha's mentor is Elijah").
 */
export interface CharacterRelation {
  character: DocSummary;
  property: string;
  other: DocSummary;
}

/** Every Kinship edge in the Vault, every warning (ADR 0024), and every Relation. */
export interface Kinship {
  edges: KinshipEdge[];
  warnings: KinshipWarning[];
  relations: CharacterRelation[];
}

/**
 * One Made from link as written (CONTEXT.md, Descent). `doc` is null when no
 * page has that name (a deleted parent, a page not yet written): show it as a
 * missing page, as links are shown elsewhere.
 */
export interface MadeFrom {
  target: string;
  doc: DocSummary | null;
}

/** A Made from link the engine left out, and why. The file keeps it. */
export type DescentLeftOut =
  | { kind: "self_link"; target: string }
  | { kind: "not_a_translation"; target: string; doc: DocSummary };

/**
 * One Translation's Descent: what it was made from (in the order written),
 * the Translations made from it (read from the other side, by title), and
 * the links left out. Empty for any page that is not a Translation.
 */
export interface Descent {
  made_from: MadeFrom[];
  made_from_it: DocSummary[];
  left_out: DescentLeftOut[];
}

/** One Tag carried by a dated document: the Timeline's Tag filter (PLAN §17). */
export interface DocTag {
  doc: string;
  tag: string;
}

/**
 * What the Map's filters know about one Place beyond its summary (PLAN §19.5):
 * its Tags, the Books it is mentioned in, and how many documents mention it.
 */
export interface PlaceFact {
  doc: string;
  /** The `kind` Property as written, null when unset (PLAN §27.2). */
  kind: string | null;
  tags: string[];
  books: number[];
  mentions: number;
  /** How sure its main site is (`PlaceSites.certainty`): an uncertain one's pin is dashed. */
  site_certainty: SiteCertainty | null;
  /** Its main site is settled (`PlaceSites.settled`): its page and card say nothing of how sure. */
  site_settled: boolean;
}

/** A position, latitude first. */
export type LatLon = [number, number];

/**
 * A Place inside a region's Border (ADR 0023), computed by the engine at index
 * time. A region with no Border has none.
 */
export interface RegionMember {
  place: string;
  region: string;
}

/** What became of reading a region's Border file (ADR 0023). */
export type BorderStatus = "ok" | "missing" | "malformed" | "downloading";

/** A region Place's Border, read from the `.geojson` file its `border` names. */
export interface Border {
  /** The Place's id. */
  doc: string;
  /** The file, vault-relative. */
  path: string;
  status: BorderStatus;
  /** Why the file could not be read. */
  error: string | null;
  /** Each piece of the area, as rings of [lat, lon]: outer ring, then holes. */
  polygons: LatLon[][][];
  /** Whether it is a rough Border that came with the app, not drawn over since (PLAN §46). */
  rough: boolean;
}

/** A Place without a kind, and the kind the gazetteer gives it (PLAN §27.13). */
export interface KindSuggestion {
  id: string;
  title: string;
  kind: string;
}

export interface FillResult {
  filled: string[];
  skipped: string[];
}

/** A Place without an ID and the Bible places it may be (PLAN §50). */
export interface PlaceLink {
  id: string;
  title: string;
  /** The most-mentioned first, each with its verses. */
  choices: GazetteerHit[];
  /** The one its name and position say it is, ticked in the review; null when the name is shared, or the position is missing or far off. */
  ticked: string | null;
}

/** The Bible place the user picked for one of their Places. */
export interface PlacePick {
  id: string;
  bible_place: string;
}

/** A Place linking wrote, with its text before and after, for Undo. */
export interface LinkedPlace {
  id: string;
  title: string;
  before: string;
  after: string;
}

export interface NamedPlace {
  id: string;
  title: string;
}

/** What linking wrote, and the Places it left alone (gone, given an ID since, or a failed write). */
export interface PlaceLinkResult {
  linked: LinkedPlace[];
  skipped: NamedPlace[];
  /** Linked without their names as Aliases: their list is written in a shape it cannot add to without rewriting it. */
  no_alias: NamedPlace[];
}

/** What Undo put back, and the Places it left alone because they changed since. */
export interface PlaceUndoResult {
  restored: string[];
  kept: NamedPlace[];
}

/** Why a Stop cannot be drawn, or "ok" when it can (PLAN §19.8). */
export type StopStatus = "ok" | "no_coords" | "unresolved" | "not_a_place";

/** One Stop on a Journey: the Place named at one position in the route. */
export interface JourneyStop {
  /** The link target as written, so an unresolved Stop can still be named. */
  target: string;
  doc: DocSummary | null;
  status: StopStatus;
}

/** A Journey and its Stops in travel order (ADR 0010). */
export interface Journey {
  doc: DocSummary;
  stops: JourneyStop[];
  /** The ids of the Characters it names, each once, in written order. */
  characters: string[];
}

/** A hit in the bundled Bible-place gazetteer (OpenBible.info, CC BY 4.0; French names from ACAI, CC BY-SA 4.0). */
export interface GazetteerHit {
  /** The place's ID in the source (OpenBible's, or `synesis-…` for a region added by hand). */
  id: string;
  /** The source's name, numbered where several places share it ("Antioch 2"). */
  name: string;
  lat: number;
  lon: number;
  modern_name: string;
  /** Its plain French name ("Éphèse"), or null where it has none and is offered under the English one. */
  name_fr: string | null;
  /** How many verses mention it. */
  verses: number;
  /** The first of those verses (packed VerseIds, canonical order), at most three. */
  first_verses: number[];
  /** Other Bible spellings it is found by, most used first. Searchable only, never Aliases. */
  names: string[];
  /** What tells it apart from places of the same name ("in Pisidia"), or null. */
  note: string | null;
  /** The same in French ("de Pisidie"), or null where the English note is shown. */
  note_fr: string | null;
  /** A built-in Place kind (PLAN §27.3), or null where none fits. */
  kind: string | null;
  /**
   * The verse that ranked it for the page searched from (packed VerseId): the
   * first of its verses the page cites, else its first in a Chapter the page
   * cites; null for neither, or with no page.
   */
  cited_verse: number | null;
  /**
   * Whether other Bible places have its English title, and if so whether it
   * is the most-mentioned of them, which takes the plain title (PLAN §43).
   */
  share_en: NameShare;
  /** The same for its French title (its English one where it has no French name). */
  share_fr: NameShare;
  /** The Vault's Places tied to it (PLAN §43): by `bible_place` ID, else by name and position. */
  vault: VaultTie[];
}

/** The verses of one Book that name a Place, canonical order (spec #502). They are not Mentions. */
export interface BookVerses {
  book: number;
  verses: PlaceVerse[];
}

export interface PlaceVerse {
  chapter: number;
  verse: number;
  /** A document of the Vault cites it, as Coverage counts it. */
  cited: boolean;
}

/** How sure a Place's main site is (ADR 0033). */
export type CertaintyLevel = "well_established" | "likely" | "uncertain";

/** How sure a Place's main site is, and whose word that is: the list's, or the user's over it. */
export interface SiteCertainty {
  level: CertaintyLevel;
  by_user: boolean;
}

/** One of a Place's possible sites. */
export interface PlaceSite {
  /** Null for a main site at a position the user set without a name for it. */
  name: string | null;
  lat: number;
  lon: number;
  /** The bundled list's, an entry of `possible_sites`, or the Place's position, which is neither. */
  origin: "list" | "own" | "position";
  /** The one at the Place's position; at most one is. */
  main: boolean;
  /** The list's score out of 1,000 (can be below 0), or null for the user's. */
  score: number | null;
  /** A long shot of the list's (scored under 50), shown on request. */
  low: boolean;
}

/** A Place's possible sites, from its front matter (crates/engine/src/sites.rs). */
export interface PlaceSites {
  /** The main one first, then the list's by score, then the user's own. */
  sites: PlaceSite[];
  /** Null where neither the list nor the user says, or no site is the main one. */
  certainty: SiteCertainty | null;
  /** What the list says of the main site, whatever the user says of it. */
  list_certainty: CertaintyLevel | null;
  /** The main site is well established and nothing worth weighing against it is left. */
  settled: boolean;
  /** The entries of `possible_sites` that could not be read, as written. */
  unreadable: string[];
  /** `site_certainty` holds another text than its three values, and is ignored. */
  certainty_unreadable: boolean;
}

/** A change the user makes to a Place's sites (`SiteEdit` in crates/engine/src/sites.rs). */
export type SiteEdit =
  /** `unnamed`: what to call the old main site when it was a position nobody named. */
  | { kind: "use_main"; site: SiteRef; unnamed: string }
  /** Set location; `modern_name` null leaves the one it has. */
  | { kind: "move"; lat: number; lon: number; modern_name: string | null }
  /** Null goes back to the list's word, or to none. */
  | { kind: "certainty"; level: CertaintyLevel | null }
  /** A site of the user's own; nothing when the Place has it already. */
  | { kind: "add"; name: string; lat: number; lon: number }
  /** The Place goes with it when it is the main one. */
  | { kind: "update"; site: SiteRef; name: string; lat: number; lon: number }
  /** Never the main one. */
  | { kind: "remove"; site: SiteRef };

/** One item of an Artifact's Holds (`HeldInfo` in crates/engine/src/api.rs). */
export interface HeldInfo {
  /** The item as typed; shown as is when it is not read. */
  text: string;
  /** Whether the whole item reads as Passages. */
  read: boolean;
  /** Empty when the item is not read. */
  passages: PassageInfo[];
}

/** What the engine reads of an Artifact's front matter (`ArtifactFacts` in crates/engine/src/api.rs). */
export interface ArtifactFacts {
  holds: HeldInfo[];
}

/** Which site an edit is about, as `api.placeSites` gave it. */
export type SiteRef = Pick<PlaceSite, "name" | "lat" | "lon" | "main">;

/** One Property an edit writes, or removes (null). */
export interface PropertyChange {
  key: string;
  value: string | number | string[] | null;
}

/** How a Bible place's title in one language stands among the list's places. */
export type NameShare = "alone" | "most_mentioned" | "other";

/**
 * How one of the Vault's Places stands to a Bible place (PLAN §43): it is
 * that place (`same`: by its ID, or its name within 50 km); it only has the
 * name (`name`: elsewhere, or no position); or it lies within 50 km of this
 * and another of that name (`unsure`: the two Jerichos), and the app asks.
 */
export type VaultTie =
  | {
      /** The Place's document ID. */
      doc: string;
      tie: "same" | "name";
    }
  | {
      doc: string;
      tie: "unsure";
      /** Every Bible place of its name near it, the most-mentioned first. */
      near: GazetteerHit[];
    };

/** A named moment in a Composition's history (ADR 0007). */
export interface Version {
  key: string;
  label: string;
  /** Unix milliseconds. */
  created: number;
  frontier: string;
}

export interface HistoryPoint {
  frontier: string;
  /** Unix seconds, 0 when unknown. */
  timestamp: number;
  lamport: number;
  peer: string;
  ops: number;
}

export interface Candidate {
  doc: DocSummary;
  shared_tags: string[];
  shared_passages: string[];
  /** Titles of the attached Sources whose reading trail holds it ("from *Title*"). */
  shared_sources: string[];
  score: number;
  /** The Composition already Mentions this document (link, Embed or Tag). */
  used: boolean;
  /** The document sits on the Composition's Board: placed, not yet committed. */
  on_board: boolean;
}

/** A Composition's Candidates, cut at the engine's limit, with how many there are in all. */
export interface CandidateList {
  items: Candidate[];
  /** Every Candidate that matches, before the cut. */
  total: number;
  /** Every match the prose does not yet use, on the Board or not. */
  unused_total: number;
  /** The Composition's `sources` entries in order; `doc` is null unless the name resolves to a Source. */
  sources: SourceRef[];
}

/** One `sources` entry of a Composition: the name as written and the Source it names. */
export interface SourceRef {
  name: string;
  doc: DocSummary | null;
}

/** A node on a Board. JSON Canvas 1.0 (ADR 0009). */
export interface CanvasNode {
  id: string;
  type: "text" | "file" | "group";
  x: number;
  y: number;
  width: number;
  height: number;
  color?: string;
  /** `text` nodes: the bubble's markdown. */
  text?: string;
  /** `file` nodes: the vault-relative path of the document. */
  file?: string;
  /** `file` nodes: a heading or block within it, always starting with `#`. */
  subpath?: string;
  /** `group` nodes: the label on the box. */
  label?: string;
  /**
   * Fields this app does not understand, written by Obsidian or one of its
   * plugins. Carried through untouched: a key we drop is a key we destroy.
   */
  [extra: string]: unknown;
}

export interface CanvasEdge {
  id: string;
  fromNode: string;
  fromSide?: "top" | "right" | "bottom" | "left";
  fromEnd?: "none" | "arrow";
  toNode: string;
  toSide?: "top" | "right" | "bottom" | "left";
  toEnd?: "none" | "arrow";
  color?: string;
  label?: string;
  [extra: string]: unknown;
}

/** One box on a Dashboard (`engine::dashboard::Card`). Unknown keys are kept. */
export interface DashboardCard {
  id: string;
  kind: string;
  title: string;
  /** Column and row of the top-left cell. */
  x: number;
  y: number;
  /** Width and height, in cells. */
  w: number;
  h: number;
  choices: Record<string, unknown>;
  [key: string]: unknown;
}

/** A Dashboard's cards file (`engine::dashboard::Dashboard`). Unknown keys are kept. */
export interface Dashboard {
  /** The id of the page the file belongs to. */
  page?: string;
  cards: DashboardCard[];
  [key: string]: unknown;
}

export interface Board {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  [extra: string]: unknown;
}

export interface TrailEntry {
  doc: DocSummary;
  source: DocSummary;
  locator: string | null;
}

/**
 * A List card's choices, as kept in its `choices` in the Dashboard's cards
 * file (`crates/engine/src/list_card.rs`). All optional; different kinds of
 * choice must all match, several Tags match any one of them. Other keys
 * (the UI's own, such as `sourceTitle`) are ignored by the engine and kept in
 * the file.
 */
export interface ListChoices {
  /** A Source's id: what cites it or its parts, as its reading trail. */
  source?: string;
  /** What carries any one of these Tags. */
  tags?: string[];
  /** A Subject's id: what links to it or carries it as a Tag, as its backlinks. */
  subject?: string;
  /** Kinds of page; none means every kind. */
  kinds?: DocType[];
}

/** One page a List card shows. */
export interface ListItem {
  doc: DocSummary;
  /** Where in the Source it cites; only set when the card has a Source. */
  locator: string | null;
  /** The page's `created` Property as written, which orders the list. */
  created: string | null;
}

/**
 * What a List card shows, in order: grouped by Locator (those without one
 * last) when it has a Source, else and within a Locator oldest created first.
 */
export interface ListCard {
  items: ListItem[];
  /** The chosen Source is no longer in the Vault; `items` is empty. */
  missingSource: boolean;
  /** The chosen Subject is no longer in the Vault; `items` is empty. */
  missingSubject: boolean;
}

export interface UnresolvedLink {
  target: string;
  count: number;
}

/**
 * One Source as the Library draws it (ADR 0012). Which Shelf it lands on is
 * decided in `src/lib/library.ts`, not here.
 */
export interface LibraryEntry {
  id: string;
  title: string;
  /** The `kind` property as written; may be empty or unknown. */
  kind: string;
  /** A URL, a vault-relative path, or empty for a Cover the app draws. */
  cover: string;
  /** The `date` property as written; loosely formatted by design (ADR 0005). */
  date: string;
  /** The Source this sits inside; null makes it top-level. */
  parent_id: string | null;
  /** Direct children only — the card's "12 chapters". */
  child_count: number;
}

export interface TagCount {
  tag: string;
  count: number;
}

export interface BookMeta {
  number: number;
  name: string;
  english: string;
  chapters: number[];
  hebrew_aramaic: boolean;
}

export interface UrlMeta {
  url: string;
  title: string | null;
  /**
   * `og:image`, offered as a remote Cover (ADR 0012). Often a site logo rather
   * than real cover art, so it is a suggestion the user can replace.
   */
  image: string | null;
  site: string | null;
  date: string | null;
  description: string | null;
}

/** What the Map can count distances in (the `distance_unit` setting, spec #544). */
export const DISTANCE_UNITS = ["kilometres", "miles"] as const;
export type DistanceUnit = (typeof DISTANCE_UNITS)[number];

export interface Settings {
  vault_path: string | null;
  lang: Lang;
  recent: string[];
  /** The Vaults this Device holds (ADR 0014). */
  vaults: KnownVault[];
  graph_level: GraphLevel | null;
  sync_method: SyncMethod | null;
  relay_url: string | null;
  background_sync: boolean;
  /** Desktop: look for a new release when the app starts. */
  check_updates: boolean;
  timeline_hidden_types: DocType[];
  timeline_in_view: boolean;
  /**
   * Timeline: draw every Event's line, not only the one pointed at or picked
   * (spec #384). Missing means off; the older `timeline_event_lines` is not read.
   */
  timeline_all_event_lines?: boolean;
  /**
   * Timeline: for each Vault id (ADR 0014), the document ids of the Subjects
   * whose Lane is hidden on this Device (PLAN §16.5).
   */
  timeline_hidden_lanes: Record<string, string[]>;
  /**
   * Timeline: the hint on how to zoom, shown at the first plain wheel on this
   * Device, was seen (#382). Missing (the web test build, an older file) means
   * not seen.
   */
  timeline_wheel_hint_seen?: boolean;
  /**
   * Timeline: the kinds whose section is folded to its title on this Device
   * (spec #384). Missing (the web test build, an older file) means none.
   */
  timeline_folded_sections?: DocType[];
  /** Map: Book numbers the Places must be mentioned in (PLAN §19.13). */
  map_books: number[];
  /** Map: hide Places nothing mentions. */
  map_mentioned_only: boolean;
  /** Map: what a pin's colour answers; null until chosen, read as "kind" (PLAN §27.5). */
  map_color_by: string | null;
  /**
   * Map: how it is drawn, "atlas" or "topographic" (ADR 0030). Missing in an
   * older settings file; read through `mapTypeOf`, which makes that Atlas.
   */
  map_type?: string;
  /**
   * Map: what distances are counted in, "kilometres" or "miles" (spec #544).
   * Missing in an older settings file; read through `distanceUnitOf`.
   */
  distance_unit?: string;
  /** This Device's side of the Vault's Skin (PLAN §24.5). */
  appearance_mode: AppearanceMode;
  /** This Device's Text scale, 1 = the Skin's own sizes. */
  text_scale: number;
}

/** What the Vault wears (ADR 0017): a Skin id, or null for the default. */
export interface Appearance {
  skin: string | null;
}

export interface PairingMember {
  node: number[];
  device_id: string;
  name: string;
  platform: string;
}

export interface PairingStatus {
  node: string;
  relay: string | null;
  connected: string[];
  pending: PairingMember[];
  members: PairingMember[];
  joining: boolean;
}

export type PairingEvent =
  | { kind: "join_request"; node: string; member: PairingMember }
  | { kind: "approved" }
  | { kind: "denied" }
  /** The Invite used to join has expired or was already used. */
  | { kind: "invite_expired" }
  | { kind: "peer"; node: string; connected: boolean }
  | { kind: "synced"; files: number }
  | { kind: "membership" }
  | { kind: "error"; message: string }
  /** Config files a peer delivered (ADR 0016), relative to `.bible-study/`. */
  | { kind: "config"; names: string[] }
  /** Pictures a peer delivered (ADR 0020), vault-relative paths. */
  | { kind: "attachments"; names: string[] }
  /** Region Borders a peer delivered (ADR 0023), vault-relative paths. */
  | { kind: "borders"; names: string[] };

export type SyncMethod =
  "pairing" | "icloud" | "syncthing" | "provider" | "none";

export interface DeviceInfo {
  id: string;
  name: string;
  platform: string;
  last_snapshot: number;
  is_self: boolean;
}

export interface FoundVault {
  path: string;
  devices: DeviceInfo[];
}

export interface SyncLocation {
  method: "icloud" | "syncthing" | "onedrive" | "gdrive" | "dropbox";
  root: string;
  exists: boolean;
  suggested: string;
  /** Vaults sit directly in `root`, each named after itself: Synesis's own
   * iCloud container, which iCloud Drive already shows as "Synesis". */
  holds_vaults: boolean;
}

/** Whether this Device may write a Vault where its owner can find it (ADR 0015). */
export interface StorageAccess {
  /** Android: all-files access. Elsewhere nothing stands in the way. */
  needed: boolean;
  granted: boolean;
}

export interface SyncLocations {
  platform: string;
  /** Where new Vaults go: `<Documents>/Synesis`, or the private fallback. */
  home: string;
  can_pick_folder: boolean;
  /** Mobile: the path comes from the Vault's name and is never typed. */
  app_decides_path: boolean;
  storage: StorageAccess;
  locations: SyncLocation[];
  found: FoundVault[];
}

export interface VaultInfo {
  root: string;
  documents: number;
  doc_types: DocTypeInfo[];
  /** What this Vault is and what to call it (ADR 0014). */
  meta: VaultMeta;
}

/** A Vault's own identity, which travels with it rather than with its folder. */
export interface VaultMeta {
  id: string;
  name: string;
}

/** A Vault this Device holds (ADR 0014). Not a recents entry. */
export interface KnownVault {
  id: string;
  name: string;
  path: string;
}

/**
 * Whether a folder can receive the Vault being joined.
 *
 * `occupied` is the answer that matters: another Vault lives there, and
 * joining would merge the two permanently.
 */
export type JoinCheck =
  | { kind: "free" }
  | { kind: "same" }
  | { kind: "occupied"; name: string; id: string };

/** What an Invite is for, before accepting it. */
export interface InviteInfo {
  vault_name: string;
  vault_id: string;
  check: JoinCheck;
}

export interface ChangedPayload {
  changed: DocSummary[];
  removed: string[];
  /**
   * Compositions whose Board was edited outside the app (PLAN §17.14). A
   * Board is not a document, so it is never in `changed`. Absent from the
   * changes the app announces itself.
   */
  boards?: string[];
  /**
   * Dashboards whose cards file changed outside the app, filled by the
   * watcher (spec #614); a sync merge names the page in `changed` instead.
   * Absent from the changes the app announces itself.
   */
  dashboards?: string[];
  /**
   * Folders inside Notes or Compositions that appeared, were renamed or went
   * away outside the app (PLAN §31). Absent from the app's own changes.
   */
  folders?: string[];
}

/**
 * A question for the index (`crates/engine/src/query.rs`).
 *
 * One command carries every read, so adding a question is a variant on both
 * sides rather than a command, a bridge arm and a method here — the shape that
 * let `set_map_filters` ship without a bridge arm and fail only in a browser.
 */
export type Query =
  | { kind: "list"; docType: DocType | null }
  | { kind: "places" }
  | { kind: "library" }
  | { kind: "clippings"; sourceId: string | null }
  | { kind: "backlinks"; id: string }
  | { kind: "sourceTrail"; id: string }
  | { kind: "sourceChildren"; id: string }
  | { kind: "tagsOf"; ids: string[] }
  | { kind: "unresolvedLinks" }
  | { kind: "boardsReferencing"; id: string }
  | { kind: "boardExcerpts"; refs: BoardRef[] }
  | { kind: "unlinkedMentions"; id: string }
  | { kind: "ambiguousTitles" }
  | { kind: "candidates"; id: string }
  | { kind: "graph"; level: GraphLevel }
  | { kind: "search"; text: string; types?: DocType[]; limit: number }
  | { kind: "suggest"; prefix: string; limit: number }
  | { kind: "tags" }
  | { kind: "tagged"; tag: string }
  | { kind: "coverage" }
  | { kind: "verseCoverage"; book: number; chapter: number }
  | {
      kind: "verseMentions";
      book: number;
      chapter: number | null;
      verse: number | null;
    }
  | {
      kind: "scripturePage";
      book: number;
      chapter: number | null;
      verse: number | null;
    }
  | { kind: "datesOf"; id: string }
  | { kind: "timeline" }
  | { kind: "eventsNaming"; id: string }
  | { kind: "eventLinks" }
  | { kind: "eventCharacters" }
  | { kind: "timelineTags" }
  | { kind: "docTags" }
  | { kind: "placeTies"; id: string | null }
  | { kind: "kinship" }
  | { kind: "descent"; id: string }
  | { kind: "journeys" }
  | { kind: "placeFacts" }
  | { kind: "placesCiting"; book: number; chapter: number | null }
  | { kind: "kindSuggestions" }
  | { kind: "placeLinks"; ids: string[] | null }
  | { kind: "borders" }
  | { kind: "regions" }
  | { kind: "roughBorders" }
  | { kind: "listCard"; choices: ListChoices }
  | { kind: "dashboardsAbout"; id: string }
  | { kind: "artifactsCarrying"; id: string };

/** What the index answered: a tag and the value under it. */
interface Answer {
  kind: string;
  value: unknown;
}

/**
 * Ask the index a question.
 *
 * The caller names the result type, as it did when each read was its own
 * command; the `Answer` tag is what the engine uses to stay exhaustive, and is
 * unwrapped here rather than at every call site.
 */
async function query<T>(q: Query): Promise<T> {
  const a = await invoke<Answer>("query", { query: q });
  return a.value as T;
}

export const api = {
  getSettings: () => invoke<Settings>("get_settings"),
  setLanguage: (lang: Lang) => invoke<void>("set_language", { lang }),
  setSyncMethod: (method: SyncMethod | null) =>
    invoke<void>("set_sync_method", { method }),
  syncStatus: () => invoke<DeviceInfo[]>("sync_status"),
  syncLocations: () => invoke<SyncLocations>("sync_locations"),
  /** Re-checked whenever the window regains focus: the grant happens outside the app. */
  storageAccess: () => invoke<StorageAccess>("storage_access"),
  requestStorageAccess: () => invoke<void>("request_storage_access"),
  /** Phone only: status and navigation bars in `color` (#rrggbb), light icons when `dark`. */
  setSystemBars: (color: string, dark: boolean) => invoke<void>("set_system_bars", { color, dark }),
  pairingStatus: () => invoke<PairingStatus | null>("pairing_status"),
  /** The Invite, and how long it stays open: it is single use and expires. */
  pairingInvite: () => invoke<{ code: string; expires_in_ms: number }>("pairing_invite"),
  pairingRevokeInvite: () => invoke<{ code: string; expires_in_ms: number }>("pairing_revoke_invite"),
  pairingJoin: (code: string, path: string) =>
    invoke<PairingStatus>("pairing_join", { code, path }),
  pairingApprove: (node: string, allow: boolean) =>
    invoke<boolean>("pairing_approve", { node, allow }),
  pairingRemove: (node: string) => invoke<void>("pairing_remove", { node }),
  pairingStop: () => invoke<void>("pairing_stop"),
  pairingSyncNow: () => invoke<PairingStatus | null>("pairing_sync_now"),
  setRelay: (url: string | null) => invoke<void>("set_relay", { url }),
  setBackgroundSync: (enabled: boolean) =>
    invoke<void>("set_background_sync", { enabled }),
  setCheckUpdates: (enabled: boolean) =>
    invoke<void>("set_check_updates", { enabled }),
  onPairingEvent: (cb: (e: PairingEvent) => void): Promise<UnlistenFn> =>
    listen<PairingEvent>("pairing:event", (e) => cb(e.payload)),
  setDeviceAppearance: (mode: AppearanceMode, textScale: number) =>
    invoke<void>("set_device_appearance", { mode, textScale }),
  skins: () => invoke<Skin[]>("skins"),
  saveSkin: (skin: Skin) => invoke<Skin>("save_skin", { skin }),
  deleteSkin: (id: string) => invoke<void>("delete_skin", { id }),
  readSkinFile: (path: string) => invoke<Skin>("read_skin_file", { path }),
  exportSkin: (skin: Skin, path: string) => invoke<void>("export_skin", { skin, path }),
  /** The Skin gallery's index as published (PLAN §26); read it with `readIndex`. */
  skinGallery: () => invoke<unknown>("skin_gallery"),
  gallerySkin: (file: string) => invoke<Skin>("gallery_skin", { file }),
  appearance: () => invoke<Appearance>("appearance"),
  setAppearance: (appearance: Appearance) => invoke<void>("set_appearance", { appearance }),
  /** Config files another Device delivered (ADR 0016), relative to `.bible-study/`. */
  onConfigChanged: (cb: (names: string[]) => void): Promise<UnlistenFn> =>
    listen<string[]>("config:changed", (e) => cb(e.payload)),
  setGraphLevel: (level: GraphLevel) =>
    invoke<void>("set_graph_level", { level }),
  setTimelineFilters: (
    hiddenTypes: DocType[],
    inView: boolean,
    eventLines: boolean,
  ) =>
    invoke<void>("set_timeline_filters", { hiddenTypes, inView, eventLines }),
  /** The Timeline's hint on how to zoom was seen on this Device; it never comes back. */
  setTimelineWheelHintSeen: () => invoke<void>("set_timeline_wheel_hint_seen", { seen: true }),
  /** The Timeline sections folded on this Device, by kind: the whole list. */
  setTimelineFoldedSections: (kinds: DocType[]) =>
    invoke<void>("set_timeline_folded_sections", { kinds }),
  /** Replace one Vault's hidden Timeline Lanes; an empty list forgets them. */
  setTimelineHiddenLanes: (vaultId: string, ids: string[]) =>
    invoke<void>("set_timeline_hidden_lanes", { vaultId, ids }),
  // The type tables are filled here rather than by the caller: every route
  // into an open vault goes through one of these two, so nothing can forget.
  openVault: async (path?: string) => {
    const i = await invoke<VaultInfo>("open_vault", { path: path ?? null });
    setDocTypes(i.doc_types);
    return i;
  },
  closeVault: () => invoke<void>("close_vault"),
  /** Stop listing a Vault here. The folder and its documents stay. */
  forgetVault: (id: string) => invoke<KnownVault[]>("forget_vault", { id }),
  /**
   * Take this Device out of a Vault: its snapshots are withdrawn so the other
   * Devices stop mirroring them, and this Device's history for it is dropped.
   *
   * `deleteDocuments` also removes what the Vault owns (its documents,
   * Boards, Borders, pictures and `.bible-study/`) and cannot be undone. Without
   * it the folder is left as plain markdown that Obsidian still opens. The
   * Vault must be open: leaving runs the engine, which holds only the open one.
   */
  leaveVault: (id: string, deleteDocuments: boolean) =>
    invoke<KnownVault[]>("leave_vault", { id, deleteDocuments }),
  /**
   * Stop holding another Device's snapshots in the open Vault, and retire it so
   * its folder is not trusted again if it comes back. The Vault's documents
   * stay: a Device leaving takes its history, not the work.
   */
  forgetDevice: (device: string) =>
    invoke<DeviceInfo[]>("forget_device", { device }),
  /** Vaults sitting where the user cannot browse them (ADR 0015), by id. */
  hiddenVaults: () => invoke<string[]>("hidden_vaults"),
  /** Move a Vault to the folder this Device would choose for it today. */
  moveVault: (id: string) => invoke<VaultInfo>("move_vault", { id }),
  /** Rename the open Vault; the name travels to every Device that holds it. */
  renameVault: (name: string) => invoke<VaultInfo>("rename_vault", { name }),
  /** Where a Vault of this name could go here without disturbing anything. */
  suggestVaultPath: (name: string, method?: string | null) =>
    invoke<string>("suggest_vault_path", { name, method: method ?? null }),
  /** Which Vault a code is for, and whether `path` can receive it. */
  inspectInvite: (code: string, path: string) =>
    invoke<InviteInfo>("inspect_invite", { code, path }),
  vaultInfo: async () => {
    const i = await invoke<VaultInfo>("vault_info");
    setDocTypes(i.doc_types);
    return i;
  },
  rescan: () => invoke<DocSummary[]>("rescan"),
  listDocuments: (docType?: DocType) =>
    query<DocSummary[]>({ kind: "list", docType: docType ?? null }),
  getDocument: (id: string) => invoke<DocumentPayload>("get_document", { id }),
  /**
   * The Folders inside Notes or Compositions (PLAN §31), nested and empty
   * ones included, as paths relative to the type's folder (`Sermons/2026`).
   */
  listFolders: (docType: "note" | "composition") => invoke<string[]>("list_folders", { docType }),
  /**
   * Move a Note or Composition into a Folder of its type (`""` for the top).
   * A Composition's Board and other Boards' cards follow it.
   */
  moveDocument: (id: string, into: string) => invoke<DocumentPayload>("move_document", { id, into }),
  /** Rename a Folder; its documents stay inside it. Returns its new path. */
  renameFolder: (docType: "note" | "composition", path: string, name: string) =>
    invoke<string>("rename_folder", { docType, path, name }),
  /** Move a Folder into another (`""` for the top). Returns its new path. */
  moveFolder: (docType: "note" | "composition", path: string, into: string) =>
    invoke<string>("move_folder", { docType, path, into }),
  /** Make the Folder `name` inside `parent` (`""` for the top); returns its path. */
  createFolder: (docType: "note" | "composition", parent: string, name: string) =>
    invoke<string>("create_folder", { docType, parent, name }),
  /**
   * Delete an empty Folder. Returns what stopped it (paths inside it); an
   * empty list means it is gone. OS clutter does not count.
   */
  deleteFolder: (docType: "note" | "composition", path: string) => invoke<string[]>("delete_folder", { docType, path }),
  /** Save `text`, typed from `base` (the text last read or written): a file changed since is merged with it (#316). */
  saveDocument: (id: string, text: string, base?: string) =>
    invoke<DocumentPayload>("save_document", { id, text, base }),
  createDocument: (
    docType: DocType,
    title: string,
    fields?: Frontmatter,
    body?: string,
    /** A Folder inside the type's folder ("New Note here", PLAN §31). */
    folder?: string,
  ) =>
    invoke<DocumentPayload>("create_document", {
      docType,
      title,
      fields: fields ?? null,
      body: body ?? null,
      folder: folder ?? null,
    }),
  renameDocument: (id: string, title: string) =>
    invoke<DocumentPayload>("rename_document", { id, title }),
  deleteDocument: (id: string) => invoke<void>("delete_document", { id }),
  /** A copy of a Composition and its Board under a new id (PLAN §14.8). */
  duplicateComposition: (id: string, title: string) =>
    invoke<DocumentPayload>("duplicate_composition", { id, title }),
  resolveLink: (target: string) =>
    invoke<DocSummary | null>("resolve_link", { target }),
  resolveMany: (targets: string[]) =>
    invoke<(DocSummary | null)[]>("resolve_many", { targets }),
  backlinks: (id: string) => query<Backlink[]>({ kind: "backlinks", id }),
  unlinkedMentions: (id: string) =>
    query<UnlinkedMentions>({ kind: "unlinkedMentions", id }),
  linkables: (id: string, text: string) =>
    invoke<Linkable[]>("linkables", { id, text }),
  namedPlaces: (text: string) =>
    invoke<NamedPlaces>("named_places", { text }),
  /** Hide a Bible place's name from every document's suggestions, for the whole Vault. */
  hideNamedPlace: (name: string) => invoke<void>("hide_named_place", { name }),
  /** Offer a hidden Bible place's name again. */
  showNamedPlace: (name: string) => invoke<void>("show_named_place", { name }),
  ambiguousTitles: () => query<AmbiguousTitle[]>({ kind: "ambiguousTitles" }),
  linkMentions: (
    targetId: string,
    mentions: { docId: string; start: number; end: number; matched: string }[],
  ) =>
    invoke<LinkResult>("link_mentions", {
      targetId,
      mentions: mentions.map((m) => ({
        doc_id: m.docId,
        start: m.start,
        end: m.end,
        matched: m.matched,
      })),
    }),
  undoLinkMentions: (texts: [string, string][]) =>
    invoke<void>("undo_link_mentions", { texts }),
  /** What merging the Place `other` into `keep` would change. Writes nothing. */
  /** `choices` so far: which Border file goes depends on them. */
  mergePreview: (keep: string, other: string, choices?: Record<string, MergeSide>) =>
    invoke<MergePreview>("merge_preview", { keep, other, choices }),
  mergePlaces: (
    keep: string,
    other: string,
    choices: Record<string, MergeSide>,
  ) => invoke<MergeOutcome>("merge_places", { keep, other, choices }),
  undoMerge: (undo: MergeUndo) => invoke<MergeUndone>("undo_merge", { undo }),
  verseMentions: (book: number, chapter?: number, verse?: number) =>
    query<Backlink[]>({
      kind: "verseMentions",
      book,
      chapter: chapter ?? null,
      verse: verse ?? null,
    }),
  scripturePage: (book: number, chapter?: number, verse?: number) =>
    query<DocSummary | null>({
      kind: "scripturePage",
      book,
      chapter: chapter ?? null,
      verse: verse ?? null,
    }),
  ensureScripturePage: (book: number, chapter?: number, verse?: number) =>
    invoke<DocSummary>("ensure_scripture_page", {
      book,
      chapter: chapter ?? null,
      verse: verse ?? null,
    }),
  coverage: () => query<CoverageCell[]>({ kind: "coverage" }),
  verseCoverage: (book: number, chapter: number) =>
    query<VerseCount[]>({ kind: "verseCoverage", book, chapter }),
  graph: (level: GraphLevel) => query<Graph>({ kind: "graph", level }),
  /** Full-text search; `types` narrows it to those kinds of page (PLAN §10). */
  search: (text: string, limit = 30, types: DocType[] = []) =>
    query<SearchHit[]>({ kind: "search", text, types, limit }),
  suggest: (prefix: string, limit = 12) =>
    query<DocSummary[]>({ kind: "suggest", prefix, limit }),
  tags: () => query<TagCount[]>({ kind: "tags" }),
  taggedDocuments: (tag: string) =>
    query<DocSummary[]>({ kind: "tagged", tag }),
  places: () => query<DocSummary[]>({ kind: "places" }),
  propertySchema: () => invoke<PropertySchema>("property_schema"),
  setPropertyType: (name: string, propType: PropertyType) =>
    invoke<PropertySchema>("set_property_type", { name, propType }),
  datesOf: (id: string) => query<DatedProperty[]>({ kind: "datesOf", id }),
  timeline: () => query<DatedProperty[]>({ kind: "timeline" }),
  eventsNaming: (id: string) =>
    query<DocSummary[]>({ kind: "eventsNaming", id }),
  eventLinks: () => query<EventLink[]>({ kind: "eventLinks" }),
  /** Every Event's Character count and overrule, for the Lane rule (ADR 0028). */
  eventCharacters: () =>
    query<EventCharacters[]>({ kind: "eventCharacters" }),
  timelineTags: () => query<DocTag[]>({ kind: "timelineTags" }),
  /** Every (document, Tag) pair, dated or not, for the Map's Tag filter. */
  docTags: () => query<DocTag[]>({ kind: "docTags" }),
  /** Every Character↔Place tie, or only those touching one Character or Place. */
  placeTies: (id: string | null = null) =>
    query<PlaceTie[]>({ kind: "placeTies", id }),
  /** Every Kinship edge and Relation as written, with warnings; derive with `src/lib/kinship.ts`. */
  kinship: () => query<Kinship>({ kind: "kinship" }),
  /** A Translation's Made from, the Translations made from it, and what was left out. */
  descent: (id: string) => query<Descent>({ kind: "descent", id }),
  placeFacts: () => query<PlaceFact[]>({ kind: "placeFacts" }),
  /** The Places linked to by the documents citing a Chapter, or a whole Book
   * without `chapter`, by title: the Places of its page on the Map. */
  placesCiting: (book: number, chapter?: number) =>
    query<string[]>({ kind: "placesCiting", book, chapter: chapter ?? null }),
  /** Places without a kind the gazetteer can name (PLAN §27.13). */
  kindSuggestions: () => query<KindSuggestion[]>({ kind: "kindSuggestions" }),
  /** Write the kinds the user confirmed; only ever adds a missing one. */
  fillKinds: (fills: KindSuggestion[]) => invoke<FillResult>("fill_kinds", { fills }),
  /** Places without an ID and the Bible places each may be, or only `ids` (PLAN §50). Read-only. */
  placeLinks: (ids: string[] | null = null) => query<PlaceLink[]>({ kind: "placeLinks", ids }),
  /** Link the picks the user confirmed: the ID, and only what each Place is missing. */
  linkPlaces: (picks: PlacePick[]) => invoke<PlaceLinkResult>("link_places", { picks }),
  /** Undo a link; a Place changed since is left alone and named. */
  undoLinkPlaces: (linked: LinkedPlace[]) => invoke<PlaceUndoResult>("undo_link_places", { linked }),
  journeys: () => query<Journey[]>({ kind: "journeys" }),
  /** Every region Border, with a status for any that cannot be drawn (ADR 0023). */
  borders: () => query<Border[]>({ kind: "borders" }),
  /** Every Place inside a region's Border, for expanding a chosen region. */
  regions: () => query<RegionMember[]>({ kind: "regions" }),
  /** Write a Border drawn on the Map: a `.geojson` beside the Place, and `border`. */
  saveBorder: (id: string, corners: LatLon[]) =>
    invoke<DocumentPayload>("save_border", { id, corners }),
  /**
   * Import a `.geojson` file picked from disk as a Place's Border: copied whole
   * beside the Place, and `border`. Refused, saying why, when it holds no area.
   */
  importBorder: (id: string, fileName: string, text: string) =>
    invoke<DocumentPayload>("import_border", { id, fileName, text }),
  /** The ids of the regions a rough Border is offered for (PLAN §46). */
  roughBorders: () => query<string[]>({ kind: "roughBorders" }),
  /** Write the app's rough outline of a region as its Border. Refused when it has one. */
  useRoughBorder: (id: string) => invoke<DocumentPayload>("use_rough_border", { id }),
  /** Remove a Place's `border` Property, and its file unless another region names it. */
  deleteBorder: (id: string) => invoke<DocumentPayload>("delete_border", { id }),
  setMapFilters: (books: number[], mentionedOnly: boolean, colorBy: string) =>
    invoke<void>("set_map_filters", { books, mentionedOnly, colorBy }),
  /** The Map's map type on this Device: "atlas" or "topographic". */
  setMapType: (mapType: string) => invoke<void>("set_map_type", { mapType }),
  setDistanceUnit: (unit: DistanceUnit) => invoke<void>("set_distance_unit", { unit }),
  /** The Vault's custom Place kinds (PLAN §27.4). */
  placeKinds: () => invoke<CustomKind[]>("place_kinds"),
  setPlaceKinds: (kinds: CustomKind[]) => invoke<void>("set_place_kinds", { kinds }),
  /** Pairs of Places that look like one, those marked Not the same left out. */
  placeDuplicates: () => invoke<PlacePair[]>("place_duplicates"),
  /** Mark two Places as Not the same, on every Device. */
  markNotSamePlaces: (a: string, b: string) =>
    invoke<void>("mark_not_same_places", { a, b }),
  versions: (id: string) => invoke<Version[]>("versions", { id }),
  saveVersion: (id: string, label: string) =>
    invoke<Version>("save_version", { id, label }),
  deleteVersion: (id: string, key: string) =>
    invoke<void>("delete_version", { id, key }),
  textAt: (id: string, frontier: string) =>
    invoke<string>("text_at", { id, frontier }),
  history: (id: string) => invoke<HistoryPoint[]>("history", { id }),
  /** Bible places by name; with `page`, those its Passages name first (PLAN §40). */
  gazetteer: (query: string, limit = 8, page: string | null = null) =>
    invoke<GazetteerHit[]>("gazetteer", { query, limit, page }),
  /** The verses naming the Place with this `bible_place` ID, by Book in Bible order. */
  placeVerses: (id: string) => invoke<BookVerses[]>("place_verses", { id }),
  /** The sites of the Place with this live front matter, fences included (ADR 0033). */
  placeSites: (fm: string) => invoke<PlaceSites>("place_sites", { fm }),
  /** What an edit of its sites changes in that front matter. Writes nothing. */
  editPlaceSites: (fm: string, edit: SiteEdit) => invoke<PropertyChange[]>("edit_place_sites", { fm, edit }),
  /** The kind and the Holds of the Artifact with this live front matter, fences included (ADR 0038). */
  artifactFacts: (fm: string) => invoke<ArtifactFacts>("artifact_facts", { fm }),
  candidates: (id: string) => query<CandidateList>({ kind: "candidates", id }),
  getBoard: (id: string) => invoke<Board | null>("get_board", { id }),
  /** A Dashboard's cards, from the file beside its page (ADR 0035). Throws
   *  when that file cannot be read; it is then never written over. */
  getDashboard: (id: string) => invoke<Dashboard>("get_dashboard", { id }),
  /** Pass back what `getDashboard` gave, changed: keys the app doesn't know
   *  must ride along (spread, never rebuild). */
  saveDashboard: (id: string, dashboard: Dashboard) =>
    invoke<void>("save_dashboard", { id, dashboard }),
  saveBoard: (id: string, board: Board) =>
    invoke<void>("save_board", { id, board }),
  boardsReferencing: (id: string) =>
    query<DocSummary[]>({ kind: "boardsReferencing", id }),
  boardExcerpts: (refs: BoardRef[]) =>
    query<Record<string, BoardExcerpt>>({ kind: "boardExcerpts", refs }),
  boardAt: (id: string, frontier: string) =>
    invoke<Board | null>("board_at", { id, frontier }),
  exportBoard: (path: string, data: string, base64: boolean) =>
    invoke<void>("export_board", { path, data, base64 }),
  /** Every Source with what a Library card needs, in one call (ADR 0012). */
  library: () => query<LibraryEntry[]>({ kind: "library" }),
  /**
   * Copy a picture into `Attachments/` for a page's `cover`; returns its
   * vault-relative path. A Source's Cover by default; an Artifact's picture
   * is kept larger (spec #668).
   */
  attachImage: (title: string, path: string, docType: "source" | "artifact" = "source") =>
    invoke<string>("attach_image", { title, path, docType }),
  /** Download a remote Cover, or an Artifact's picture, into `Attachments/`, at the user's request. */
  saveRemoteCover: (title: string, url: string, docType: "source" | "artifact" = "source") =>
    invoke<string>("save_remote_cover", { title, url, docType }),
  /**
   * A web picture, fetched by the engine with its checks (public addresses
   * only, a size limit), as a data URL: the app's policy loads no picture
   * from the web itself. An Artifact's picture (spec #668).
   */
  loadWebPicture: (url: string) => invoke<string>("load_web_picture", { url }),
  /** Read a stored picture back as a data URL. */
  readAttachment: (path: string) => invoke<string>("read_attachment", { path }),
  /**
   * Copy a dropped, pasted or picked picture into `Attachments/`, named after
   * `title`; returns the path to write in `![[…]]` (ADR 0019). `data` is base64.
   */
  attachPicture: (title: string, name: string, data: string) =>
    invoke<string>("attach_picture", { title, name, data }),
  /** A Picture's file as a data URL, or null when the vault does not hold it. */
  readPicture: (target: string) => invoke<string | null>("read_picture", { target }),
  sourceTrail: (id: string) => query<TrailEntry[]>({ kind: "sourceTrail", id }),
  /** What a Dashboard's List card shows for its choices (spec #616). */
  listCard: (choices: ListChoices) =>
    query<ListCard>({ kind: "listCard", choices }),
  /**
   * The Dashboards with a card, of any kind, set to the page `id` (a List's
   * Source or Subject, a Document's page), by title (spec #634). A plain link
   * to the page doesn't count.
   */
  dashboardsAbout: (id: string) =>
    query<DocSummary[]>({ kind: "dashboardsAbout", id }),
  /**
   * The Artifacts whose `carries` names the Translation `id` (CONTEXT.md,
   * Carries), read from the Artifacts' side and never written in its file:
   * oldest first by their `made` Date, undated last, then by title. Empty for
   * any other page.
   */
  artifactsCarrying: (id: string) =>
    query<DocSummary[]>({ kind: "artifactsCarrying", id }),
  /**
   * Every Clipping with the Citation it names, newest first (ADR 0013).
   * `sourceId` narrows to one Source, for its Hub's Clippings section.
   */
  clippings: (sourceId?: string) =>
    query<TrailEntry[]>({ kind: "clippings", sourceId: sourceId ?? null }),
  /** The Tags on each of `ids`, for filtering a list already in hand. */
  tagsOf: (ids: string[]) =>
    query<Record<string, string[]>>({ kind: "tagsOf", ids }),
  sourceChildren: (id: string) =>
    query<DocSummary[]>({ kind: "sourceChildren", id }),
  unresolvedLinks: () => query<UnresolvedLink[]>({ kind: "unresolvedLinks" }),
  findSourceByUrl: (url: string) =>
    invoke<DocSummary | null>("find_source_by_url", { url }),
  detectPassages: (text: string) =>
    invoke<DetectedRange[]>("detect_passages", { text }),
  /**
   * How the engine reads a Date as typed, for the preview under its field,
   * worded in `language`.
   */
  readDate: (text: string, language: Lang) =>
    invoke<DatePreview>("read_date", { text, language }),
  /** Every word the Date picker labels a segment with, named in `language`. */
  dateWords: (language: Lang) => invoke<DateWords>("date_words", { language }),
  /**
   * The text a Date picker writes into a Date field: `pick` in the picker's
   * form for `language`, keeping the Reckoning and notes of `previousText`.
   */
  writeDate: (pick: DatePick, language: Lang, previousText: string) =>
    invoke<string>("write_date", { pick, language, previousText }),
  books: () => invoke<BookMeta[]>("books"),
  fetchUrlMetadata: (url: string) =>
    invoke<UrlMeta>("fetch_url_metadata", { url }),

  onVaultChanged: (cb: (p: ChangedPayload) => void): Promise<UnlistenFn> =>
    listen<ChangedPayload>("vault:changed", (e) => cb(e.payload)),
};

/** Book / chapter / verse of a packed VerseId. */
export function unpackVerse(v: number): {
  book: number;
  chapter: number;
  verse: number;
} {
  return {
    book: Math.floor(v / 1_000_000),
    chapter: Math.floor(v / 1000) % 1000,
    verse: v % 1000,
  };
}

/** Frontmatter value as display string. */
export function fmString(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return v.map(fmString).join(", ");
  return JSON.stringify(v);
}

/** Strip [[ ]] from a property link value. */
export function linkTarget(v: unknown): string | null {
  const s = fmString(v).trim();
  const m = /^\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]$/.exec(s);
  return m ? m[1].trim() : s || null;
}

/**
 * The links a Property's value holds, in order, each once: `target` is what it
 * names and `shown` the words it shows. Only an item that is one whole link
 * counts, or any item when the Property's type is link.
 */
export function propertyLinks(value: unknown, isLink: boolean): { target: string; shown: string }[] {
  const links = new Map<string, string>();
  for (const item of Array.isArray(value) ? value : [value]) {
    const text = fmString(item).trim();
    const whole = /^\[\[[^\]|]+(?:\|([^\]]*))?\]\]$/.exec(text);
    const target = whole || isLink ? linkTarget(text) : null;
    if (target && !links.has(target)) links.set(target, whole?.[1]?.trim() || target);
  }
  return [...links].map(([target, shown]) => ({ target, shown }));
}

export interface NameEntry {
  name: string;
  id: string;
  type: DocType;
  alias: boolean;
}
export const namesApi = {
  names: () => invoke<NameEntry[]>("names"),
};
