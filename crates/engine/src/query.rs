//! What the UI is allowed to ask the index, as a value.
//!
//! Before this, every read question was spelled out four times: a method on
//! `Index`, a one-line forward on `Vault`, a `#[tauri::command]` that called
//! the forward, and an arm in the debug bridge's hand-written dispatch — plus
//! a method in `api.ts` naming the command as a string. Three of those five
//! added nothing but the name, and the bridge is the one that got forgotten
//! (`set_map_filters` shipped without an arm and only failed in the browser).
//!
//! So a read is a `Query` and its result is an `Answer`, and both cross the
//! serialisation boundary as tagged unions (ADR 0004: the API stays small and
//! document-shaped). Adding a question means adding a variant; the compiler
//! then asks for the arm, which is the part a person forgets.
//!
//! This is a question language, not a query builder: each variant names a
//! question the index already knows how to answer, and dispatch in
//! `Vault::query` calls the same `Index` method as before. `index.rs` and its
//! tests are untouched by design — the waste was in the repetition above it.
//!
//! Not everything the UI reads is here. CRDT reads (Versions, history, a
//! Board) need `&mut` for Loro and read the sync layer rather than the index;
//! writes, settings, attachments and Pairing are their own operations. They
//! keep their own commands, because they are different questions, not the
//! same question wearing a different name.
//!
//! `linkables` is out for a different reason: the engine counts in bytes and
//! CodeMirror counts in UTF-16, so its answer is re-projected offset by offset
//! before it reaches the editor. That is a conversion for one caller, not a
//! question the index answers, and it stays in the command that does it.
use crate::document::DocType;
use crate::index::{
    AmbiguousTitle, Backlink, BoardExcerpt, CandidateList, CoverageCell, DatedProperty, DocSummary,
    DocTag, EventCharacters, EventLink, Graph, GraphLevel, Journey, LibraryEntry, PlaceFact,
    PlaceTie, RegionMember, SearchHit, TrailEntry, UnlinkedMentions, UnresolvedLink,
};
use crate::list_card::{ListCard, ListChoices};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

/// How many Candidates a Composition offers before the list is cut (PLAN §17).
pub const CANDIDATE_LIMIT: usize = 50;
/// How many Unlinked mentions a Hub gathers before it stops looking (ADR 0011).
pub const UNLINKED_LIMIT: usize = 200;
/// How many Linkables are offered for the document being written (ADR 0011).
pub const LINKABLE_LIMIT: usize = 50;
/// How many Bible places the document being written names are offered
/// beside its Linkables (PLAN §51).
pub const NAMED_PLACE_LIMIT: usize = 50;

/// A question for the index.
///
/// A limit is a field with a default rather than a number buried in a
/// forwarding method, so the cap is visible where the question is asked.
/// `rename_all` names the variants; `rename_all_fields` names their fields.
/// Without the second one a multi-word field stays snake_case while the UI
/// sends camelCase, and an `Option` field silently arrives as `None` — which is
/// how every Source's Hub came to list every Clipping in the vault, and how
/// `List` ignored the type it was given.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Query {
    /// Every document, or every document of one type.
    List { doc_type: Option<DocType> },
    /// Every Place that has coordinates, for the Map.
    Places,
    /// Every Source, with what the Library needs to draw a Shelf of Covers.
    Library,
    /// Every Clipping as its own words, or only those citing one Source.
    Clippings { source_id: Option<String> },
    /// The documents that Mention this one.
    Backlinks { id: String },
    /// What was kept from this Source and everything inside it (PLAN §18).
    SourceTrail { id: String },
    /// The Sources sitting inside this one, however deep.
    SourceChildren { id: String },
    /// The Tags on each of these documents, for filtering a list in hand.
    TagsOf { ids: Vec<String> },
    /// Links that name a document the vault does not hold.
    UnresolvedLinks,
    /// The Compositions whose Board holds this document (PLAN §17.6).
    BoardsReferencing { id: String },
    /// What each Board card shows for its document (PLAN §17.12).
    BoardExcerpts { refs: Vec<BoardRef> },
    /// Text in other documents that names this Hub but never linked to it
    /// (ADR 0011). `limit` caps the search, and the answer carries the real
    /// total so the Hub can say how many it did not show.
    UnlinkedMentions {
        id: String,
        #[serde(default = "unlinked_limit")]
        limit: usize,
    },
    /// Titles more than one document answers to, so a link can say which.
    AmbiguousTitles,
    /// Material sharing a Tag or a Passage with this Composition (PLAN §17).
    Candidates {
        id: String,
        #[serde(default = "candidate_limit")]
        limit: usize,
    },
    /// The whole graph at one level of Scripture detail (ADR 0002).
    Graph { level: GraphLevel },
    /// Full-text search, narrowed to `types` when it names any (PLAN §10).
    Search {
        text: String,
        #[serde(default)]
        types: Vec<DocType>,
        limit: usize,
    },
    /// Titles beginning with a prefix, for completion.
    Suggest { prefix: String, limit: usize },
    /// Every Tag in the vault with how many documents carry it.
    Tags,
    /// The documents carrying one Tag.
    Tagged { tag: String },
    /// How many Mentions each Chapter of the Bible has (PLAN §15).
    Coverage,
    /// How many Mentions each Verse of one Chapter has.
    VerseCoverage { book: u8, chapter: u16 },
    /// The documents Mentioning a Passage, at whatever unit it names.
    VerseMentions {
        book: u8,
        chapter: Option<u16>,
        verse: Option<u16>,
    },
    /// The Places linked to by the documents citing a Chapter, or a whole
    /// Book when `chapter` is `None`: the Places of its page on the Map.
    PlacesCiting { book: u8, chapter: Option<u16> },
    /// The page for a Book, Chapter or Verse, if it has come into being.
    ScripturePage {
        book: u8,
        chapter: Option<u16>,
        verse: Option<u16>,
    },
    /// Every Date-typed Property on one document (ADR 0005).
    DatesOf { id: String },
    /// Every parsed Date in the vault, earliest first, for the Timeline.
    Timeline,
    /// Events whose `place` or `characters` Property names this document.
    EventsNaming { id: String },
    /// Every (Event, Subject) pair, for the Timeline's Lanes.
    EventLinks,
    /// Every Event's Character count and `on_all_timelines` overrule, for the
    /// Timeline's Lane rule (ADR 0028).
    EventCharacters,
    /// Every (document, Tag) pair over dated documents, for the Timeline filter.
    TimelineTags,
    /// Every (document, Tag) pair, dated or not, for the Map's Tag filter.
    DocTags,
    /// Every Character↔Place tie, from Characters' `places` and from Events,
    /// or only those touching `id` (a Character or a Place) for its Hub.
    PlaceTies { id: Option<String> },
    /// Every Kinship edge in the Vault as written, with warnings for what
    /// cannot be one (ADR 0024), and every Relation (PLAN §32). The other
    /// direction is derived by the UI.
    Kinship,
    /// One Translation's Descent (CONTEXT.md): what it was made from as
    /// written, the Translations made from it, read from the other side, and
    /// the links left out with why. Empty for any other page.
    Descent { id: String },
    /// Every Journey with its Stops in travel order (ADR 0010).
    Journeys,
    /// Tags, Books and mention counts per Place, for the Map's filters.
    PlaceFacts,
    /// Places without a kind the gazetteer can name (PLAN §27.13).
    KindSuggestions,
    /// Places without a `bible_place` and the Bible places each may be
    /// (PLAN §50), or only those in `ids`.
    PlaceLinks { ids: Option<Vec<String>> },
    /// Every region Border the Vault holds, read from its `.geojson` file
    /// (ADR 0023), with a warning for any that cannot be drawn.
    Borders,
    /// Every Place inside a region's Border, computed at index time (ADR 0023).
    Regions,
    /// The ids of the regions a rough Border is offered for (PLAN §46).
    RoughBorders,
    /// What a Dashboard's List card shows for its choices (spec #616,
    /// `crate::list_card`).
    ListCard { choices: ListChoices },
    /// The Dashboards with a card, of any kind, set to the page `id` (spec
    /// #634), by title (`Vault::dashboards_about`).
    DashboardsAbout { id: String },
    /// The Artifacts whose `carries` names the Translation `id` (CONTEXT.md,
    /// Carries), read from the Artifacts' side and never written in the
    /// Translation's file: oldest first by their `made` Date, undated last,
    /// then by title. Empty for any other page.
    ArtifactsCarrying { id: String },
}

fn unlinked_limit() -> usize {
    UNLINKED_LIMIT
}
fn candidate_limit() -> usize {
    CANDIDATE_LIMIT
}

/// One `file` node's identity on a Board: which document, and which part of it.
///
/// Named here rather than left as a `(String, Option<String>)` for the Tauri
/// layer to christen on its way past.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BoardRef {
    pub path: String,
    pub subpath: Option<String>,
}

/// What the index answered.
///
/// One variant per result shape rather than per question, so two questions
/// that answer with the same thing share an arm. The tag is what lets the UI
/// narrow the type on its side.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", content = "value", rename_all = "camelCase")]
pub enum Answer {
    Docs(Vec<DocSummary>),
    Library(Vec<LibraryEntry>),
    Entries(Vec<TrailEntry>),
    Backlinks(Vec<Backlink>),
    UnresolvedLinks(Vec<UnresolvedLink>),
    TagsOf(HashMap<String, Vec<String>>),
    BoardExcerpts(HashMap<String, BoardExcerpt>),
    UnlinkedMentions(UnlinkedMentions),
    AmbiguousTitles(Vec<AmbiguousTitle>),
    Candidates(CandidateList),
    Graph(Graph),
    Search(Vec<SearchHit>),
    Tags(Vec<TagCount>),
    Coverage(Vec<CoverageCell>),
    VerseCoverage(Vec<VerseCount>),
    Doc(Option<DocSummary>),
    Dates(Vec<DatedProperty>),
    EventLinks(Vec<EventLink>),
    EventCharacters(Vec<EventCharacters>),
    PlaceTies(Vec<PlaceTie>),
    Kinship(crate::kinship::Kinship),
    Descent(crate::descent::Descent),
    DocTags(Vec<DocTag>),
    Journeys(Vec<Journey>),
    PlaceFacts(Vec<PlaceFact>),
    KindSuggestions(Vec<crate::vault::KindSuggestion>),
    PlaceLinks(Vec<crate::place_links::PlaceLink>),
    Borders(Vec<crate::border::Border>),
    Regions(Vec<RegionMember>),
    Ids(Vec<String>),
    ListCard(ListCard),
}

/// How many Mentions one Verse has.
///
/// Named here rather than returned as a `(u16, u32)` for the Tauri layer to
/// christen on its way past.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VerseCount {
    pub verse: u16,
    pub count: u32,
}

/// One Tag and how many documents carry it.
///
/// Named here rather than returned as a `(String, u32)` for the Tauri layer
/// to christen on its way past.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TagCount {
    pub tag: String,
    pub count: u32,
}

#[cfg(test)]
mod wire_tests {
    use super::*;

    /// The UI writes `Query` in camelCase (src/lib/api.ts). A field this enum
    /// spells snake_case is simply not found, and because the fields that
    /// narrow a question are `Option`, the question silently widens instead of
    /// failing: `clippings` answered with every Clipping in the vault, so every
    /// Source's Hub listed all of them, and `list` ignored the type it was
    /// given. Both were `rename_all` naming the variants while the fields kept
    /// their Rust spelling.
    #[test]
    fn a_multi_word_field_is_read_from_its_camel_case_name() {
        let q: Query = serde_json::from_str(r#"{"kind":"clippings","sourceId":"s1"}"#).unwrap();
        assert!(
            matches!(q, Query::Clippings { source_id: Some(ref s) } if s == "s1"),
            "sourceId did not reach source_id: {q:?}"
        );

        let q: Query = serde_json::from_str(r#"{"kind":"list","docType":"note"}"#).unwrap();
        assert!(
            matches!(
                q,
                Query::List {
                    doc_type: Some(crate::document::DocType::Note)
                }
            ),
            "docType did not reach doc_type: {q:?}"
        );
    }

    /// The UI sends a List card's choices as the cards file keeps them.
    #[test]
    fn a_list_card_question_is_read_as_the_ui_sends_it() {
        let q: Query = serde_json::from_str(
            r#"{"kind":"listCard","choices":{"source":"s1","tags":["grace"],"subject":"p1","kinds":["note"],"sourceTitle":"Insight"}}"#,
        )
        .unwrap();
        let Query::ListCard { choices } = q else {
            panic!("not a List card: {q:?}")
        };
        assert_eq!(choices.source(), Some("s1"));
        assert_eq!(choices.subject(), Some("p1"));
        assert_eq!(choices.tags(), ["grace"]);
        assert_eq!(choices.kinds(), ["note"]);
    }

    /// Serialising and reading back is the check that survives a new field:
    /// whatever a variant is called and whatever it holds, the round trip only
    /// works while both ends agree on the spelling.
    #[test]
    fn every_narrowing_question_survives_a_round_trip() {
        let cases = vec![
            Query::Clippings {
                source_id: Some("s1".into()),
            },
            Query::Clippings { source_id: None },
            Query::List {
                doc_type: Some(crate::document::DocType::Clipping),
            },
            Query::List { doc_type: None },
        ];
        for q in cases {
            let json = serde_json::to_string(&q).unwrap();
            let back: Query = serde_json::from_str(&json).unwrap_or_else(|e| panic!("{json}: {e}"));
            assert_eq!(
                format!("{q:?}"),
                format!("{back:?}"),
                "round trip changed {json}"
            );
        }
    }

    /// The one that would have caught it: a serialised `Query` must carry no
    /// snake_case key, because the UI never sends one.
    #[test]
    fn no_question_serialises_a_snake_case_key() {
        let every = vec![
            Query::List { doc_type: None },
            Query::Clippings { source_id: None },
            Query::Backlinks { id: "x".into() },
            Query::SourceTrail { id: "x".into() },
            Query::SourceChildren { id: "x".into() },
            Query::TagsOf { ids: vec![] },
            Query::UnresolvedLinks,
            Query::BoardsReferencing { id: "x".into() },
            Query::UnlinkedMentions {
                id: "x".into(),
                limit: 1,
            },
            Query::AmbiguousTitles,
            Query::DatesOf { id: "x".into() },
            Query::EventsNaming { id: "x".into() },
            Query::PlaceTies {
                id: Some("x".into()),
            },
            Query::Kinship,
            Query::ListCard {
                choices: ListChoices::default(),
            },
            Query::DashboardsAbout { id: "x".into() },
            Query::ArtifactsCarrying { id: "x".into() },
            Query::Descent { id: "x".into() },
            Query::VerseCoverage {
                book: 1,
                chapter: 1,
            },
            Query::PlacesCiting {
                book: 44,
                chapter: Some(16),
            },
        ];
        for q in every {
            let v: serde_json::Value = serde_json::to_value(&q).unwrap();
            for key in v.as_object().expect("a tagged object").keys() {
                assert!(
                    !key.contains('_'),
                    "{q:?} serialises `{key}`, which the UI does not send"
                );
            }
        }
    }
}
