//! SQLite index over the vault: documents, aliases, links, tags, Scripture
//! Mentions and full-text search. Rebuilt from files; never the source of truth.

use crate::dates::{BibleDate, Certainty, Precision};
use crate::document::{DocType, ParsedDoc, Sections};
use crate::excerpt;
use crate::list_card::{self, ListCard, ListChoices, ListItem};
use crate::names;
use crate::scripture::{Lang, Passage, VerseId};
use crate::unlinked;
use crate::Result;
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::{HashMap, HashSet};
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct DocSummary {
    pub id: String,
    pub path: String,
    pub title: String,
    /// What to show where only one line fits: a Clipping's own words, every
    /// other type's title (ADR 0013). Never empty, so a caller can render it
    /// without falling back to `title` itself.
    pub label: String,
    #[serde(rename = "type")]
    pub doc_type: DocType,
    pub mtime: i64,
    pub book: Option<u8>,
    pub chapter: Option<u16>,
    pub verse: Option<u16>,
    pub lat: Option<f64>,
    pub lon: Option<f64>,
    /// Earliest Verse this document mentions, for canonical ordering.
    pub first_verse: Option<u32>,
    /// An Event's `start` Date as written (ADR 0005); `None` on every other type.
    pub start: Option<String>,
    /// An Event's `end` Date as written; `None` when absent or on every other type.
    pub end: Option<String>,
    /// An Artifact's `kind` text as written (spec #669), so a list can group
    /// by it; `None` when blank, not text, or on every other type. Which of the
    /// five it names is read by the UI (`src/lib/artifactKinds.ts`).
    pub artifact_kind: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum BacklinkKind {
    Link,
    Embed,
    Tag,
    Property,
    Mention,
}

/// How a Board excerpt is addressed: the document's path and the part of it
/// the node names.
///
/// Not the path alone. A Board may hold the same document twice — the whole
/// thing in one card and one of its sections in another — and those two cards
/// do not show the same text, so a path-keyed map would collapse them into
/// whichever was written last.
pub fn board_excerpt_key(path: &str, subpath: Option<&str>) -> String {
    match subpath {
        Some(s) if !s.is_empty() => format!("{path}\u{1}{s}"),
        _ => path.to_string(),
    }
}

/// What one Board card shows for its document (PLAN §17.12).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct BoardExcerpt {
    /// The opening body text, plain and capped. Empty when the document has
    /// no prose to show.
    pub text: String,
    /// The node named a `subpath` that no longer resolves. The card shows the
    /// document's opening text instead and flags it, rather than silently
    /// showing something other than what was pinned (PLAN §17.13).
    pub subpath_missing: bool,
    /// Inbound link count, for a Subject Hub whose body says nothing. `None`
    /// for every other document, and for a Hub that does have prose.
    pub mentions: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Backlink {
    pub doc: DocSummary,
    pub kind: BacklinkKind,
    /// For Mentions: the Passage as the linking document names it ("via Romans 8").
    pub via: Option<String>,
    pub property: Option<String>,
    pub excerpt: String,
    pub start: usize,
    pub inferred: bool,
    /// The Section the occurrence sits in, as a heading path (outermost
    /// first); empty when it belongs to the whole document (PLAN §35.2).
    #[serde(default)]
    pub section: Vec<String>,
}

/// One place where a document writes another's name without linking it.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UnlinkedMention {
    pub doc: DocSummary,
    /// Byte offsets into the document's **body**, not the whole file.
    pub start: usize,
    pub end: usize,
    /// The text exactly as written, which the inserted link must preserve.
    pub matched: String,
    pub excerpt: String,
    /// The Section the occurrence sits in, as on [`Backlink::section`].
    #[serde(default)]
    pub section: Vec<String>,
}

/// The Unlinked mentions shown for a Hub, and how many there really are.
///
/// `total` counts past the cap: a Concept named "Grace" can occur hundreds of
/// times, and the header should say so even though the list stops at `limit`.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct UnlinkedMentions {
    pub items: Vec<UnlinkedMention>,
    pub total: u32,
}

/// A name in the document being written that could become a Mention.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Linkable {
    pub doc: DocSummary,
    /// How many unlinked occurrences remain; the link is inserted at the
    /// first. A target already linked anywhere in the document is not offered
    /// at all, so this never counts down — the row goes after one link.
    pub count: u32,
    pub start: usize,
    pub end: usize,
    pub matched: String,
    /// Non-empty when the title is shared by several documents, in which case
    /// the user picks before anything is written (ADR 0011).
    pub ambiguous: Vec<DocSummary>,
}

/// A title carried by more than one document.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AmbiguousTitle {
    pub title: String,
    pub docs: Vec<DocSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CoverageCell {
    pub book: u8,
    pub chapter: u16,
    pub count: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GraphNode {
    pub id: String,
    pub label: String,
    #[serde(rename = "type")]
    pub doc_type: DocType,
    /// Set when the node is a document (materialised Scripture pages included).
    pub doc_id: Option<String>,
    pub degree: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GraphEdge {
    pub source: String,
    pub target: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Graph {
    pub nodes: Vec<GraphNode>,
    pub edges: Vec<GraphEdge>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum GraphLevel {
    Book,
    Chapter,
    Verse,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchHit {
    pub doc: DocSummary,
    /// A few words around the match, each matched term between U+0002 and
    /// U+0003: control characters no Note contains, unlike brackets.
    pub snippet: String,
    /// Where `snippet` comes from: the page's text, or an Artifact's Kept at
    /// or a Translation's translators when only that matched.
    pub field: SearchField,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SearchField {
    Text,
    KeptAt,
    Translators,
}

/// One Date-typed Property on a document (ADR 0005). `date` is `None` when the
/// text did not parse; the page shows a warning and the Timeline skips it.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DatedProperty {
    pub doc: DocSummary,
    pub name: String,
    pub text: String,
    pub date: Option<BibleDate>,
    pub precision: Option<Precision>,
}

/// An Event naming a Subject through its `place` or `characters` Property.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct EventLink {
    pub event: String,
    pub subject: String,
    /// Which Property names it, `place` or `characters`.
    pub tie: EventTie,
}

/// How an Event names a Subject: through `place` or through `characters`.
/// Read from the Property, whatever the named page's type; whether it counts
/// as one of the Event's Characters is `EventCharacters`' business.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum EventTie {
    Place,
    Character,
}

/// How many Characters an Event names, and the user's overrule (ADR 0028):
/// what decides whether it shows on everyone's Timeline. Derived at query
/// time, never stored, since it moves when another page is created or retyped.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct EventCharacters {
    pub event: String,
    /// The distinct names in `characters`: a name with no page counts, once;
    /// a title and an Alias of one Character are one name; a link to a page
    /// that is not a Character does not count.
    pub count: usize,
    /// The ids of the named Characters that have a page, in the file's order.
    pub characters: Vec<String>,
    /// The `on_all_timelines` Property when it is a yes or no; `None` when it
    /// is missing or holds anything else (then it stays an ordinary Property).
    pub on_all_timelines: Option<bool>,
}

/// A Character in a Place (CONTEXT.md, Tie). Named in the Character's own `places`
/// list, it holds for their whole life: `event` is `None` and so is the span,
/// because the Character's own Span applies. Named as where they were born or
/// died (`born_place`, `died_place`), it holds at that Date: `date` is the
/// `born` or `died` Date as written, `None` when there is none, and `start`
/// and `end` are both that Date, `None` when it cannot be read. Through an
/// Event naming both, it holds only for the Event's time: `start` and `end`
/// are the Event's, either `None` when missing or not a Date.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlaceTie {
    pub character: DocSummary,
    pub place: DocSummary,
    /// Which of the ways it holds; `event` is set exactly when it is `Event`.
    pub kind: TieKind,
    pub event: Option<DocSummary>,
    /// The Born or Died Date as written; `None` for the other kinds.
    pub date: Option<String>,
    pub start: Option<BibleDate>,
    pub end: Option<BibleDate>,
}

/// How a Character is in a Place, in the order a Character's ties sort.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "lowercase")]
pub enum TieKind {
    /// Named in the Character's own `places`: for their whole life.
    Places,
    /// Named in `born_place`: at the `born` Date.
    Born,
    /// Named in `died_place`: at the `died` Date.
    Died,
    /// An Event naming both: for the Event's time.
    Event,
}

impl TieKind {
    /// The link Property naming the Place, and the Date it holds at, for a
    /// birth or death tie.
    const LIFE: [(TieKind, &'static str, &'static str); 2] = [
        (TieKind::Born, "born_place", "born"),
        (TieKind::Died, "died_place", "died"),
    ];
}

/// A Place inside a region's Border (ADR 0023), as computed at index time.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct RegionMember {
    pub place: String,
    pub region: String,
}

/// One Tag carried by a dated document: the Timeline's Tag filter (PLAN §17).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DocTag {
    pub doc: String,
    pub tag: String,
}

/// Why a Stop cannot be drawn on the Map, or `Ok` when it can (PLAN §19.8).
/// Every Stop is reported, drawable or not: the polyline skips the ones it
/// cannot draw, and the Journey's Hub lists them so nothing vanishes silently.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StopStatus {
    Ok,
    /// Resolves to a Place that has no coordinates yet.
    NoCoords,
    /// Names a document that does not exist.
    Unresolved,
    /// Names a document that exists but is not a Place.
    NotAPlace,
}

/// One Stop on a Journey: the Place named at one position in the route, with
/// whatever the engine could resolve it to.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JourneyStop {
    /// The link target as written, so an unresolved Stop can still be named.
    pub target: String,
    pub doc: Option<DocSummary>,
    pub status: StopStatus,
}

/// A Journey and its Stops in travel order (ADR 0010).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Journey {
    pub doc: DocSummary,
    pub stops: Vec<JourneyStop>,
    /// The ids of the Characters its `characters` Property names, each once,
    /// in written order; links that are not to a Character are left out.
    pub characters: Vec<String>,
}

/// What the Map's filters need to know about one Place beyond its summary
/// (PLAN §19.5): its own Tags, the Books it is mentioned in, and how many
/// documents mention it at all.
///
/// A Place carries no Scripture Mention of its own — the `mentions` rows belong
/// to the documents that cite a Passage. So "Corinth is mentioned in Acts"
/// means: some document links to Corinth *and* mentions a Passage in Acts.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PlaceFact {
    pub doc: String,
    /// The Place's `kind` Property as written (PLAN §27.2), `None` when unset.
    /// Free text: a kind the app does not know is still carried, and draws
    /// the plain pin.
    pub kind: Option<String>,
    pub tags: Vec<String>,
    pub books: Vec<u8>,
    pub mentions: u32,
    /// How sure its main site is (ADR 0033), as its page says it: the Map
    /// draws an uncertain one's pin with a dashed outline.
    pub site_certainty: Option<crate::sites::SiteCertainty>,
    /// Its main site is well established with nothing left to weigh against
    /// it: its page then says nothing of how sure it is, nor does its card.
    pub site_settled: bool,
}

/// Why a document is a Candidate, while the query gathers them.
#[derive(Default)]
struct Reasons {
    tags: Vec<String>,
    passages: Vec<String>,
    /// Titles of the attached Sources whose reading trail holds it.
    sources: Vec<String>,
    /// The document itself, when a reading trail already loaded it.
    doc: Option<DocSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Candidate {
    pub doc: DocSummary,
    pub shared_tags: Vec<String>,
    pub shared_passages: Vec<String>,
    /// Titles of the Sources the Composition is drawing on whose reading
    /// trail holds this document (spec #205), shown as "from *Title*".
    pub shared_sources: Vec<String>,
    pub score: u32,
    /// The Composition already Mentions this document (inline link, Embed or
    /// Tag naming it), so it is used material rather than a Candidate.
    pub used: bool,
    /// The document sits on the Composition's Board. A third state between
    /// unused and used: placed, but not yet committed to the talk (PLAN §17.6).
    pub on_board: bool,
}

/// A Composition's Candidates: the first `limit` of them, and how many there
/// are in all, so a cut list can say so and a count need not read the list.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CandidateList {
    /// The Candidates in the order the panel lists them, cut at the limit.
    pub items: Vec<Candidate>,
    /// Every Candidate that matches, before the cut.
    pub total: u32,
    /// Every match the prose does not yet use (on the Board or not).
    pub unused_total: u32,
    /// The Composition's `sources` entries, in the order written, each with
    /// the Source it names, so the panel can draw resolved and unresolved
    /// chips without a second round-trip.
    pub sources: Vec<SourceRef>,
}

/// One `sources` entry of a Composition: the name as written, and the Source
/// it resolves to. `doc` is `None` when the name resolves to nothing or to a
/// document that is not a Source; such an entry brings in no Candidates.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SourceRef {
    pub name: String,
    pub doc: Option<DocSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TrailEntry {
    pub doc: DocSummary,
    pub source: DocSummary,
    pub locator: Option<String>,
}

/// One Source as the Library draws it: enough to place it on a Shelf and put a
/// Cover on it, without a round-trip per card (ADR 0012).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct LibraryEntry {
    pub id: String,
    pub title: String,
    /// The `kind` property as written, or empty. Never validated here: the
    /// vault is hand-editable, so an unknown kind is the UI's problem to
    /// shelve, not the engine's to reject (ADR 0003).
    pub kind: String,
    /// The `cover` property as written: a URL, a vault-relative path, or
    /// empty for a Cover the app draws.
    pub cover: String,
    /// The `date` property as written; loosely formatted by design (ADR 0005).
    pub date: String,
    /// The Source this one sits inside, resolved to an id. `None` makes it
    /// top-level, and only top-level Sources reach a Shelf.
    pub parent_id: Option<String>,
    /// How many Sources name this one as their parent; the card's "12
    /// chapters". Direct children only, not descendants.
    pub child_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UnresolvedLink {
    pub target: String,
    pub count: u32,
}

/// Normalisation shared by titles, aliases, link targets and tags so that
/// `#undeserved-kindness` finds "Undeserved kindness".
pub fn norm(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut last_space = true;
    for c in s.trim().chars() {
        let c = if c == '-' || c == '_' { ' ' } else { c };
        if c.is_whitespace() {
            if !last_space {
                out.push(' ');
            }
            last_space = true;
        } else {
            for l in c.to_lowercase() {
                out.push(l);
            }
            last_space = false;
        }
    }
    out.trim_end().to_string()
}

fn last_segment(target: &str) -> &str {
    target.rsplit('/').next().unwrap_or(target)
}

/// The stem of the document at `path`, as the `links.norm` a path link to it
/// is stored under.
fn path_stem(path: &str) -> String {
    let lower = path.to_ascii_lowercase();
    norm(last_segment(lower.strip_suffix(".md").unwrap_or(&lower)))
}

/// Is the link row `l` a path link whose path opens the document row `d`?
/// `lower(d.path)` goes through `documents_path_lower`.
fn path_opens(d: &str, l: &str) -> String {
    format!(
        "(instr({l}.target, '/') > 0 \
         AND lower({d}.path) IN (lower({l}.target), lower({l}.target) || '.md'))"
    )
}

/// Is the link row `l` a path link whose path opens a file? Such a link
/// counts for that file alone, never by its last part (#323). The exact
/// complement of a join on [`path_opens`].
fn path_hit(l: &str) -> String {
    format!(
        "EXISTS (SELECT 1 FROM documents x WHERE {})",
        path_opens("x", l)
    )
}

/// The `linkers(place, doc)` CTE of [`Index::place_facts`]: each Place and
/// the documents whose prose links to it. Takes `?1`, a JSON array of
/// `[place id, file stem]`.
fn place_linkers_sql() -> String {
    format!(
        "WITH names(place, norm) AS ( \
           SELECT id, title_norm FROM documents WHERE type = 'place' \
           UNION SELECT a.doc_id, a.norm FROM aliases a \
             JOIN documents d ON d.id = a.doc_id WHERE d.type = 'place'), \
         stems(place, norm) AS ( \
           SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(?1)), \
         linkers(place, doc) AS ( \
           SELECT n.place, l.from_id FROM names n \
           JOIN links l ON l.norm = n.norm AND +l.kind = 'prose' WHERE NOT {hit} \
           UNION SELECT s.place, l.from_id FROM stems s \
           JOIN links l ON l.norm IN (s.norm, s.norm || '.md') AND +l.kind = 'prose' \
           JOIN documents p ON p.id = s.place WHERE {opens}) ",
        hit = path_hit("l"),
        opens = path_opens("p", "l"),
    )
}

/// `?1` of [`place_linkers_sql`]: every Place's `[id, path_stem]`, as JSON.
fn place_stems_json(conn: &Connection) -> Result<String> {
    let mut st = conn.prepare("SELECT id, path FROM documents WHERE type = 'place'")?;
    let stems = st
        .query_map([], |r| {
            Ok([r.get::<_, String>(0)?, path_stem(&r.get::<_, String>(1)?)])
        })?
        .collect::<rusqlite::Result<Vec<[String; 2]>>>()?;
    Ok(serde_json::to_string(&stems)?)
}

/// Which `links` rows point at one document, the way `resolve` reads a link:
/// a path link whose path opens a file counts for that file alone (#323);
/// any other link counts by name (title or alias), as it always has.
struct LinksTo {
    /// The document's names: title and aliases, normalised.
    names: Vec<String>,
    /// `links.norm` of a path link to it (its file stem), with and without
    /// `.md`, then its path, lowercase, with and without `.md`.
    path_keys: [String; 4],
}

impl LinksTo {
    /// How many `?N` parameters [`LinksTo::sql`] takes: the next is this + 1.
    fn len(&self) -> usize {
        self.names.len() + self.path_keys.len()
    }

    /// The condition on the link row `l`, over parameters `?1..=?len`.
    /// `links_norm` finds the rows: a path link to the document is stored
    /// under its file stem.
    fn sql(&self, l: &str) -> String {
        let n = self.names.len();
        let names = (1..=n)
            .map(|i| format!("?{i}"))
            .collect::<Vec<_>>()
            .join(",");
        format!(
            "({l}.norm IN ({names},?{s},?{s_md}) AND ( \
               (instr({l}.target, '/') > 0 AND lower({l}.target) IN (?{p},?{bare})) \
               OR ({l}.norm IN ({names}) AND NOT {hit})))",
            s = n + 1,
            s_md = n + 2,
            p = n + 3,
            bare = n + 4,
            hit = path_hit(l),
        )
    }

    fn args(&self) -> Vec<&dyn rusqlite::ToSql> {
        self.names
            .iter()
            .chain(&self.path_keys)
            .map(|x| x as &dyn rusqlite::ToSql)
            .collect()
    }
}

pub struct Index {
    conn: Connection,
}

const SCHEMA: &str = r#"
PRAGMA journal_mode=WAL;
-- Flush at checkpoints, not on every commit. In WAL mode a power cut can then
-- lose the last commits but not corrupt the database, and the next scan reads
-- those files again. Until it has, a path here may name a file that is now
-- another document (`vault::FileIs`). Safe only because everything here is derived from the
-- Vault: nothing that is the sole copy of the user's data may live in it.
PRAGMA synchronous=NORMAL;
PRAGMA foreign_keys=OFF;
CREATE TABLE IF NOT EXISTS documents(
  id TEXT PRIMARY KEY,
  path TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  title_norm TEXT NOT NULL,
  -- This document's row in `docs_fts`, whose `id` column has no index: finding
  -- the row by it reads the whole table. FTS5 keeps its rowid in an INTEGER
  -- PRIMARY KEY, so VACUUM does not renumber it. NULL only on rows an older
  -- build wrote, until `migrate` links them.
  fts_rowid INTEGER,
  -- What to show where only one line fits. A copy of `title` for every type
  -- but Clipping, which has no title and is known by its own text (ADR 0013).
  -- Deliberately not `title`: `title_norm` resolves `[[links]]`, and quoted
  -- prose in there makes link targets match the middle of someone's sentence.
  label TEXT NOT NULL,
  type TEXT NOT NULL,
  mtime INTEGER NOT NULL,
  frontmatter TEXT NOT NULL,
  text TEXT NOT NULL,
  body_offset INTEGER NOT NULL,
  book INTEGER, chapter INTEGER, verse INTEGER,
  lat REAL, lon REAL
);
CREATE INDEX IF NOT EXISTS documents_title_norm ON documents(title_norm);
-- How `resolve` and a path link find a file (#323): case-insensitively.
CREATE INDEX IF NOT EXISTS documents_path_lower ON documents(lower(path));
CREATE INDEX IF NOT EXISTS documents_type ON documents(type);
CREATE INDEX IF NOT EXISTS documents_scripture ON documents(book, chapter, verse);
CREATE TABLE IF NOT EXISTS aliases(doc_id TEXT NOT NULL, alias TEXT NOT NULL, norm TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS aliases_norm ON aliases(norm);
CREATE INDEX IF NOT EXISTS aliases_doc ON aliases(doc_id);
-- `kind` separates prose links from Board refs (PLAN §17.6): a document
-- dragged onto a Composition's Board is referenced but not used, so
-- `candidates` counts prose only.
CREATE TABLE IF NOT EXISTS links(from_id TEXT NOT NULL, target TEXT NOT NULL, norm TEXT NOT NULL, alias TEXT, embed INTEGER NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL, property TEXT, kind TEXT NOT NULL DEFAULT 'prose');
CREATE INDEX IF NOT EXISTS links_norm ON links(norm);
CREATE INDEX IF NOT EXISTS links_from ON links(from_id);
-- links_kind is created by `migrate`, not here: this batch runs before it, and
-- on an existing database the column does not exist yet.
CREATE TABLE IF NOT EXISTS tags(doc_id TEXT NOT NULL, tag TEXT NOT NULL, norm TEXT NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL, in_frontmatter INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS tags_norm ON tags(norm);
CREATE INDEX IF NOT EXISTS tags_doc ON tags(doc_id);
CREATE TABLE IF NOT EXISTS mentions(doc_id TEXT NOT NULL, verse_id INTEGER NOT NULL, book INTEGER NOT NULL, chapter INTEGER NOT NULL, verse INTEGER NOT NULL,
  p_start_ch INTEGER NOT NULL, p_start_v INTEGER, p_end_ch INTEGER NOT NULL, p_end_v INTEGER, start INTEGER NOT NULL, end INTEGER NOT NULL, inferred INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS mentions_verse ON mentions(verse_id);
CREATE INDEX IF NOT EXISTS mentions_bc ON mentions(book, chapter);
CREATE INDEX IF NOT EXISTS mentions_doc ON mentions(doc_id);
CREATE TABLE IF NOT EXISTS dates(doc_id TEXT NOT NULL, name TEXT NOT NULL, text TEXT NOT NULL, year INTEGER, month INTEGER, day INTEGER, certainty TEXT, sort_key REAL, last_year INTEGER);
CREATE INDEX IF NOT EXISTS dates_doc ON dates(doc_id);
CREATE INDEX IF NOT EXISTS dates_sort ON dates(sort_key);
-- Containment (ADR 0023): each region's Border as last read from its
-- `.geojson` file (polygons as JSON, `[lat, lon]`), and the Places inside it.
-- Kept here so a Place saved alone is tested against every Border without
-- reading a file, and a Border saved alone against every Place.
CREATE TABLE IF NOT EXISTS region_borders(region TEXT PRIMARY KEY, polygons TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS in_region(place TEXT NOT NULL, region TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS in_region_place ON in_region(place);
CREATE INDEX IF NOT EXISTS in_region_region ON in_region(region);
-- `kept_at` is an Artifact's Kept at, and `translators` a Translation's
-- translators (spec #687), each searched apart from its text: features that
-- read `body`, such as unlinked mentions, never see them (ADR 0038).
CREATE VIRTUAL TABLE IF NOT EXISTS docs_fts USING fts5(id UNINDEXED, title, body, kept_at, translators, tokenize='unicode61 remove_diacritics 2');
"#;

/// Bring an index written by an older build up to the current schema.
///
/// `CREATE TABLE IF NOT EXISTS` leaves an existing table alone, so a column
/// added to `links` never reaches a database that predates it. The index is
/// derived state and could be rebuilt from the vault, but a silent re-scan of
/// every file on launch is worse than one `ALTER TABLE`.
fn migrate(conn: &Connection) -> Result<()> {
    let has_kind = conn
        .prepare("SELECT 1 FROM pragma_table_info('links') WHERE name = 'kind'")?
        .exists([])?;
    if !has_kind {
        conn.execute_batch("ALTER TABLE links ADD COLUMN kind TEXT NOT NULL DEFAULT 'prose'")?;
    }
    // After the column exists either way: a fresh database gets it from the
    // schema, an old one from the ALTER above.
    conn.execute_batch("CREATE INDEX IF NOT EXISTS links_kind ON links(kind)")?;
    let has_label = conn
        .prepare("SELECT 1 FROM pragma_table_info('documents') WHERE name = 'label'")?
        .exists([])?;
    if !has_label {
        // Backfilled from `title`, not left empty: a blank label renders as a
        // blank row. That is already right for every type but Clipping, and a
        // Clipping's real label needs its body, so those rows are recomputed
        // below rather than guessed at in SQL.
        conn.execute_batch(
            "ALTER TABLE documents ADD COLUMN label TEXT NOT NULL DEFAULT '';
             UPDATE documents SET label = title WHERE label = ''",
        )?;
        let rows: Vec<(String, String, String, i64)> = conn
            .prepare("SELECT id, title, text, body_offset FROM documents WHERE type = 'clipping'")?
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
            .collect::<rusqlite::Result<_>>()?;
        for (id, title, text, body_offset) in rows {
            let body = &text[(body_offset as usize).min(text.len())..];
            conn.execute(
                "UPDATE documents SET label = ?1 WHERE id = ?2",
                params![label_for(DocType::Clipping, &title, body), id],
            )?;
        }
    }
    // `certainty` replaced `approx` (ADR 0025). Filled from it, so the rows
    // read right before the re-read the parser version asks for; the old
    // column stays, unread.
    let has_certainty = conn
        .prepare("SELECT 1 FROM pragma_table_info('dates') WHERE name = 'certainty'")?
        .exists([])?;
    if !has_certainty {
        conn.execute_batch(
            "ALTER TABLE dates ADD COLUMN certainty TEXT;
             UPDATE dates SET certainty = CASE approx WHEN 1 THEN 'approximate' ELSE 'exact' END
               WHERE year IS NOT NULL",
        )?;
    }
    // `last_year` holds a range's last year (ADR 0036). Empty in an older
    // index, whose ranges were stored unread until the parser version's re-read.
    let has_last_year = conn
        .prepare("SELECT 1 FROM pragma_table_info('dates') WHERE name = 'last_year'")?
        .exists([])?;
    if !has_last_year {
        conn.execute_batch("ALTER TABLE dates ADD COLUMN last_year INTEGER")?;
    }
    let has_fts_rowid = conn
        .prepare("SELECT 1 FROM pragma_table_info('documents') WHERE name = 'fts_rowid'")?
        .exists([])?;
    if !has_fts_rowid {
        conn.execute_batch("ALTER TABLE documents ADD COLUMN fts_rowid INTEGER")?;
    }
    // The last column the search table gained: an index without it lacks
    // every one added with or before it.
    let has_translators = conn
        .prepare("SELECT 1 FROM pragma_table_info('docs_fts') WHERE name = 'translators'")?
        .exists([])?;
    if !has_translators {
        rebuild_search_rows(conn)?;
    }
    link_search_rows(conn)
}

/// Remake the search table in the current shape from the documents' rows.
/// FTS5 has no ALTER TABLE, and every column it holds is already here, so
/// nothing is read from the Vault again.
fn rebuild_search_rows(conn: &Connection) -> Result<()> {
    // One transaction: a Vault's worth of rows, written once, or not at all.
    let tx = conn.unchecked_transaction()?;
    tx.execute_batch(
        "DROP TABLE docs_fts;
         CREATE VIRTUAL TABLE docs_fts USING fts5(id UNINDEXED, title, body, kept_at, translators, tokenize='unicode61 remove_diacritics 2');
         UPDATE documents SET fts_rowid = NULL;",
    )?;
    let rows: Vec<(String, String, String, String, i64, String)> = tx
        .prepare("SELECT id, title, type, text, body_offset, frontmatter FROM documents")?
        .query_map([], |r| {
            Ok((
                r.get(0)?,
                r.get(1)?,
                r.get(2)?,
                r.get(3)?,
                r.get(4)?,
                r.get(5)?,
            ))
        })?
        .collect::<rusqlite::Result<_>>()?;
    let mut insert = tx.prepare(
        "INSERT INTO docs_fts(id, title, body, kept_at, translators) VALUES(?1, ?2, ?3, ?4, ?5)",
    )?;
    for (id, title, ty, text, body_offset, fm) in rows {
        let body = text.get(body_offset.max(0) as usize..).unwrap_or("");
        let fm: Map<String, Value> = serde_json::from_str(&fm).unwrap_or_default();
        let (kept_at, translators) = DocType::parse(&ty)
            .map(|t| searched_facts(t, &fm))
            .unwrap_or_default();
        insert.execute(params![id, title, body, kept_at, translators])?;
    }
    drop(insert);
    tx.commit()?;
    Ok(())
}

/// Give every document without one the `fts_rowid` of its search row: all of
/// them in an index from before the column, and those an older build has
/// written since (it does not name the column, so its rows hold NULL).
fn link_search_rows(conn: &Connection) -> Result<()> {
    // Partial, so it is empty, and this check free, once every row is linked.
    conn.execute_batch(
        "CREATE INDEX IF NOT EXISTS documents_unlinked ON documents(id) WHERE fts_rowid IS NULL",
    )?;
    let unlinked = conn
        .prepare("SELECT 1 FROM documents WHERE fts_rowid IS NULL")?
        .exists([])?;
    if unlinked {
        // CROSS JOIN fixes the order: the search table is read once, and each
        // of its rows finds its document by key.
        conn.execute_batch(
            "UPDATE documents SET fts_rowid = found.fts_rowid
               FROM (SELECT d.id AS id, f.rowid AS fts_rowid
                       FROM docs_fts f CROSS JOIN documents d ON d.id = f.id
                      WHERE d.fts_rowid IS NULL) AS found
              WHERE documents.id = found.id",
        )?;
    }
    Ok(())
}

/// Delete a document's row and its search row, found through `fts_rowid`.
fn delete_document(tx: &rusqlite::Transaction, id: &str) -> rusqlite::Result<()> {
    let fts_rowid: Option<i64> = tx
        .query_row("SELECT fts_rowid FROM documents WHERE id = ?1", [id], |r| {
            r.get(0)
        })
        .optional()?
        .flatten();
    if let Some(rowid) = fts_rowid {
        tx.execute("DELETE FROM docs_fts WHERE rowid = ?1", [rowid])?;
    }
    tx.execute("DELETE FROM documents WHERE id = ?1", [id])?;
    Ok(())
}

/// What a document shows where only one line fits.
///
/// A Clipping has no title (ADR 0013), so it is known by its own words: the
/// same first-meaningful-block rule a Board card uses, which already strips
/// the `>` a quote is written with. Every other type shows the title its
/// author chose, because that is what they search by.
/// How wide a name may be before it crowds the graph it belongs to.
///
/// A Clipping's label is a sentence rather than a name (ADR 0013), and the
/// layout drops any label whose box lands on one already drawn — so an uncapped
/// quote would not just look wrong, it would silently take the names off its
/// neighbours. Forty characters is about three times a typical Subject's name,
/// which is enough to recognise a quote and little enough to draw.
const GRAPH_LABEL_CHARS: usize = 40;

/// A document's name on the Graph: its label, cut to something drawable.
fn graph_label(d: &DocSummary) -> String {
    let label = &d.label;
    if label.chars().count() <= GRAPH_LABEL_CHARS {
        return label.clone();
    }
    // On a word boundary where there is one close enough, so the cut reads as
    // an abbreviation rather than a glitch. The ellipsis is drawn here because
    // canvas text has no `line-clamp` to draw its own.
    let cut: String = label.chars().take(GRAPH_LABEL_CHARS).collect();
    let end = cut
        .rfind(char::is_whitespace)
        .filter(|i| *i > GRAPH_LABEL_CHARS / 2)
        .unwrap_or(cut.len());
    format!("{}…", cut[..end].trim_end())
}
/// What each link target resolved to, kept for one `Index::place_ties`.
type Memo = std::cell::RefCell<HashMap<String, Option<DocSummary>>>;

/// A Character↔Place tie and where it sorts: by Character, then `places`,
/// born, died and Events (`TieKind`'s order), then in order within each
/// (`Index::place_ties`).
struct KeyedTie {
    character: String,
    order: f64,
    event: String,
    tie: PlaceTie,
}

impl KeyedTie {
    fn new(character: DocSummary, place: DocSummary, kind: TieKind) -> Self {
        KeyedTie {
            character: character.title.to_lowercase(),
            order: 0.0,
            event: String::new(),
            tie: PlaceTie {
                character,
                place,
                kind,
                event: None,
                date: None,
                start: None,
                end: None,
            },
        }
    }

    /// Named in the Character's own `places`, the `n`th such link.
    fn lifelong(character: DocSummary, place: DocSummary, n: usize) -> Self {
        KeyedTie {
            order: n as f64,
            ..KeyedTie::new(character, place, TieKind::Places)
        }
    }

    /// Born or died there, at `date` as written (if any).
    fn life(character: DocSummary, place: DocSummary, kind: TieKind, date: Option<String>) -> Self {
        let mut k = KeyedTie::new(character, place, kind);
        let at = date.as_deref().and_then(BibleDate::parse);
        k.tie.date = date;
        k.tie.start = at;
        k.tie.end = at;
        k
    }

    /// Through an Event naming both, sorted by its `start`, undated last.
    fn through(character: DocSummary, place: DocSummary, event: &DocSummary) -> Self {
        let start = event.start.as_deref().and_then(BibleDate::parse);
        let end = event.end.as_deref().and_then(BibleDate::parse);
        let mut k = KeyedTie::new(character, place, TieKind::Event);
        k.order = start.map(|d| d.sort_key()).unwrap_or(f64::INFINITY);
        k.event = event.title.to_lowercase();
        k.tie.event = Some(event.clone());
        k.tie.start = start;
        k.tie.end = end;
        k
    }
}

/// Record a region's Border (or its lack) and the Places inside it, in place
/// of what was recorded.
fn replace_region(
    tx: &rusqlite::Transaction,
    region: &str,
    json: Option<&str>,
    inside: &[String],
) -> rusqlite::Result<()> {
    tx.execute("DELETE FROM in_region WHERE region = ?1", [region])?;
    tx.execute("DELETE FROM region_borders WHERE region = ?1", [region])?;
    if let Some(json) = json {
        tx.execute(
            "INSERT INTO region_borders(region, polygons) VALUES(?1, ?2)",
            params![region, json],
        )?;
    }
    for place in inside {
        insert_member(tx, place, region)?;
    }
    Ok(())
}

/// Record the regions one Place lies inside, in place of what was recorded.
fn replace_place(
    tx: &rusqlite::Transaction,
    place: &str,
    regions: &[String],
) -> rusqlite::Result<()> {
    tx.execute("DELETE FROM in_region WHERE place = ?1", [place])?;
    for region in regions {
        insert_member(tx, place, region)?;
    }
    Ok(())
}

fn insert_member(tx: &rusqlite::Transaction, place: &str, region: &str) -> rusqlite::Result<()> {
    tx.execute(
        "INSERT INTO in_region(place, region) VALUES(?1, ?2)",
        params![place, region],
    )?;
    Ok(())
}

fn label_for(doc_type: DocType, title: &str, body: &str) -> String {
    if doc_type != DocType::Clipping {
        return title.to_string();
    }
    let text = crate::excerpt::excerpt(body, title, None).text;
    if text.trim().is_empty() {
        title.to_string()
    } else {
        text
    }
}

fn row_summary(r: &Row) -> rusqlite::Result<DocSummary> {
    Ok(DocSummary {
        id: r.get("id")?,
        path: r.get("path")?,
        title: r.get("title")?,
        label: r.get("label")?,
        doc_type: DocType::parse(&r.get::<_, String>("type")?).unwrap_or(DocType::Other),
        mtime: r.get("mtime")?,
        book: r.get::<_, Option<i64>>("book")?.map(|x| x as u8),
        chapter: r.get::<_, Option<i64>>("chapter")?.map(|x| x as u16),
        verse: r.get::<_, Option<i64>>("verse")?.map(|x| x as u16),
        lat: r.get("lat")?,
        lon: r.get("lon")?,
        first_verse: r.get::<_, Option<i64>>("first_verse")?.map(|x| x as u32),
        start: r.get("start_text")?,
        end: r.get("end_text")?,
        artifact_kind: r.get("artifact_kind")?,
    })
}

const SUMMARY_COLS: &str = "d.id, d.path, d.title, d.label, d.type, d.mtime, d.book, d.chapter, d.verse, d.lat, d.lon, (SELECT MIN(verse_id) FROM mentions m WHERE m.doc_id = d.id) AS first_verse, (SELECT sd.text FROM dates sd WHERE sd.doc_id = d.id AND sd.name = 'start' AND d.type = 'event' LIMIT 1) AS start_text, (SELECT sd.text FROM dates sd WHERE sd.doc_id = d.id AND sd.name = 'end' AND d.type = 'event' LIMIT 1) AS end_text, CASE WHEN d.type = 'artifact' AND json_type(d.frontmatter, '$.kind') = 'text' THEN NULLIF(trim(json_extract(d.frontmatter, '$.kind')), '') END AS artifact_kind";

/// Read a Property out of a document's stored frontmatter as text.
///
/// A bare `date: 1988` or `locator: 12` is a YAML number, not a string, and the
/// user wrote it that way on purpose; reading only strings would silently drop
/// it. Returns `None` for a missing, empty or non-scalar value, so a caller can
/// tell "not set" from "set to something".
///
/// The frontmatter is stored as a JSON blob, so every caller used to re-parse
/// it inline and repeat this leniency by hand.
fn fm_text(fm: &str, key: &str) -> Option<String> {
    scalar_text(serde_json::from_str::<Value>(fm).ok()?.get(key)?)
}

/// The same leniency for frontmatter already parsed.
pub(crate) fn scalar_text(v: &Value) -> Option<String> {
    match v {
        Value::String(s) if !s.trim().is_empty() => Some(s.trim().to_string()),
        Value::Number(n) => Some(n.to_string()),
        _ => None,
    }
}

/// The Section that offset `start` of document `d` sits in: empty for the
/// whole Note, and always empty unless `d` is a Writing, the only kind of
/// document that has Sections (PLAN §35.2). The document's Sections are kept
/// in `cache` while rows of the same document follow each other, so each
/// document is scanned once per query.
fn section_of(
    cache: &mut Option<(String, Sections)>,
    d: &DocSummary,
    text: &str,
    body_offset: usize,
    start: usize,
) -> Vec<String> {
    if !d.doc_type.is_writing() {
        return Vec::new();
    }
    if cache.as_ref().is_none_or(|(cached, _)| *cached != d.id) {
        *cache = Some((d.id.clone(), Sections::new(text, body_offset)));
    }
    cache.as_ref().unwrap().1.at(start)
}

fn excerpt_at(text: &str, start: usize) -> String {
    let start = start.min(text.len());
    let line_start = text[..start].rfind('\n').map(|i| i + 1).unwrap_or(0);
    let line_end = text[start..]
        .find('\n')
        .map(|i| start + i)
        .unwrap_or(text.len());
    let line = text[line_start..line_end].trim();
    if line.chars().count() > 220 {
        let rel = start - line_start;
        let from = line
            .char_indices()
            .map(|(i, _)| i)
            .rfind(|&i| i <= rel.saturating_sub(80))
            .unwrap_or(0);
        let to = line
            .char_indices()
            .map(|(i, _)| i)
            .find(|&i| i >= rel + 140)
            .unwrap_or(line.len());
        format!("…{}…", &line[from..to])
    } else {
        line.to_string()
    }
}

pub(crate) fn number_field(fm: &serde_json::Map<String, Value>, key: &str) -> Option<f64> {
    match fm.get(key) {
        Some(Value::Number(n)) => n.as_f64(),
        Some(Value::String(s)) => s.trim().parse().ok(),
        _ => None,
    }
}

/// The version of the rules that turn a file into index rows: the Passage
/// parser, the document parser, what each stores. Bump it whenever a change
/// there alters what an unchanged file would index to.
///
/// The scan skips files whose mtime has not moved, so without this a parser
/// change would only ever reach files the user edits afterwards. An index
/// written under another version is re-parsed in full once, on open
/// (`Vault::open`). Kept in SQLite's `user_version`.
///
/// History: 1 — bare verses resolve within the section, not the paragraph.
/// 2 — a Date may be a guess.
/// 3 — a front-matter key may hold spaces and non-ASCII letters (ADR 0026).
/// 4 — six chapters of Matthew and Mark gain their last verse.
/// 5 — "Isa" and "Is" are Isaiah, not 1 Samuel, and "És" is not Esther.
/// 6 — a Date may be a range or a century (ADR 0036).
/// 7 — `type: translation` and the `Translations` folder make a Translation
/// (ADR 0037).
/// 8 — `type: artifact` and the `Artifacts` folder make an Artifact
/// (ADR 0038).
pub const PARSER_VERSION: i64 = 8;

impl Index {
    pub fn open(path: &Path) -> Result<Index> {
        let conn = Connection::open(path)?;
        conn.execute_batch(SCHEMA)?;
        migrate(&conn)?;
        let idx = Index { conn };
        // An empty index holds nothing an older parser wrote, so it is
        // current from the start and the first scan is not doubled.
        if idx.document_count()? == 0 {
            idx.set_parser_version(PARSER_VERSION)?;
        }
        Ok(idx)
    }

    /// Whether the rows were written by a parser other than this build's,
    /// so every file must be parsed again (see [`PARSER_VERSION`]).
    pub fn parser_stale(&self) -> Result<bool> {
        let v: i64 = self
            .conn
            .query_row("PRAGMA user_version", [], |r| r.get(0))?;
        Ok(v != PARSER_VERSION)
    }

    /// Record which parser wrote the rows.
    pub fn set_parser_version(&self, version: i64) -> Result<()> {
        self.conn
            .execute_batch(&format!("PRAGMA user_version = {version}"))?;
        Ok(())
    }

    pub fn in_memory() -> Result<Index> {
        let conn = Connection::open_in_memory()?;
        conn.execute_batch(SCHEMA)?;
        migrate(&conn)?;
        let idx = Index { conn };
        idx.set_parser_version(PARSER_VERSION)?;
        Ok(idx)
    }

    /// Keep the row of the file at `path` but have the next scan read the file
    /// again: `mtime` is the file's, and the row takes one that differs.
    pub fn mark_stale(&self, path: &str, mtime: i64) -> Result<()> {
        self.conn.execute(
            "UPDATE documents SET mtime = ?2 WHERE path = ?1",
            params![path, mtime - 1],
        )?;
        Ok(())
    }

    pub fn mtime_of(&self, path: &str) -> Result<Option<i64>> {
        Ok(self
            .conn
            .query_row("SELECT mtime FROM documents WHERE path = ?1", [path], |r| {
                r.get(0)
            })
            .optional()?)
    }

    /// Whether a document is indexed at `path`. Asked for every Verse a file
    /// mentions, so it reads nothing else about it.
    pub fn has_path(&self, path: &str) -> Result<bool> {
        Ok(self
            .conn
            .prepare_cached("SELECT 1 FROM documents WHERE path = ?1")?
            .exists([path])?)
    }

    pub fn all_ids(&self) -> Result<Vec<String>> {
        self.strings("SELECT id FROM documents")
    }

    pub fn all_paths(&self) -> Result<Vec<String>> {
        self.strings("SELECT path FROM documents")
    }

    /// Replace everything the index knows about one document. `date_names`
    /// are the Property names typed as Dates (ADR 0006); their values are
    /// parsed into the `dates` table.
    pub fn upsert(
        &mut self,
        id: &str,
        path: &str,
        mtime: i64,
        text: &str,
        doc: &ParsedDoc,
        date_names: &[&str],
    ) -> Result<()> {
        let tx = self.conn.transaction()?;
        // A different document may previously have lived at this path.
        let old_id: Option<String> = tx
            .query_row("SELECT id FROM documents WHERE path = ?1", [path], |r| {
                r.get(0)
            })
            .optional()?;
        for victim in [Some(id.to_string()), old_id].into_iter().flatten() {
            for t in ["aliases", "tags", "mentions", "dates"] {
                tx.execute(&format!("DELETE FROM {t} WHERE doc_id = ?1"), [&victim])?;
            }
            // Board refs come from the `.canvas`, not this file, so they are
            // not this re-index's to clear (PLAN §17.6).
            tx.execute(
                "DELETE FROM links WHERE from_id = ?1 AND kind = 'prose'",
                [&victim],
            )?;
            delete_document(&tx, &victim)?;
            // Where it lies is recomputed from its new coordinates by the
            // Vault (`index_containment`); what it contains only changes with
            // its Border, unless it is no longer that Place at all.
            tx.execute("DELETE FROM in_region WHERE place = ?1", [&victim])?;
            if doc.doc_type != DocType::Place || victim != id {
                tx.execute("DELETE FROM in_region WHERE region = ?1", [&victim])?;
                tx.execute("DELETE FROM region_borders WHERE region = ?1", [&victim])?;
            }
        }
        let fm = &doc.frontmatter;
        let book = number_field(fm, "book_number").map(|x| x as i64);
        let chapter = number_field(fm, "chapter").map(|x| x as i64);
        let verse = number_field(fm, "verse").map(|x| x as i64);
        let (lat, lon) = if doc.doc_type == DocType::Place {
            (number_field(fm, "lat"), number_field(fm, "lon"))
        } else {
            (None, None)
        };
        let body = &text[doc.body_offset.min(text.len())..];
        let label = label_for(doc.doc_type, &doc.title, body);
        let (kept_at, translators) = searched_facts(doc.doc_type, fm);
        tx.execute(
            "INSERT INTO docs_fts(id, title, body, kept_at, translators) VALUES(?1, ?2, ?3, ?4, ?5)",
            params![id, doc.title, body, kept_at, translators],
        )?;
        let fts_rowid = tx.last_insert_rowid();
        tx.execute(
            "INSERT INTO documents(id, path, title, title_norm, label, type, mtime, frontmatter, text, body_offset, book, chapter, verse, lat, lon, fts_rowid)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)",
            params![id, path, doc.title, norm(&doc.title), label, doc.doc_type.as_str(), mtime, Value::Object(fm.clone()).to_string(), text, doc.body_offset as i64, book, chapter, verse, lat, lon, fts_rowid],
        )?;
        for a in &doc.aliases {
            tx.execute(
                "INSERT INTO aliases(doc_id, alias, norm) VALUES(?1, ?2, ?3)",
                params![id, a, norm(a)],
            )?;
        }
        for l in &doc.links {
            tx.execute(
                "INSERT INTO links(from_id, target, norm, alias, embed, start, end, property) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![id, l.target, norm(last_segment(&l.target)), l.alias, l.embed as i64, l.start as i64, l.end as i64, l.property],
            )?;
        }
        // Frontmatter order, so a page lists its Dates as written.
        for (name, value) in fm.iter().filter(|(k, _)| date_names.contains(&k.as_str())) {
            let raw = match value {
                Value::String(s) => s.trim().to_string(),
                Value::Number(n) => n.to_string(),
                _ => continue,
            };
            if raw.is_empty() {
                continue;
            }
            let parsed = BibleDate::parse(&raw);
            tx.execute(
                "INSERT INTO dates(doc_id, name, text, year, month, day, certainty, sort_key, last_year) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                params![
                    id,
                    name,
                    raw,
                    parsed.map(|d| d.year as i64),
                    parsed.and_then(|d| d.month).map(|m| m as i64),
                    parsed.and_then(|d| d.day).map(|d| d as i64),
                    parsed.map(|d| d.certainty.as_str()),
                    parsed.map(|d| d.sort_key()),
                    parsed.and_then(|d| d.last_year).map(i64::from),
                ],
            )?;
        }
        for t in &doc.tags {
            tx.execute(
                "INSERT INTO tags(doc_id, tag, norm, start, end, in_frontmatter) VALUES(?1, ?2, ?3, ?4, ?5, ?6)",
                params![id, t.name, norm(&t.name), t.start as i64, t.end as i64, t.in_frontmatter as i64],
            )?;
        }
        {
            let mut st = tx.prepare(
                "INSERT INTO mentions(doc_id, verse_id, book, chapter, verse, p_start_ch, p_start_v, p_end_ch, p_end_v, start, end, inferred)
                 VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
            )?;
            for d in &doc.references {
                for p in &d.passages {
                    for v in p.verses() {
                        st.execute(params![
                            id,
                            v.0 as i64,
                            v.book() as i64,
                            v.chapter() as i64,
                            v.verse() as i64,
                            p.start_chapter as i64,
                            p.start_verse.map(|x| x as i64),
                            p.end_chapter as i64,
                            p.end_verse.map(|x| x as i64),
                            d.start as i64,
                            d.end as i64,
                            d.inferred as i64
                        ])?;
                    }
                }
            }
        }
        tx.commit()?;
        Ok(())
    }

    pub fn remove_path(&mut self, path: &str) -> Result<()> {
        let id: Option<String> = self
            .conn
            .query_row("SELECT id FROM documents WHERE path = ?1", [path], |r| {
                r.get(0)
            })
            .optional()?;
        if let Some(id) = id {
            self.remove_id(&id)?;
        }
        Ok(())
    }

    pub fn remove_id(&mut self, id: &str) -> Result<()> {
        let tx = self.conn.transaction()?;
        for t in ["aliases", "tags", "mentions"] {
            tx.execute(&format!("DELETE FROM {t} WHERE doc_id = ?1"), [id])?;
        }
        tx.execute("DELETE FROM links WHERE from_id = ?1", [id])?;
        tx.execute(
            "DELETE FROM in_region WHERE place = ?1 OR region = ?1",
            [id],
        )?;
        tx.execute("DELETE FROM region_borders WHERE region = ?1", [id])?;
        delete_document(&tx, id)?;
        tx.commit()?;
        Ok(())
    }

    pub fn get(&self, id: &str) -> Result<Option<DocSummary>> {
        Ok(self
            .conn
            .query_row(
                &format!("SELECT {SUMMARY_COLS} FROM documents d WHERE d.id = ?1"),
                [id],
                row_summary,
            )
            .optional()?)
    }

    pub fn get_by_path(&self, path: &str) -> Result<Option<DocSummary>> {
        Ok(self
            .conn
            .query_row(
                &format!("SELECT {SUMMARY_COLS} FROM documents d WHERE d.path = ?1"),
                [path],
                row_summary,
            )
            .optional()?)
    }

    /// The text indexed for the file at `path`.
    pub fn text_at(&self, path: &str) -> Result<Option<String>> {
        Ok(self
            .conn
            .query_row("SELECT text FROM documents WHERE path = ?1", [path], |r| {
                r.get(0)
            })
            .optional()?)
    }

    pub fn text_of(&self, id: &str) -> Result<Option<(String, String)>> {
        Ok(self
            .conn
            .query_row(
                "SELECT text, frontmatter FROM documents WHERE id = ?1",
                [id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?)
    }

    pub fn list(&self, doc_type: Option<DocType>) -> Result<Vec<DocSummary>> {
        let mut out = Vec::new();
        match doc_type {
            Some(t) => {
                let mut st = self.conn.prepare(&format!("SELECT {SUMMARY_COLS} FROM documents d WHERE d.type = ?1 ORDER BY d.book, d.chapter, d.verse, d.title COLLATE NOCASE"))?;
                for r in st.query_map([t.as_str()], row_summary)? {
                    out.push(r?);
                }
            }
            None => {
                let mut st = self.conn.prepare(&format!(
                    "SELECT {SUMMARY_COLS} FROM documents d ORDER BY d.path COLLATE NOCASE"
                ))?;
                for r in st.query_map([], row_summary)? {
                    out.push(r?);
                }
            }
        }
        Ok(out)
    }

    pub fn scripture_doc(
        &self,
        book: u8,
        chapter: Option<u16>,
        verse: Option<u16>,
    ) -> Result<Option<DocSummary>> {
        let t = match (chapter, verse) {
            (None, _) => "book",
            (Some(_), None) => "chapter",
            (Some(_), Some(_)) => "verse",
        };
        Ok(self
            .conn
            .query_row(
                &format!("SELECT {SUMMARY_COLS} FROM documents d WHERE d.type = ?1 AND d.book = ?2 AND (d.chapter IS ?3) AND (d.verse IS ?4)"),
                params![t, book as i64, chapter.map(|c| c as i64), verse.map(|v| v as i64)],
                row_summary,
            )
            .optional()?)
    }

    /// Resolve a link target (title, alias, or vault path) to a document.
    pub fn resolve(&self, target: &str) -> Result<Option<DocSummary>> {
        let target = target.trim();
        if target.is_empty() {
            return Ok(None);
        }
        if target.contains('/') {
            let p = format!("{}.md", target.trim_end_matches(".md"));
            if let Some(d) = self
                .conn
                .query_row(
                    &format!(
                        "SELECT {SUMMARY_COLS} FROM documents d WHERE lower(d.path) = lower(?1)"
                    ),
                    [&p],
                    row_summary,
                )
                .optional()?
            {
                return Ok(Some(d));
            }
        }
        let n = norm(last_segment(target));
        if let Some(d) = self
            .conn
            .query_row(&format!("SELECT {SUMMARY_COLS} FROM documents d WHERE d.title_norm = ?1 ORDER BY length(d.path) LIMIT 1"), [&n], row_summary)
            .optional()?
        {
            return Ok(Some(d));
        }
        if let Some(d) = self
            .conn
            .query_row(
                &format!("SELECT {SUMMARY_COLS} FROM documents d JOIN aliases a ON a.doc_id = d.id WHERE a.norm = ?1 LIMIT 1"),
                [&n],
                row_summary,
            )
            .optional()?
        {
            return Ok(Some(d));
        }
        // Last resort: the file stem, for documents whose `title` property differs from it.
        let stem = last_segment(target).trim().to_lowercase();
        Ok(self
            .conn
            .query_row(
                &format!("SELECT {SUMMARY_COLS} FROM documents d WHERE lower(d.path) = ?1 OR lower(d.path) LIKE ?2 ORDER BY length(d.path) LIMIT 1"),
                [format!("{stem}.md"), format!("%/{stem}.md")],
                row_summary,
            )
            .optional()?)
    }

    /// Whether a link written `name` would open a page other than `keep` once
    /// `gone` is deleted and `keep` has the name as an Alias: [`Self::resolve`]
    /// looks for a title before an Alias, and an Alias two pages share opens
    /// either.
    pub fn opens_elsewhere(&self, name: &str, keep: &str, gone: &str) -> Result<bool> {
        let n = norm(last_segment(name));
        let titled: Option<String> = self
            .conn
            .query_row(
                "SELECT id FROM documents WHERE title_norm = ?1 AND id <> ?2 ORDER BY length(path) LIMIT 1",
                [n.as_str(), gone],
                |r| r.get(0),
            )
            .optional()?;
        if let Some(id) = titled {
            return Ok(id != keep);
        }
        Ok(self.conn.query_row(
            "SELECT EXISTS (SELECT 1 FROM aliases WHERE norm = ?1 AND doc_id NOT IN (?2, ?3))",
            [n.as_str(), keep, gone],
            |r| r.get(0),
        )?)
    }

    pub fn aliases_of(&self, id: &str) -> Result<Vec<String>> {
        let mut st = self
            .conn
            .prepare("SELECT alias FROM aliases WHERE doc_id = ?1")?;
        let rows = st.query_map([id], |r| r.get::<_, String>(0))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    fn names_of(&self, doc: &DocSummary) -> Result<Vec<String>> {
        let mut names = vec![norm(&doc.title)];
        let mut st = self
            .conn
            .prepare("SELECT norm FROM aliases WHERE doc_id = ?1")?;
        for r in st.query_map([&doc.id], |r| r.get::<_, String>(0))? {
            names.push(r?);
        }
        names.sort();
        names.dedup();
        Ok(names)
    }

    fn links_to(&self, doc: &DocSummary) -> Result<LinksTo> {
        let path = doc.path.to_ascii_lowercase();
        let bare = path.strip_suffix(".md").unwrap_or(&path).to_string();
        let stem = path_stem(&path);
        Ok(LinksTo {
            names: self.names_of(doc)?,
            path_keys: [stem.clone(), format!("{stem}.md"), path, bare],
        })
    }

    fn placeholders(n: usize) -> String {
        (0..n).map(|_| "?").collect::<Vec<_>>().join(",")
    }

    /// The Board excerpt for each of `paths`, keyed by path.
    ///
    /// One call per Board rather than one per card: a forty-node Board would
    /// otherwise make forty round trips and read forty whole documents to show
    /// a hundred characters each (PLAN §17.12). Body text comes from the FTS
    /// row that indexing already wrote, so nothing is re-read or re-parsed.
    ///
    /// A path that is not in the Vault is simply absent from the result: the
    /// card already renders that as missing, and it is not this method's job
    /// to say so twice.
    ///
    /// Keyed by [`board_excerpt_key`], not by path: a Board may hold both a
    /// whole document and one of its sections.
    pub fn board_excerpts(
        &self,
        paths: &[(String, Option<String>)],
    ) -> Result<HashMap<String, BoardExcerpt>> {
        let mut out = HashMap::new();
        let mut st = self.conn.prepare(
            "SELECT d.id, d.title, d.type, f.body FROM documents d
             JOIN docs_fts f ON f.id = d.id WHERE d.path = ?1",
        )?;
        for (path, subpath) in paths {
            let row = st
                .query_row([path], |r| {
                    Ok((
                        r.get::<_, String>("id")?,
                        r.get::<_, String>("title")?,
                        r.get::<_, String>("type")?,
                        r.get::<_, String>("body")?,
                    ))
                })
                .optional()?;
            let (id, title, ty, body) = match row {
                Some(v) => v,
                None => continue,
            };
            let ex = excerpt::excerpt(&body, &title, subpath.as_deref());
            // A Subject Hub's substance is what links to it, not its body
            // (PLAN §17.12). Only a fallback: a Concept page that does open
            // with a real paragraph shows the paragraph.
            let is_hub = DocType::parse(&ty).unwrap_or(DocType::Other).is_subject();
            let mentions = if ex.text.is_empty() && is_hub {
                Some(self.backlink_count(&id)?)
            } else {
                None
            };
            out.insert(
                board_excerpt_key(path, subpath.as_deref()),
                BoardExcerpt {
                    text: ex.text,
                    subpath_missing: ex.subpath_missing,
                    mentions,
                },
            );
        }
        Ok(out)
    }

    /// How many documents point at `id`, under any of its names.
    fn backlink_count(&self, id: &str) -> Result<usize> {
        let doc = match self.get(id)? {
            Some(d) => d,
            None => return Ok(0),
        };
        let to = self.links_to(&doc)?;
        let sql = format!(
            "SELECT COUNT(DISTINCT l.from_id) FROM links l WHERE {} AND l.from_id != ?{}",
            to.sql("l"),
            to.len() + 1
        );
        let mut args = to.args();
        args.push(&id);
        let n: i64 = self.conn.query_row(&sql, args.as_slice(), |r| r.get(0))?;
        Ok(n as usize)
    }

    /// Everything that points at `id`: links, embeds, property links, tags and
    /// (for Scripture pages) Mentions collapsed to the Passage as written.
    pub fn backlinks(&self, id: &str, lang: Lang) -> Result<Vec<Backlink>> {
        let doc = match self.get(id)? {
            Some(d) => d,
            None => return Ok(vec![]),
        };
        let to = self.links_to(&doc)?;
        let names = &to.names;
        let ph = Self::placeholders(names.len());
        let mut out = Vec::new();
        let mut st = self.conn.prepare(&format!(
            "SELECT {SUMMARY_COLS}, l.embed, l.property, l.start, d.text, d.body_offset FROM links l JOIN documents d ON d.id = l.from_id WHERE {} AND l.from_id != ?{} ORDER BY d.id",
            to.sql("l"),
            to.len() + 1
        ))?;
        let mut link_args = to.args();
        link_args.push(&id);
        let rows = st.query_map(link_args.as_slice(), |r| {
            let d = row_summary(r)?;
            let embed: i64 = r.get("embed")?;
            let property: Option<String> = r.get("property")?;
            let start: i64 = r.get("start")?;
            let text: String = r.get("text")?;
            let body_offset: i64 = r.get("body_offset")?;
            Ok((
                d,
                embed == 1,
                property,
                start as usize,
                text,
                body_offset as usize,
            ))
        })?;
        // Rows come grouped by document: build its Sections once.
        let mut sections_of: Option<(String, Sections)> = None;
        for r in rows {
            let (d, embed, property, start, text, body_offset) = r?;
            let kind = if property.is_some() {
                BacklinkKind::Property
            } else if embed {
                BacklinkKind::Embed
            } else {
                BacklinkKind::Link
            };
            // A link Property belongs to the whole Note (PLAN §35.2).
            let (excerpt, section) = if property.is_some() {
                (String::new(), Vec::new())
            } else {
                let section = section_of(&mut sections_of, &d, &text, body_offset, start);
                (excerpt_at(&text, start), section)
            };
            out.push(Backlink {
                doc: d,
                kind,
                via: None,
                property,
                excerpt,
                start,
                inferred: false,
                section,
            });
        }
        let mut args: Vec<&dyn rusqlite::ToSql> =
            names.iter().map(|n| n as &dyn rusqlite::ToSql).collect();
        args.push(&id);
        let mut st = self.conn.prepare(&format!(
            "SELECT {SUMMARY_COLS}, t.start, t.in_frontmatter, d.text, d.body_offset FROM tags t JOIN documents d ON d.id = t.doc_id WHERE t.norm IN ({ph}) AND t.doc_id != ?{} ORDER BY d.id",
            names.len() + 1
        ))?;
        let rows = st.query_map(args.as_slice(), |r| {
            let d = row_summary(r)?;
            let start: i64 = r.get("start")?;
            let fm: i64 = r.get("in_frontmatter")?;
            let text: String = r.get("text")?;
            let body_offset: i64 = r.get("body_offset")?;
            Ok((d, start as usize, fm == 1, text, body_offset as usize))
        })?;
        let mut sections_of: Option<(String, Sections)> = None;
        for r in rows {
            let (d, start, fm, text, body_offset) = r?;
            // A front-matter Tag belongs to the whole Note (PLAN §35.2).
            let (excerpt, section) = if fm {
                (String::new(), Vec::new())
            } else {
                let section = section_of(&mut sections_of, &d, &text, body_offset, start);
                (excerpt_at(&text, start), section)
            };
            out.push(Backlink {
                doc: d,
                kind: BacklinkKind::Tag,
                via: None,
                property: None,
                excerpt,
                start,
                inferred: false,
                section,
            });
        }
        if doc.doc_type.is_scripture() {
            if let Some(book) = doc.book {
                out.extend(self.mentions_of(book, doc.chapter, doc.verse, lang, Some(id))?);
            }
        }
        // Dedupe identical (doc, start) pairs and order: by kind then title.
        out.sort_by(|a, b| {
            a.doc
                .first_verse
                .cmp(&b.doc.first_verse)
                .then(a.doc.title.cmp(&b.doc.title))
                .then(a.start.cmp(&b.start))
        });
        out.dedup_by(|a, b| a.doc.id == b.doc.id && a.start == b.start && a.kind == b.kind);
        Ok(out)
    }

    /// The ids of the pages [`Self::backlinks`] lists for `doc`, and nothing
    /// else: no text, excerpt or Section is read (the List card, spec #616).
    fn backlink_ids(&self, doc: &DocSummary) -> Result<HashSet<String>> {
        let to = self.links_to(doc)?;
        let mut out = HashSet::new();
        let mut args = to.args();
        args.push(&doc.id);
        let mut st = self.conn.prepare(&format!(
            "SELECT DISTINCT l.from_id FROM links l WHERE {} AND l.from_id != ?{}",
            to.sql("l"),
            to.len() + 1
        ))?;
        for r in st.query_map(args.as_slice(), |r| r.get::<_, String>(0))? {
            out.insert(r?);
        }
        let names = &to.names;
        let mut args: Vec<&dyn rusqlite::ToSql> =
            names.iter().map(|n| n as &dyn rusqlite::ToSql).collect();
        args.push(&doc.id);
        let mut st = self.conn.prepare(&format!(
            "SELECT DISTINCT doc_id FROM tags WHERE norm IN ({}) AND doc_id != ?{}",
            Self::placeholders(names.len()),
            names.len() + 1
        ))?;
        for r in st.query_map(args.as_slice(), |r| r.get::<_, String>(0))? {
            out.insert(r?);
        }
        if doc.doc_type.is_scripture() {
            if let Some(book) = doc.book {
                let mut st = self.conn.prepare(
                    "SELECT DISTINCT doc_id FROM mentions
                     WHERE book = ?1 AND (?2 IS NULL OR chapter = ?2) AND (?3 IS NULL OR verse = ?3) AND doc_id != ?4",
                )?;
                let rows = st.query_map(
                    params![
                        book as i64,
                        doc.chapter.map(|c| c as i64),
                        doc.verse.map(|v| v as i64),
                        doc.id
                    ],
                    |r| r.get::<_, String>(0),
                )?;
                for r in rows {
                    out.insert(r?);
                }
            }
        }
        Ok(out)
    }

    /// Mentions covering a Book, Chapter or Verse, one row per Passage as written.
    pub fn mentions_of(
        &self,
        book: u8,
        chapter: Option<u16>,
        verse: Option<u16>,
        lang: Lang,
        exclude: Option<&str>,
    ) -> Result<Vec<Backlink>> {
        let sql = format!(
            "SELECT {SUMMARY_COLS}, m.start, m.p_start_ch, m.p_start_v, m.p_end_ch, m.p_end_v, m.inferred, d.text, d.body_offset
             FROM mentions m JOIN documents d ON d.id = m.doc_id
             WHERE m.book = ?1 AND (?2 IS NULL OR m.chapter = ?2) AND (?3 IS NULL OR m.verse = ?3) AND (?4 IS NULL OR m.doc_id != ?4)
             GROUP BY m.doc_id, m.start, m.p_start_ch, m.p_start_v, m.p_end_ch, m.p_end_v
             ORDER BY d.title COLLATE NOCASE, d.id, m.start"
        );
        let mut st = self.conn.prepare(&sql)?;
        let rows = st.query_map(
            params![
                book as i64,
                chapter.map(|c| c as i64),
                verse.map(|v| v as i64),
                exclude
            ],
            |r| {
                let d = row_summary(r)?;
                let start: i64 = r.get("start")?;
                let p = Passage {
                    book,
                    start_chapter: r.get::<_, i64>("p_start_ch")? as u16,
                    start_verse: r.get::<_, Option<i64>>("p_start_v")?.map(|x| x as u16),
                    end_chapter: r.get::<_, i64>("p_end_ch")? as u16,
                    end_verse: r.get::<_, Option<i64>>("p_end_v")?.map(|x| x as u16),
                };
                let inferred: i64 = r.get("inferred")?;
                let text: String = r.get("text")?;
                let body_offset: i64 = r.get("body_offset")?;
                Ok((
                    d,
                    start as usize,
                    p,
                    inferred == 1,
                    text,
                    body_offset as usize,
                ))
            },
        )?;
        let mut out = Vec::new();
        // Rows come grouped by document: build its Sections once.
        let mut sections_of: Option<(String, Sections)> = None;
        for r in rows {
            let (d, start, p, inferred, text, body_offset) = r?;
            let section = section_of(&mut sections_of, &d, &text, body_offset, start);
            out.push(Backlink {
                doc: d,
                kind: BacklinkKind::Mention,
                via: Some(p.display(lang)),
                property: None,
                excerpt: excerpt_at(&text, start),
                section,
                start,
                inferred,
            });
        }
        Ok(out)
    }

    pub fn coverage(&self) -> Result<Vec<CoverageCell>> {
        let mut st = self.conn.prepare(
            "SELECT book, chapter, COUNT(DISTINCT doc_id) FROM mentions GROUP BY book, chapter",
        )?;
        let rows = st.query_map([], |r| {
            Ok(CoverageCell {
                book: r.get::<_, i64>(0)? as u8,
                chapter: r.get::<_, i64>(1)? as u16,
                count: r.get::<_, i64>(2)? as u32,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Documents mentioning each verse of one chapter, for the verse strip on a Chapter Hub.
    pub fn verse_coverage(&self, book: u8, chapter: u16) -> Result<Vec<(u16, u32)>> {
        let mut st = self.conn.prepare("SELECT verse, COUNT(DISTINCT doc_id) FROM mentions WHERE book = ?1 AND chapter = ?2 GROUP BY verse ORDER BY verse")?;
        let rows = st.query_map([book as i64, chapter as i64], |r| {
            Ok((r.get::<_, i64>(0)? as u16, r.get::<_, i64>(1)? as u32))
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    fn scripture_node_id(level: GraphLevel, book: u8, chapter: u16, verse: u16) -> String {
        match level {
            GraphLevel::Book => format!("s:{book}"),
            GraphLevel::Chapter => format!("s:{book}:{chapter}"),
            GraphLevel::Verse => format!("s:{book}:{chapter}:{verse}"),
        }
    }

    fn scripture_node_label(
        level: GraphLevel,
        book: u8,
        chapter: u16,
        verse: u16,
        lang: Lang,
    ) -> String {
        let name = names::book_name(book, lang);
        match level {
            GraphLevel::Book => name.to_string(),
            GraphLevel::Chapter => format!("{name} {chapter}"),
            GraphLevel::Verse => format!("{name} {chapter}:{verse}"),
        }
    }

    /// The whole vault as a graph. Scripture collapses to `level`.
    pub fn graph(&self, level: GraphLevel, lang: Lang) -> Result<Graph> {
        let mut nodes: HashMap<String, GraphNode> = HashMap::new();
        let mut edges: HashSet<(String, String)> = HashSet::new();
        // Documents that are not Scripture pages.
        let mut doc_node: HashMap<String, String> = HashMap::new(); // doc id -> node id
        for d in self.list(None)? {
            let node_id = if d.doc_type.is_scripture() {
                match (d.book, d.chapter, d.verse) {
                    (Some(b), c, v) => {
                        let (ch, vs) = (c.unwrap_or(0), v.unwrap_or(0));
                        // A Book page collapses to its book node, etc.
                        let lvl = match (level, d.doc_type) {
                            (GraphLevel::Verse, DocType::Verse) => GraphLevel::Verse,
                            (GraphLevel::Verse, DocType::Chapter)
                            | (GraphLevel::Chapter, DocType::Chapter | DocType::Verse) => {
                                GraphLevel::Chapter
                            }
                            _ => GraphLevel::Book,
                        };
                        let nid = Self::scripture_node_id(lvl, b, ch, vs);
                        let entry = nodes.entry(nid.clone()).or_insert_with(|| GraphNode {
                            id: nid.clone(),
                            label: Self::scripture_node_label(lvl, b, ch, vs, lang),
                            doc_type: match lvl {
                                GraphLevel::Book => DocType::Book,
                                GraphLevel::Chapter => DocType::Chapter,
                                GraphLevel::Verse => DocType::Verse,
                            },
                            doc_id: None,
                            degree: 0,
                        });
                        // The page for exactly this unit owns the node.
                        let owns = matches!(
                            (lvl, d.doc_type),
                            (GraphLevel::Book, DocType::Book)
                                | (GraphLevel::Chapter, DocType::Chapter)
                                | (GraphLevel::Verse, DocType::Verse)
                        );
                        if owns {
                            entry.doc_id = Some(d.id.clone());
                        }
                        nid
                    }
                    _ => d.id.clone(),
                }
            } else {
                nodes.insert(
                    d.id.clone(),
                    GraphNode {
                        id: d.id.clone(),
                        label: graph_label(&d),
                        doc_type: d.doc_type,
                        doc_id: Some(d.id.clone()),
                        degree: 0,
                    },
                );
                d.id.clone()
            };
            doc_node.insert(d.id.clone(), node_id);
        }
        // Links and tags, resolved.
        let mut st = self
            .conn
            .prepare("SELECT from_id, target FROM links UNION SELECT doc_id, tag FROM tags")?;
        let rows: Vec<(String, String)> = st
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<rusqlite::Result<_>>()?;
        let mut cache: HashMap<String, Option<String>> = HashMap::new();
        for (from, target) in rows {
            let to = cache
                .entry(target.clone())
                .or_insert_with(|| {
                    self.resolve(&target)
                        .ok()
                        .flatten()
                        .and_then(|d| doc_node.get(&d.id).cloned())
                })
                .clone();
            if let (Some(a), Some(b)) = (doc_node.get(&from), to) {
                if *a != b {
                    edges.insert((a.clone(), b));
                }
            }
        }
        // Mentions.
        let mut st = self
            .conn
            .prepare("SELECT DISTINCT doc_id, book, chapter, verse FROM mentions")?;
        let rows: Vec<(String, i64, i64, i64)> = st
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
            .collect::<rusqlite::Result<_>>()?;
        for (doc_id, b, c, v) in rows {
            let (b, c, v) = (b as u8, c as u16, v as u16);
            let nid = Self::scripture_node_id(level, b, c, v);
            nodes.entry(nid.clone()).or_insert_with(|| GraphNode {
                id: nid.clone(),
                label: Self::scripture_node_label(level, b, c, v, lang),
                doc_type: match level {
                    GraphLevel::Book => DocType::Book,
                    GraphLevel::Chapter => DocType::Chapter,
                    GraphLevel::Verse => DocType::Verse,
                },
                doc_id: None,
                degree: 0,
            });
            if let Some(a) = doc_node.get(&doc_id) {
                if *a != nid {
                    edges.insert((a.clone(), nid));
                }
            }
        }
        for (a, b) in &edges {
            if let Some(n) = nodes.get_mut(a) {
                n.degree += 1;
            }
            if let Some(n) = nodes.get_mut(b) {
                n.degree += 1;
            }
        }
        let mut nodes: Vec<GraphNode> = nodes.into_values().collect();
        nodes.sort_by(|a, b| a.id.cmp(&b.id));
        let mut edges: Vec<GraphEdge> = edges
            .into_iter()
            .map(|(source, target)| GraphEdge { source, target })
            .collect();
        edges.sort_by(|a, b| a.source.cmp(&b.source).then(a.target.cmp(&b.target)));
        Ok(Graph { nodes, edges })
    }

    /// Full-text search over titles and bodies, narrowed to `types` when it
    /// names any (PLAN §10): the Command Palette's `type:` filter.
    pub fn search(&self, query: &str, types: &[DocType], limit: usize) -> Result<Vec<SearchHit>> {
        let terms: Vec<String> = query
            .split_whitespace()
            .map(|t| t.replace('"', ""))
            .filter(|t| !t.is_empty())
            .collect();
        if terms.is_empty() {
            return Ok(vec![]);
        }
        let n = terms.len();
        let fts: Vec<String> = terms
            .iter()
            .enumerate()
            .map(|(i, t)| {
                if i + 1 == n {
                    format!("\"{t}\"*")
                } else {
                    format!("\"{t}\"")
                }
            })
            .collect();
        let q = fts.join(" ");
        // The type names are the engine's own constants, never user text, so
        // they are spelled into the statement rather than bound one by one.
        let only = if types.is_empty() {
            String::new()
        } else {
            let list: Vec<String> = types.iter().map(|t| format!("'{}'", t.as_str())).collect();
            format!(" AND d.type IN ({})", list.join(", "))
        };
        let mut st = self.conn.prepare(&format!(
            "SELECT {SUMMARY_COLS}, snippet(docs_fts, 2, char(2), char(3), '…', 14) AS snip,
                    snippet(docs_fts, 3, char(2), char(3), '…', 14) AS kept_snip,
                    snippet(docs_fts, 4, char(2), char(3), '…', 14) AS translators_snip
               FROM docs_fts f JOIN documents d ON d.id = f.id WHERE docs_fts MATCH ?1{only}
              ORDER BY bm25(docs_fts, 0, 5.0, 1.0, 1.0, 1.0) LIMIT ?2"
        ))?;
        let rows = st.query_map(params![q, limit as i64], |r| {
            let text: String = r.get("snip")?;
            let kept: String = r.get("kept_snip")?;
            let translators: String = r.get("translators_snip")?;
            // The text's words when they matched, else Kept at's, else the
            // translators': the result shows why it was found.
            let matched = |s: &str| s.contains('\u{2}');
            let (snippet, field) = if !matched(&text) && matched(&kept) {
                (kept, SearchField::KeptAt)
            } else if !matched(&text) && matched(&translators) {
                (translators, SearchField::Translators)
            } else {
                (text, SearchField::Text)
            };
            Ok(SearchHit {
                doc: row_summary(r)?,
                snippet,
                field,
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    /// Title / alias prefix matches for link autocomplete.
    pub fn suggest(&self, prefix: &str, limit: usize) -> Result<Vec<DocSummary>> {
        let n = norm(prefix);
        let like = format!("{}%", n.replace(['%', '_'], ""));
        let mut st = self.conn.prepare(&format!(
            "SELECT DISTINCT {SUMMARY_COLS} FROM documents d LEFT JOIN aliases a ON a.doc_id = d.id
             WHERE d.title_norm LIKE ?1 OR a.norm LIKE ?1 OR d.title_norm LIKE ?2 ORDER BY length(d.title) LIMIT ?3"
        ))?;
        let contains = format!("% {}%", n.replace('%', ""));
        let rows = st.query_map(params![like, contains, limit as i64], row_summary)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    pub fn tags(&self) -> Result<Vec<(String, u32)>> {
        let mut st = self.conn.prepare(
            "SELECT tag, COUNT(DISTINCT doc_id) FROM tags GROUP BY norm ORDER BY 2 DESC, tag",
        )?;
        let rows = st.query_map([], |r| Ok((r.get(0)?, r.get::<_, i64>(1)? as u32)))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Documents carrying `tag` (frontmatter or inline), newest first.
    pub fn tagged(&self, tag: &str) -> Result<Vec<DocSummary>> {
        let mut st = self.conn.prepare(&format!(
            "SELECT {SUMMARY_COLS} FROM documents d WHERE d.id IN (SELECT doc_id FROM tags WHERE norm = ?1) ORDER BY d.mtime DESC, d.title"
        ))?;
        let rows = st.query_map([norm(tag)], row_summary)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    fn dated_rows(&self, sql: &str, args: &[&dyn rusqlite::ToSql]) -> Result<Vec<DatedProperty>> {
        let mut st = self.conn.prepare(sql)?;
        let rows = st.query_map(args, |r| {
            let doc = row_summary(r)?;
            let year: Option<i64> = r.get("year")?;
            let date = year.map(|y| BibleDate {
                year: y as i32,
                month: r
                    .get::<_, Option<i64>>("month")
                    .ok()
                    .flatten()
                    .map(|m| m as u8),
                day: r
                    .get::<_, Option<i64>>("day")
                    .ok()
                    .flatten()
                    .map(|d| d as u8),
                certainty: r
                    .get::<_, Option<String>>("certainty")
                    .ok()
                    .flatten()
                    .map_or(Certainty::Exact, |c| Certainty::from_str_or_exact(&c)),
                last_year: r
                    .get::<_, Option<i64>>("last_year")
                    .ok()
                    .flatten()
                    .map(|y| y as i32),
            });
            Ok(DatedProperty {
                doc,
                name: r.get("name")?,
                text: r.get("text")?,
                precision: date.map(|d| d.precision()),
                date,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Every Date-typed Property on one document, parsed or not, in frontmatter order.
    pub fn dates_of(&self, id: &str) -> Result<Vec<DatedProperty>> {
        self.dated_rows(
            &format!("SELECT {SUMMARY_COLS}, x.name, x.text, x.year, x.month, x.day, x.certainty, x.last_year FROM dates x JOIN documents d ON d.id = x.doc_id WHERE x.doc_id = ?1 ORDER BY x.rowid"),
            &[&id],
        )
    }

    /// Every parsed Date on every Subject, earliest first: the Timeline's data.
    pub fn timeline(&self) -> Result<Vec<DatedProperty>> {
        self.dated_rows(
            &format!("SELECT {SUMMARY_COLS}, x.name, x.text, x.year, x.month, x.day, x.certainty, x.last_year FROM dates x JOIN documents d ON d.id = x.doc_id WHERE x.year IS NOT NULL ORDER BY x.sort_key, d.title, x.rowid"),
            &[],
        )
    }

    /// Every (Event, Subject) pair from Events' `place` and `characters`
    /// Properties. A Subject named twice by one Event is listed once, with
    /// the tie that names it first.
    pub fn event_links(&self) -> Result<Vec<EventLink>> {
        let mut st = self.conn.prepare(
            "SELECT l.from_id, l.target, l.property FROM links l JOIN documents e ON e.id = l.from_id WHERE e.type = 'event' AND l.property IN ('place', 'characters') ORDER BY l.from_id, l.rowid",
        )?;
        let rows: Vec<(String, String, String)> = st
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
            .collect::<rusqlite::Result<_>>()?;
        let mut out: Vec<EventLink> = Vec::new();
        for (event, target, property) in rows {
            if let Some(d) = self.resolve(&target)? {
                if out.iter().any(|l| l.event == event && l.subject == d.id) {
                    continue;
                }
                let tie = if property == "place" {
                    EventTie::Place
                } else {
                    EventTie::Character
                };
                out.push(EventLink {
                    event,
                    subject: d.id,
                    tie,
                });
            }
        }
        Ok(out)
    }

    /// Every Event's Character count and `on_all_timelines` overrule, in id
    /// order: the Timeline's Lane rule reads them (ADR 0028).
    pub fn event_characters(&self) -> Result<Vec<EventCharacters>> {
        let mut st = self.conn.prepare(
            "SELECT d.id, json_type(d.frontmatter, '$.on_all_timelines') FROM documents d WHERE d.type = 'event' ORDER BY d.id",
        )?;
        let mut out: Vec<EventCharacters> = st
            .query_map([], |r| {
                let kind: Option<String> = r.get(1)?;
                Ok(EventCharacters {
                    event: r.get(0)?,
                    count: 0,
                    characters: Vec::new(),
                    on_all_timelines: match kind.as_deref() {
                        Some("true") => Some(true),
                        Some("false") => Some(false),
                        _ => None,
                    },
                })
            })?
            .collect::<rusqlite::Result<_>>()?;
        let mut st = self.conn.prepare(
            "SELECT l.from_id, l.target FROM links l JOIN documents e ON e.id = l.from_id WHERE e.type = 'event' AND l.property = 'characters' ORDER BY l.from_id, l.rowid",
        )?;
        let rows: Vec<(String, String)> = st
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<rusqlite::Result<_>>()?;
        // Each name once per Event: a page by its id, a name with no page by
        // its folded last segment, as `resolve` would look it up.
        #[derive(Clone, PartialEq, Eq, Hash)]
        enum Name {
            Page(String),
            NoPage(String),
        }
        let mut seen: HashSet<(String, Name)> = HashSet::new();
        for (event, target) in rows {
            let Ok(at) = out.binary_search_by(|e| e.event.as_str().cmp(event.as_str())) else {
                continue;
            };
            let name = match self.resolve(&target)? {
                Some(d) if d.doc_type == DocType::Character => Name::Page(d.id),
                Some(_) => continue,
                None => Name::NoPage(norm(last_segment(target.trim()))),
            };
            if !seen.insert((event, name.clone())) {
                continue;
            }
            let e = &mut out[at];
            e.count += 1;
            if let Name::Page(id) = name {
                e.characters.push(id);
            }
        }
        Ok(out)
    }

    /// Every (document, Tag) pair over documents carrying a parsed Date: the
    /// Timeline's Tag filter only ever offers Tags that can match a Lane.
    pub fn timeline_tags(&self) -> Result<Vec<DocTag>> {
        let mut st = self.conn.prepare(
            "SELECT t.doc_id, MIN(t.tag) FROM tags t              WHERE t.doc_id IN (SELECT doc_id FROM dates WHERE year IS NOT NULL)              GROUP BY t.doc_id, t.norm ORDER BY t.norm, t.doc_id",
        )?;
        let rows = st.query_map([], |r| {
            Ok(DocTag {
                doc: r.get(0)?,
                tag: r.get(1)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Every (document, Tag) pair, dated or not: the Map's Tag filter offers
    /// the Tags of whatever is tied to a Place, an undated Character too.
    pub fn doc_tags(&self) -> Result<Vec<DocTag>> {
        let mut st = self.conn.prepare(
            "SELECT t.doc_id, MIN(t.tag) FROM tags t \
             GROUP BY t.doc_id, t.norm ORDER BY t.norm, t.doc_id",
        )?;
        let rows = st.query_map([], |r| {
            Ok(DocTag {
                doc: r.get(0)?,
                tag: r.get(1)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Events whose `place` or `characters` Property names this document, in
    /// chronological order of their `start`; Events whose `start` is missing or
    /// unparseable come last, alphabetically.
    pub fn events_naming(&self, id: &str) -> Result<Vec<DocSummary>> {
        let doc = match self.get(id)? {
            Some(d) => d,
            None => return Ok(vec![]),
        };
        let to = self.links_to(&doc)?;
        let mut st = self.conn.prepare(&format!(
            "SELECT DISTINCT {SUMMARY_COLS}, (SELECT sk.sort_key FROM dates sk WHERE sk.doc_id = d.id AND sk.name = 'start' LIMIT 1) AS start_sort FROM links l JOIN documents d ON d.id = l.from_id WHERE +d.type = 'event' AND l.property IN ('place', 'characters') AND {} ORDER BY start_sort IS NULL, start_sort, d.title COLLATE NOCASE",
            to.sql("l")
        ))?;
        let args = to.args();
        let rows = st.query_map(args.as_slice(), row_summary)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// The Translations whose `translators` links name `id` (spec #687): a
    /// Person's Translations, by title. Read from the links table, so a
    /// `translators` the schema types otherwise still yields its links; a
    /// translator written as plain text names no page.
    pub fn translations_by(&self, id: &str) -> Result<Vec<DocSummary>> {
        let Some(doc) = self.get(id)? else {
            return Ok(vec![]);
        };
        let to = self.links_to(&doc)?;
        let mut st = self.conn.prepare(&format!(
            "SELECT DISTINCT {SUMMARY_COLS} FROM links l JOIN documents d ON d.id = l.from_id \
             WHERE +d.type = 'translation' AND l.property = 'translators' AND {}",
            to.sql("l"),
        ))?;
        let args = to.args();
        let mut out: Vec<DocSummary> = st
            .query_map(args.as_slice(), row_summary)?
            .collect::<rusqlite::Result<_>>()?;
        // SQLite's lower() knows only ASCII: the title's case is folded here.
        out.sort_by_cached_key(|d| (d.title.to_lowercase(), d.id.clone()));
        Ok(out)
    }

    /// Every Character↔Place tie, or only those touching `id` (a Character or
    /// a Place). By Character title; within one Character, their `places` in
    /// the order written, then Events earliest first, undated last.
    ///
    /// Only a Character's `places` count: a Journey's is its route, not anyone's
    /// home. An Event ties each of its `characters` that is a Character to its
    /// `place` when that is a Place; links that resolve to nothing, or to
    /// another type, tie no one.
    pub fn place_ties(&self, id: Option<&str>) -> Result<Vec<PlaceTie>> {
        // One answer per link target for the whole call: the same Places and
        // Characters are named by Event after Event.
        let memo = Memo::default();
        let mut keyed = self.lifelong_ties(&memo)?;
        keyed.extend(self.life_ties(&memo)?);
        for event in self.events_by_title()? {
            keyed.extend(self.event_ties(event, &memo)?);
        }
        keyed.sort_by(|a, b| {
            a.character
                .cmp(&b.character)
                .then(a.tie.character.id.cmp(&b.tie.character.id))
                .then(a.tie.kind.cmp(&b.tie.kind))
                .then(a.order.total_cmp(&b.order))
                .then(a.event.cmp(&b.event))
        });
        Ok(keyed
            .into_iter()
            .map(|k| k.tie)
            .filter(|t| id.is_none_or(|id| t.character.id == id || t.place.id == id))
            .collect())
    }

    /// Every Kinship edge in the Vault, as written, with what cannot be read
    /// as one (ADR 0024; `kinship::read`), and every Relation
    /// (`kinship::read_relations`). Read from the links table, so a `father`
    /// (or a `mentor`) the schema types as text still yields its edge.
    pub fn kinship(&self) -> Result<crate::kinship::Kinship> {
        let mut st = self.conn.prepare(&format!(
            "SELECT {SUMMARY_COLS}, l.property, l.target FROM links l JOIN documents d ON d.id = l.from_id \
             WHERE d.type = 'character' AND l.property IN ('father', 'mother', 'spouses', 'ancestors') \
             ORDER BY lower(d.title), d.id, l.start"
        ))?;
        let links: Vec<crate::kinship::NamedKin> = st
            .query_map([], |r| {
                Ok(crate::kinship::NamedKin {
                    character: row_summary(r)?,
                    property: r.get("property")?,
                    target: r.get("target")?,
                })
            })?
            .collect::<rusqlite::Result<_>>()?;
        let memo = Memo::default();
        let mut resolve = |target: &str| self.resolve_memo(target, &memo);
        let mut kinship = crate::kinship::read(links, &mut resolve)?;
        // Relations (PLAN §32): every other front-matter link on a Character;
        // `read_relations` keeps those naming a Character.
        let mut st = self.conn.prepare(&format!(
            "SELECT {SUMMARY_COLS}, l.property, l.target FROM links l JOIN documents d ON d.id = l.from_id \
             WHERE d.type = 'character' AND l.kind = 'prose' AND l.property IS NOT NULL \
             AND l.property NOT IN ('father', 'mother', 'spouses', 'ancestors', 'aliases') \
             ORDER BY lower(d.title), d.id, l.start"
        ))?;
        let links: Vec<crate::kinship::NamedKin> = st
            .query_map([], |r| {
                Ok(crate::kinship::NamedKin {
                    character: row_summary(r)?,
                    property: r.get("property")?,
                    target: r.get("target")?,
                })
            })?
            .collect::<rusqlite::Result<_>>()?;
        kinship.relations = crate::kinship::read_relations(links, &mut resolve)?;
        Ok(kinship)
    }

    /// One Translation's Descent (CONTEXT.md; `descent::read`): its own
    /// `made_from` links in the order written, and the Translations whose
    /// `made_from` names it. Read from the links table, so a `made_from` the
    /// schema types otherwise still yields its links. `None` for an unknown id.
    pub fn descent(&self, id: &str) -> Result<Option<crate::descent::Descent>> {
        let Some(page) = self.get(id)? else {
            return Ok(None);
        };
        let mut st = self.conn.prepare(
            "SELECT target FROM links WHERE from_id = ?1 AND property = ?2 ORDER BY start",
        )?;
        let own: Vec<String> = st
            .query_map(params![id, crate::descent::MADE_FROM], |r| r.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        // Only another Translation can be made from it, listed by title.
        let mut st = self.conn.prepare(&format!(
            "SELECT {SUMMARY_COLS}, l.target FROM links l JOIN documents d ON d.id = l.from_id \
             WHERE d.type = 'translation' AND l.property = ?1 AND d.id <> ?2 \
             ORDER BY d.id, l.start"
        ))?;
        let mut naming: Vec<(DocSummary, String)> = st
            .query_map(params![crate::descent::MADE_FROM, id], |r| {
                Ok((row_summary(r)?, r.get("target")?))
            })?
            .collect::<rusqlite::Result<_>>()?;
        // SQLite's lower() knows only ASCII: the title's case is folded here.
        // A stable sort keeps each page's links in the order written.
        naming.sort_by_cached_key(|(d, _)| (d.title.to_lowercase(), d.id.clone()));
        let memo = Memo::default();
        crate::descent::read(&page, own, naming, |target| {
            self.resolve_memo(target, &memo)
        })
        .map(Some)
    }

    fn events_by_title(&self) -> Result<Vec<DocSummary>> {
        let mut st = self.conn.prepare(&format!(
            "SELECT {SUMMARY_COLS} FROM documents d WHERE d.type = 'event' ORDER BY d.title"
        ))?;
        let rows = st.query_map([], row_summary)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// What a link's target names, each target resolved once per `memo`.
    fn resolve_memo(&self, target: &str, memo: &Memo) -> Result<Option<DocSummary>> {
        if let Some(d) = memo.borrow().get(target) {
            return Ok(d.clone());
        }
        let d = self.resolve(target)?;
        memo.borrow_mut().insert(target.to_string(), d.clone());
        Ok(d)
    }

    /// A link's target, when it resolves to a document of type `t`.
    fn resolve_as(&self, target: &str, t: DocType, memo: &Memo) -> Result<Option<DocSummary>> {
        Ok(self.resolve_memo(target, memo)?.filter(|d| d.doc_type == t))
    }

    /// Each Character's `places` that are Places, in the order written, each once.
    fn lifelong_ties(&self, memo: &Memo) -> Result<Vec<KeyedTie>> {
        let mut st = self.conn.prepare(&format!(
            "SELECT {SUMMARY_COLS}, l.target FROM links l JOIN documents d ON d.id = l.from_id \
             WHERE d.type = 'character' AND l.property = 'places' ORDER BY d.id, l.start"
        ))?;
        let rows: Vec<(DocSummary, String)> = st
            .query_map([], |r| Ok((row_summary(r)?, r.get::<_, String>("target")?)))?
            .collect::<rusqlite::Result<_>>()?;
        let mut seen = HashSet::new();
        let mut out = Vec::new();
        for (n, (character, target)) in rows.into_iter().enumerate() {
            let Some(place) = self.resolve_as(&target, DocType::Place, memo)? else {
                continue;
            };
            if seen.insert((character.id.clone(), place.id.clone())) {
                out.push(KeyedTie::lifelong(character, place, n));
            }
        }
        Ok(out)
    }

    /// Each Character's birth and death ties: the first `born_place` (or
    /// `died_place`) link that is a Place, at the `born` (or `died`) Date as
    /// written. Read whatever type the Vault gives the Property.
    fn life_ties(&self, memo: &Memo) -> Result<Vec<KeyedTie>> {
        let mut out = Vec::new();
        for (kind, property, date) in TieKind::LIFE {
            let mut st = self.conn.prepare(&format!(
                "SELECT {SUMMARY_COLS}, l.target, \
                 (SELECT x.text FROM dates x WHERE x.doc_id = d.id AND x.name = ?2 ORDER BY x.rowid LIMIT 1) AS written \
                 FROM links l JOIN documents d ON d.id = l.from_id \
                 WHERE d.type = 'character' AND l.property = ?1 ORDER BY d.id, l.start"
            ))?;
            let rows: Vec<(DocSummary, String, Option<String>)> = st
                .query_map(params![property, date], |r| {
                    Ok((row_summary(r)?, r.get("target")?, r.get("written")?))
                })?
                .collect::<rusqlite::Result<_>>()?;
            let mut seen = HashSet::new();
            for (character, target, written) in rows {
                if seen.contains(&character.id) {
                    continue;
                }
                let Some(place) = self.resolve_as(&target, DocType::Place, memo)? else {
                    continue;
                };
                seen.insert(character.id.clone());
                out.push(KeyedTie::life(character, place, kind, written));
            }
        }
        Ok(out)
    }

    /// An Event's ties: each of its `characters` that is a Character, once,
    /// to the first of its `place` links that is a Place. None without one.
    fn event_ties(&self, event: DocSummary, memo: &Memo) -> Result<Vec<KeyedTie>> {
        let links = self.tie_links(&event.id)?;
        let named = |property: &'static str| {
            links
                .iter()
                .filter(move |(p, _)| p == property)
                .map(|(_, t)| t)
        };
        let Some(place) = self.first_as(named("place"), DocType::Place, memo)? else {
            return Ok(Vec::new());
        };
        let mut seen = HashSet::new();
        let mut out = Vec::new();
        for target in named("characters") {
            let Some(character) = self.resolve_as(target, DocType::Character, memo)? else {
                continue;
            };
            if seen.insert(character.id.clone()) {
                out.push(KeyedTie::through(character, place.clone(), &event));
            }
        }
        Ok(out)
    }

    /// An Event's `place` and `characters` links, `(property, target)`, in
    /// the order written.
    fn tie_links(&self, event: &str) -> Result<Vec<(String, String)>> {
        let mut st = self.conn.prepare_cached(
            "SELECT property, target FROM links WHERE from_id = ?1 AND property IN ('place', 'characters') ORDER BY start",
        )?;
        let rows = st.query_map([event], |r| Ok((r.get(0)?, r.get(1)?)))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// The first of `targets` that resolves to a document of type `t`.
    fn first_as<'a>(
        &self,
        targets: impl Iterator<Item = &'a String>,
        t: DocType,
        memo: &Memo,
    ) -> Result<Option<DocSummary>> {
        for target in targets {
            if let Some(d) = self.resolve_as(target, t, memo)? {
                return Ok(Some(d));
            }
        }
        Ok(None)
    }

    /// Every Place as recognition reads it (PLAN §43): title and Aliases,
    /// position, and its `bible_place` as text (a bare number too).
    pub fn vault_places(&self) -> Result<Vec<crate::gazetteer::VaultPlace>> {
        let mut st = self.conn.prepare(
            "SELECT d.id, d.title, d.lat, d.lon, d.frontmatter, \
             (SELECT group_concat(a.alias, char(31)) FROM aliases a WHERE a.doc_id = d.id) \
             FROM documents d WHERE d.type = 'place'",
        )?;
        let rows = st.query_map([], |r| {
            let title: String = r.get(1)?;
            let aliases: Option<String> = r.get(5)?;
            let lat: Option<f64> = r.get(2)?;
            let lon: Option<f64> = r.get(3)?;
            let fm: String = r.get(4)?;
            Ok(crate::gazetteer::VaultPlace {
                doc: r.get(0)?,
                names: std::iter::once(title)
                    .chain(
                        aliases
                            .iter()
                            .flat_map(|a| a.split('\u{1f}').map(String::from)),
                    )
                    .collect(),
                at: lat.zip(lon),
                bible_place: fm_text(&fm, "bible_place"),
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    pub fn places(&self) -> Result<Vec<DocSummary>> {
        let mut st = self.conn.prepare(&format!("SELECT {SUMMARY_COLS} FROM documents d WHERE d.type = 'place' AND d.lat IS NOT NULL AND d.lon IS NOT NULL ORDER BY d.title"))?;
        let rows = st.query_map([], row_summary)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Every Journey with its Stops in travel order (ADR 0010, PLAN §19.9).
    ///
    /// Order comes from where each link sits in the file: `links.start` is the
    /// byte offset the wikilink was found at, and the `places:` list is read in
    /// document order. The route is therefore the order the user wrote it in
    /// (ADR 0010), and survives anything that rewrites the rows — it used to
    /// rest on `links.rowid`, which agreed by accident rather than by rule.
    pub fn journeys(&self) -> Result<Vec<Journey>> {
        let mut out = Vec::new();
        let mut st = self.conn.prepare(&format!(
            "SELECT {SUMMARY_COLS} FROM documents d WHERE d.type = 'journey' ORDER BY d.title"
        ))?;
        let docs: Vec<DocSummary> = st
            .query_map([], row_summary)?
            .collect::<rusqlite::Result<_>>()?;
        let mut targets = self.conn.prepare(
            "SELECT target FROM links WHERE from_id = ?1 AND property = 'places' ORDER BY start",
        )?;
        let mut named = self.conn.prepare(
            "SELECT target FROM links WHERE from_id = ?1 AND property = 'characters' ORDER BY start",
        )?;
        for doc in docs {
            let mut stops = Vec::new();
            for row in targets.query_map([&doc.id], |r| r.get::<_, String>(0))? {
                let target = row?;
                let found = self.resolve(&target)?;
                let status = match &found {
                    None => StopStatus::Unresolved,
                    Some(d) if d.doc_type != DocType::Place => StopStatus::NotAPlace,
                    Some(d) if d.lat.is_none() || d.lon.is_none() => StopStatus::NoCoords,
                    Some(_) => StopStatus::Ok,
                };
                stops.push(JourneyStop {
                    target,
                    doc: found,
                    status,
                });
            }
            let mut characters: Vec<String> = Vec::new();
            for row in named.query_map([&doc.id], |r| r.get::<_, String>(0))? {
                if let Some(d) = self.resolve(&row?)? {
                    if d.doc_type == DocType::Character && !characters.contains(&d.id) {
                        characters.push(d.id);
                    }
                }
            }
            out.push(Journey {
                doc,
                stops,
                characters,
            });
        }
        Ok(out)
    }

    /// Tags, Books and mention counts for every Place, for the Map's filters
    /// (PLAN §19.5). Places with no facts are returned with empty lists, so the
    /// UI can tell "nothing mentions this" from "not indexed yet".
    ///
    /// Only prose links count towards a mention: material placed on a Board is
    /// not a claim about a Place (PLAN §17.6), so it must not make a Place look
    /// written-about.
    pub fn place_facts(&self) -> Result<Vec<PlaceFact>> {
        let mut facts: Vec<PlaceFact> = Vec::new();
        let mut at: HashMap<String, usize> = HashMap::new();
        // Each Place's [`path_stem`], for the path half of `place_linkers_sql`.
        let mut stems: Vec<[String; 2]> = Vec::new();
        let mut st = self.conn.prepare(
            "SELECT d.id, d.frontmatter, d.path FROM documents d WHERE d.type = 'place' ORDER BY d.title",
        )?;
        for row in st.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
            ))
        })? {
            let (id, fm, path) = row?;
            stems.push([id.clone(), path_stem(&path)]);
            at.insert(id.clone(), facts.len());
            // Parsed once for both its kind and its sites.
            let props = serde_json::from_str::<serde_json::Map<String, Value>>(&fm).ok();
            let kind = props.as_ref().and_then(|m| scalar_text(m.get("kind")?));
            let sites = props
                .as_ref()
                .map(crate::sites::place_sites)
                .unwrap_or_default();
            facts.push(PlaceFact {
                doc: id,
                kind,
                tags: Vec::new(),
                books: Vec::new(),
                mentions: 0,
                site_certainty: sites.certainty,
                site_settled: sites.settled,
            });
        }

        // The Place's own Tags, deduplicated by norm the way the Timeline's
        // chips are, so "Kings" and "kings" offer one chip.
        let mut st = self.conn.prepare(
            "SELECT t.doc_id, MIN(t.tag) FROM tags t JOIN documents d ON d.id = t.doc_id \
             WHERE d.type = 'place' GROUP BY t.doc_id, t.norm ORDER BY t.norm",
        )?;
        for row in st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))? {
            let (doc, tag) = row?;
            if let Some(&i) = at.get(&doc) {
                facts[i].tags.push(tag);
            }
        }

        // Books reached through the documents that link to the Place, and how
        // many documents link to it. `norm` is how a link addresses a target,
        // so the join goes through the Place's own norm and its aliases. The
        // names come first and the links are looked up by them, through
        // `links_norm`: an `IN` over a subquery correlated with each Place made
        // SQLite scan every link once per Place, minutes on a large Vault (#59).
        // `+l.kind` keeps the planner off `links_kind`, which would walk every
        // prose link instead.
        //
        // A path link whose path opens a file counts for that file alone
        // (#323): the path half finds a Place's path links by its file stem
        // (`?1`, a JSON array of `[id, stem]`), the name half skips them.
        let linkers = place_linkers_sql();
        let stems = serde_json::to_string(&stems)?;
        let mut st = self.conn.prepare(&format!(
            "{linkers}, books(doc, book) AS (SELECT DISTINCT doc_id, book FROM mentions) \
             SELECT DISTINCT k.place, b.book FROM linkers k JOIN books b ON b.doc = k.doc \
             ORDER BY k.place, b.book"
        ))?;
        for row in st.query_map([&stems], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))
        })? {
            let (doc, book) = row?;
            if let Some(&i) = at.get(&doc) {
                facts[i].books.push(book as u8);
            }
        }

        let mut st = self.conn.prepare(&format!(
            "{linkers} SELECT place, COUNT(*) FROM linkers GROUP BY place"
        ))?;
        for row in st.query_map([&stems], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))
        })? {
            let (doc, n) = row?;
            if let Some(&i) = at.get(&doc) {
                facts[i].mentions = n as u32;
            }
        }
        Ok(facts)
    }

    /// The Places linked to by the documents citing a Chapter of `book`, or the
    /// whole `book` when `chapter` is `None`, by Place title: the Places of a
    /// Chapter's or a Book's page on the Map. The same documents as the Map's
    /// Book filter ([`Self::place_facts`]): only prose links count, and a Place
    /// is reached by title, Alias or path.
    ///
    /// A Chapter counts a document citing anything in it, a range over several
    /// Chapters counting for each, but not one citing the whole Book.
    pub fn places_citing(&self, book: u8, chapter: Option<u16>) -> Result<Vec<String>> {
        let stems = place_stems_json(&self.conn)?;
        // A whole-Book Passage is the Book's, not its Chapters'; in a Book of
        // one Chapter the two are the same.
        let chapters = crate::scripture::chapter_count(book) as i64;
        let linkers = place_linkers_sql();
        let mut st = self.conn.prepare(&format!(
            "{linkers}, citers(doc) AS ( \
               SELECT DISTINCT doc_id FROM mentions WHERE book = ?2 \
               AND (?3 IS NULL OR (chapter = ?3 AND (?4 = 1 OR NOT ( \
                 p_start_ch = 1 AND p_start_v IS NULL AND p_end_ch = ?4 AND p_end_v IS NULL))))) \
             SELECT DISTINCT k.place, d.title FROM linkers k \
             JOIN documents d ON d.id = k.place WHERE k.doc IN (SELECT doc FROM citers) \
             ORDER BY d.title COLLATE NOCASE, k.place"
        ))?;
        let ids = st
            .query_map(
                params![stems, book as i64, chapter.map(|c| c as i64), chapters],
                |r| r.get::<_, String>(0),
            )?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(ids)
    }

    /// Documents sharing Tags or Verses with `id`, or in the reading trail of
    /// a Source it is drawing on (its `sources` Property), for the Composition
    /// sidebar.
    pub fn candidates(&self, id: &str, lang: Lang, limit: usize) -> Result<CandidateList> {
        let mut by_doc: HashMap<String, Reasons> = HashMap::new();
        let mut st = self.conn.prepare(
            "SELECT o.doc_id, o.tag FROM tags o WHERE o.norm IN (SELECT norm FROM tags WHERE doc_id = ?1) AND o.doc_id != ?1 GROUP BY o.doc_id, o.norm",
        )?;
        for r in st.query_map([id], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
        })? {
            let (d, t) = r?;
            by_doc.entry(d).or_default().tags.push(t);
        }
        let mut st = self.conn.prepare(
            "SELECT o.doc_id, o.book, o.p_start_ch, o.p_start_v, o.p_end_ch, o.p_end_v FROM mentions o
             WHERE o.verse_id IN (SELECT verse_id FROM mentions WHERE doc_id = ?1) AND o.doc_id != ?1
             GROUP BY o.doc_id, o.start",
        )?;
        for r in st.query_map([id], |r| {
            let p = Passage {
                book: r.get::<_, i64>(1)? as u8,
                start_chapter: r.get::<_, i64>(2)? as u16,
                start_verse: r.get::<_, Option<i64>>(3)?.map(|x| x as u16),
                end_chapter: r.get::<_, i64>(4)? as u16,
                end_verse: r.get::<_, Option<i64>>(5)?.map(|x| x as u16),
            };
            Ok((r.get::<_, String>(0)?, p))
        })? {
            let (d, p) = r?;
            let e = by_doc.entry(d).or_default();
            let s = p.display(lang);
            if !e.passages.contains(&s) {
                e.passages.push(s);
            }
        }
        // The Sources it is drawing on: each entry as written, resolved only
        // when it names a Source. Their reading trails are Candidates too —
        // the same set the Source's page gathers, minus Compositions.
        let mut st = self.conn.prepare(
            "SELECT target FROM links WHERE from_id = ?1 AND property = 'sources' ORDER BY start",
        )?;
        let names: Vec<String> = st
            .query_map([id], |r| r.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        let mut sources = Vec::new();
        let mut attached: HashSet<String> = HashSet::new();
        // Every `parent` link, resolved once for all the attached Sources:
        // only built when there is one, since it reads the whole Vault's.
        let mut children = None;
        for name in names {
            let doc = self
                .resolve(&name)?
                .filter(|d| d.doc_type == DocType::Source);
            if let Some(src) = &doc {
                if attached.insert(src.id.clone()) {
                    if children.is_none() {
                        children = Some(self.source_children()?);
                    }
                    let tree = children.as_ref().expect("built above");
                    for t in self.source_trail_in(src.clone(), tree)? {
                        if t.doc.id == id || t.doc.doc_type == DocType::Composition {
                            continue;
                        }
                        let e = by_doc.entry(t.doc.id.clone()).or_default();
                        e.sources.push(src.title.clone());
                        e.doc.get_or_insert(t.doc);
                    }
                }
            }
            sources.push(SourceRef { name, doc });
        }
        // What the Composition itself points at in its prose: link targets
        // (inline and Embed) and Tags. Board refs are deliberately excluded —
        // material on the Board is placed, not used (PLAN §17.6). A path link
        // whose path opens a file uses that file alone (#323); any other link,
        // and a Tag, uses whatever has its name.
        let mut linked: HashSet<String> = HashSet::new();
        let mut opened: HashSet<String> = HashSet::new();
        let mut st = self.conn.prepare(&format!(
            "SELECT l.norm, (SELECT x.id FROM documents x WHERE {} LIMIT 1) \
             FROM links l WHERE l.from_id = ?1 AND l.kind = 'prose' \
             UNION SELECT norm, NULL FROM tags WHERE doc_id = ?1",
            path_opens("x", "l")
        ))?;
        for r in st.query_map([id], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?))
        })? {
            match r? {
                (_, Some(doc)) => opened.insert(doc),
                (norm, None) => linked.insert(norm),
            };
        }
        let on_board: HashSet<String> = self.board_targets(id)?.into_iter().collect();
        let mut out = Vec::new();
        for (doc_id, why) in by_doc {
            if attached.contains(&doc_id) {
                continue;
            }
            let doc = match why.doc {
                Some(d) => Some(d),
                None => self.get(&doc_id)?,
            };
            if let Some(doc) = doc {
                if doc.doc_type.is_scripture() {
                    continue;
                }
                let used = opened.contains(&doc.id)
                    || self.names_of(&doc)?.iter().any(|n| linked.contains(n));
                let placed = on_board.contains(&doc.id);
                let score =
                    (why.tags.len() * 2 + why.passages.len() + why.sources.len() * 2) as u32;
                out.push(Candidate {
                    doc,
                    shared_tags: why.tags,
                    shared_passages: why.passages,
                    shared_sources: why.sources,
                    score,
                    used,
                    on_board: placed,
                });
            }
        }
        // Untouched material first, then what is on the Board, then what the
        // prose already uses: the order in which the writer still has a
        // decision to make about each.
        out.sort_by(|a, b| {
            a.used
                .cmp(&b.used)
                .then(a.on_board.cmp(&b.on_board))
                .then(b.score.cmp(&a.score))
                .then(a.doc.title.cmp(&b.doc.title))
        });
        let total = out.len() as u32;
        let unused_total = out.iter().filter(|c| !c.used).count() as u32;
        out.truncate(limit);
        Ok(CandidateList {
            items: out,
            total,
            unused_total,
            sources,
        })
    }

    /// Replace a Composition's Board refs: the documents its Board's `file`
    /// nodes point at (PLAN §17.6).
    ///
    /// Targets are vault-relative paths, since that is what JSON Canvas
    /// stores; a path naming no document is skipped rather than recorded, so a
    /// node left dangling by a delete never becomes a phantom backlink. The
    /// node itself stays on the Board, rendered as missing (PLAN §17.13).
    pub fn set_board_refs(&mut self, id: &str, targets: &[String]) -> Result<()> {
        let tx = self.conn.transaction()?;
        tx.execute(
            "DELETE FROM links WHERE from_id = ?1 AND kind = 'board'",
            [id],
        )?;
        for t in targets {
            let doc: Option<String> = tx
                .query_row("SELECT id FROM documents WHERE path = ?1", [t], |r| {
                    r.get(0)
                })
                .optional()?;
            let Some(doc_id) = doc else { continue };
            tx.execute(
                "INSERT INTO links(from_id, target, norm, alias, embed, start, end, property, kind)
                 VALUES(?1, ?2, ?3, NULL, 0, 0, 0, NULL, 'board')",
                params![id, doc_id, norm(&doc_id)],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    /// Document ids on a Composition's Board.
    pub fn board_targets(&self, id: &str) -> Result<Vec<String>> {
        let mut st = self
            .conn
            .prepare("SELECT target FROM links WHERE from_id = ?1 AND kind = 'board'")?;
        let rows = st.query_map([id], |r| r.get(0))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Compositions whose Board references this document — the "Boards" line
    /// on a Hub, so material placed on a Board is visible from both ends.
    pub fn boards_referencing(&self, id: &str) -> Result<Vec<DocSummary>> {
        let mut st = self.conn.prepare(&format!(
            "SELECT {SUMMARY_COLS} FROM documents d
             JOIN links l ON l.from_id = d.id
             WHERE l.target = ?1 AND l.kind = 'board'
             GROUP BY d.id ORDER BY d.title"
        ))?;
        let rows = st.query_map([id], row_summary)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Child Sources of a Source (via the `parent` property), recursively.
    pub fn source_descendants(&self, id: &str) -> Result<Vec<DocSummary>> {
        self.descendants_in(id, &self.source_children()?)
    }

    /// Every document's children by id, from every `parent` link in the
    /// Vault, each resolved once. Reads the whole Vault's `parent` links, so a
    /// query walking several Sources builds it once and shares it.
    fn source_children(&self) -> Result<HashMap<String, Vec<String>>> {
        let mut st = self
            .conn
            .prepare("SELECT from_id, target FROM links WHERE property = 'parent'")?;
        let rows: Vec<(String, String)> = st
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<rusqlite::Result<_>>()?;
        let mut children: HashMap<String, Vec<String>> = HashMap::new();
        for (from, target) in rows {
            if let Some(parent) = self.resolve(&target)? {
                children.entry(parent.id).or_default().push(from);
            }
        }
        Ok(children)
    }

    /// `source_descendants`, walking a `children` map already built.
    fn descendants_in(
        &self,
        id: &str,
        children: &HashMap<String, Vec<String>>,
    ) -> Result<Vec<DocSummary>> {
        let mut out = Vec::new();
        let mut stack = vec![id.to_string()];
        let mut seen = HashSet::new();
        while let Some(cur) = stack.pop() {
            for c in children.get(&cur).into_iter().flatten() {
                if seen.insert(c.clone()) {
                    if let Some(d) = self.get(c)? {
                        out.push(d);
                    }
                    stack.push(c.clone());
                }
            }
        }
        // Natural, not lexicographic: chapters and issues are numbered, so
        // plain `cmp` files "Chapter 10" before "Chapter 2" and a Contains
        // list of a dozen chapters reads scrambled.
        out.sort_by(|a, b| natural_cmp(&a.title, &b.title));
        Ok(out)
    }

    /// Every Source, with what the Library needs to draw a Shelf of Covers.
    ///
    /// One call for the whole view: `DocSummary` carries none of `kind`,
    /// `cover` or `date` (they live in the frontmatter blob), and a child
    /// count needs the `links` table, so the alternative is a round-trip per
    /// Source. Which Shelf an entry lands on is the UI's decision (ADR 0012);
    /// this only reports what each Source says about itself.
    pub fn library(&self) -> Result<Vec<LibraryEntry>> {
        // Resolve every `parent` link once, so a child can name its parent by
        // id rather than by the title it happened to be written with.
        let mut st = self
            .conn
            .prepare("SELECT from_id, target FROM links WHERE property = 'parent'")?;
        let rows: Vec<(String, String)> = st
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<rusqlite::Result<_>>()?;
        let mut parent_of: HashMap<String, String> = HashMap::new();
        let mut child_count: HashMap<String, usize> = HashMap::new();
        for (from, target) in rows {
            // An unresolved parent leaves the child parentless on purpose: a
            // dangling `[[Book]]` means the book is not in the vault, and the
            // chapter belongs on Unshelved where the user will see it.
            if let Some(parent) = self.resolve(&target)? {
                *child_count.entry(parent.id.clone()).or_default() += 1;
                parent_of.insert(from, parent.id);
            }
        }

        let mut st = self
            .conn
            .prepare("SELECT id, title, frontmatter FROM documents WHERE type = 'source'")?;
        let rows: Vec<(String, String, String)> = st
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
            .collect::<rusqlite::Result<_>>()?;

        let mut out: Vec<LibraryEntry> = rows
            .into_iter()
            .map(|(id, title, fm)| {
                let fm: Value = serde_json::from_str(&fm).unwrap_or(Value::Null);
                let text = |k: &str| fm.get(k).and_then(scalar_text).unwrap_or_default();
                LibraryEntry {
                    child_count: child_count.get(&id).copied().unwrap_or(0),
                    parent_id: parent_of.get(&id).cloned(),
                    kind: text("kind"),
                    cover: text("cover"),
                    date: text("date"),
                    id,
                    title,
                }
            })
            .collect();
        // Natural, for the same reason the Contains list is: a Shelf of
        // numbered issues should not read 1, 10, 11, 2.
        out.sort_by(|a, b| natural_cmp(&a.title, &b.title));
        Ok(out)
    }

    /// Everything cited from a Source or its descendants, ordered by Locator.
    pub fn source_trail(&self, id: &str) -> Result<Vec<TrailEntry>> {
        match self.get(id)? {
            Some(d) => self.source_trail_in(d, &self.source_children()?),
            None => Ok(vec![]),
        }
    }

    /// `source_trail` of a Source already loaded, walking a `children` map
    /// already built.
    fn source_trail_in(
        &self,
        source: DocSummary,
        children: &HashMap<String, Vec<String>>,
    ) -> Result<Vec<TrailEntry>> {
        let mut sources = self.descendants_in(&source.id, children)?;
        sources.insert(0, source);
        let mut out = Vec::new();
        let mut seen = HashSet::new();
        for s in &sources {
            let to = self.links_to(s)?;
            let mut st = self.conn.prepare(&format!(
                "SELECT DISTINCT {SUMMARY_COLS}, d.frontmatter FROM links l JOIN documents d ON d.id = l.from_id WHERE {} AND l.from_id != ?{} AND d.type != 'source'",
                to.sql("l"),
                to.len() + 1
            ))?;
            let mut args = to.args();
            args.push(&s.id);
            let rows = st.query_map(args.as_slice(), |r| {
                let d = row_summary(r)?;
                let fm: String = r.get("frontmatter")?;
                Ok((d, fm))
            })?;
            for r in rows {
                let (d, fm) = r?;
                if !seen.insert(d.id.clone()) {
                    continue;
                }
                let locator = fm_text(&fm, "locator");
                out.push(TrailEntry {
                    doc: d,
                    source: s.clone(),
                    locator,
                });
            }
        }
        out.sort_by(|a, b| {
            a.source
                .title
                .cmp(&b.source.title)
                .then_with(|| {
                    natural_cmp(
                        a.locator.as_deref().unwrap_or(""),
                        b.locator.as_deref().unwrap_or(""),
                    )
                })
                .then(a.doc.title.cmp(&b.doc.title))
        });
        Ok(out)
    }

    /// What a Dashboard's List card shows for `choices` (spec #616).
    ///
    /// Each kind of choice gives a set of pages and the card shows the pages
    /// in all of them: a Source what its reading trail holds (what cites it
    /// or its parts), a Subject what its backlinks hold (links, link
    /// Properties, Tags), Tags what carries any one of them, kinds of page
    /// the types named. A chosen Source or Subject that is not in the Vault
    /// is reported missing and nothing matches; a Tag nothing carries
    /// matches nothing. Dashboards
    /// and Scripture pages are never listed, as the Document card never
    /// offers them. Read only: nothing here is a Mention.
    pub fn list_card(&self, choices: &ListChoices) -> Result<ListCard> {
        let mut card = ListCard::default();
        if choices.is_empty() {
            return Ok(card);
        }
        // The pages every choice so far allows; `None` while no choice names any.
        let mut wanted: Option<HashSet<String>> = None;
        let narrow = |wanted: &mut Option<HashSet<String>>, set: HashSet<String>| {
            *wanted = Some(match wanted.take() {
                Some(w) => w.intersection(&set).cloned().collect(),
                None => set,
            });
        };
        let mut locators: HashMap<String, Option<String>> = HashMap::new();
        if let Some(id) = choices.source() {
            match self.get(id)? {
                Some(s) if s.doc_type == DocType::Source => {
                    let mut set = HashSet::new();
                    for e in self.source_trail(id)? {
                        set.insert(e.doc.id.clone());
                        locators.insert(e.doc.id, e.locator);
                    }
                    narrow(&mut wanted, set);
                }
                _ => card.missing_source = true,
            }
        }
        if let Some(id) = choices.subject() {
            if let Some(doc) = self.get(id)? {
                narrow(&mut wanted, self.backlink_ids(&doc)?);
            } else {
                card.missing_subject = true;
            }
        }
        let tags: Vec<String> = choices.tags().into_iter().map(norm).collect();
        if !tags.is_empty() {
            let args: Vec<&dyn rusqlite::ToSql> =
                tags.iter().map(|t| t as &dyn rusqlite::ToSql).collect();
            let mut st = self.conn.prepare(&format!(
                "SELECT DISTINCT doc_id FROM tags WHERE norm IN ({})",
                Self::placeholders(tags.len())
            ))?;
            let set = st
                .query_map(args.as_slice(), |r| r.get(0))?
                .collect::<rusqlite::Result<HashSet<String>>>()?;
            narrow(&mut wanted, set);
        }
        if card.missing_source || card.missing_subject {
            return Ok(card);
        }
        let kinds: Vec<&str> = choices.kinds();
        let mut rows: Vec<(DocSummary, String)> = Vec::new();
        let mut read = |sql: &str, args: &[&dyn rusqlite::ToSql]| -> Result<()> {
            let mut st = self.conn.prepare(sql)?;
            for r in st.query_map(args, |r| Ok((row_summary(r)?, r.get("frontmatter")?)))? {
                rows.push(r?);
            }
            Ok(())
        };
        match &wanted {
            Some(ids) => {
                let ids: Vec<&String> = ids.iter().collect();
                for chunk in ids.chunks(500) {
                    let args: Vec<&dyn rusqlite::ToSql> =
                        chunk.iter().map(|i| *i as &dyn rusqlite::ToSql).collect();
                    read(
                        &format!(
                            "SELECT {SUMMARY_COLS}, d.frontmatter FROM documents d WHERE d.id IN ({})",
                            Self::placeholders(chunk.len())
                        ),
                        &args,
                    )?;
                }
            }
            None => {
                let args: Vec<&dyn rusqlite::ToSql> =
                    kinds.iter().map(|k| k as &dyn rusqlite::ToSql).collect();
                read(
                    &format!(
                        "SELECT {SUMMARY_COLS}, d.frontmatter FROM documents d WHERE d.type IN ({})",
                        Self::placeholders(kinds.len())
                    ),
                    &args,
                )?;
            }
        }
        let by_locator = choices.source().is_some();
        card.items = rows
            .into_iter()
            .filter(|(d, _)| {
                !d.doc_type.is_scripture()
                    && d.doc_type != DocType::Dashboard
                    && (kinds.is_empty() || kinds.contains(&d.doc_type.as_str()))
            })
            .map(|(doc, fm)| ListItem {
                locator: locators.get(&doc.id).cloned().flatten(),
                created: fm_text(&fm, "created"),
                doc,
            })
            .collect();
        list_card::order(&mut card.items, by_locator);
        Ok(card)
    }

    /// Every Clipping with the Citation it names, newest first.
    ///
    /// The Clippings view's one query (ADR 0013). A Clipping's Source is a
    /// frontmatter link rather than a column, so the join goes through `links`
    /// on `property = 'source'` — the property, not any mention of the Source,
    /// because a Clipping names exactly one and that is the one named here.
    /// `source_id` narrows to one Source *and its descendants*, for its Hub's
    /// Clippings section: a periodical's page gathers what was kept from its
    /// articles, the same rolling-up the reading trail does.
    pub fn clippings(&self, source_id: Option<&str>) -> Result<Vec<TrailEntry>> {
        // A Clipping cites its Source by name, so the join resolves that name
        // the way `resolve` does: a path link that opens a file names that
        // file (#323); any other link, `links.norm` against the Source's
        // `title_norm`, plus its aliases. Two halves rather than one `OR`, so
        // each joins through an index. `+s.type` keeps the path half on `documents_path_lower`: through
        // `documents_type` it compared every Clipping with every Source.
        let hit = path_hit("l");
        let opens = path_opens("s", "l");
        let mut st = self.conn.prepare(&format!(
            "SELECT * FROM (SELECT {SUMMARY_COLS}, d.frontmatter, s.id AS src_id
             FROM documents d
             JOIN links l ON l.from_id = d.id AND l.property = 'source' AND l.kind = 'prose'
             JOIN documents s ON +s.type = 'source' AND {opens}
             WHERE d.type = 'clipping'
             UNION ALL
             SELECT {SUMMARY_COLS}, d.frontmatter, s.id AS src_id
             FROM documents d
             JOIN links l ON l.from_id = d.id AND l.property = 'source' AND l.kind = 'prose'
             JOIN documents s ON s.type = 'source'
               AND (s.title_norm = l.norm
                    OR EXISTS (SELECT 1 FROM aliases a WHERE a.doc_id = s.id AND a.norm = l.norm))
             WHERE d.type = 'clipping' AND NOT {hit})
             ORDER BY mtime DESC"
        ))?;
        let rows: Vec<(DocSummary, String, String)> = st
            .query_map([], |r| {
                Ok((row_summary(r)?, r.get("frontmatter")?, r.get("src_id")?))
            })?
            .collect::<rusqlite::Result<_>>()?;
        // A Source's own Clippings plus everything kept from its parts.
        let wanted: Option<HashSet<String>> = match source_id {
            Some(id) => {
                let mut set: HashSet<String> = HashSet::new();
                set.insert(id.to_string());
                set.extend(self.source_descendants(id)?.into_iter().map(|d| d.id));
                Some(set)
            }
            None => None,
        };
        let mut out = Vec::new();
        let mut seen = HashSet::new();
        for (doc, fm, sid) in rows {
            // One row per Clipping: a Source named by both its title and an
            // alias would otherwise join twice.
            if !seen.insert(doc.id.clone()) {
                continue;
            }
            if wanted.as_ref().is_some_and(|w| !w.contains(&sid)) {
                continue;
            }
            let source = match self.get(&sid)? {
                Some(s) => s,
                None => continue,
            };
            let locator = fm_text(&fm, "locator");
            out.push(TrailEntry {
                doc,
                source,
                locator,
            });
        }
        Ok(out)
    }

    /// The Tags on each of `ids`, for filtering a list the caller already has.
    pub fn tags_of(&self, ids: &[String]) -> Result<HashMap<String, Vec<String>>> {
        if ids.is_empty() {
            return Ok(HashMap::new());
        }
        let ph = Self::placeholders(ids.len());
        let mut st = self.conn.prepare(&format!(
            "SELECT doc_id, tag FROM tags WHERE doc_id IN ({ph}) ORDER BY doc_id, tag"
        ))?;
        let args: Vec<&dyn rusqlite::ToSql> =
            ids.iter().map(|i| i as &dyn rusqlite::ToSql).collect();
        let rows = st.query_map(args.as_slice(), |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
        })?;
        let mut out: HashMap<String, Vec<String>> = HashMap::new();
        for row in rows {
            let (id, tag) = row?;
            let list = out.entry(id).or_default();
            // A Tag written both in the body and in frontmatter is one Tag.
            if !list.contains(&tag) {
                list.push(tag);
            }
        }
        Ok(out)
    }

    // ---- Containment (ADR 0023) -------------------------------------------

    /// Record a region's Border as just read (`None`: it has none, or none
    /// that can be read) and, when that changed it, recompute which Places
    /// lie inside. Returns whether it changed.
    pub fn set_region_border(
        &mut self,
        region: &str,
        polygons: Option<&[crate::border::Polygon]>,
    ) -> Result<bool> {
        let json = polygons.map(serde_json::to_string).transpose()?;
        if self.recorded_border(region)? == json {
            return Ok(false);
        }
        let inside = polygons
            .map(|p| self.places_inside(region, p))
            .transpose()?
            .unwrap_or_default();
        let tx = self.conn.transaction()?;
        replace_region(&tx, region, json.as_deref(), &inside)?;
        tx.commit()?;
        Ok(true)
    }

    /// A region's Border as last recorded, as JSON.
    fn recorded_border(&self, region: &str) -> Result<Option<String>> {
        Ok(self
            .conn
            .query_row(
                "SELECT polygons FROM region_borders WHERE region = ?1",
                [region],
                |r| r.get(0),
            )
            .optional()?)
    }

    /// The Places with coordinates inside a Border, the region itself aside.
    fn places_inside(
        &self,
        region: &str,
        polygons: &[crate::border::Polygon],
    ) -> Result<Vec<String>> {
        Ok(self
            .place_points()?
            .into_iter()
            .filter(|(place, lat, lon)| {
                place != region && crate::border::contains(polygons, *lat, *lon)
            })
            .map(|(place, _, _)| place)
            .collect())
    }

    /// Recompute which regions one Place lies inside, from its coordinates
    /// and every Border on record. A Place without coordinates is in none.
    pub fn locate_place(&mut self, place: &str) -> Result<()> {
        let regions = match self.place_point(place)? {
            Some((lat, lon)) => self
                .region_borders()?
                .into_iter()
                .filter(|(region, polygons)| {
                    region != place && crate::border::contains(polygons, lat, lon)
                })
                .map(|(region, _)| region)
                .collect(),
            None => Vec::new(),
        };
        let tx = self.conn.transaction()?;
        replace_place(&tx, place, &regions)?;
        tx.commit()?;
        Ok(())
    }

    /// One Place's coordinates, when it is a Place that has them.
    fn place_point(&self, place: &str) -> Result<Option<(f64, f64)>> {
        Ok(self
            .conn
            .query_row(
                "SELECT lat, lon FROM documents WHERE id = ?1 AND type = 'place' AND lat IS NOT NULL AND lon IS NOT NULL",
                [place],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?)
    }

    /// Every region with a Border on record.
    pub fn bordered_regions(&self) -> Result<Vec<String>> {
        self.strings("SELECT region FROM region_borders")
    }

    /// The single text column a query answers, row by row.
    fn strings(&self, sql: &str) -> Result<Vec<String>> {
        let mut st = self.conn.prepare(sql)?;
        let rows = st.query_map([], |r| r.get(0))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    fn region_borders(&self) -> Result<Vec<(String, Vec<crate::border::Polygon>)>> {
        let mut st = self
            .conn
            .prepare("SELECT region, polygons FROM region_borders")?;
        let rows: Vec<(String, String)> = st
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<rusqlite::Result<_>>()?;
        Ok(rows
            .into_iter()
            .filter_map(|(r, json)| Some((r, serde_json::from_str(&json).ok()?)))
            .collect())
    }

    fn place_points(&self) -> Result<Vec<(String, f64, f64)>> {
        let mut st = self.conn.prepare(
            "SELECT id, lat, lon FROM documents WHERE type = 'place' AND lat IS NOT NULL AND lon IS NOT NULL",
        )?;
        let rows = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Every Place inside a region's Border: the Map and the Timeline expand
    /// a chosen region to these (CONTEXT.md: Period).
    pub fn regions(&self) -> Result<Vec<RegionMember>> {
        let mut st = self.conn.prepare(
            "SELECT i.place, i.region FROM in_region i
             JOIN documents p ON p.id = i.place JOIN documents r ON r.id = i.region
             ORDER BY r.title_norm, p.title_norm",
        )?;
        let rows = st.query_map([], |r| {
            Ok(RegionMember {
                place: r.get(0)?,
                region: r.get(1)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// `(id, path, value)` for every document of a type that sets `name`.
    pub fn property_on(
        &self,
        doc_type: DocType,
        name: &str,
    ) -> Result<Vec<(String, String, Value)>> {
        let mut st = self.conn.prepare(
            "SELECT id, path, frontmatter FROM documents WHERE type = ?1 ORDER BY title_norm",
        )?;
        let rows: Vec<(String, String, String)> = st
            .query_map([doc_type.as_str()], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?))
            })?
            .collect::<rusqlite::Result<_>>()?;
        Ok(rows
            .into_iter()
            .filter_map(|(id, path, fm)| {
                let v: Value = serde_json::from_str(&fm).ok()?;
                let value = v.get(name).filter(|x| !x.is_null())?.clone();
                Some((id, path, value))
            })
            .collect())
    }

    pub fn unresolved(&self) -> Result<Vec<UnresolvedLink>> {
        let mut st = self
            .conn
            // Prose rows only. A board row's `target` is a document id, not
            // something the user wrote, and an id resolves to nothing — a card
            // on a Board is not a link pointing nowhere.
            .prepare(
                // A `border` names a `.geojson` file (ADR 0023), never a document.
                "SELECT target, COUNT(*) FROM links WHERE kind = 'prose' AND (property IS NULL OR property != 'border') GROUP BY norm ORDER BY 2 DESC",
            )?;
        let rows: Vec<(String, i64)> = st
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<rusqlite::Result<_>>()?;
        let mut out = Vec::new();
        for (target, count) in rows {
            if self.resolve(&target)?.is_none() {
                out.push(UnresolvedLink {
                    target,
                    count: count as u32,
                });
            }
        }
        Ok(out)
    }

    pub fn verse_count_in_index(&self) -> Result<u32> {
        Ok(self
            .conn
            .query_row("SELECT COUNT(*) FROM mentions", [], |r| r.get::<_, i64>(0))?
            as u32)
    }

    pub fn document_count(&self) -> Result<u32> {
        Ok(self
            .conn
            .query_row("SELECT COUNT(*) FROM documents", [], |r| r.get::<_, i64>(0))?
            as u32)
    }

    /// Every verse this document's Passages cite, canonical order: a cited
    /// Chapter is each of its verses.
    pub fn cited_verses(&self, id: &str) -> Result<Vec<VerseId>> {
        let mut st = self.conn.prepare(
            "SELECT DISTINCT verse_id FROM mentions WHERE doc_id = ?1 ORDER BY verse_id",
        )?;
        let verses = st
            .query_map([id], |r| r.get::<_, i64>(0))?
            .map(|v| v.map(|v| VerseId(v as u32)))
            .collect::<rusqlite::Result<_>>()?;
        Ok(verses)
    }
    /// Which of these verses a document cites, as Coverage counts them
    /// ([`Self::verse_coverage`]), in one read.
    pub fn cited_among(&self, verses: &[VerseId]) -> Result<HashSet<VerseId>> {
        let ids = serde_json::to_string(&verses.iter().map(|v| v.0).collect::<Vec<_>>())?;
        let mut st = self.conn.prepare(
            "SELECT DISTINCT verse_id FROM mentions WHERE verse_id IN (SELECT value FROM json_each(?1))",
        )?;
        let cited = st
            .query_map([ids], |r| r.get::<_, i64>(0))?
            .map(|v| v.map(|v| VerseId(v as u32)))
            .collect::<rusqlite::Result<_>>()?;
        Ok(cited)
    }
    pub fn first_verse_of(&self, id: &str) -> Result<Option<VerseId>> {
        Ok(self
            .conn
            .query_row(
                "SELECT MIN(verse_id) FROM mentions WHERE doc_id = ?1",
                [id],
                |r| r.get::<_, Option<i64>>(0),
            )?
            .map(|v| VerseId(v as u32)))
    }

    /// Documents whose prose writes this document's name without linking it
    /// (ADR 0011).
    ///
    /// FTS narrows the vault to the documents that contain the word at all,
    /// then each of those is matched properly to find the real offsets: the
    /// FTS tokeniser is close enough to pick candidates and too loose to be
    /// trusted for "is this genuinely an unlinked mention".
    ///
    /// Documents that already Mention this one are absent entirely, so an
    /// Unlinked mention and a Backlink are never the same document. Most
    /// recently edited first, since that is the material being worked on.
    pub fn unlinked_mentions(&self, id: &str, limit: usize) -> Result<UnlinkedMentions> {
        let doc = match self.get(id)? {
            Some(d) => d,
            None => return Ok(UnlinkedMentions::default()),
        };
        if !doc.doc_type.is_linkable_target() {
            return Ok(UnlinkedMentions::default());
        }
        let mut names = vec![doc.title.clone()];
        names.extend(self.aliases_of(id)?);
        names.retain(|n| !n.trim().is_empty());
        if names.is_empty() {
            return Ok(UnlinkedMentions::default());
        }
        // Documents already pointing here are out of scope by definition, and
        // so is this document itself.
        let linked = self.linking_docs(&doc)?;
        let matcher = unlinked::Matcher::new(&names);
        let mut hits: Vec<(i64, UnlinkedMention)> = Vec::new();
        let mut total = 0usize;
        let mut st = self.conn.prepare(&format!(
            "SELECT {SUMMARY_COLS}, f.body FROM docs_fts f JOIN documents d ON d.id = f.id
             WHERE docs_fts MATCH ?1 ORDER BY d.mtime DESC"
        ))?;
        let query = fts_any_phrase(&names);
        let rows = st.query_map(params![query], |r| {
            Ok((row_summary(r)?, r.get::<_, String>("body")?))
        })?;
        for row in rows {
            let (d, body) = row?;
            if d.id == id || linked.contains(&d.id) {
                continue;
            }
            // Offsets are into the body already, so its Sections start at 0.
            let mut sections: Option<(String, Sections)> = None;
            for occ in matcher.find(&body) {
                total += 1;
                if hits.len() < limit {
                    hits.push((
                        d.mtime,
                        UnlinkedMention {
                            doc: d.clone(),
                            start: occ.start,
                            end: occ.end,
                            matched: occ.matched,
                            excerpt: excerpt_at(&body, occ.start),
                            section: section_of(&mut sections, &d, &body, 0, occ.start),
                        },
                    ));
                }
            }
        }
        hits.sort_by(|a, b| {
            b.0.cmp(&a.0)
                .then(a.1.doc.title.cmp(&b.1.doc.title))
                .then(a.1.start.cmp(&b.1.start))
        });
        Ok(UnlinkedMentions {
            items: hits.into_iter().map(|(_, m)| m).collect(),
            total: total as u32,
        })
    }

    /// Ids of every document that already Mentions `doc`, by link, Tag or —
    /// for Scripture — a detected Passage.
    fn linking_docs(&self, doc: &DocSummary) -> Result<HashSet<String>> {
        let to = self.links_to(doc)?;
        let names = &to.names;
        let ph = Self::placeholders(names.len());
        let mut out = HashSet::new();
        for (sql, args) in [
            (
                format!("SELECT l.from_id FROM links l WHERE {}", to.sql("l")),
                to.args(),
            ),
            (
                format!("SELECT doc_id FROM tags WHERE norm IN ({ph})"),
                names.iter().map(|n| n as &dyn rusqlite::ToSql).collect(),
            ),
        ] {
            let mut st = self.conn.prepare(&sql)?;
            for r in st.query_map(args.as_slice(), |r| r.get::<_, String>(0))? {
                out.insert(r?);
            }
        }
        Ok(out)
    }

    /// Names in `body` that match a Topical Subject or Source and are not yet
    /// Mentions: the Linkable side of ADR 0011.
    ///
    /// `body` is the live editor text, which is why this takes a string rather
    /// than an id: the text being asked about has usually not been saved.
    /// Grouped one row per target, because the decision the writer is making
    /// is "should this document link to Barnabas", asked once.
    pub fn linkables(&self, exclude_id: &str, body: &str, limit: usize) -> Result<Vec<Linkable>> {
        let targets = self.linkable_targets(exclude_id)?;
        if targets.is_empty() {
            return Ok(vec![]);
        }
        let names: Vec<&str> = targets.iter().map(|(n, _)| n.as_str()).collect();
        let matcher = unlinked::Matcher::new(&names);
        let mut by_doc: HashMap<String, Linkable> = HashMap::new();
        // The name each row's first occurrence matched, title or Alias.
        let mut matched_name: HashMap<String, String> = HashMap::new();
        let mut order: Vec<String> = Vec::new();
        for occ in matcher.find(body) {
            let (name, doc) = &targets[occ.name_index];
            let e = by_doc.entry(doc.id.clone()).or_insert_with(|| {
                order.push(doc.id.clone());
                matched_name.insert(doc.id.clone(), name.clone());
                Linkable {
                    doc: doc.clone(),
                    count: 0,
                    start: occ.start,
                    end: occ.end,
                    matched: occ.matched.clone(),
                    ambiguous: vec![],
                }
            });
            e.count += 1;
        }
        // A target the writer has already linked anywhere in this document is
        // done with: the decision "should this document link to Barnabas" was
        // made, and asking again for every later mention turns one choice into
        // a chore (ADR 0011). Obsidian's convention is the same — link the
        // first mention, leave the rest as prose.
        let mut linked: HashSet<String> = HashSet::new();
        for t in unlinked::link_targets(body) {
            if let Some(d) = self.resolve(&t)? {
                linked.insert(d.id);
            }
        }
        let mut out: Vec<Linkable> = order
            .into_iter()
            .filter(|id| !linked.contains(id))
            .filter_map(|id| by_doc.remove(&id))
            .collect();
        out.sort_by_key(|a| a.start);
        out.truncate(limit);
        // Only now, for the few rows that survive, ask whether the name is
        // shared: the app must never pick between two documents of the same
        // name on the user's behalf. Shared is the written name carried by
        // another page as its title or an Alias (two Antiochs picked from the
        // Bible places both answer to "Antioch", PLAN §43), or the target's
        // own title carried by another page, which a `[[Title]]` could reach.
        for l in &mut out {
            let name = matched_name.get(&l.doc.id).unwrap_or(&l.doc.title);
            let mut same = self.docs_named(name)?;
            for d in self.docs_titled(&l.doc.title)? {
                if !same.iter().any(|x| x.id == d.id) {
                    same.push(d);
                }
            }
            if same.len() > 1 {
                same.sort_by(|a, b| a.path.cmp(&b.path));
                l.ambiguous = same;
            }
        }
        Ok(out)
    }

    /// Which of `names` some page carries as its title or an Alias, as
    /// [`norm`] writes them, in one read.
    pub fn held_names(&self, names: &[&str]) -> Result<HashSet<String>> {
        let norms: Vec<String> = names.iter().map(|n| norm(n)).collect();
        let json = serde_json::to_string(&norms)?;
        let mut st = self.conn.prepare(
            "SELECT value FROM json_each(?1) WHERE value IN (SELECT title_norm FROM documents) \
             OR value IN (SELECT norm FROM aliases)",
        )?;
        let held = st
            .query_map([json], |r| r.get::<_, String>(0))?
            .collect::<rusqlite::Result<_>>()?;
        Ok(held)
    }

    /// Every document whose title or one of whose Aliases is `name`, by path.
    fn docs_named(&self, name: &str) -> Result<Vec<DocSummary>> {
        let mut st = self.conn.prepare(&format!(
            "SELECT {SUMMARY_COLS} FROM documents d WHERE d.title_norm = ?1 \
             OR d.id IN (SELECT a.doc_id FROM aliases a WHERE a.norm = ?1) ORDER BY d.path"
        ))?;
        let rows = st.query_map([norm(name)], row_summary)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Every name that may be offered as a Linkable, paired with its document.
    /// One row per name, so a document with aliases appears several times.
    fn linkable_targets(&self, exclude_id: &str) -> Result<Vec<(String, DocSummary)>> {
        let mut out = Vec::new();
        let mut st = self.conn.prepare(&format!(
            "SELECT {SUMMARY_COLS} FROM documents d WHERE d.id != ?1"
        ))?;
        let rows = st.query_map([exclude_id], row_summary)?;
        for r in rows {
            let d = r?;
            if !d.doc_type.is_linkable_target() || d.title.trim().is_empty() {
                continue;
            }
            for name in std::iter::once(d.title.clone()).chain(self.aliases_of(&d.id)?) {
                if !name.trim().is_empty() {
                    out.push((name, d.clone()));
                }
            }
        }
        Ok(out)
    }

    /// Every document carrying `title`, for telling an ambiguous name apart.
    fn docs_titled(&self, title: &str) -> Result<Vec<DocSummary>> {
        let mut st = self.conn.prepare(&format!(
            "SELECT {SUMMARY_COLS} FROM documents d WHERE d.title_norm = ?1 ORDER BY d.path"
        ))?;
        let rows = st.query_map([norm(title)], row_summary)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Titles shared by more than one document.
    ///
    /// `resolve()` sends such a title to the shortest path and says nothing,
    /// which is tolerable for a link the user typed and not for one the app
    /// offers to insert. Surfaced beside unresolved links so the user can fix
    /// the collision rather than discover it through a wrong link.
    pub fn ambiguous_titles(&self) -> Result<Vec<AmbiguousTitle>> {
        let mut st = self
            .conn
            .prepare("SELECT title_norm FROM documents GROUP BY title_norm HAVING COUNT(*) > 1")?;
        let norms: Vec<String> = st
            .query_map([], |r| r.get::<_, String>(0))?
            .collect::<rusqlite::Result<_>>()?;
        let mut out = Vec::new();
        for n in norms {
            let docs = self.docs_titled(&n)?;
            if let Some(first) = docs.first() {
                out.push(AmbiguousTitle {
                    title: first.title.clone(),
                    docs,
                });
            }
        }
        out.sort_by(|a, b| natural_cmp(&a.title, &b.title));
        Ok(out)
    }
}

/// The facts search reads for a document apart from its text, as
/// `(kept_at, translators)`: an Artifact's Kept at and a Translation's
/// translators, and nothing for any other type, whose Properties of those
/// names are not those facts.
fn searched_facts(ty: DocType, fm: &Map<String, Value>) -> (String, String) {
    match ty {
        DocType::Artifact => (crate::artifact::kept_at(fm), String::new()),
        DocType::Translation => (String::new(), crate::translators::searched(fm)),
        _ => (String::new(), String::new()),
    }
}

/// An FTS query matching any of `names`, each as a phrase.
///
/// Phrases, not bare terms, so a multi-word name narrows on the whole name
/// rather than on every document containing either word.
fn fts_any_phrase(names: &[String]) -> String {
    names
        .iter()
        .map(|n| {
            let cleaned: String = n
                .chars()
                .map(|c| if c.is_alphanumeric() { c } else { ' ' })
                .collect();
            format!(
                "\"{}\"",
                cleaned.split_whitespace().collect::<Vec<_>>().join(" ")
            )
        })
        .filter(|q| q.len() > 2)
        .collect::<Vec<_>>()
        .join(" OR ")
}

/// "p. 3" < "p. 12"; "14:32" < "1:02:00" is not handled, but digits sort numerically.
pub fn natural_cmp(a: &str, b: &str) -> std::cmp::Ordering {
    let mut ai = a.chars().peekable();
    let mut bi = b.chars().peekable();
    loop {
        match (ai.peek().copied(), bi.peek().copied()) {
            (None, None) => return std::cmp::Ordering::Equal,
            (None, _) => return std::cmp::Ordering::Less,
            (_, None) => return std::cmp::Ordering::Greater,
            (Some(x), Some(y)) if x.is_ascii_digit() && y.is_ascii_digit() => {
                let mut na = 0u64;
                while let Some(c) = ai.peek().copied().filter(|c| c.is_ascii_digit()) {
                    na = na * 10 + c.to_digit(10).unwrap() as u64;
                    ai.next();
                }
                let mut nb = 0u64;
                while let Some(c) = bi.peek().copied().filter(|c| c.is_ascii_digit()) {
                    nb = nb * 10 + c.to_digit(10).unwrap() as u64;
                    bi.next();
                }
                if na != nb {
                    return na.cmp(&nb);
                }
            }
            (Some(x), Some(y)) => {
                let (lx, ly) = (
                    x.to_lowercase().next().unwrap(),
                    y.to_lowercase().next().unwrap(),
                );
                if lx != ly {
                    return lx.cmp(&ly);
                }
                ai.next();
                bi.next();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::document;

    /// ADR 0013: a Clipping names itself on the Graph with its own words, cut
    /// to something drawable rather than laid across its neighbours.
    #[test]
    fn a_long_label_is_cut_on_a_word_boundary_for_the_graph() {
        let summary = |label: &str| DocSummary {
            id: "x".into(),
            path: "Clippings/x.md".into(),
            title: "x".into(),
            label: label.into(),
            doc_type: DocType::Clipping,
            mtime: 0,
            book: None,
            chapter: None,
            verse: None,
            lat: None,
            lon: None,
            first_verse: None,
            start: None,
            end: None,
            artifact_kind: None,
        };
        // Short enough to draw: left exactly as it is, with no ellipsis.
        assert_eq!(graph_label(&summary("Endurance")), "Endurance");
        let long = graph_label(&summary(
            "Endurance is not merely putting up with a trial; it is remaining steadfast.",
        ));
        assert!(long.ends_with('…'), "got {long}");
        assert!(long.chars().count() <= GRAPH_LABEL_CHARS + 1, "got {long}");
        // Cut between words, so the tail is not half a word.
        assert_eq!(long, "Endurance is not merely putting up with…");
        // A single unbroken run has no boundary to cut on, and is still cut.
        let unbroken = graph_label(&summary(&"a".repeat(80)));
        assert_eq!(unbroken.chars().count(), GRAPH_LABEL_CHARS + 1);
    }

    /// ADR 0013: the Clippings view's one query, and the Source Hub's section.
    #[test]
    fn clippings_carry_their_citation_and_narrow_to_one_source() {
        let idx = idx_with(&[
            (
                "s1",
                "Sources/keep enduring with joy.md",
                "---\ntype: source\ntitle: Keep Enduring with Joy\nparent: \"[[The Watchtower]]\"\n---\n",
            ),
            (
                "s2",
                "Sources/the watchtower.md",
                "---\ntype: source\ntitle: The Watchtower\n---\n",
            ),
            (
                "c1",
                "Clippings/keep enduring with joy par. 12 2026-08-05 20.10.md",
                "---\ntype: clipping\nsource: \"[[Keep Enduring with Joy]]\"\nlocator: \"par. 12\"\n---\n> Endurance is remaining steadfast.",
            ),
            (
                "c2",
                "Clippings/the watchtower p. 3 2026-08-06 09.00.md",
                "---\ntype: clipping\nsource: \"[[The Watchtower]]\"\n---\n> Another borrowed line.",
            ),
            // A Note citing a Source is not a Clipping and never appears here.
            (
                "n1",
                "Notes/on endurance.md",
                "---\ntype: note\nsource: \"[[Keep Enduring with Joy]]\"\n---\nMy own thinking.",
            ),
        ]);

        let all = idx.clippings(None).unwrap();
        assert_eq!(all.len(), 2, "only Clippings, never the Note");
        let c1 = all.iter().find(|e| e.doc.id == "c1").unwrap();
        assert_eq!(c1.source.title, "Keep Enduring with Joy");
        assert_eq!(c1.locator.as_deref(), Some("par. 12"));
        // The label is the quote, not the file's Citation-shaped name.
        assert_eq!(c1.doc.label, "Endurance is remaining steadfast.");
        // A Locator is optional.
        let c2 = all.iter().find(|e| e.doc.id == "c2").unwrap();
        assert_eq!(c2.locator, None);

        let one = idx.clippings(Some("s1")).unwrap();
        assert_eq!(one.len(), 1);
        assert_eq!(one[0].doc.id, "c1");

        // A parent Source gathers what was kept from its parts, the way the
        // reading trail does: "s2" is the periodical "s1" is an article in.
        let rolled = idx.clippings(Some("s2")).unwrap();
        let ids: HashSet<&str> = rolled.iter().map(|e| e.doc.id.as_str()).collect();
        assert_eq!(
            ids,
            HashSet::from(["c1", "c2"]),
            "the article's Clipping rolls up"
        );
    }

    /// Two Sources titled `title`, one per book (#323): "a" at
    /// `Sources/book a/<stem>.md`, "b" at `Sources/book b/<stem> 2.md`. A
    /// Clipping and a Note name "b" by a path link, a Clipping names "a" by
    /// one, a Note names `[[title]]` plainly, and a Composition draws on "b".
    fn same_titled(title: &str, stem: &str) -> Index {
        let to_a = format!("[[Sources/book a/{stem}|{title}]]");
        let to_b = format!("[[Sources/book b/{stem} 2|{title}]]");
        idx_with(&[
            ("a", &format!("Sources/book a/{stem}.md"), &format!("---\ntype: source\ntitle: \"{title}\"\n---\n")),
            ("b", &format!("Sources/book b/{stem} 2.md"), &format!("---\ntype: source\ntitle: \"{title}\"\n---\n")),
            ("clip_a", "Clippings/a p. 1.md", &format!("---\ntype: clipping\nsource: \"{to_a}\"\n---\n> From the first.")),
            ("clip_b", "Clippings/b p. 4.md", &format!("---\ntype: clipping\nsource: \"{to_b}\"\nlocator: \"p. 4\"\n---\n> From the second.")),
            ("note_b", "Notes/on b.md", &format!("Reading {to_b} today.")),
            ("plain", "Notes/plain.md", &format!("See [[{title}]].")),
            ("comp", "Compositions/talk.md", &format!("---\ntype: composition\nsources: [\"{to_b}\"]\n---\nBody")),
        ])
    }

    fn ids<'a>(it: impl Iterator<Item = &'a DocSummary>) -> HashSet<String> {
        it.map(|d| d.id.clone()).collect()
    }

    fn set(xs: &[&str]) -> HashSet<String> {
        xs.iter().map(|x| x.to_string()).collect()
    }

    /// #323: a path link counts for the document it opens, and only that one.
    #[test]
    fn a_path_link_counts_for_the_document_it_opens() {
        for (title, stem) in [
            ("Introduction", "introduction"),
            ("Insight: Ephesus", "insight ephesus"),
        ] {
            let idx = same_titled(title, stem);
            let clips = |s| ids(idx.clippings(Some(s)).unwrap().iter().map(|e| &e.doc));
            assert_eq!(clips("b"), set(&["clip_b"]), "{title}");
            assert_eq!(clips("a"), set(&["clip_a"]), "{title}");
            let all = idx.clippings(None).unwrap();
            assert_eq!(all.len(), 2, "{title}: each Clipping once");
            let trail = |s| ids(idx.source_trail(s).unwrap().iter().map(|e| &e.doc));
            assert_eq!(
                trail("b"),
                set(&["clip_b", "note_b", "comp", "plain"]),
                "{title}"
            );
            assert_eq!(trail("a"), set(&["clip_a", "plain"]), "{title}");
            let back = |s| ids(idx.backlinks(s, Lang::En).unwrap().iter().map(|b| &b.doc));
            assert_eq!(
                back("b"),
                set(&["clip_b", "note_b", "comp", "plain"]),
                "{title}"
            );
            assert_eq!(back("a"), set(&["clip_a", "plain"]), "{title}");
            assert_eq!(idx.backlink_count("b").unwrap(), 4, "{title}");
            assert_eq!(idx.backlink_count("a").unwrap(), 2, "{title}");
            // A Composition drawing on "b" gets what cites "b", not "a".
            let c = idx.candidates("comp", Lang::En, 50).unwrap();
            assert_eq!(
                ids(c.items.iter().map(|x| &x.doc)),
                set(&["clip_b", "note_b", "plain"]),
                "{title}"
            );
        }
    }

    /// #323: a plain `[[Title]]` is read as before, also with a shared title.
    #[test]
    fn a_plain_link_to_a_shared_title_reads_as_before() {
        let idx = same_titled("Introduction", "introduction");
        assert_eq!(idx.resolve("Introduction").unwrap().unwrap().id, "a");
        for s in ["a", "b"] {
            let back = idx.backlinks(s, Lang::En).unwrap();
            assert!(back.iter().any(|b| b.doc.id == "plain"), "{s}");
        }
    }

    fn idx_with(docs: &[(&str, &str, &str)]) -> Index {
        let mut idx = Index::in_memory().unwrap();
        for (id, path, text) in docs {
            let parsed = document::parse(path, text);
            idx.upsert(
                id,
                path,
                1,
                text,
                &parsed,
                &["start", "end", "born", "died", "anointed"],
            )
            .unwrap();
        }
        idx
    }

    /// A Journey whose route exercises every Stop status, plus a Place visited
    /// twice so the repeat-visit case (ADR 0010) is covered.
    fn journey_vault() -> Vec<(&'static str, &'static str, &'static str)> {
        vec![
            (
                "a",
                "Places/antioch.md",
                "---
type: place
title: Antioch
lat: 36.2
lon: 36.16
---
",
            ),
            (
                "e",
                "Places/ephesus.md",
                "---
type: place
title: Ephesus
lat: 37.9391
lon: 27.3407
---
",
            ),
            // A Place the user made but never located: real, not drawable.
            (
                "d",
                "Places/derbe.md",
                "---
type: place
title: Derbe
---
",
            ),
            // Not a Place at all.
            (
                "p",
                "Characters/paul.md",
                "---
type: character
title: Paul
---
",
            ),
            (
                "j",
                "Journeys/second missionary journey.md",
                "---
type: journey
title: Second missionary journey
start: c. 49 CE
end: c. 52 CE
places: [\"[[Antioch]]\", \"[[Derbe]]\", \"[[Ephesus]]\", \"[[Nowhere]]\", \"[[Paul]]\", \"[[Antioch]]\"]
characters: [\"[[Paul]]\", \"[[Nobody]]\", \"[[Ephesus]]\", \"[[Paul]]\"]
---
",
            ),
        ]
    }

    #[test]
    fn journeys_keep_route_order_and_report_every_stop() {
        let idx = idx_with(&journey_vault());
        let journeys = idx.journeys().unwrap();
        assert_eq!(journeys.len(), 1);
        let j = &journeys[0];
        assert_eq!(j.doc.title, "Second missionary journey");

        // Travel order, exactly as written — not alphabetical, not by id.
        let names: Vec<&str> = j.stops.iter().map(|s| s.target.as_str()).collect();
        assert_eq!(
            names,
            vec!["Antioch", "Derbe", "Ephesus", "Nowhere", "Paul", "Antioch"]
        );

        let statuses: Vec<StopStatus> = j.stops.iter().map(|s| s.status).collect();
        assert_eq!(
            statuses,
            vec![
                StopStatus::Ok,
                StopStatus::NoCoords,
                StopStatus::Ok,
                StopStatus::Unresolved,
                StopStatus::NotAPlace,
                StopStatus::Ok,
            ]
        );

        // An unresolved Stop still names what the user wrote.
        assert!(j.stops[3].doc.is_none());
        // A Place visited twice is the same document at two positions.
        assert_eq!(
            j.stops[0].doc.as_ref().unwrap().id,
            j.stops[5].doc.as_ref().unwrap().id
        );
    }

    #[test]
    fn a_journey_names_its_characters_by_id_once_each() {
        // The follow panel puts the Events naming them first (spec #544): only
        // links that resolve to a Character count, each once, in written order.
        let idx = idx_with(&journey_vault());
        let j = &idx.journeys().unwrap()[0];
        assert_eq!(j.characters, vec!["p".to_string()]);
    }

    #[test]
    fn journey_route_order_survives_a_reindex() {
        // The order is `links.rowid`, so re-indexing the Journey (an edit, an
        // external change, a rebuild) must not reverse or shuffle the route.
        let docs = journey_vault();
        let mut idx = idx_with(&docs);
        let before: Vec<String> = idx.journeys().unwrap()[0]
            .stops
            .iter()
            .map(|s| s.target.clone())
            .collect();

        let (id, path, text) = docs.iter().find(|(id, _, _)| *id == "j").unwrap();
        let parsed = document::parse(path, text);
        idx.upsert(id, path, 2, text, &parsed, &["start", "end"])
            .unwrap();

        let after: Vec<String> = idx.journeys().unwrap()[0]
            .stops
            .iter()
            .map(|s| s.target.clone())
            .collect();
        assert_eq!(before, after, "route order survives a re-index");
    }

    #[test]
    fn place_facts_reach_books_through_the_documents_that_link_to_a_place() {
        let idx = idx_with(&[
            (
                "e",
                "Places/ephesus.md",
                "---
type: place
title: Ephesus
lat: 37.9391
lon: 27.3407
tags: [travel, Travel]
---
",
            ),
            (
                "b",
                "Places/babylon.md",
                "---
type: place
title: Babylon
lat: 32.5
lon: 44.4
---
",
            ),
            // Links to Ephesus and cites Acts 20:31, so Ephesus reaches book 44.
            (
                "n1",
                "Notes/paul at ephesus.md",
                "---
type: note
---
[[Ephesus]] — Paul spent three years here (Ac 20:31).
",
            ),
            // A second document, citing Revelation 2:1: Ephesus reaches book 66
            // too, and its mention count rises to two.
            (
                "n2",
                "Notes/letters.md",
                "---
type: note
---
To the congregation in [[Ephesus]] (Re 2:1).
",
            ),
        ]);
        let facts = idx.place_facts().unwrap();
        let by = |id: &str| facts.iter().find(|f| f.doc == id).unwrap().clone();

        let e = by("e");
        assert_eq!(e.books, vec![44, 66], "Acts and Revelation, through citers");
        assert_eq!(e.mentions, 2);
        // Deduplicated by norm: "travel" and "Travel" offer one chip.
        assert_eq!(e.tags.len(), 1, "tags deduplicated by norm: {:?}", e.tags);

        // A Place nothing links to is still returned, with empty facts, so the
        // UI can tell it apart from a Place that was never indexed.
        let b = by("b");
        assert!(b.books.is_empty());
        assert_eq!(b.mentions, 0);
        assert!(b.tags.is_empty());
    }

    #[test]
    fn a_document_linking_a_place_by_name_and_alias_counts_once() {
        let idx = idx_with(&[
            (
                "j",
                "Places/jerusalem.md",
                "---\ntype: place\ntitle: Jerusalem\naliases: [Zion]\n---\n",
            ),
            (
                "n",
                "Notes/n.md",
                "---\ntype: note\n---\n[[Jerusalem]] and [[Zion]] (Ps 48:2, Ac 20:31).\n",
            ),
            (
                "m",
                "Notes/m.md",
                "---\ntype: note\n---\n[[zion]] again (Ps 48:2).\n",
            ),
        ]);
        let facts = idx.place_facts().unwrap();
        let j = facts.iter().find(|f| f.doc == "j").unwrap();
        assert_eq!(j.mentions, 2, "two documents, however many names each uses");
        assert_eq!(j.books, vec![19, 44]);
    }

    #[test]
    fn a_path_link_counts_for_the_place_it_opens_alone() {
        // #323: two Places share a title; a path link names one of them.
        let idx = idx_with(&[
            (
                "a1",
                "Places/antioch.md",
                "---\ntype: place\ntitle: Antioch\n---\n",
            ),
            (
                "a2",
                "Places/antioch 2.md",
                "---\ntype: place\ntitle: Antioch\n---\n",
            ),
            (
                "n",
                "Notes/n.md",
                "---\ntype: note\n---\n[[Places/antioch 2|Antioch]] (Ac 11:26).\n",
            ),
            (
                "m",
                "Notes/m.md",
                "---\ntype: note\n---\n[[Places/antioch|Antioch]] (Ga 2:11).\n",
            ),
            (
                "p",
                "Notes/p.md",
                "---\ntype: note\n---\n[[Places/Antioch.md]] (Ac 13:1).\n",
            ),
        ]);
        let facts = idx.place_facts().unwrap();
        let by = |id: &str| facts.iter().find(|f| f.doc == id).unwrap();
        assert_eq!(by("a1").mentions, 2, "m and p open the first");
        assert_eq!(by("a1").books, vec![44, 48]);
        assert_eq!(by("a2").mentions, 1, "n opens the second");
        assert_eq!(by("a2").books, vec![44]);
    }

    #[test]
    fn place_facts_look_links_up_by_norm() {
        // #59: the query once scanned every link for every Place.
        let idx = Index::in_memory().unwrap();
        let mut st = idx
            .conn
            .prepare(&format!(
                "EXPLAIN QUERY PLAN {} SELECT place, COUNT(*) FROM linkers GROUP BY place",
                place_linkers_sql()
            ))
            .unwrap();
        let plan: Vec<String> = st
            .query_map(["[]"], |r| r.get::<_, String>(3))
            .unwrap()
            .map(|r| r.unwrap())
            .collect();
        // Both halves, the name links and the path links (#323).
        let on_links: Vec<&String> = plan.iter().filter(|l| l.contains(" l ")).collect();
        assert_eq!(on_links.len(), 2, "{plan:#?}");
        assert!(
            on_links.iter().all(|l| l.contains("links_norm")),
            "{plan:#?}"
        );
    }

    #[test]
    fn place_facts_carry_the_kind_as_written() {
        let idx = idx_with(&[
            (
                "s",
                "Places/sinai.md",
                "---\ntype: place\ntitle: Sinai\nkind: mountain\n---\n",
            ),
            // A kind the app has never heard of is carried, not dropped: the
            // Map draws it with the plain pin or a custom kind's glyph.
            (
                "o",
                "Places/oasis.md",
                "---\ntype: place\ntitle: Elim\nkind: oasis\n---\n",
            ),
            (
                "n",
                "Places/none.md",
                "---\ntype: place\ntitle: Troas\nkind: \"\"\n---\n",
            ),
        ]);
        let facts = idx.place_facts().unwrap();
        let kind = |id: &str| facts.iter().find(|f| f.doc == id).unwrap().kind.clone();
        assert_eq!(kind("s").as_deref(), Some("mountain"));
        assert_eq!(kind("o").as_deref(), Some("oasis"));
        assert_eq!(kind("n"), None, "an empty kind is unset");
    }

    #[test]
    fn places_of_a_chapter_or_a_book_come_from_the_documents_citing_it() {
        let idx = idx_with(&[
            (
                "ph",
                "Places/philippi.md",
                "---\ntype: place\ntitle: Philippi\naliases: [Philippoi]\n---\n",
            ),
            (
                "ly",
                "Places/lystra.md",
                "---\ntype: place\ntitle: Lystra\n---\n",
            ),
            (
                "an",
                "Places/antioch.md",
                "---\ntype: place\ntitle: Antioch\n---\n",
            ),
            (
                "ro",
                "Places/rome.md",
                "---\ntype: place\ntitle: Rome\n---\n",
            ),
            (
                "co",
                "Places/corinth.md",
                "---\ntype: place\ntitle: Corinth\n---\n",
            ),
            // Philippi by its Alias, citing Acts 16.
            (
                "n1",
                "Notes/n1.md",
                "---\ntype: note\n---\nAt [[Philippoi]] (Ac 16:12).\n",
            ),
            // A range over two Chapters counts for both.
            (
                "n2",
                "Notes/n2.md",
                "---\ntype: note\n---\n[[Lystra]] (Ac 14:8-15:2).\n",
            ),
            // The whole Book counts for Acts, not for a Chapter of it.
            (
                "n3",
                "Notes/n3.md",
                "---\ntype: note\n---\n[[Rome]] (Acts 1-28).\n",
            ),
            // Another Book.
            (
                "n4",
                "Notes/n4.md",
                "---\ntype: note\n---\n[[Corinth]] (1Co 1:2).\n",
            ),
            // Cites Acts 16 but names no Place: adds nothing.
            (
                "n5",
                "Notes/n5.md",
                "---\ntype: note\n---\nLydia (Ac 16:14).\n",
            ),
        ]);
        let of = |chapter: Option<u16>| idx.places_citing(44, chapter).unwrap();
        assert_eq!(of(Some(16)), vec!["ph"], "Philippi, by its Alias");
        assert_eq!(of(Some(14)), vec!["ly"]);
        assert_eq!(of(Some(15)), vec!["ly"], "a range counts for both Chapters");
        assert!(of(Some(20)).is_empty(), "the whole Book is no Chapter's");
        assert_eq!(
            of(None),
            vec!["ly", "ph", "ro"],
            "the Book: every citer, by Place title"
        );
        assert_eq!(idx.places_citing(46, None).unwrap(), vec!["co"]);
        assert!(idx.places_citing(45, None).unwrap().is_empty());
    }

    #[test]
    fn places_citing_a_one_chapter_book_count_the_whole_book_for_its_chapter() {
        let idx = idx_with(&[
            (
                "c",
                "Places/corinth.md",
                "---\ntype: place\ntitle: Corinth\n---\n",
            ),
            ("j", "Notes/j.md", "---\ntype: note\n---\nAt [[Corinth]].\n"),
        ]);
        // The Note cites Jude as a whole: in a Book of one Chapter, that Chapter.
        idx.conn
            .execute(
                "INSERT INTO mentions(doc_id, verse_id, book, chapter, verse, p_start_ch, p_start_v, p_end_ch, p_end_v, start, end, inferred) \
                 VALUES('j', 0, 65, 1, 1, 1, NULL, 1, NULL, 0, 0, 0)",
                [],
            )
            .unwrap();
        assert_eq!(idx.places_citing(65, Some(1)).unwrap(), vec!["c"]);
        assert_eq!(idx.places_citing(65, None).unwrap(), vec!["c"]);
    }

    #[test]
    fn places_citing_a_chapter_ignore_board_refs() {
        let idx = idx_with(&[
            (
                "c",
                "Places/corinth.md",
                "---\ntype: place\ntitle: Corinth\n---\n",
            ),
            ("t", "Notes/t.md", "---\ntype: note\n---\n(Ac 18:1)\n"),
        ]);
        // A Board ref to Corinth from a document citing Acts 18 (PLAN §17.6).
        idx.conn
            .execute(
                "INSERT INTO links(from_id, target, norm, alias, embed, start, end, property, kind) \
                 VALUES('t', 'Corinth', 'corinth', NULL, 0, 0, 0, NULL, 'board')",
                [],
            )
            .unwrap();
        assert!(idx.places_citing(44, Some(18)).unwrap().is_empty());
        assert!(idx.places_citing(44, None).unwrap().is_empty());
    }

    #[test]
    fn place_facts_carry_how_sure_the_main_site_is() {
        let idx = idx_with(&[
            // The list's word: Mount Sinai's site is uncertain.
            (
                "s",
                "Places/sinai.md",
                "---\ntype: place\ntitle: Mount Sinai\nbible_place: abfba2a\nlat: 28.5397\nlon: 33.9733\n---\n",
            ),
            // The user's word over the list's.
            (
                "u",
                "Places/sinai2.md",
                "---\ntype: place\ntitle: Horeb\nbible_place: abfba2a\nlat: 28.5397\nlon: 33.9733\nsite_certainty: likely\n---\n",
            ),
            // Nobody says.
            ("n", "Places/none.md", "---\ntype: place\ntitle: Elim\n---\n"),
            // Well established, its other site a long shot: settled.
            (
                "c",
                "Places/capernaum.md",
                "---\ntype: place\ntitle: Capernaum\nbible_place: af2161c\nlat: 32.8811\nlon: 35.5750\n---\n",
            ),
        ]);
        let facts = idx.place_facts().unwrap();
        let of = |id: &str| facts.iter().find(|f| f.doc == id).unwrap().clone();
        let sure = |level, by_user| Some(crate::sites::SiteCertainty { level, by_user });
        use crate::sites::CertaintyLevel::*;
        assert_eq!(of("s").site_certainty, sure(Uncertain, false));
        assert!(!of("s").site_settled);
        assert_eq!(of("u").site_certainty, sure(Likely, true));
        assert_eq!(of("n").site_certainty, None);
        assert!(of("c").site_settled);
        assert_eq!(of("c").site_certainty, sure(WellEstablished, false));
    }

    #[test]
    fn place_facts_ignore_board_refs() {
        let mut idx = Index::in_memory().unwrap();
        let place = "---
type: place
title: Corinth
lat: 37.9
lon: 22.8
---
";
        let parsed = document::parse("Places/corinth.md", place);
        idx.upsert("c", "Places/corinth.md", 1, place, &parsed, &[])
            .unwrap();
        // A Board ref to Corinth, recorded with kind 'board' (PLAN §17.6).
        idx.conn
            .execute(
                "INSERT INTO links(from_id, target, norm, alias, embed, start, end, property, kind) \
                 VALUES('t', 'Corinth', 'corinth', NULL, 0, 0, 0, NULL, 'board')",
                [],
            )
            .unwrap();
        let facts = idx.place_facts().unwrap();
        let c = facts.iter().find(|f| f.doc == "c").unwrap();
        assert_eq!(
            c.mentions, 0,
            "material on a Board is not a claim about a Place"
        );
    }

    #[test]
    fn timeline_tags_covers_dated_documents_only() {
        let idx = idx_with(&[
            (
                "d",
                "Characters/David.md",
                "---
type: character
born: c. 1107 BCE
tags: [kings, Kings]
---
",
            ),
            (
                "p",
                "Characters/Paul.md",
                "---
type: character
born: 5 CE
tags: [apostles]
---
",
            ),
            // Tagged, but carries no Date: never a Lane, so never a chip.
            (
                "m",
                "Characters/Moses.md",
                "---
type: character
tags: [prophets]
---
",
            ),
            // Dated, but its Date does not parse, so it is off the Timeline too.
            (
                "f",
                "Events/Flood.md",
                "---
type: event
start: not a date
tags: [judgment]
---
",
            ),
        ]);
        let tags = idx.timeline_tags().unwrap();
        let pairs: Vec<(&str, &str)> = tags
            .iter()
            .map(|x| (x.doc.as_str(), x.tag.as_str()))
            .collect();
        // Two spellings of one Tag group by norm into a single pair, as `tags()` does.
        assert_eq!(pairs, vec![("p", "apostles"), ("d", "Kings")]);
    }

    #[test]
    fn doc_tags_covers_every_document_dated_or_not() {
        let idx = idx_with(&[
            (
                "d",
                "Characters/David.md",
                "---
type: character
born: c. 1107 BCE
tags: [kings, Kings]
---
",
            ),
            // Tagged and undated: the Map still offers its Tag.
            (
                "m",
                "Characters/Moses.md",
                "---
type: character
tags: [prophets]
---
",
            ),
            (
                "f",
                "Events/Flood.md",
                "---
type: event
start: not a date
tags: [judgment]
---
",
            ),
            ("n", "Notes/Untagged.md", "---\ntype: note\n---\n"),
        ]);
        let tags = idx.doc_tags().unwrap();
        let pairs: Vec<(&str, &str)> = tags
            .iter()
            .map(|x| (x.doc.as_str(), x.tag.as_str()))
            .collect();
        assert_eq!(
            pairs,
            vec![("f", "judgment"), ("d", "Kings"), ("m", "prophets")]
        );
    }

    #[test]
    fn dates_are_indexed_from_typed_properties() {
        let idx = idx_with(&[
            ("d", "Characters/David.md", "---\ntype: character\nborn: c. 1107 BCE\nanointed: c. 1077 BCE\ndied: 1037 BCE\nmodern_name: 33 CE\n---\n"),
            ("e", "Events/Exodus.md", "---\ntype: event\nstart: 1513 BCE\nplace: \"[[Egypt]]\"\ncharacters: [\"[[Moses]]\", \"[[David]]\"]\n---\n"),
            ("f", "Events/Flood.md", "---\ntype: event\nstart: 2370 BCE\nend: not a date\n---\n"),
            ("m", "Characters/Moses.md", "---\ntype: character\n---\n"),
        ]);
        // modern_name is not a Date-typed name, so "33 CE" there is ignored.
        let d = idx.dates_of("d").unwrap();
        let names: Vec<_> = d.iter().map(|x| x.name.as_str()).collect();
        assert_eq!(names, vec!["born", "anointed", "died"]);
        assert!(d.iter().all(|x| x.date.is_some()));
        assert_eq!(d[0].date.unwrap().certainty, Certainty::Approximate);
        assert_eq!(d[2].date.unwrap().certainty, Certainty::Exact);
        // Unparseable values are kept, flagged by a missing date, and off the Timeline.
        let f = idx.dates_of("f").unwrap();
        assert_eq!(f.len(), 2);
        assert!(f[1].date.is_none());
        assert_eq!(f[1].text, "not a date");
        let tl = idx.timeline().unwrap();
        let order: Vec<(&str, &str)> = tl
            .iter()
            .map(|x| (x.doc.id.as_str(), x.name.as_str()))
            .collect();
        assert_eq!(
            order,
            vec![
                ("f", "start"),
                ("e", "start"),
                ("d", "born"),
                ("d", "anointed"),
                ("d", "died")
            ]
        );
        // Events name their Characters and Place through link Properties.
        let ev: Vec<_> = idx
            .events_naming("m")
            .unwrap()
            .into_iter()
            .map(|x| x.id)
            .collect();
        assert_eq!(ev, vec!["e"]);
        let ev: Vec<_> = idx
            .events_naming("d")
            .unwrap()
            .into_iter()
            .map(|x| x.id)
            .collect();
        assert_eq!(ev, vec!["e"]);
        // Egypt has no page, so only the resolved links remain.
        let links = idx.event_links().unwrap();
        assert_eq!(
            links,
            vec![
                EventLink {
                    event: "e".into(),
                    subject: "m".into(),
                    tie: EventTie::Character,
                },
                EventLink {
                    event: "e".into(),
                    subject: "d".into(),
                    tie: EventTie::Character,
                }
            ]
        );
        // An Event's summary carries its Dates as written, so any list can show
        // them without a second query; other types carry none.
        let e = idx.get("e").unwrap().unwrap();
        assert_eq!(e.start.as_deref(), Some("1513 BCE"));
        assert_eq!(e.end, None);
        let f = idx.get("f").unwrap().unwrap();
        assert_eq!(f.start.as_deref(), Some("2370 BCE"));
        assert_eq!(f.end.as_deref(), Some("not a date"));
        let d = idx.get("d").unwrap().unwrap();
        assert_eq!((d.start, d.end), (None, None));
    }

    /// Spec #669: the sidebar groups Artifacts by kind from the list alone, so
    /// an Artifact's summary carries its `kind` as written; other types none.
    #[test]
    fn an_artifacts_summary_carries_its_kind_as_written() {
        let idx = idx_with(&[
            (
                "a",
                "Artifacts/Tel Dan.md",
                "---\ntype: artifact\nkind: Inscription\n---\n",
            ),
            (
                "b",
                "Artifacts/Odd.md",
                "---\ntype: artifact\nkind: ostracon\n---\n",
            ),
            (
                "c",
                "Artifacts/Blank.md",
                "---\ntype: artifact\nkind: \"\"\n---\n",
            ),
            ("d", "Artifacts/None.md", "---\ntype: artifact\n---\n"),
            (
                "e",
                "Artifacts/Number.md",
                "---\ntype: artifact\nkind: 3\n---\n",
            ),
            ("p", "Places/Dan.md", "---\ntype: place\nkind: city\n---\n"),
        ]);
        let kind = |id: &str| idx.get(id).unwrap().unwrap().artifact_kind;
        assert_eq!(kind("a").as_deref(), Some("Inscription"));
        assert_eq!(kind("b").as_deref(), Some("ostracon"));
        assert_eq!(kind("c"), None);
        assert_eq!(kind("d"), None);
        assert_eq!(kind("e"), None);
        assert_eq!(kind("p"), None, "a Place's kind is not an Artifact's");
        let listed = idx.list(Some(DocType::Artifact)).unwrap();
        let a = listed.iter().find(|d| d.id == "a").unwrap();
        assert_eq!(a.artifact_kind.as_deref(), Some("Inscription"));
    }

    #[test]
    fn event_links_tell_a_character_tie_from_a_place_tie() {
        let idx = idx_with(&[
            ("j", "Places/Jerusalem.md", "---\ntype: place\n---\n"),
            ("r", "Characters/Jeremiah.md", "---\ntype: character\n---\n"),
            ("e", "Events/Discovery.md", "---\ntype: event\nstart: 622 BCE\nplace: \"[[Jerusalem]]\"\ncharacters: [\"[[Jeremiah]]\"]\n---\n"),
        ]);
        let links = idx.event_links().unwrap();
        assert_eq!(
            links,
            vec![
                EventLink {
                    event: "e".into(),
                    subject: "j".into(),
                    tie: EventTie::Place,
                },
                EventLink {
                    event: "e".into(),
                    subject: "r".into(),
                    tie: EventTie::Character,
                },
            ]
        );
        // The wire names the UI reads.
        let json = serde_json::to_value(&links[0]).unwrap();
        assert_eq!(json["tie"], "place");
        assert_eq!(serde_json::to_value(&links[1]).unwrap()["tie"], "character");
    }

    #[test]
    fn event_characters_count_each_named_character_once() {
        let idx = idx_with(&[
            ("m", "Characters/Moses.md", "---\ntype: character\naliases: [Moshe]\n---\n"),
            ("a", "Characters/Aaron.md", "---\ntype: character\n---\n"),
            ("g", "Places/Egypt.md", "---\ntype: place\n---\n"),
            ("c", "Concepts/Law.md", "---\ntype: concept\n---\n"),
            // A title and an Alias of one Character are one name; a Place
            // and a Concept named there are not Characters.
            ("one", "Events/Burning bush.md", "---\ntype: event\nstart: 1514 BCE\ncharacters: [\"[[Moses]]\", \"[[Moshe]]\", \"[[Egypt]]\", \"[[Law]]\"]\n---\n"),
            ("two", "Events/Exodus.md", "---\ntype: event\nstart: 1513 BCE\nplace: \"[[Egypt]]\"\ncharacters: [\"[[Moses]]\", \"[[Aaron]]\"]\n---\n"),
            // A name with no page counts, once whatever its case.
            ("nopage", "Events/Miriam sings.md", "---\ntype: event\nstart: 1513 BCE\ncharacters: [\"[[Miriam]]\", \"[[miriam]]\", \"[[Moses]]\"]\n---\n"),
            ("ghost", "Events/Unknown.md", "---\ntype: event\nstart: 1513 BCE\ncharacters: [\"[[Nobody]]\"]\n---\n"),
            // A Place tie is no Character.
            ("none", "Events/Flood.md", "---\ntype: event\nstart: 2370 BCE\nplace: \"[[Egypt]]\"\n---\n"),
        ]);
        let all = idx.event_characters().unwrap();
        let of = |id: &str| all.iter().find(|x| x.event == id).unwrap().clone();
        assert_eq!(of("one").count, 1);
        assert_eq!(of("one").characters, vec!["m".to_string()]);
        assert_eq!(of("two").count, 2);
        assert_eq!(of("two").characters, vec!["m".to_string(), "a".to_string()]);
        assert_eq!(of("nopage").count, 2);
        assert_eq!(of("nopage").characters, vec!["m".to_string()]);
        assert_eq!(of("ghost").count, 1);
        assert!(of("ghost").characters.is_empty());
        assert_eq!(of("none").count, 0);
        // Only Events are listed.
        assert_eq!(all.len(), 5);
        assert!(all.iter().all(|x| x.on_all_timelines.is_none()));
    }

    #[test]
    fn event_characters_read_on_all_timelines_only_as_a_yes_or_no() {
        let idx = idx_with(&[
            ("n", "Characters/Noah.md", "---\ntype: character\non_all_timelines: true\n---\n"),
            ("on", "Events/Flood.md", "---\ntype: event\nstart: 2370 BCE\ncharacters: [\"[[Noah]]\"]\non_all_timelines: true\n---\n"),
            ("off", "Events/Ark.md", "---\ntype: event\nstart: 2370 BCE\ncharacters: [\"[[Noah]]\"]\non_all_timelines: false\n---\n"),
            ("text", "Events/Rainbow.md", "---\ntype: event\nstart: 2369 BCE\ncharacters: [\"[[Noah]]\"]\non_all_timelines: \"yes\"\n---\n"),
            ("num", "Events/Altar.md", "---\ntype: event\nstart: 2369 BCE\ncharacters: [\"[[Noah]]\"]\non_all_timelines: 1\n---\n"),
        ]);
        let all = idx.event_characters().unwrap();
        let of = |id: &str| all.iter().find(|x| x.event == id).unwrap().on_all_timelines;
        assert_eq!(of("on"), Some(true));
        assert_eq!(of("off"), Some(false));
        assert_eq!(of("text"), None);
        assert_eq!(of("num"), None);
        // A Character carrying it is no Event: not listed at all.
        assert!(all.iter().all(|x| x.event != "n"));
        let json = serde_json::to_value(all.iter().find(|x| x.event == "on").unwrap()).unwrap();
        assert_eq!(json["on_all_timelines"], true);
        assert_eq!(json["count"], 1);
    }

    #[test]
    fn events_naming_is_chronological_with_undated_last() {
        let idx = idx_with(&[
            ("m", "Characters/Moses.md", "---\ntype: character\n---\n"),
            // Alphabetically first, chronologically last.
            ("a", "Events/Aaron dies.md", "---\ntype: event\ntitle: Aaron dies\nstart: 1473 BCE\ncharacters: [\"[[Moses]]\"]\n---\n"),
            ("x", "Events/Exodus.md", "---\ntype: event\ntitle: The Exodus\nstart: 1513 BCE\ncharacters: [\"[[Moses]]\"]\n---\n"),
            ("b", "Events/Burning bush.md", "---\ntype: event\ntitle: Burning bush\nstart: c. 1514 BCE\ncharacters: [\"[[Moses]]\"]\n---\n"),
            // Unparseable and missing `start` sort last, by title.
            ("u", "Events/Undated.md", "---\ntype: event\ntitle: Zzz undated\ncharacters: [\"[[Moses]]\"]\n---\n"),
            ("n", "Events/Not a date.md", "---\ntype: event\ntitle: Not a date\nstart: sometime\ncharacters: [\"[[Moses]]\"]\n---\n"),
        ]);
        let ev: Vec<_> = idx
            .events_naming("m")
            .unwrap()
            .into_iter()
            .map(|x| x.id)
            .collect();
        assert_eq!(ev, vec!["b", "x", "a", "n", "u"]);
    }

    /// The two ways a Character is in a Place (CONTEXT.md): their own `places`
    /// list, for their whole life, and an Event naming both, for its time.
    fn ties_vault() -> Index {
        idx_with(&[
            ("jer", "Characters/Jeremiah.md", "---\ntype: character\nborn: c. 650 BCE\nplaces: [\"[[Anathoth]]\", \"[[Jerusalem]]\", \"[[Nowhere]]\", \"[[Paul]]\"]\n---\n"),
            ("paul", "Characters/Paul.md", "---\ntype: character\n---\n"),
            ("ana", "Places/Anathoth.md", "---\ntype: place\n---\n"),
            ("jeru", "Places/Jerusalem.md", "---\ntype: place\n---\n"),
            ("eph", "Places/Ephesus.md", "---\ntype: place\n---\n"),
            ("stay", "Events/Paul in Ephesus.md", "---\ntype: event\nstart: 52 CE\nend: 55 CE\nplace: \"[[Ephesus]]\"\ncharacters: [\"[[Paul]]\", \"[[Grace]]\"]\n---\n"),
            ("visit", "Events/Paul in Jerusalem.md", "---\ntype: event\nstart: 49 CE\nplace: \"[[Jerusalem]]\"\ncharacters: [\"[[Paul]]\"]\n---\n"),
            // An Event with no Place ties no one.
            ("talk", "Events/A talk.md", "---\ntype: event\nstart: 50 CE\ncharacters: [\"[[Paul]]\"]\n---\n"),
            // A Concept named in `characters` is not a Character.
            ("grace", "Concepts/Grace.md", "---\ntype: concept\n---\n"),
            // A Journey's `places` is its route, not anyone's home.
            ("trip", "Journeys/Trip.md", "---\ntype: journey\nplaces: [\"[[Ephesus]]\"]\ncharacters: [\"[[Paul]]\"]\n---\n"),
            // `places` ties only Characters.
            ("love", "Concepts/Love.md", "---\ntype: concept\nplaces: [\"[[Ephesus]]\"]\n---\n"),
        ])
    }

    /// (Character, Place, Event, start year, end year).
    type TieRow<'a> = (&'a str, &'a str, Option<&'a str>, Option<i32>, Option<i32>);

    fn tie_rows(ties: &[PlaceTie]) -> Vec<TieRow<'_>> {
        ties.iter()
            .map(|t| {
                (
                    t.character.id.as_str(),
                    t.place.id.as_str(),
                    t.event.as_ref().map(|e| e.id.as_str()),
                    t.start.map(|d| d.year),
                    t.end.map(|d| d.year),
                )
            })
            .collect()
    }

    #[test]
    fn place_ties_come_from_places_and_from_events() {
        let idx = ties_vault();
        let all = idx.place_ties(None).unwrap();
        assert_eq!(
            tie_rows(&all),
            vec![
                // `places` holds for the whole life: no span of its own.
                ("jer", "ana", None, None, None),
                ("jer", "jeru", None, None, None),
                // An Event holds only for its own time, earliest first.
                ("paul", "jeru", Some("visit"), Some(49), None),
                ("paul", "eph", Some("stay"), Some(52), Some(55)),
            ]
        );
    }

    #[test]
    fn a_characters_own_places_come_before_the_events_that_place_them() {
        // The Event sorts by its year, far below any `places` position: the
        // `places` ties still come first.
        let idx = idx_with(&[
            ("jer", "Characters/Jeremiah.md", "---\ntype: character\nplaces: [\"[[Anathoth]]\"]\n---\n"),
            ("ana", "Places/Anathoth.md", "---\ntype: place\n---\n"),
            ("jeru", "Places/Jerusalem.md", "---\ntype: place\n---\n"),
            ("fall", "Events/Fall.md", "---\ntype: event\nstart: 587 BCE\nplace: \"[[Jerusalem]]\"\ncharacters: [\"[[Jeremiah]]\"]\n---\n"),
        ]);
        let ties = idx.place_ties(None).unwrap();
        let rows = tie_rows(&ties)
            .into_iter()
            .map(|(c, p, e, _, _)| (c, p, e))
            .collect::<Vec<_>>();
        assert_eq!(rows, [("jer", "ana", None), ("jer", "jeru", Some("fall"))]);
    }

    #[test]
    fn place_ties_narrow_to_one_character_or_one_place() {
        let idx = ties_vault();
        let jerusalem = idx.place_ties(Some("jeru")).unwrap();
        assert_eq!(
            tie_rows(&jerusalem),
            vec![
                ("jer", "jeru", None, None, None),
                ("paul", "jeru", Some("visit"), Some(49), None),
            ]
        );
        let paul = idx.place_ties(Some("paul")).unwrap();
        assert_eq!(
            tie_rows(&paul),
            vec![
                ("paul", "jeru", Some("visit"), Some(49), None),
                ("paul", "eph", Some("stay"), Some(52), Some(55)),
            ]
        );
        assert!(idx.place_ties(Some("love")).unwrap().is_empty());
    }

    /// (Character, Place, kind, Date as written, start year, end year).
    type LifeRow<'a> = (
        &'a str,
        &'a str,
        TieKind,
        Option<&'a str>,
        Option<i32>,
        Option<i32>,
    );

    fn life_rows(ties: &[PlaceTie]) -> Vec<LifeRow<'_>> {
        ties.iter()
            .map(|t| {
                (
                    t.character.id.as_str(),
                    t.place.id.as_str(),
                    t.kind,
                    t.date.as_deref(),
                    t.start.map(|d| d.year),
                    t.end.map(|d| d.year),
                )
            })
            .collect()
    }

    /// The third way a Character is in a Place (CONTEXT.md, Tie): born or
    /// died there, at that Date.
    fn life_vault() -> Index {
        idx_with(&[
            ("jesus", "Characters/Jesus.md", "---\ntype: character\nborn: c. 4 BCE\ndied: 33 CE\nborn_place: \"[[Bethlehem]]\"\ndied_place: \"[[Jerusalem]]\"\nplaces: [\"[[Nazareth]]\"]\n---\n"),
            // A Place with no Date beside it, and a Date that cannot be read.
            ("moses", "Characters/Moses.md", "---\ntype: character\ndied: on Mount Nebo\nborn_place: \"[[Egypt]]\"\ndied_place: \"[[Nebo]]\"\n---\n"),
            // Not a link to a Place: a Character, plain text, a page not written.
            ("paul", "Characters/Paul.md", "---\ntype: character\nborn: 5 CE\nborn_place: \"[[Jesus]]\"\ndied_place: Rome\n---\n"),
            ("john", "Characters/John.md", "---\ntype: character\nborn_place: \"[[Nowhere]]\"\n---\n"),
            // Only a Character's birth or death ties: a Place naming one does not.
            ("eph", "Places/Ephesus.md", "---\ntype: place\nborn_place: \"[[Bethlehem]]\"\n---\n"),
            ("beth", "Places/Bethlehem.md", "---\ntype: place\n---\n"),
            ("jeru", "Places/Jerusalem.md", "---\ntype: place\n---\n"),
            ("naz", "Places/Nazareth.md", "---\ntype: place\n---\n"),
            ("egypt", "Places/Egypt.md", "---\ntype: place\n---\n"),
            ("nebo", "Places/Nebo.md", "---\ntype: place\n---\n"),
            ("temple", "Events/Jesus at the Temple.md", "---\ntype: event\nstart: 8 CE\nplace: \"[[Jerusalem]]\"\ncharacters: [\"[[Jesus]]\"]\n---\n"),
        ])
    }

    #[test]
    fn a_birth_or_death_place_ties_the_character_there_at_that_date() {
        let idx = life_vault();
        let all = idx.place_ties(None).unwrap();
        assert_eq!(
            life_rows(&all),
            vec![
                // Their own `places`, then born, then died, then Events.
                ("jesus", "naz", TieKind::Places, None, None, None),
                (
                    "jesus",
                    "beth",
                    TieKind::Born,
                    Some("c. 4 BCE"),
                    Some(-3),
                    Some(-3)
                ),
                (
                    "jesus",
                    "jeru",
                    TieKind::Died,
                    Some("33 CE"),
                    Some(33),
                    Some(33)
                ),
                ("jesus", "jeru", TieKind::Event, None, Some(8), None),
                // No Date: the tie holds, at no time. An unreadable Date is
                // kept as written, at no time.
                ("moses", "egypt", TieKind::Born, None, None, None),
                (
                    "moses",
                    "nebo",
                    TieKind::Died,
                    Some("on Mount Nebo"),
                    None,
                    None
                ),
            ]
        );
    }

    #[test]
    fn birth_and_death_ties_narrow_to_one_place() {
        let idx = life_vault();
        let jerusalem = idx.place_ties(Some("jeru")).unwrap();
        assert_eq!(
            life_rows(&jerusalem),
            vec![
                (
                    "jesus",
                    "jeru",
                    TieKind::Died,
                    Some("33 CE"),
                    Some(33),
                    Some(33)
                ),
                ("jesus", "jeru", TieKind::Event, None, Some(8), None),
            ]
        );
        assert!(idx.place_ties(Some("paul")).unwrap().is_empty());
        assert!(idx.place_ties(Some("john")).unwrap().is_empty());
    }

    /// A small family (ADR 0024): ties stored once, on the child or on one
    /// spouse, and the bad data the Hub reports.
    fn kin_vault(extra: &[(&'static str, &'static str, &'static str)]) -> Index {
        let mut docs = vec![
            (
                "abe",
                "Characters/Abraham.md",
                "---\ntype: character\nspouses: [\"[[Sarah]]\", \"[[Hagar]]\"]\n---\n",
            ),
            (
                "sarah",
                "Characters/Sarah.md",
                "---\ntype: character\nspouses: [\"[[Abraham]]\"]\n---\n",
            ),
            (
                "hagar",
                "Characters/Hagar.md",
                "---\ntype: character\n---\n",
            ),
            (
                "isaac",
                "Characters/Isaac.md",
                "---\ntype: character\nfather: \"[[Abraham]]\"\nmother: \"[[Sarah]]\"\n---\n",
            ),
            (
                "ish",
                "Characters/Ishmael.md",
                "---\ntype: character\nmother: \"[[Hagar]]\"\nfather: \"[[Abraham]]\"\n---\n",
            ),
            ("ur", "Places/Ur.md", "---\ntype: place\n---\n"),
            // Kinship is a Character's: a Place naming a father ties no one.
            (
                "bethel",
                "Places/Bethel.md",
                "---\ntype: place\nfather: \"[[Abraham]]\"\n---\n",
            ),
        ];
        docs.extend_from_slice(extra);
        idx_with(&docs)
    }

    /// (Character, relation, kin).
    fn kin_rows(k: &crate::kinship::Kinship) -> Vec<(&str, crate::kinship::Relation, &str)> {
        k.edges
            .iter()
            .map(|e| (e.character.id.as_str(), e.relation, e.kin.id.as_str()))
            .collect()
    }

    #[test]
    fn kinship_edges_come_from_father_mother_and_spouses_as_written() {
        use crate::kinship::Relation::*;
        let k = kin_vault(&[]).kinship().unwrap();
        assert_eq!(
            kin_rows(&k),
            vec![
                // By Character title; father, mother, then spouses in order.
                ("abe", Spouse, "sarah"),
                ("abe", Spouse, "hagar"),
                ("isaac", Father, "abe"),
                ("isaac", Mother, "sarah"),
                // `mother` written first, still given after `father`.
                ("ish", Father, "abe"),
                ("ish", Mother, "hagar"),
                // Named on both sides: both edges stay; the UI shows one tie.
                ("sarah", Spouse, "abe"),
            ]
        );
        assert!(k.warnings.is_empty(), "{:?}", k.warnings);
    }

    #[test]
    fn a_spouse_named_on_one_side_is_one_edge_and_no_warning() {
        use crate::kinship::Relation::*;
        let k = kin_vault(&[]).kinship().unwrap();
        // Hagar's file names no one; Abraham names her.
        let hagar: Vec<_> = kin_rows(&k)
            .into_iter()
            .filter(|(c, _, kin)| *c == "hagar" || *kin == "hagar")
            .collect();
        assert_eq!(
            hagar,
            vec![("abe", Spouse, "hagar"), ("ish", Mother, "hagar")]
        );
    }

    #[test]
    fn kinship_naming_something_else_is_a_warning_and_no_edge() {
        use crate::kinship::KinshipWarning;
        let k = kin_vault(&[
            ("terah", "Characters/Terah.md", "---\ntype: character\nfather: \"[[Ur]]\"\nspouses: [\"[[Ur]]\", \"[[Nobody yet]]\"]\n---\n"),
        ])
        .kinship()
        .unwrap();
        assert!(kin_rows(&k).iter().all(|(c, _, _)| *c != "terah"));
        let found: Vec<_> = k
            .warnings
            .iter()
            .map(|w| match w {
                KinshipWarning::NotACharacter {
                    character,
                    property,
                    target,
                } => (character.id.as_str(), property.as_str(), target.id.as_str()),
                other => panic!("{other:?}"),
            })
            .collect();
        // A link to a page not yet written is no warning: it joins Kinship
        // once that page is a Character.
        assert_eq!(
            found,
            vec![("terah", "father", "ur"), ("terah", "spouses", "ur")]
        );
    }

    #[test]
    fn two_fathers_are_a_warning_and_neither_is_used() {
        use crate::kinship::KinshipWarning;
        let k = kin_vault(&[
            ("nahor", "Characters/Nahor.md", "---\ntype: character\n---\n"),
            ("lot", "Characters/Lot.md", "---\ntype: character\nfather: [\"[[Abraham]]\", \"[[Nahor]]\"]\nmother: \"[[Sarah]]\"\n---\n"),
        ])
        .kinship()
        .unwrap();
        let lot: Vec<_> = kin_rows(&k)
            .into_iter()
            .filter(|(c, _, _)| *c == "lot")
            .collect();
        assert_eq!(
            lot,
            vec![("lot", crate::kinship::Relation::Mother, "sarah")]
        );
        match &k.warnings[..] {
            [KinshipWarning::TwoValues {
                character,
                property,
                targets,
            }] => {
                assert_eq!(character.id, "lot");
                assert_eq!(property, "father");
                assert_eq!(targets, &["Abraham", "Nahor"]);
            }
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn a_character_who_is_their_own_ancestor_is_a_warning_and_the_cycle_is_left_out() {
        use crate::kinship::KinshipWarning;
        // Abraham's father is Isaac, whose father is Abraham.
        let k = idx_with(&[
            (
                "abe",
                "Characters/Abraham.md",
                "---\ntype: character\nfather: \"[[Isaac]]\"\n---\n",
            ),
            (
                "isaac",
                "Characters/Isaac.md",
                "---\ntype: character\nfather: \"[[Abraham]]\"\n---\n",
            ),
            (
                "jacob",
                "Characters/Jacob.md",
                "---\ntype: character\nfather: \"[[Isaac]]\"\n---\n",
            ),
            (
                "cain",
                "Characters/Cain.md",
                "---\ntype: character\nmother: \"[[Cain]]\"\n---\n",
            ),
        ])
        .kinship()
        .unwrap();
        // Jacob is not on the cycle: his tie stays.
        assert_eq!(
            kin_rows(&k),
            vec![("jacob", crate::kinship::Relation::Father, "isaac")]
        );
        let cycles: Vec<(&str, Vec<&str>)> = k
            .warnings
            .iter()
            .map(|w| match w {
                KinshipWarning::Cycle {
                    character, path, ..
                } => (
                    character.id.as_str(),
                    path.iter().map(|d| d.id.as_str()).collect(),
                ),
                other => panic!("{other:?}"),
            })
            .collect();
        assert_eq!(
            cycles,
            vec![
                ("abe", vec!["abe", "isaac", "abe"]),
                ("cain", vec!["cain", "cain"]),
                ("isaac", vec!["isaac", "abe", "isaac"]),
            ]
        );
    }

    #[test]
    fn ancestors_are_kinship_edges_in_the_order_written_list_or_one_link() {
        use crate::kinship::Relation::*;
        // Elizabeth descends from Aaron; a second ancestor comes after the
        // first; one plain link reads as a list of one.
        let k = kin_vault(&[
            ("aaron", "Characters/Aaron.md", "---\ntype: character\n---\n"),
            ("levi", "Characters/Levi.md", "---\ntype: character\n---\n"),
            (
                "eliz",
                "Characters/Elizabeth.md",
                "---\ntype: character\nancestors: [\"[[Levi]]\", \"[[Aaron]]\", \"[[Levi]]\"]\nspouses: [\"[[Zechariah]]\"]\n---\n",
            ),
            ("zech", "Characters/Zechariah.md", "---\ntype: character\nancestors: \"[[Aaron]]\"\n---\n"),
        ])
        .kinship()
        .unwrap();
        let rows = kin_rows(&k);
        let of = |who: &str| -> Vec<(crate::kinship::Relation, &str)> {
            rows.iter()
                .filter(|(c, _, _)| *c == who)
                .map(|(_, r, kin)| (*r, *kin))
                .collect()
        };
        // After the spouses; the same Character named twice is one edge.
        assert_eq!(
            of("eliz"),
            vec![(Spouse, "zech"), (Ancestor, "levi"), (Ancestor, "aaron")]
        );
        assert_eq!(of("zech"), vec![(Ancestor, "aaron")]);
        // The derived side's data: Aaron names no one; both name him.
        assert!(of("aaron").is_empty());
        let descendants: Vec<_> = rows
            .iter()
            .filter(|(_, r, kin)| *r == Ancestor && *kin == "aaron")
            .map(|(c, _, _)| *c)
            .collect();
        assert_eq!(descendants, vec!["eliz", "zech"]);
        assert!(k.warnings.is_empty(), "{:?}", k.warnings);
        // Never a Relation.
        assert!(k.relations.is_empty(), "{:?}", k.relations);
    }

    #[test]
    fn an_ancestor_is_never_a_parent_and_two_are_no_warning() {
        use crate::kinship::Relation::*;
        // Two ancestors and a father: no "two values", the father stands.
        let k = kin_vault(&[(
            "jacob",
            "Characters/Jacob.md",
            "---\ntype: character\nfather: \"[[Isaac]]\"\nancestors: [\"[[Abraham]]\", \"[[Sarah]]\"]\n---\n",
        )])
        .kinship()
        .unwrap();
        let jacob: Vec<_> = kin_rows(&k)
            .into_iter()
            .filter(|(c, _, _)| *c == "jacob")
            .collect();
        assert_eq!(
            jacob,
            vec![
                ("jacob", Father, "isaac"),
                ("jacob", Ancestor, "abe"),
                ("jacob", Ancestor, "sarah"),
            ]
        );
        assert!(k.warnings.is_empty(), "{:?}", k.warnings);
    }

    #[test]
    fn an_ancestor_that_is_not_a_character_is_a_warning_and_no_edge() {
        use crate::kinship::KinshipWarning;
        let k = kin_vault(&[(
            "terah",
            "Characters/Terah.md",
            "---\ntype: character\nancestors: [\"[[Ur]]\", \"[[Nobody yet]]\", \"[[Abraham]]\"]\n---\n",
        )])
        .kinship()
        .unwrap();
        let terah: Vec<_> = kin_rows(&k)
            .into_iter()
            .filter(|(c, _, _)| *c == "terah")
            .collect();
        assert_eq!(
            terah,
            vec![("terah", crate::kinship::Relation::Ancestor, "abe")]
        );
        match &k.warnings[..] {
            [KinshipWarning::NotACharacter {
                character,
                property,
                target,
            }] => {
                assert_eq!(
                    (character.id.as_str(), property.as_str(), target.id.as_str()),
                    ("terah", "ancestors", "ur")
                );
            }
            other => panic!("{other:?}"),
        }
    }

    /// (Character, Property, path) for every cycle warning.
    fn cycle_rows(k: &crate::kinship::Kinship) -> Vec<(&str, Option<&str>, Vec<&str>)> {
        k.warnings
            .iter()
            .map(|w| match w {
                crate::kinship::KinshipWarning::Cycle {
                    character,
                    path,
                    property,
                } => (
                    character.id.as_str(),
                    property.as_deref(),
                    path.iter().map(|d| d.id.as_str()).collect(),
                ),
                other => panic!("{other:?}"),
            })
            .collect()
    }

    #[test]
    fn being_ones_own_ancestor_is_a_cycle_and_that_link_is_left_out() {
        use crate::kinship::Relation::*;
        let k = kin_vault(&[(
            "lot",
            "Characters/Lot.md",
            "---\ntype: character\nancestors: [\"[[Lot]]\", \"[[Abraham]]\"]\n---\n",
        )])
        .kinship()
        .unwrap();
        assert!(kin_rows(&k).contains(&("lot", Ancestor, "abe")));
        assert!(!kin_rows(&k).contains(&("lot", Ancestor, "lot")));
        assert_eq!(
            cycle_rows(&k),
            vec![("lot", Some("ancestors"), vec!["lot", "lot"])]
        );
    }

    #[test]
    fn an_ancestor_link_closing_a_circle_with_parents_is_left_out_and_the_parents_stay() {
        use crate::kinship::Relation::*;
        // Isaac's father is Abraham (kin_vault); Abraham names Isaac as an
        // ancestor. The parent tie is judged first and stands.
        let k = idx_with(&[
            (
                "abe",
                "Characters/Abraham.md",
                "---\ntype: character\nancestors: [\"[[Jacob]]\", \"[[Terah]]\"]\n---\n",
            ),
            (
                "isaac",
                "Characters/Isaac.md",
                "---\ntype: character\nfather: \"[[Abraham]]\"\n---\n",
            ),
            (
                "jacob",
                "Characters/Jacob.md",
                "---\ntype: character\nfather: \"[[Isaac]]\"\n---\n",
            ),
            (
                "terah",
                "Characters/Terah.md",
                "---\ntype: character\n---\n",
            ),
        ])
        .kinship()
        .unwrap();
        assert_eq!(
            kin_rows(&k),
            vec![
                ("abe", Ancestor, "terah"),
                ("isaac", Father, "abe"),
                ("jacob", Father, "isaac"),
            ]
        );
        assert_eq!(
            cycle_rows(&k),
            vec![(
                "abe",
                Some("ancestors"),
                vec!["abe", "jacob", "isaac", "abe"]
            )]
        );
    }

    #[test]
    fn a_circle_of_ancestor_links_alone_is_left_out_whole() {
        use crate::kinship::Relation::*;
        let k = idx_with(&[
            (
                "a",
                "Characters/A.md",
                "---\ntype: character\nancestors: \"[[B]]\"\n---\n",
            ),
            (
                "b",
                "Characters/B.md",
                "---\ntype: character\nancestors: \"[[C]]\"\n---\n",
            ),
            (
                "c",
                "Characters/C.md",
                "---\ntype: character\nancestors: \"[[A]]\"\n---\n",
            ),
            // Off the circle: kept.
            (
                "d",
                "Characters/D.md",
                "---\ntype: character\nancestors: \"[[A]]\"\n---\n",
            ),
        ])
        .kinship()
        .unwrap();
        assert_eq!(kin_rows(&k), vec![("d", Ancestor, "a")]);
        assert_eq!(
            cycle_rows(&k),
            vec![
                ("a", Some("ancestors"), vec!["a", "b", "c", "a"]),
                ("b", Some("ancestors"), vec!["b", "c", "a", "b"]),
                ("c", Some("ancestors"), vec!["c", "a", "b", "c"]),
            ]
        );
    }

    /// (Character, Property, other) for every Relation.
    fn relation_rows(k: &crate::kinship::Kinship) -> Vec<(&str, &str, &str)> {
        k.relations
            .iter()
            .map(|r| {
                (
                    r.character.id.as_str(),
                    r.property.as_str(),
                    r.other.id.as_str(),
                )
            })
            .collect()
    }

    #[test]
    fn a_relation_is_a_link_property_naming_a_character_given_once_as_written() {
        // Elisha names Elijah his mentor; Elijah names no one. Both ends see
        // the one row: the UI reads "mentor of" from it on Elijah's Hub.
        let k = idx_with(&[
            (
                "elijah",
                "Characters/Elijah.md",
                "---\ntype: character\n---\n",
            ),
            (
                "elisha",
                "Characters/Elisha.md",
                "---\ntype: character\nmentor: \"[[Elijah]]\"\nservants: [\"[[Gehazi]]\", \"[[Elijah]]\", \"[[Elijah]]\"]\n---\n",
            ),
            (
                "gehazi",
                "Characters/Gehazi.md",
                "---\ntype: character\n---\n",
            ),
        ])
        .kinship()
        .unwrap();
        assert_eq!(
            relation_rows(&k),
            vec![
                // In the order written; a Character named twice under one
                // Property is one Relation.
                ("elisha", "mentor", "elijah"),
                ("elisha", "servants", "gehazi"),
                ("elisha", "servants", "elijah"),
            ]
        );
        assert!(k.edges.is_empty() && k.warnings.is_empty());
    }

    #[test]
    fn a_relation_named_in_words_with_spaces_is_that_property() {
        // `anointed by:` names Samuel; the Relation is `anointed by`, not the
        // key above it, and both Hubs read it from the one row.
        let k = idx_with(&[
            ("samuel", "Characters/Samuel.md", "---\ntype: character\n---\n"),
            ("jesse", "Characters/Jesse.md", "---\ntype: character\n---\n"),
            (
                "david",
                "Characters/David.md",
                "---\ntype: character\nfriend of: \"[[Jesse]]\"\nanointed by: \"[[Samuel]]\"\n---\n",
            ),
        ])
        .kinship()
        .unwrap();
        assert_eq!(
            relation_rows(&k),
            vec![
                ("david", "friend of", "jesse"),
                ("david", "anointed by", "samuel"),
            ]
        );
    }

    #[test]
    fn kinship_aliases_places_and_non_characters_are_not_relations() {
        let k = kin_vault(&[
            (
                "lot",
                "Characters/Lot.md",
                // Kinship, `aliases`, a birth or death Place (even one naming
                // a Character), a Place, a page not yet written, the
                // Character himself, and a link in the prose: none a Relation.
                "---\ntype: character\nfather: \"[[Abraham]]\"\nancestors: [\"[[Sarah]]\"]\naliases: [\"[[Isaac]]\"]\nborn_place: \"[[Hagar]]\"\ndied_place: \"[[Isaac]]\"\nplaces: [\"[[Ur]]\"]\nhome: \"[[Ur]]\"\nfriend: \"[[Nobody yet]]\"\nself: \"[[Lot]]\"\nuncle: \"[[Abraham]]\"\n---\nLot walked with [[Isaac]].\n",
            ),
            // A Place naming a Character is no Relation: both ends are Characters.
            ("sodom", "Places/Sodom.md", "---\ntype: place\nruler: \"[[Lot]]\"\n---\n"),
        ])
        .kinship()
        .unwrap();
        assert_eq!(relation_rows(&k), vec![("lot", "uncle", "abe")]);
        // Lot's father still counts as Kinship, not as a Relation.
        assert!(kin_rows(&k).contains(&("lot", crate::kinship::Relation::Father, "abe")));
        assert!(kin_rows(&k).contains(&("lot", crate::kinship::Relation::Ancestor, "sarah")));
    }

    #[test]
    fn resolve_and_backlinks() {
        let idx = idx_with(&[
            ("p", "Characters/Paul.md", "---\ntype: character\naliases: [Saul]\n---\nApostle."),
            ("n1", "Notes/One.md", "[[Paul]] wrote Romans 8:28 and #paul"),
            ("n2", "Notes/Two.md", "See [[Saul|the man]] and Ro 8:28-30."),
            ("v", "Scripture/Romans/Romans 8/Romans 8.28.md", "---\ntype: verse\nbook: Romans\nbook_number: 45\nchapter: 8\nverse: 28\naliases:\n  - \"Romans 8:28\"\n---\n"),
        ]);
        assert_eq!(idx.resolve("paul").unwrap().unwrap().id, "p");
        assert_eq!(idx.resolve("Saul").unwrap().unwrap().id, "p");
        assert_eq!(idx.resolve("Characters/Paul").unwrap().unwrap().id, "p");
        assert_eq!(idx.resolve("Romans 8:28").unwrap().unwrap().id, "v");
        let bl = idx.backlinks("p", Lang::En).unwrap();
        let kinds: Vec<_> = bl.iter().map(|b| (b.doc.id.as_str(), b.kind)).collect();
        assert!(kinds.contains(&("n1", BacklinkKind::Link)));
        assert!(kinds.contains(&("n1", BacklinkKind::Tag)));
        assert!(kinds.contains(&("n2", BacklinkKind::Link)));
        let vb = idx.backlinks("v", Lang::En).unwrap();
        let via: Vec<_> = vb.iter().map(|b| b.via.clone().unwrap()).collect();
        assert!(via.contains(&"Romans 8:28".to_string()));
        assert!(via.contains(&"Romans 8:28-30".to_string()));
        assert_eq!(idx.coverage().unwrap()[0].count, 2);
    }

    #[test]
    fn graph_and_search() {
        let idx = idx_with(&[
            ("n1", "Notes/One.md", "[[Two]] and John 3:16 and John 3:17"),
            ("n2", "Notes/Two.md", "Endurance under trial. Jas 1:2"),
        ]);
        let g = idx.graph(GraphLevel::Chapter, Lang::En).unwrap();
        let ids: Vec<_> = g.nodes.iter().map(|n| n.id.as_str()).collect();
        assert!(ids.contains(&"s:43:3"));
        assert!(ids.contains(&"s:59:1"));
        assert_eq!(g.edges.len(), 3);
        let g = idx.graph(GraphLevel::Verse, Lang::En).unwrap();
        assert_eq!(g.edges.len(), 4);
        let hits = idx.search("endur", &[], 10).unwrap();
        assert_eq!(hits[0].doc.id, "n2");
        assert!(hits[0].snippet.contains("\u{2}Endurance\u{3}"));
    }

    /// Brackets in the text stay text: only the control markers mark a match.
    #[test]
    fn search_snippet_marks_with_control_characters() {
        let idx = idx_with(&[("n1", "Notes/One.md", "See [[Grace]] & [note] on grace")]);
        let hits = idx.search("grace", &[], 10).unwrap();
        assert_eq!(hits.len(), 1);
        let s = &hits[0].snippet;
        assert!(s.contains("[[\u{2}Grace\u{3}]]"), "{s:?}");
        assert!(s.contains("[note]"), "{s:?}");
    }

    /// PLAN §10: search is filterable by type, and the filter is an OR over
    /// the types named.
    #[test]
    fn search_narrows_to_the_types_asked_for() {
        let idx = idx_with(&[
            (
                "n1",
                "Notes/endurance.md",
                "---\ntype: note\n---\nEndurance under trial.",
            ),
            (
                "c1",
                "Compositions/talk.md",
                "---\ntype: composition\n---\nOn endurance, for the congregation.",
            ),
            (
                "k1",
                "Concepts/endurance.md",
                "---\ntype: concept\n---\nEndurance as a theme.",
            ),
        ]);
        let ids = |types: &[DocType]| {
            let mut v: Vec<String> = idx
                .search("endurance", types, 10)
                .unwrap()
                .into_iter()
                .map(|h| h.doc.id)
                .collect();
            v.sort();
            v
        };
        assert_eq!(ids(&[]), ["c1", "k1", "n1"]);
        assert_eq!(ids(&[DocType::Note]), ["n1"]);
        assert_eq!(ids(&[DocType::Composition, DocType::Concept]), ["c1", "k1"]);
        assert!(ids(&[DocType::Place]).is_empty());
    }

    #[test]
    fn candidates_and_trail() {
        let idx = idx_with(&[
            ("wt", "Sources/The Watchtower.md", "---\ntype: source\nkind: periodical\n---\n"),
            ("wt1", "Sources/The Watchtower 2024-03.md", "---\ntype: source\nparent: \"[[The Watchtower]]\"\n---\n"),
            ("c1", "Clippings/A.md", "---\ntype: clipping\nsource: \"[[The Watchtower 2024-03]]\"\nlocator: \"par. 12\"\n---\nQuote #endurance"),
            ("c2", "Clippings/B.md", "---\ntype: clipping\nsource: \"[[The Watchtower 2024-03]]\"\nlocator: \"par. 3\"\n---\nQuote two"),
            ("comp", "Compositions/Talk.md", "---\ntype: composition\n---\n#endurance Romans 5:3"),
            ("n", "Notes/N.md", "Ro 5:3-5 on endurance"),
        ]);
        let trail = idx.source_trail("wt").unwrap();
        let locs: Vec<_> = trail.iter().map(|t| t.locator.clone().unwrap()).collect();
        assert_eq!(locs, vec!["par. 3", "par. 12"]);
        let c = idx.candidates("comp", Lang::En, 10).unwrap().items;
        let ids: Vec<_> = c.iter().map(|x| x.doc.id.as_str()).collect();
        assert_eq!(ids, vec!["c1", "n"]);
        assert_eq!(c[1].shared_passages, vec!["Romans 5:3-5"]);
        assert!(c.iter().all(|x| !x.used));
    }

    #[test]
    fn unlinked_mentions_finds_prose_that_does_not_link() {
        let idx = idx_with(&[
            ("p", "Places/Antioch.md", "---\ntype: place\n---\n"),
            ("n1", "Notes/A.md", "The brothers in Antioch sent them on."),
            ("n2", "Notes/B.md", "They left [[Antioch]] at once."),
            ("n3", "Notes/C.md", "About Antiochus the king."),
        ]);
        let u = idx.unlinked_mentions("p", 50).unwrap();
        let ids: Vec<_> = u.items.iter().map(|m| m.doc.id.as_str()).collect();
        // n2 links it already, so it is a Backlink and not an Unlinked
        // mention; n3 only contains the name inside a longer word.
        assert_eq!(ids, vec!["n1"]);
        assert_eq!(u.total, 1);
        assert_eq!(u.items[0].matched, "Antioch");
        assert!(u.items[0].excerpt.contains("brothers in Antioch"));
    }

    #[test]
    fn a_document_that_links_anywhere_is_never_an_unlinked_mention() {
        // Exclusion 8 of ADR 0011: the two lists are disjoint, so a second
        // bare occurrence in a document that already links is not offered.
        let idx = idx_with(&[
            ("p", "Places/Antioch.md", "---\ntype: place\n---\n"),
            (
                "n",
                "Notes/A.md",
                "[[Antioch]] grew, and Antioch sent them.",
            ),
        ]);
        assert_eq!(idx.unlinked_mentions("p", 50).unwrap().total, 0);
    }

    #[test]
    fn a_tag_counts_as_linking_too() {
        let idx = idx_with(&[
            ("c", "Concepts/Endurance.md", "---\ntype: concept\n---\n"),
            (
                "n",
                "Notes/A.md",
                "---\ntags: [endurance]\n---\nOn endurance.",
            ),
        ]);
        assert_eq!(idx.unlinked_mentions("c", 50).unwrap().total, 0);
    }

    #[test]
    fn unlinked_mentions_match_aliases_and_keep_the_prose() {
        let idx = idx_with(&[
            (
                "ch",
                "Characters/Barnabas.md",
                "---\ntype: character\naliases: [Joseph]\n---\n",
            ),
            ("n", "Notes/A.md", "Joseph's encouragement was known."),
        ]);
        let u = idx.unlinked_mentions("ch", 50).unwrap();
        assert_eq!(u.items.len(), 1);
        assert_eq!(u.items[0].matched, "Joseph's");
        assert_eq!(
            unlinked::link_text("Barnabas", &u.items[0].matched, None),
            "[[Barnabas|Joseph's]]"
        );
    }

    #[test]
    fn scripture_and_writing_gather_no_unlinked_mentions() {
        let idx = idx_with(&[
            ("n1", "Notes/Endurance.md", "On endurance."),
            ("n2", "Notes/B.md", "More on Endurance here."),
        ]);
        // A Note is not a linkable target: the mirror rule of ADR 0011.
        assert_eq!(idx.unlinked_mentions("n1", 50).unwrap().total, 0);
    }

    #[test]
    fn a_bare_verse_after_a_blank_line_is_a_mention_of_its_verse() {
        // Story 18: "v. 29" in the next paragraph of the same section reads
        // as Romans 8:29, so the Note is a backlink on that Verse.
        let idx = idx_with(&[("n", "Notes/A.md", "Romans 8:28.\n\nv. 29")]);
        let on_29 = idx
            .mentions_of(45, Some(8), Some(29), Lang::En, None)
            .unwrap();
        assert_eq!(on_29.len(), 1);
        assert_eq!(on_29[0].doc.id, "n");
        assert!(on_29[0].inferred);
    }

    #[test]
    fn a_guessed_date_reads_back_as_a_guess() {
        let idx = idx_with(&[(
            "job",
            "Characters/job.md",
            "---\ntype: character\nborn: 2000? BCE\ndied: c. 1800 BCE\n---\n",
        )]);
        let d = idx.dates_of("job").unwrap();
        let born = d[0].date.unwrap();
        assert_eq!((born.year, born.certainty), (-1999, Certainty::Guess));
        // Kept as typed, "?" and all.
        assert_eq!(d[0].text, "2000? BCE");
        assert_eq!(d[1].date.unwrap().certainty, Certainty::Approximate);
        // A guess counts at its written year: it sorts like any other Date.
        let tl = idx.timeline().unwrap();
        assert_eq!(tl[0].name, "born");
        assert_eq!(tl[0].date.unwrap().certainty, Certainty::Guess);
    }

    #[test]
    fn a_range_reads_back_with_its_last_year_and_sorts_from_its_first() {
        let idx = idx_with(&[
            (
                "coin",
                "Events/coin.md",
                "---\ntype: event\nstart: 180–100 BCE\n---\n",
            ),
            (
                "war",
                "Events/war.md",
                "---\ntype: event\nstart: 150 BCE\n---\n",
            ),
            (
                "jar",
                "Events/jar.md",
                "---\ntype: event\nstart: 3rd century BCE\n---\n",
            ),
        ]);
        let d = idx.dates_of("coin").unwrap();
        let start = d[0].date.unwrap();
        assert_eq!((start.year, start.last_year), (-179, Some(-99)));
        assert_eq!(d[0].text, "180–100 BCE");
        assert_eq!(d[0].precision, Some(Precision::Year));
        // A single Date has no last year.
        assert_eq!(
            idx.dates_of("war").unwrap()[0].date.unwrap().last_year,
            None
        );
        // Earliest first, a range at its first year.
        let order: Vec<(String, Option<i32>)> = idx
            .timeline()
            .unwrap()
            .into_iter()
            .map(|r| (r.doc.id, r.date.unwrap().last_year))
            .collect();
        assert_eq!(
            order,
            vec![
                ("jar".into(), Some(-200)),
                ("coin".into(), Some(-99)),
                ("war".into(), None)
            ]
        );
    }

    /// An index written before a Date could be a range has no `last_year`:
    /// opening it adds the column, and its rows read as single Dates until
    /// the re-read the parser version asks for.
    #[test]
    fn an_index_predating_ranges_opens_and_migrates() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("index.sqlite");
        {
            let conn = Connection::open(&path).unwrap();
            conn.execute_batch(
                "CREATE TABLE dates(doc_id TEXT NOT NULL, name TEXT NOT NULL, text TEXT NOT NULL,
                   year INTEGER, month INTEGER, day INTEGER, certainty TEXT, sort_key REAL);
                 INSERT INTO dates VALUES('d', 'born', '1107 BCE', -1106, NULL, NULL, 'exact', -1106.0);",
            )
            .unwrap();
        }
        let idx = Index::open(&path).unwrap();
        let last: Vec<Option<i64>> = idx
            .conn
            .prepare("SELECT last_year FROM dates")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap();
        assert_eq!(last, vec![None]);
        drop(idx);
        assert!(Index::open(&path).is_ok());
    }

    /// An index written before a Date could be a guess has `approx` and no
    /// `certainty`: opening it adds the column, filled from `approx`, so the
    /// rows read right even before the re-read the parser version asks for.
    #[test]
    fn an_index_predating_certainty_opens_and_migrates() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("index.sqlite");
        {
            let conn = Connection::open(&path).unwrap();
            conn.execute_batch(
                "CREATE TABLE dates(doc_id TEXT NOT NULL, name TEXT NOT NULL, text TEXT NOT NULL,
                   year INTEGER, month INTEGER, day INTEGER, approx INTEGER, sort_key REAL);
                 INSERT INTO dates VALUES('d', 'born', 'c. 1107 BCE', -1106, NULL, NULL, 1, -1106.0);
                 INSERT INTO dates VALUES('d', 'died', '1037 BCE', -1036, NULL, NULL, 0, -1036.0);
                 INSERT INTO dates VALUES('d', 'end', 'not a date', NULL, NULL, NULL, NULL, NULL);",
            )
            .unwrap();
        }
        let idx = Index::open(&path).unwrap();
        let certainty: Vec<Option<String>> = idx
            .conn
            .prepare("SELECT certainty FROM dates ORDER BY rowid")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap();
        assert_eq!(
            certainty,
            vec![Some("approximate".into()), Some("exact".into()), None]
        );
        drop(idx);
        assert!(Index::open(&path).is_ok());
    }

    #[test]
    fn a_passage_mention_carries_the_section_it_sits_in() {
        // Spec #242: one Note, a Mention under its title heading (no Section), two in
        // `## par. 12` (one under `### Hope`), one in `## par. 14` after a
        // fenced `# comment`; front matter and CRLF line endings shift every
        // offset, and the Section must still come out right.
        let text = "---\r\ntitle: Article\r\n---\r\n# Article\r\nJohn 3:16 first.\r\n## par. 12\r\nJohn 3:16 a.\r\n### Hope\r\nJohn 3:16 b.\r\n## par. 14\r\n```\r\n# comment\r\n```\r\nJohn 3:16 c.\r\n";
        let idx = idx_with(&[("n", "Notes/article.md", text)]);
        let got: Vec<(Vec<String>, String)> = idx
            .mentions_of(43, Some(3), Some(16), Lang::En, None)
            .unwrap()
            .into_iter()
            .map(|b| (b.section, b.excerpt))
            .collect();
        let s = |p: &[&str]| p.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        assert_eq!(
            got,
            vec![
                (s(&[]), "John 3:16 first.".to_string()),
                (s(&["par. 12"]), "John 3:16 a.".to_string()),
                (s(&["par. 12", "Hope"]), "John 3:16 b.".to_string()),
                (s(&["par. 14"]), "John 3:16 c.".to_string()),
            ]
        );
    }

    #[test]
    fn a_backlink_carries_the_section_its_link_or_tag_sits_in() {
        // Spec #242: links and inline Tags inside a Section name it; a link
        // above the first heading, a front-matter Tag and a link Property
        // belong to the whole Note. Front matter and CRLF shift every offset.
        let text = "---\r\ntags: [paul]\r\nmentor: \"[[Paul]]\"\r\n---\r\n# Article\r\n[[Paul]] first.\r\n## par. 12\r\n[[Paul]] a.\r\n### Hope\r\n#paul b.\r\n[[Paul]] again.\r\n## par. 14\r\n```\r\n# comment\r\n```\r\n![[Paul]] c.\r\n";
        let idx = idx_with(&[
            ("p", "Characters/Paul.md", "---\ntype: character\n---\n"),
            ("n", "Notes/article.md", text),
        ]);
        let got: Vec<(BacklinkKind, Vec<String>, String)> = idx
            .backlinks("p", Lang::En)
            .unwrap()
            .into_iter()
            .map(|b| (b.kind, b.section, b.excerpt))
            .collect();
        let s = |p: &[&str]| p.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        assert_eq!(
            got,
            vec![
                (BacklinkKind::Tag, s(&[]), String::new()),
                (BacklinkKind::Property, s(&[]), String::new()),
                (BacklinkKind::Link, s(&[]), "[[Paul]] first.".to_string()),
                (
                    BacklinkKind::Link,
                    s(&["par. 12"]),
                    "[[Paul]] a.".to_string()
                ),
                (
                    BacklinkKind::Tag,
                    s(&["par. 12", "Hope"]),
                    "#paul b.".to_string()
                ),
                (
                    BacklinkKind::Link,
                    s(&["par. 12", "Hope"]),
                    "[[Paul]] again.".to_string()
                ),
                (
                    BacklinkKind::Embed,
                    s(&["par. 14"]),
                    "![[Paul]] c.".to_string()
                ),
            ]
        );
    }

    #[test]
    fn only_a_writing_gets_sections() {
        // Spec #242 scopes Sections to Writings: a Character page whose About
        // text has a heading, with a link, a Passage and an unlinked name under
        // it, belongs whole to its row.
        let idx = idx_with(&[
            ("p", "Characters/Paul.md", "---\ntype: character\n---\n"),
            (
                "ch",
                "Characters/Barnabas.md",
                "---\ntype: character\n---\n",
            ),
            (
                "s",
                "Characters/Silas.md",
                "---\ntype: character\n---\n# Silas\n## Journeys\n[[Paul]] and Barnabas, John 3:16.\n",
            ),
        ]);
        let backlinks = idx.backlinks("p", Lang::En).unwrap();
        assert_eq!(backlinks.len(), 1);
        assert_eq!(backlinks[0].section, Vec::<String>::new());
        let mentions = idx
            .mentions_of(43, Some(3), Some(16), Lang::En, None)
            .unwrap();
        assert_eq!(mentions.len(), 1);
        assert_eq!(mentions[0].section, Vec::<String>::new());
        let unlinked = idx.unlinked_mentions("ch", 50).unwrap().items;
        assert_eq!(unlinked.len(), 1);
        assert_eq!(unlinked[0].section, Vec::<String>::new());
    }

    #[test]
    fn an_unlinked_mention_carries_the_section_it_sits_in() {
        // Offsets here are body-relative; a fenced `# Barnabas` is neither a
        // heading nor prose to link.
        let text = "---\r\ntitle: Article\r\n---\r\n# Article\r\nBarnabas first.\r\n## par. 12\r\n```\r\n# x\r\n```\r\n### Hope\r\nBarnabas b.\r\n";
        let idx = idx_with(&[
            (
                "ch",
                "Characters/Barnabas.md",
                "---\ntype: character\n---\n",
            ),
            ("n", "Notes/article.md", text),
        ]);
        let got: Vec<(Vec<String>, String)> = idx
            .unlinked_mentions("ch", 50)
            .unwrap()
            .items
            .into_iter()
            .map(|m| (m.section, m.excerpt))
            .collect();
        let s = |p: &[&str]| p.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        assert_eq!(
            got,
            vec![
                (s(&[]), "Barnabas first.".to_string()),
                (s(&["par. 12", "Hope"]), "Barnabas b.".to_string()),
            ]
        );
    }

    #[test]
    fn a_fresh_index_is_current_and_an_old_one_is_stale() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("index.sqlite");
        // Nothing indexed yet: nothing could have been parsed by older rules.
        let idx = Index::open(&path).unwrap();
        assert!(!idx.parser_stale().unwrap());
        drop(idx);

        let mut idx = Index::open(&path).unwrap();
        let parsed = document::parse("Notes/A.md", "Romans 8:28.");
        idx.upsert("n", "Notes/A.md", 1, "Romans 8:28.", &parsed, &[])
            .unwrap();
        idx.set_parser_version(PARSER_VERSION - 1).unwrap();
        drop(idx);

        // Rows written by an older parser: stale until marked current.
        let idx = Index::open(&path).unwrap();
        assert!(idx.parser_stale().unwrap());
        idx.set_parser_version(PARSER_VERSION).unwrap();
        assert!(!idx.parser_stale().unwrap());
    }

    /// The index is derived from the files, so a commit may be lost to a power
    /// cut (the next scan re-reads the file) but not cost a disk flush each:
    /// one per file made the first open of a Vault wait on the disk.
    #[test]
    fn the_index_does_not_flush_to_disk_on_every_commit() {
        let dir = tempfile::tempdir().unwrap();
        let idx = Index::open(&dir.path().join("index.sqlite")).unwrap();
        let pragma = |name: &str| -> String {
            idx.conn
                .query_row(&format!("PRAGMA {name}"), [], |r| {
                    r.get::<_, rusqlite::types::Value>(0)
                })
                .map(|v| match v {
                    rusqlite::types::Value::Integer(i) => i.to_string(),
                    rusqlite::types::Value::Text(t) => t,
                    other => format!("{other:?}"),
                })
                .unwrap()
        };
        assert_eq!(pragma("synchronous"), "1", "1 is NORMAL");
        // NORMAL cannot corrupt the database in WAL mode only.
        assert_eq!(pragma("journal_mode"), "wal");
    }

    /// `(id, body)` of every row of the search table, so a row left behind by
    /// a re-index or a removal shows as a duplicate or a stranger.
    fn search_rows(idx: &Index) -> Vec<(String, String)> {
        let mut st = idx
            .conn
            .prepare("SELECT id, body FROM docs_fts ORDER BY id, body")
            .unwrap();
        let rows = st
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap();
        rows
    }

    fn put(idx: &mut Index, id: &str, text: &str) {
        let path = format!("Notes/{id}.md");
        idx.upsert(id, &path, 1, text, &document::parse(&path, text), &[])
            .unwrap();
    }

    fn row(id: &str, body: &str) -> (String, String) {
        (id.to_string(), body.to_string())
    }

    /// Every document's `fts_rowid` names its own row of the search table.
    fn assert_linked(idx: &Index) {
        let (docs, linked): (i64, i64) = idx
            .conn
            .query_row(
                "SELECT (SELECT COUNT(*) FROM documents),
                        (SELECT COUNT(*) FROM documents d JOIN docs_fts f ON f.rowid = d.fts_rowid WHERE f.id = d.id)",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(docs, linked, "a document without its search row");
    }

    #[test]
    fn a_document_keeps_exactly_one_search_row() {
        let dir = tempfile::tempdir().unwrap();
        let mut idx = Index::open(&dir.path().join("index.sqlite")).unwrap();
        for id in ["a", "b", "c", "d"] {
            put(&mut idx, id, "one");
        }
        put(&mut idx, "b", "two");
        idx.remove_id("a").unwrap();
        // Rowids now have gaps, which VACUUM may close in a table without an
        // integer key; the link must still name the same rows after it.
        idx.conn.execute_batch("VACUUM").unwrap();
        assert_linked(&idx);
        put(&mut idx, "c", "three");
        idx.remove_id("d").unwrap();
        // Another document takes over a path: the old one's row goes with it.
        idx.upsert(
            "e",
            "Notes/b.md",
            1,
            "four",
            &document::parse("Notes/b.md", "four"),
            &[],
        )
        .unwrap();
        assert_eq!(search_rows(&idx), vec![row("c", "three"), row("e", "four")]);
        assert_linked(&idx);
        assert_eq!(idx.search("one", &[], 10).unwrap().len(), 0);
        assert_eq!(idx.search("three", &[], 10).unwrap().len(), 1);
    }

    /// The index as every release before the link wrote it.
    fn unlink_search_rows(path: &Path) {
        let conn = Connection::open(path).unwrap();
        conn.execute_batch(
            "DROP INDEX documents_unlinked; ALTER TABLE documents DROP COLUMN fts_rowid;",
        )
        .unwrap();
    }

    #[test]
    fn an_index_predating_the_search_link_is_linked_on_open() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("index.sqlite");
        let mut idx = Index::open(&path).unwrap();
        for id in ["a", "b", "c"] {
            put(&mut idx, id, "one");
        }
        idx.remove_id("a").unwrap();
        drop(idx);
        unlink_search_rows(&path);

        let mut idx = Index::open(&path).unwrap();
        // Linked in place: nothing is read from the Vault again for it.
        assert!(!idx.parser_stale().unwrap());
        assert_linked(&idx);
        put(&mut idx, "b", "two");
        idx.remove_id("c").unwrap();
        assert_eq!(search_rows(&idx), vec![row("b", "two")]);
    }

    /// The search table as every release before Kept at was searched wrote
    /// it: title and body only.
    fn drop_kept_at_column(path: &Path) {
        let conn = Connection::open(path).unwrap();
        conn.execute_batch(
            "CREATE TEMP TABLE was AS SELECT id, title, body FROM docs_fts;
             DROP TABLE docs_fts;
             CREATE VIRTUAL TABLE docs_fts USING fts5(id UNINDEXED, title, body, tokenize='unicode61 remove_diacritics 2');
             INSERT INTO docs_fts(id, title, body) SELECT id, title, body FROM was;
             UPDATE documents SET fts_rowid = (SELECT rowid FROM docs_fts f WHERE f.id = documents.id);",
        )
        .unwrap();
    }

    #[test]
    fn an_index_predating_kept_at_search_gains_it_on_open() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("index.sqlite");
        let mut idx = Index::open(&path).unwrap();
        put(&mut idx, "a", "one");
        let scroll = "---\ntype: artifact\nkept_at: Shrine of the Book\n---\nA scroll.";
        let p = "Artifacts/scroll.md";
        idx.upsert("s", p, 1, scroll, &document::parse(p, scroll), &[])
            .unwrap();
        drop(idx);
        drop_kept_at_column(&path);

        let mut idx = Index::open(&path).unwrap();
        // Rebuilt in place: nothing is read from the Vault again for it.
        assert!(!idx.parser_stale().unwrap());
        assert_linked(&idx);
        assert_eq!(idx.search("shrine", &[], 10).unwrap()[0].doc.id, "s");
        assert_eq!(idx.search("scroll", &[], 10).unwrap()[0].doc.id, "s");
        assert_eq!(
            search_rows(&idx),
            vec![row("a", "one"), row("s", "A scroll.")]
        );
        put(&mut idx, "a", "two");
        assert_eq!(
            search_rows(&idx),
            vec![row("a", "two"), row("s", "A scroll.")]
        );
    }

    /// The search table as the releases that searched Kept at, and not yet
    /// the translators, wrote it.
    fn drop_translators_column(path: &Path) {
        let conn = Connection::open(path).unwrap();
        conn.execute_batch(
            "CREATE TEMP TABLE was AS SELECT id, title, body, kept_at FROM docs_fts;
             DROP TABLE docs_fts;
             CREATE VIRTUAL TABLE docs_fts USING fts5(id UNINDEXED, title, body, kept_at, tokenize='unicode61 remove_diacritics 2');
             INSERT INTO docs_fts(id, title, body, kept_at) SELECT id, title, body, kept_at FROM was;
             UPDATE documents SET fts_rowid = (SELECT rowid FROM docs_fts f WHERE f.id = documents.id);",
        )
        .unwrap();
    }

    #[test]
    fn an_index_predating_translators_search_gains_it_on_open() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("index.sqlite");
        let mut idx = Index::open(&path).unwrap();
        let vulgate = "---\ntype: translation\ntranslators: [\"[[Jerome]]\"]\n---\nLatin.";
        let p = "Translations/vulgate.md";
        idx.upsert("v", p, 1, vulgate, &document::parse(p, vulgate), &[])
            .unwrap();
        let scroll = "---\ntype: artifact\nkept_at: Shrine of the Book\n---\nA scroll.";
        let p = "Artifacts/scroll.md";
        idx.upsert("s", p, 1, scroll, &document::parse(p, scroll), &[])
            .unwrap();
        drop(idx);
        drop_translators_column(&path);

        let idx = Index::open(&path).unwrap();
        // Rebuilt in place: nothing is read from the Vault again for it.
        assert!(!idx.parser_stale().unwrap());
        assert_linked(&idx);
        let hits = idx.search("jerome", &[], 10).unwrap();
        assert_eq!(hits[0].doc.id, "v");
        assert_eq!(hits[0].field, SearchField::Translators);
        assert_eq!(idx.search("shrine", &[], 10).unwrap()[0].doc.id, "s");
    }

    /// An older build given the index back (a downgrade) writes documents
    /// without the link. The next open by this build links those rows.
    #[test]
    fn rows_an_older_build_wrote_are_linked_on_open() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("index.sqlite");
        let mut idx = Index::open(&path).unwrap();
        for id in ["a", "b"] {
            put(&mut idx, id, "one");
        }
        // How older builds replace a document, `fts_rowid` unnamed.
        idx.conn
            .execute_batch(
                "CREATE TEMP TABLE was AS SELECT * FROM documents WHERE id = 'a';
                 DELETE FROM docs_fts WHERE id = 'a';
                 DELETE FROM documents WHERE id = 'a';
                 INSERT INTO documents(id, path, title, title_norm, label, type, mtime, frontmatter, text, body_offset)
                   SELECT id, path, title, title_norm, label, type, mtime, frontmatter, text, body_offset FROM was;
                 INSERT INTO docs_fts(id, title, body) VALUES('a', 'a', 'older');",
            )
            .unwrap();
        drop(idx);

        let mut idx = Index::open(&path).unwrap();
        assert_linked(&idx);
        put(&mut idx, "a", "newer");
        assert_eq!(search_rows(&idx), vec![row("a", "newer"), row("b", "one")]);
    }

    #[test]
    fn a_passage_naming_the_book_is_not_an_unlinked_mention() {
        let idx = idx_with(&[
            ("ch", "Characters/Jérémie.md", "---\ntype: character\n---\n"),
            ("n1", "Notes/A.md", "Relire Jérémie 48:2 demain."),
            ("n2", "Notes/B.md", "Jérémie pleure sur la ville."),
            ("n3", "Notes/C.md", "Jérémie 48:2, puis v. 12 encore."),
        ]);
        let u = idx.unlinked_mentions("ch", 50).unwrap();
        let ids: Vec<_> = u.items.iter().map(|m| m.doc.id.as_str()).collect();
        assert_eq!(ids, vec!["n2"]);
        assert_eq!(u.total, 1);
    }

    #[test]
    fn a_passage_naming_the_book_is_not_linkable() {
        let idx = idx_with(&[
            ("ch", "Characters/Jérémie.md", "---\ntype: character\n---\n"),
            ("c", "Concepts/Verset.md", "---\ntype: concept\n---\n"),
            ("n", "Notes/A.md", ""),
        ]);
        assert!(idx
            .linkables("n", "Relire Jérémie 48:2.", 50)
            .unwrap()
            .is_empty());
        // A name inside the inferred "verset 12" is skipped as well.
        assert!(idx
            .linkables("n", "Jérémie 48:2, puis verset 12.", 50)
            .unwrap()
            .is_empty());
        let l = idx.linkables("n", "Jérémie pleure.", 50).unwrap();
        let got: Vec<_> = l.iter().map(|x| (x.doc.id.as_str(), x.count)).collect();
        assert_eq!(got, vec![("ch", 1)]);
    }

    #[test]
    fn unlinked_mentions_report_a_total_past_the_cap() {
        let idx = idx_with(&[
            ("p", "Places/Antioch.md", "---\ntype: place\n---\n"),
            ("n", "Notes/A.md", "Antioch. Antioch. Antioch. Antioch."),
        ]);
        let u = idx.unlinked_mentions("p", 2).unwrap();
        assert_eq!(u.items.len(), 2);
        assert_eq!(u.total, 4);
    }

    #[test]
    fn linkables_group_by_target_and_skip_what_is_linked() {
        let idx = idx_with(&[
            ("p", "Places/Antioch.md", "---\ntype: place\n---\n"),
            ("ch", "Characters/Paul.md", "---\ntype: character\n---\n"),
            ("v", "Scripture/John.md", "---\ntype: book\n---\n"),
            ("n", "Notes/A.md", ""),
        ]);
        let body = "Paul went to Antioch, and Antioch received him. John 3:16 was read.";
        let l = idx.linkables("n", body, 50).unwrap();
        let got: Vec<_> = l.iter().map(|x| (x.doc.id.as_str(), x.count)).collect();
        // Antioch twice but one row; Scripture is never a Linkable.
        assert_eq!(got, vec![("ch", 1), ("p", 2)]);
        assert_eq!(l[1].start, 13);
        assert_eq!(l[1].matched, "Antioch");
    }

    #[test]
    fn a_name_already_linked_in_the_text_is_not_linkable() {
        let idx = idx_with(&[
            ("p", "Places/Antioch.md", "---\ntype: place\n---\n"),
            ("n", "Notes/A.md", ""),
        ]);
        assert!(idx
            .linkables("n", "Left [[Antioch]] today.", 50)
            .unwrap()
            .is_empty());
        assert!(idx
            .linkables("n", "Left #Antioch today.", 50)
            .unwrap()
            .is_empty());
    }

    #[test]
    fn a_target_linked_once_stops_being_offered() {
        let idx = idx_with(&[
            ("p", "Places/Antioch.md", "---\ntype: place\n---\n"),
            ("ch", "Characters/Paul.md", "---\ntype: character\n---\n"),
            ("n", "Notes/A.md", ""),
        ]);
        // Antioch is linked once and written twice more; Paul is untouched.
        let body = "Paul left [[Antioch]]. Antioch grew, and Antioch sent him.";
        let l = idx.linkables("n", body, 50).unwrap();
        let got: Vec<_> = l.iter().map(|x| x.doc.id.as_str()).collect();
        assert_eq!(got, vec!["ch"], "the linked target is done with");
    }

    #[test]
    fn an_alias_link_retires_the_target_it_names() {
        let idx = idx_with(&[
            (
                "ch",
                "Characters/Paul.md",
                "---\ntype: character\naliases: [Saul]\n---\n",
            ),
            ("n", "Notes/A.md", ""),
        ]);
        // Linked by its alias, then written by its title: still the same
        // document, so it is not offered again.
        assert!(idx
            .linkables("n", "[[Saul]] travelled. Paul wrote later.", 50)
            .unwrap()
            .is_empty());
        // And linked by path, with the prose kept as the alias.
        assert!(idx
            .linkables("n", "[[Characters/Paul|Saul]] went. Saul returned.", 50)
            .unwrap()
            .is_empty());
    }

    #[test]
    fn an_ambiguous_title_is_reported_rather_than_guessed() {
        let idx = idx_with(&[
            ("p1", "Places/Antioch.md", "---\ntype: place\n---\n"),
            ("p2", "Places/Pisidia/Antioch.md", "---\ntype: place\n---\n"),
            ("n", "Notes/A.md", ""),
        ]);
        let l = idx.linkables("n", "Went to Antioch then.", 50).unwrap();
        assert_eq!(l.len(), 1);
        assert_eq!(l[0].ambiguous.len(), 2);
        let amb = idx.ambiguous_titles().unwrap();
        assert_eq!(amb.len(), 1);
        assert_eq!(amb[0].docs.len(), 2);
    }

    #[test]
    fn a_shared_alias_asks_which_page_rather_than_guessing() {
        // Two Places picked from the Bible places, each titled to say which it
        // is and both carrying the plain name as an Alias (PLAN §43): the
        // written "Antioch" names either, so the user picks.
        let idx = idx_with(&[
            (
                "syria",
                "Places/Antioch (of Syria).md",
                "---\ntype: place\ntitle: Antioch (of Syria)\naliases: [Antioch]\n---\n",
            ),
            (
                "pisidia",
                "Places/Antioch (of Pisidia).md",
                "---\ntype: place\ntitle: Antioch (of Pisidia)\naliases: [Antioch]\n---\n",
            ),
            ("n", "Notes/A.md", ""),
        ]);
        let l = idx.linkables("n", "Went to Antioch then.", 50).unwrap();
        assert_eq!(l.len(), 1, "one row for the written name");
        assert_eq!(l[0].matched, "Antioch");
        let ids: Vec<_> = l[0].ambiguous.iter().map(|d| d.id.as_str()).collect();
        assert_eq!(ids, vec!["pisidia", "syria"], "both pages, by path");
    }

    #[test]
    fn a_title_another_page_has_as_an_alias_asks_which_page() {
        // The Vault's own "Antioch", and a second one titled to say which it
        // is with "Antioch" as its Alias: the written name may mean either.
        let idx = idx_with(&[
            ("p1", "Places/Antioch.md", "---\ntype: place\n---\n"),
            (
                "p2",
                "Places/Antioch (of Pisidia).md",
                "---\ntype: place\ntitle: Antioch (of Pisidia)\naliases: [Antioch]\n---\n",
            ),
            ("n", "Notes/A.md", ""),
        ]);
        let l = idx.linkables("n", "Went to Antioch then.", 50).unwrap();
        assert_eq!(l.len(), 1);
        let ids: Vec<_> = l[0].ambiguous.iter().map(|d| d.id.as_str()).collect();
        assert_eq!(ids, vec!["p2", "p1"]);
        // The longer name written in full is that page alone, asked nothing.
        let l = idx
            .linkables("n", "Went to Antioch (of Pisidia) then.", 50)
            .unwrap();
        assert_eq!(l.len(), 1);
        assert_eq!(l[0].doc.id, "p2");
        assert!(l[0].ambiguous.is_empty());
    }

    #[test]
    fn a_board_reference_is_not_an_unresolved_link() {
        // `links.target` holds a written link for a prose row and a document
        // id for a board row. `unresolved` reads every row and asks whether
        // the target names a document, and an id never does — so a Board card
        // used to report its own document as a link pointing nowhere.
        let mut idx = idx_with(&[
            ("n1", "Notes/Steadfast.md", "Body"),
            (
                "comp",
                "Compositions/Talk.md",
                "---
type: composition
---
Body",
            ),
        ]);
        idx.set_board_refs("comp", &["Notes/Steadfast.md".into()])
            .unwrap();
        let unresolved = idx.unresolved().unwrap();
        assert!(
            unresolved.is_empty(),
            "a Board card is not a dangling link: {unresolved:?}"
        );
    }

    #[test]
    fn board_refs_are_not_prose_links() {
        // Placing material on a Board marks it as on the Board, and leaves it
        // a Candidate: the Board is where nothing is committed (PLAN §17.6).
        let mut idx = idx_with(&[
            (
                "n1",
                "Notes/Steadfast.md",
                "---
tags: [endurance]
---
On endurance",
            ),
            (
                "n2",
                "Notes/Patience.md",
                "---
tags: [endurance]
---
On patience",
            ),
            (
                "comp",
                "Compositions/Talk.md",
                "---
type: composition
tags: [endurance]
---
Body",
            ),
        ]);
        idx.set_board_refs("comp", &["Notes/Steadfast.md".into()])
            .unwrap();

        let c = idx.candidates("comp", Lang::En, 10).unwrap().items;
        let steadfast = c.iter().find(|x| x.doc.id == "n1").unwrap();
        let patience = c.iter().find(|x| x.doc.id == "n2").unwrap();
        assert!(steadfast.on_board, "board ref not reported");
        assert!(!steadfast.used, "board ref wrongly counted as used");
        assert!(!patience.on_board);
        assert!(!patience.used);
        // Untouched material sorts before what is already on the Board.
        let order: Vec<&str> = c.iter().map(|x| x.doc.id.as_str()).collect();
        assert_eq!(order, vec!["n2", "n1"]);

        // And the Composition is findable from the document's side.
        let boards = idx.boards_referencing("n1").unwrap();
        assert_eq!(boards.len(), 1);
        assert_eq!(boards[0].id, "comp");
        assert!(idx.boards_referencing("n2").unwrap().is_empty());
    }

    /// Opening an index written before Boards existed must migrate it rather
    /// than fail. Every other test builds a fresh database, which is how a
    /// `CREATE INDEX` on a column older databases lack reached a release.
    #[test]
    fn an_index_predating_boards_opens_and_migrates() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("index.sqlite");
        // The `links` table exactly as a pre-Boards build wrote it: no `kind`.
        {
            let conn = Connection::open(&path).unwrap();
            conn.execute_batch(
                "CREATE TABLE links(from_id TEXT NOT NULL, target TEXT NOT NULL, norm TEXT NOT NULL,
                   alias TEXT, embed INTEGER NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL,
                   property TEXT);
                 INSERT INTO links(from_id, target, norm, alias, embed, start, end, property)
                   VALUES('a', 'Notes/b.md', 'b', NULL, 0, 0, 0, NULL);",
            )
            .unwrap();
        }

        let idx = Index::open(&path).unwrap();

        // The column arrived, the index on it exists, and the row that was
        // already there counts as prose rather than being lost or reclassified.
        let kind: String = idx
            .conn
            .query_row("SELECT kind FROM links WHERE from_id = 'a'", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(kind, "prose");
        let has_index: bool = idx
            .conn
            .prepare("SELECT 1 FROM sqlite_master WHERE type='index' AND name='links_kind'")
            .unwrap()
            .exists([])
            .unwrap();
        assert!(has_index, "links_kind index not created");

        // And opening it again is a no-op rather than a second migration.
        drop(idx);
        assert!(Index::open(&path).is_ok());
    }

    #[test]
    fn board_refs_survive_a_reindex_and_replace_cleanly() {
        let mut idx = idx_with(&[
            ("n1", "Notes/A.md", "A"),
            ("n2", "Notes/B.md", "B"),
            (
                "comp",
                "Compositions/Talk.md",
                "---
type: composition
---
Body",
            ),
        ]);
        idx.set_board_refs("comp", &["Notes/A.md".into()]).unwrap();

        // Re-indexing the Composition's markdown must not drop refs that came
        // from the `.canvas` beside it.
        let text = "---
type: composition
---
Body edited";
        let parsed = document::parse("Compositions/Talk.md", text);
        idx.upsert("comp", "Compositions/Talk.md", 2, text, &parsed, &[])
            .unwrap();
        assert_eq!(idx.board_targets("comp").unwrap(), vec!["n1".to_string()]);

        // Setting refs replaces the previous set rather than adding to it.
        idx.set_board_refs("comp", &["Notes/B.md".into()]).unwrap();
        assert_eq!(idx.board_targets("comp").unwrap(), vec!["n2".to_string()]);

        // A path naming no document is skipped, never a phantom backlink.
        idx.set_board_refs("comp", &["Notes/gone.md".into()])
            .unwrap();
        assert!(idx.board_targets("comp").unwrap().is_empty());
    }

    #[test]
    fn candidates_mark_used_material() {
        // Embedding, linking (by alias) or tagging a document makes it used; sharing a Tag alone does not.
        let idx = idx_with(&[
            (
                "c1",
                "Clippings/A.md",
                "---
type: clipping
tags: [endurance]
---
Quote",
            ),
            (
                "c2",
                "Clippings/B.md",
                "---
type: clipping
tags: [endurance]
---
Quote two",
            ),
            (
                "n1",
                "Notes/Steadfast.md",
                "---
tags: [endurance]
aliases: [Hypomone]
---
Ro 5:3",
            ),
            (
                "n2",
                "Notes/Other.md",
                "---
tags: [endurance]
---
unrelated",
            ),
            (
                "k",
                "Concepts/Endurance.md",
                "---
type: concept
tags: [endurance]
---
",
            ),
            (
                "comp",
                "Compositions/Talk.md",
                "---
type: composition
tags: [endurance]
---
![[A]] and [[hypomone]] #Endurance
Ro 5:3",
            ),
        ]);
        let c = idx.candidates("comp", Lang::En, 10).unwrap().items;
        let rows: Vec<(&str, bool)> = c.iter().map(|x| (x.doc.id.as_str(), x.used)).collect();
        // Unused first, then used; within each, by score (n1 also shares the Passage) then title.
        assert_eq!(
            rows,
            vec![
                ("c2", false),
                ("n2", false),
                ("n1", true),
                ("c1", true),
                ("k", true)
            ]
        );
    }

    #[test]
    fn a_path_link_marks_used_the_candidate_it_opens_alone() {
        // #323: two Notes share a title; a path link names one of them.
        let idx = idx_with(&[
            (
                "n1",
                "Notes/introduction.md",
                "---\ntitle: Introduction\ntags: [grace]\n---\nOne",
            ),
            (
                "n2",
                "Notes/introduction 2.md",
                "---\ntitle: Introduction\ntags: [grace]\n---\nTwo",
            ),
            (
                "second",
                "Compositions/Second.md",
                "---\ntype: composition\ntags: [grace]\n---\n[[Notes/introduction 2|Introduction]]",
            ),
            (
                "first",
                "Compositions/First.md",
                "---\ntype: composition\ntags: [grace]\n---\n![[Notes/Introduction.md]]",
            ),
        ]);
        let used = |comp: &str| {
            let mut v: Vec<(String, bool)> = idx
                .candidates(comp, Lang::En, 10)
                .unwrap()
                .items
                .into_iter()
                .filter(|c| c.doc.doc_type != DocType::Composition)
                .map(|c| (c.doc.id, c.used))
                .collect();
            v.sort();
            v
        };
        assert_eq!(
            used("second"),
            vec![("n1".into(), false), ("n2".into(), true)]
        );
        assert_eq!(
            used("first"),
            vec![("n1".into(), true), ("n2".into(), false)]
        );
    }

    #[test]
    fn candidates_count_every_match_past_the_limit() {
        // 60 Notes share the Composition's Tag; the Composition links 5 of
        // them, so 55 are unused. The list stops at 50; the totals do not.
        let notes: Vec<(String, String, String)> = (0..60)
            .map(|i| {
                (
                    format!("n{i:02}"),
                    format!("Notes/N{i:02}.md"),
                    "---\ntags: [endurance]\n---\nBody".to_string(),
                )
            })
            .collect();
        let comp = (
            "comp".to_string(),
            "Compositions/Talk.md".to_string(),
            "---\ntype: composition\ntags: [endurance]\n---\n[[N00]] [[N01]] [[N02]] [[N03]] [[N04]]"
                .to_string(),
        );
        let docs: Vec<(&str, &str, &str)> = notes
            .iter()
            .chain(std::iter::once(&comp))
            .map(|(a, b, c)| (a.as_str(), b.as_str(), c.as_str()))
            .collect();
        let idx = idx_with(&docs);
        let c = idx.candidates("comp", Lang::En, 50).unwrap();
        assert_eq!(c.items.len(), 50);
        assert_eq!(c.total, 60);
        assert_eq!(c.unused_total, 55);
        // Under the limit the totals match the list.
        let c = idx.candidates("comp", Lang::En, 100).unwrap();
        assert_eq!(c.items.len(), 60);
        assert_eq!(c.total, 60);
        assert_eq!(c.unused_total, 55);
    }

    /// A book with one chapter, a Clipping on each, and a Composition drawing
    /// on whichever Sources `sources` names (spec #205).
    fn drawing_on(sources: &str) -> Index {
        idx_with(&[
            ("book", "Sources/Keep Enduring.md", "---\ntype: source\nkind: book\n---\n"),
            ("ch1", "Sources/Keep Enduring ch1.md", "---\ntype: source\nparent: \"[[Keep Enduring]]\"\n---\n"),
            ("cb", "Clippings/Book quote.md", "---\ntype: clipping\nsource: \"[[Keep Enduring]]\"\n---\nOn the book"),
            ("cc", "Clippings/Chapter quote.md", "---\ntype: clipping\nsource: \"[[Keep Enduring ch1]]\"\ntags: [endurance]\n---\nOn the chapter"),
            ("other", "Compositions/Other talk.md", "---\ntype: composition\n---\nSee [[Keep Enduring]]"),
            ("n", "Notes/Plain.md", "A note on [[Keep Enduring]]"),
            ("comp", "Compositions/Talk.md", &format!("---\ntype: composition\ntags: [endurance]\nsources: {sources}\n---\nBody")),
        ])
    }

    #[test]
    fn candidates_reach_through_an_attached_source() {
        let idx = drawing_on("[\"[[Keep Enduring]]\"]");
        let c = idx.candidates("comp", Lang::En, 50).unwrap();
        let rows: Vec<(&str, u32)> = c
            .items
            .iter()
            .map(|x| (x.doc.id.as_str(), x.score))
            .collect();
        // The chapter's Clipping is reached through the book and shares a
        // Tag: 4, above the Source-only ones at 2. The book itself and the
        // other Composition citing it are never Candidates.
        assert_eq!(rows, vec![("cc", 4), ("cb", 2), ("n", 2)]);
        let cb = &c.items[1];
        assert_eq!(cb.shared_sources, vec!["Keep Enduring"]);
        assert!(cb.shared_tags.is_empty() && cb.shared_passages.is_empty());
        assert!(c.items.iter().all(|x| !x.used));
        assert_eq!(c.total, 3);
        assert_eq!(c.unused_total, 3);
        assert_eq!(c.sources.len(), 1);
        assert_eq!(c.sources[0].name, "Keep Enduring");
        assert_eq!(c.sources[0].doc.as_ref().unwrap().id, "book");
    }

    #[test]
    fn an_attached_source_sharing_a_tag_is_still_not_a_candidate() {
        let idx = idx_with(&[
            ("book", "Sources/Keep Enduring.md", "---\ntype: source\ntags: [endurance]\n---\n"),
            ("cb", "Clippings/Book quote.md", "---\ntype: clipping\nsource: \"[[Keep Enduring]]\"\n---\nOn the book"),
            ("comp", "Compositions/Talk.md", "---\ntype: composition\ntags: [endurance]\nsources: [\"[[Keep Enduring]]\"]\n---\nBody"),
        ]);
        let c = idx.candidates("comp", Lang::En, 50).unwrap();
        let ids: Vec<_> = c.items.iter().map(|x| x.doc.id.as_str()).collect();
        assert_eq!(ids, vec!["cb"]);
        assert_eq!(c.total, 1);
        assert_eq!(c.unused_total, 1);
    }

    #[test]
    fn an_attached_chapter_reaches_only_what_cites_it() {
        let idx = drawing_on("[\"[[Keep Enduring ch1]]\"]");
        let c = idx.candidates("comp", Lang::En, 50).unwrap();
        let ids: Vec<_> = c.items.iter().map(|x| x.doc.id.as_str()).collect();
        assert_eq!(ids, vec!["cc"]);
        assert_eq!(c.items[0].shared_sources, vec!["Keep Enduring ch1"]);
    }

    #[test]
    fn an_attached_source_never_marks_its_clippings_used() {
        let idx = drawing_on("[\"[[Keep Enduring]]\"]");
        let c = idx.candidates("comp", Lang::En, 50).unwrap();
        assert!(c.items.iter().all(|x| !x.used));
        // Mentioning the Clipping does.
        let idx = idx_with(&[
            (
                "book",
                "Sources/Keep Enduring.md",
                "---\ntype: source\n---\n",
            ),
            (
                "cb",
                "Clippings/Book quote.md",
                "---\ntype: clipping\nsource: \"[[Keep Enduring]]\"\n---\nQuote",
            ),
            (
                "cx",
                "Clippings/Another.md",
                "---\ntype: clipping\nsource: \"[[Keep Enduring]]\"\n---\nQuote",
            ),
            (
                "comp",
                "Compositions/Talk.md",
                "---\ntype: composition\nsources: [\"[[Keep Enduring]]\"]\n---\n![[Book quote]]",
            ),
        ]);
        let c = idx.candidates("comp", Lang::En, 50).unwrap();
        let rows: Vec<(&str, bool)> = c
            .items
            .iter()
            .map(|x| (x.doc.id.as_str(), x.used))
            .collect();
        assert_eq!(rows, vec![("cx", false), ("cb", true)]);
        assert_eq!(c.total, 2);
        assert_eq!(c.unused_total, 1);
    }

    #[test]
    fn unresolved_and_non_source_entries_contribute_nothing() {
        let idx = idx_with(&[
            ("note", "Notes/Just a note.md", "A note"),
            (
                "cn",
                "Clippings/On the note.md",
                "---\ntype: clipping\nsource: \"[[Just a note]]\"\n---\nQuote",
            ),
            (
                "comp",
                "Compositions/Talk.md",
                "---\ntype: composition\nsources: [\"[[Gone]]\", \"[[Just a note]]\"]\n---\nBody",
            ),
        ]);
        let c = idx.candidates("comp", Lang::En, 50).unwrap();
        assert!(c.items.is_empty());
        assert_eq!(c.total, 0);
        let names: Vec<(&str, bool)> = c
            .sources
            .iter()
            .map(|s| (s.name.as_str(), s.doc.is_some()))
            .collect();
        assert_eq!(names, vec![("Gone", false), ("Just a note", false)]);
    }

    #[test]
    fn a_source_lists_the_composition_drawing_on_it_in_backlinks() {
        let idx = drawing_on("[\"[[Keep Enduring]]\"]");
        let b = idx.backlinks("book", Lang::En).unwrap();
        let comp = b
            .iter()
            .find(|x| x.doc.id == "comp")
            .expect("comp in backlinks");
        assert_eq!(comp.property.as_deref(), Some("sources"));
    }

    #[test]
    fn natural_order() {
        assert_eq!(natural_cmp("p. 3", "p. 12"), std::cmp::Ordering::Less);
        assert_eq!(natural_cmp("ch. 2", "ch. 10"), std::cmp::Ordering::Less);
    }

    fn board_vault() -> Index {
        idx_with(&[
            (
                "C1",
                "Clippings/steadfast.md",
                "---
type: clipping
title: Endurance is steadfastness
---
> Endurance is remaining steadfast with the right attitude.",
            ),
            (
                "N1",
                "Notes/trials.md",
                "---
type: note
title: Endurance in trials
---
# Endurance in trials

Jas 1:2-4 says to consider it all joy.

## Cross-references

Ro 5:3-5 links tribulation and hope.",
            ),
            (
                "P1",
                "Characters/paul.md",
                "---
type: character
title: Paul
---
",
            ),
            (
                "L1",
                "Notes/letter.md",
                "---
type: note
title: A letter
---
Written by [[Paul]] from prison.",
            ),
        ])
    }

    fn ask(idx: &Index, path: &str, sub: Option<&str>) -> BoardExcerpt {
        idx.board_excerpts(&[(path.to_string(), sub.map(str::to_string))])
            .unwrap()
            .remove(&board_excerpt_key(path, sub))
            .unwrap()
    }

    #[test]
    fn the_same_document_twice_keeps_its_two_excerpts_apart() {
        // A Board may hold the whole Note and one of its sections. Keyed by
        // path alone, the second would overwrite the first and both cards
        // would show the same text.
        let idx = board_vault();
        let path = "Notes/trials.md".to_string();
        let got = idx
            .board_excerpts(&[
                (path.clone(), None),
                (path.clone(), Some("#Cross-references".into())),
            ])
            .unwrap();
        assert_eq!(got.len(), 2, "the two cards collapsed into one");
        assert_eq!(
            got[&board_excerpt_key(&path, None)].text,
            "Jas 1:2-4 says to consider it all joy."
        );
        assert_eq!(
            got[&board_excerpt_key(&path, Some("#Cross-references"))].text,
            "Ro 5:3-5 links tribulation and hope."
        );
    }

    #[test]
    fn a_board_card_shows_body_text_not_just_a_type() {
        // The bug this feature fixes: cards showed only "Clipping" / "Note".
        let idx = board_vault();
        assert_eq!(
            ask(&idx, "Clippings/steadfast.md", None).text,
            "Endurance is remaining steadfast with the right attitude."
        );
        // The Note skips the heading repeating its title.
        assert_eq!(
            ask(&idx, "Notes/trials.md", None).text,
            "Jas 1:2-4 says to consider it all joy."
        );
    }

    #[test]
    fn a_subpath_node_shows_that_section() {
        let got = ask(&board_vault(), "Notes/trials.md", Some("#Cross-references"));
        assert_eq!(got.text, "Ro 5:3-5 links tribulation and hope.");
        assert!(!got.subpath_missing);
    }

    #[test]
    fn an_unresolvable_subpath_is_flagged() {
        let got = ask(&board_vault(), "Notes/trials.md", Some("#Gone"));
        assert!(got.subpath_missing);
        assert_eq!(got.text, "Jas 1:2-4 says to consider it all joy.");
    }

    #[test]
    fn a_subject_hub_with_no_body_falls_back_to_its_mention_count() {
        // PLAN §17.12: a Hub shows its type and mention count. Only when the
        // body says nothing — the fallback, not a second rule.
        let got = ask(&board_vault(), "Characters/paul.md", None);
        assert_eq!(got.text, "");
        assert_eq!(got.mentions, Some(1), "the letter links to Paul");
    }

    #[test]
    fn an_ordinary_document_never_reports_a_mention_count() {
        assert_eq!(ask(&board_vault(), "Notes/letter.md", None).mentions, None);
    }

    #[test]
    fn a_path_outside_the_vault_is_simply_absent() {
        // The card renders that as missing already; saying so twice is not
        // this method's job.
        let idx = board_vault();
        let got = idx
            .board_excerpts(&[("Notes/gone.md".to_string(), None)])
            .unwrap();
        assert!(got.is_empty());
    }

    #[test]
    fn one_call_answers_a_whole_board() {
        let idx = board_vault();
        let got = idx
            .board_excerpts(&[
                ("Clippings/steadfast.md".to_string(), None),
                (
                    "Notes/trials.md".to_string(),
                    Some("#Cross-references".into()),
                ),
                ("Notes/gone.md".to_string(), None),
            ])
            .unwrap();
        assert_eq!(
            got.len(),
            2,
            "the missing path is skipped, the rest answered"
        );
    }

    /// The demo vault's nesting: a periodical holding an issue holding an
    /// article, a book holding a chapter, and a standalone video.
    fn library_vault() -> Index {
        idx_with(&[
            (
                "wt",
                "Sources/the watchtower.md",
                "---\ntype: source\ntitle: The Watchtower\nkind: periodical\nurl: https://example.org/wt\n---\n",
            ),
            (
                "wt3",
                "Sources/the watchtower 2024-03.md",
                "---\ntype: source\ntitle: The Watchtower 2024-03\nkind: issue\ndate: 2024-03\nparent: \"[[The Watchtower]]\"\n---\n",
            ),
            (
                "joy",
                "Sources/keep enduring with joy.md",
                "---\ntype: source\ntitle: Keep Enduring with Joy\nkind: article\nparent: \"[[The Watchtower 2024-03]]\"\n---\n",
            ),
            (
                "ins",
                "Sources/insight.md",
                "---\ntype: source\ntitle: Insight\nkind: book\ncover: Attachments/insight.jpg\ndate: 1988\n---\n",
            ),
            (
                "eph",
                "Sources/insight ephesus.md",
                "---\ntype: source\ntitle: \"Insight: Ephesus\"\nkind: chapter\nparent: \"[[Insight]]\"\n---\n",
            ),
            (
                "mw",
                "Sources/morning worship.md",
                "---\ntype: source\ntitle: Morning Worship\nkind: video\ncover: https://example.org/mw.jpg\n---\n",
            ),
            // Not a Source: the Library must not list it.
            (
                "n",
                "Notes/trials.md",
                "---\ntype: note\ntitle: Trials\n---\nSomething about [[Insight]].\n",
            ),
        ])
    }

    fn entry<'a>(lib: &'a [LibraryEntry], id: &str) -> &'a LibraryEntry {
        lib.iter().find(|e| e.id == id).expect("entry missing")
    }

    #[test]
    fn library_reports_every_source_and_nothing_else() {
        let lib = library_vault().library().unwrap();
        let mut ids: Vec<_> = lib.iter().map(|e| e.id.as_str()).collect();
        ids.sort();
        assert_eq!(ids, vec!["eph", "ins", "joy", "mw", "wt", "wt3"]);
    }

    #[test]
    fn library_carries_what_a_card_needs() {
        let lib = library_vault().library().unwrap();
        let ins = entry(&lib, "ins");
        assert_eq!(ins.kind, "book");
        assert_eq!(ins.cover, "Attachments/insight.jpg");
        assert_eq!(ins.date, "1988");
        assert_eq!(ins.parent_id, None);
        // A remote Cover is reported as written; resolving it is the UI's job.
        assert_eq!(entry(&lib, "mw").cover, "https://example.org/mw.jpg");
        // Absent properties come back empty rather than missing.
        let wt = entry(&lib, "wt");
        assert_eq!(wt.date, "");
        assert_eq!(wt.cover, "");
    }

    #[test]
    fn library_resolves_the_parent_to_an_id() {
        let lib = library_vault().library().unwrap();
        // Written as a title, reported as an id, so a rename cannot orphan it.
        assert_eq!(entry(&lib, "wt3").parent_id.as_deref(), Some("wt"));
        assert_eq!(entry(&lib, "joy").parent_id.as_deref(), Some("wt3"));
        assert_eq!(entry(&lib, "eph").parent_id.as_deref(), Some("ins"));
    }

    #[test]
    fn library_counts_direct_children_not_descendants() {
        let lib = library_vault().library().unwrap();
        // The periodical holds one issue; the article underneath it is the
        // issue's child, not the periodical's. The card says "1 issue".
        assert_eq!(entry(&lib, "wt").child_count, 1);
        assert_eq!(entry(&lib, "wt3").child_count, 1);
        assert_eq!(entry(&lib, "ins").child_count, 1);
        assert_eq!(entry(&lib, "joy").child_count, 0);
        assert_eq!(entry(&lib, "mw").child_count, 0);
    }

    #[test]
    fn a_dangling_parent_leaves_the_child_top_level() {
        // The book is not in the vault, so the chapter has nothing to sit
        // inside. It stays parentless on purpose: the UI shelves it as
        // Unshelved, where the user can see it needs filing (ADR 0012).
        let idx = idx_with(&[(
            "c",
            "Sources/ch1.md",
            "---\ntype: source\ntitle: Chapter 1\nkind: chapter\nparent: \"[[Missing Book]]\"\n---\n",
        )]);
        let lib = idx.library().unwrap();
        assert_eq!(lib.len(), 1);
        assert_eq!(lib[0].parent_id, None);
        assert_eq!(lib[0].kind, "chapter");
    }

    #[test]
    fn library_sorts_numbered_titles_naturally() {
        let idx = idx_with(&[
            (
                "b",
                "Sources/ch10.md",
                "---\ntype: source\ntitle: Chapter 10\nkind: book\n---\n",
            ),
            (
                "a",
                "Sources/ch2.md",
                "---\ntype: source\ntitle: Chapter 2\nkind: book\n---\n",
            ),
        ]);
        let titles: Vec<_> = idx
            .library()
            .unwrap()
            .into_iter()
            .map(|e| e.title)
            .collect();
        assert_eq!(titles, vec!["Chapter 2", "Chapter 10"]);
    }

    #[test]
    fn an_unknown_kind_is_reported_rather_than_rejected() {
        // ADR 0003: the vault is hand-editable. The engine passes `kind`
        // through untouched and lets the UI decide it belongs on Unshelved.
        let idx = idx_with(&[(
            "s",
            "Sources/talk.md",
            "---\ntype: source\ntitle: A Sermon\nkind: sermon\n---\n",
        )]);
        let lib = idx.library().unwrap();
        assert_eq!(lib[0].kind, "sermon");
    }

    #[test]
    fn a_bare_year_is_read_as_a_date() {
        // `date: 1988` with no quotes is a YAML integer. Reading the property
        // as a string only would drop it, and the card would lose its year.
        let idx = idx_with(&[(
            "s",
            "Sources/insight.md",
            "---\ntype: source\ntitle: Insight\nkind: book\ndate: 1988\n---\n",
        )]);
        assert_eq!(idx.library().unwrap()[0].date, "1988");
    }

    #[test]
    fn a_source_with_no_kind_at_all_still_appears() {
        let idx = idx_with(&[(
            "s",
            "Sources/bare.md",
            "---\ntype: source\ntitle: Bare\n---\n",
        )]);
        let lib = idx.library().unwrap();
        assert_eq!(lib.len(), 1);
        assert_eq!(lib[0].kind, "");
    }

    #[test]
    fn child_sources_are_listed_in_natural_order() {
        // Plain `cmp` files "Chapter 10" before "Chapter 2", which makes a
        // Contains list of a dozen chapters read scrambled.
        let idx = idx_with(&[
            (
                "bk",
                "Sources/book.md",
                "---\ntype: source\ntitle: Book\nkind: book\n---\n",
            ),
            (
                "c10",
                "Sources/c10.md",
                "---\ntype: source\ntitle: Chapter 10\nkind: chapter\nparent: \"[[Book]]\"\n---\n",
            ),
            (
                "c2",
                "Sources/c2.md",
                "---\ntype: source\ntitle: Chapter 2\nkind: chapter\nparent: \"[[Book]]\"\n---\n",
            ),
        ]);
        let titles: Vec<_> = idx
            .source_descendants("bk")
            .unwrap()
            .into_iter()
            .map(|d| d.title)
            .collect();
        assert_eq!(titles, vec!["Chapter 2", "Chapter 10"]);
    }
}
