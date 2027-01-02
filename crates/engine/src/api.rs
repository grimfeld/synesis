//! What the UI receives: the shapes the commands answer with, and the commands
//! whose work is more than a call on `Vault`.
//!
//! Shared by the Tauri shell and the browser test build (`crates/web`), so the
//! two cannot drift apart. Offsets here are UTF-16, which is what the editor
//! counts in; the engine itself works in bytes.

use crate::dates::{
    civil_month_name, BibleDate, DateError, DatePick, DateReading, HebrewMonth, Reckoning,
};
use crate::document::DocType;
use crate::index::{DocSummary, Linkable};
use crate::scripture::{Lang, Passage, Unit};
use crate::vault::DocumentView;
use crate::{parser, Vault};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

#[derive(Debug, Clone, Serialize)]
pub struct PassageInfo {
    pub display: String,
    pub book: u8,
    pub start_chapter: u16,
    pub start_verse: Option<u16>,
    pub end_chapter: u16,
    pub end_verse: Option<u16>,
    pub unit: Unit,
}

#[derive(Debug, Clone, Serialize)]
pub struct DetectedRange {
    pub from: usize,
    pub to: usize,
    pub passages: Vec<PassageInfo>,
    pub inferred: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct LinkRange {
    pub from: usize,
    pub to: usize,
    pub target: String,
    pub alias: Option<String>,
    pub embed: bool,
    pub property: Option<String>,
    pub resolved: Option<DocSummary>,
}

#[derive(Debug, Clone, Serialize)]
pub struct TagRange {
    pub from: usize,
    pub to: usize,
    pub name: String,
    pub in_frontmatter: bool,
    pub resolved: Option<DocSummary>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DocumentPayload {
    pub summary: DocSummary,
    pub text: String,
    pub frontmatter: Map<String, Value>,
    pub body_offset: usize,
    pub links: Vec<LinkRange>,
    pub tags: Vec<TagRange>,
    pub references: Vec<DetectedRange>,
}

fn passage_info(p: &Passage, lang: Lang) -> PassageInfo {
    PassageInfo {
        display: p.display(lang),
        book: p.book,
        start_chapter: p.start_chapter,
        start_verse: p.start_verse,
        end_chapter: p.end_chapter,
        end_verse: p.end_verse,
        unit: p.unit(),
    }
}

/// A document as the editor draws it: text plus every decoration, resolved.
pub fn payload(v: &Vault, view: DocumentView) -> DocumentPayload {
    let text = &view.text;
    let u16 = |b: usize| parser::byte_to_utf16(text, b);
    let lang = v.lang();
    DocumentPayload {
        links: view
            .links
            .iter()
            .map(|l| LinkRange {
                from: u16(l.start),
                to: u16(l.end),
                target: l.target.clone(),
                alias: l.alias.clone(),
                embed: l.embed,
                property: l.property.clone(),
                resolved: v.resolve(&l.target).ok().flatten(),
            })
            .collect(),
        tags: view
            .tags
            .iter()
            .map(|t| TagRange {
                from: u16(t.start),
                to: u16(t.end),
                name: t.name.clone(),
                in_frontmatter: t.in_frontmatter,
                resolved: v.resolve(&t.name).ok().flatten(),
            })
            .collect(),
        references: view
            .references
            .iter()
            .map(|d| DetectedRange {
                from: u16(d.start),
                to: u16(d.end),
                passages: d.passages.iter().map(|p| passage_info(p, lang)).collect(),
                inferred: d.inferred,
            })
            .collect(),
        body_offset: u16(view.body_offset),
        summary: view.summary,
        text: view.text,
        frontmatter: view.frontmatter,
    }
}

/// Live detection for the editor: runs on the text as typed.
pub fn detect_passages(text: &str, lang: Lang) -> Vec<DetectedRange> {
    let mut utf16 = parser::Utf16Offsets::new(text);
    parser::detect(text)
        .into_iter()
        .map(|d| DetectedRange {
            from: utf16.at(d.start),
            to: utf16.at(d.end),
            passages: d.passages.iter().map(|p| passage_info(p, lang)).collect(),
            inferred: d.inferred,
        })
        .collect()
}

/// The live preview under a Date field: `{ ok: true, words, …parts }` or
/// `{ ok: false, error }`. The engine is the only Date parser (ADR 0005); the
/// UI never reads the text itself.
///
/// `ok` is written from the variant, so a reading with an error, or an error
/// with parts, cannot be sent.
#[derive(Debug, PartialEq, Eq)]
pub enum DatePreview {
    Read {
        reading: DateReading,
        /// The Date in the picker's form for the app language, in the
        /// Reckoning typed: what the preview shows, and what a pick of the
        /// same Date writes.
        words: String,
    },
    NotADate(DateError),
}

impl Serialize for DatePreview {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        #[derive(Serialize)]
        struct Read<'a> {
            ok: bool,
            words: &'a str,
            #[serde(flatten)]
            date: &'a DateReading,
        }
        #[derive(Serialize)]
        struct NotADate {
            ok: bool,
            error: DateError,
        }
        match self {
            DatePreview::Read { reading, words } => Read {
                ok: true,
                words,
                date: reading,
            }
            .serialize(s),
            DatePreview::NotADate(error) => NotADate {
                ok: false,
                error: *error,
            }
            .serialize(s),
        }
    }
}

/// How the engine reads `text`, with its words in `language`.
pub fn read_date(text: &str, language: Lang) -> DatePreview {
    match BibleDate::read(text) {
        Ok(reading) => DatePreview::Read {
            words: reading.words(language),
            reading,
        },
        Err(error) => DatePreview::NotADate(error),
    }
}

/// One Hebrew month as the Date picker lists it.
#[derive(Debug, Serialize)]
pub struct HebrewMonthEntry {
    pub hebrew_month: HebrewMonth,
    /// Its name in the language, as a pick writes it.
    pub name: &'static str,
    /// The civil month it usually begins in, where the engine sorts it.
    pub civil_month: u8,
}

/// An era marker for each side of year 1, as a pick writes it.
#[derive(Debug, Serialize)]
pub struct EraPair {
    pub bce: &'static str,
    pub ce: &'static str,
}

/// The era markers of each Reckoning.
#[derive(Debug, Serialize)]
pub struct Eras {
    pub common: EraPair,
    pub christian: EraPair,
}

/// Every word the Date picker labels a segment with, in one language.
#[derive(Debug, Serialize)]
pub struct DateWords {
    /// The civil months, January first.
    pub civil_months: [&'static str; 12],
    /// The Hebrew months in the order of the sacred year, Adar I and II last.
    pub hebrew_months: Vec<HebrewMonthEntry>,
    pub eras: Eras,
}

/// The words the Date picker offers, named in `language`: each is the word
/// `write_date` writes for that pick. The UI takes the months' order and
/// names, the Hebrew months' civil months and the era markers from here,
/// never from a table of its own.
pub fn date_words(language: Lang) -> DateWords {
    let eras = |reckoning: Reckoning| EraPair {
        bce: reckoning.era(true, language),
        ce: reckoning.era(false, language),
    };
    DateWords {
        civil_months: std::array::from_fn(|i| {
            civil_month_name(
                language,
                u8::try_from(i + 1).expect("twelve months fit in a u8"),
            )
        }),
        hebrew_months: HebrewMonth::ALL
            .into_iter()
            .map(|hebrew_month| HebrewMonthEntry {
                hebrew_month,
                name: hebrew_month.name(language),
                civil_month: hebrew_month.civil_month(),
            })
            .collect(),
        eras: Eras {
            common: eras(Reckoning::Common),
            christian: eras(Reckoning::Christian),
        },
    }
}

/// The text a Date picker writes into a Date field (#120): `pick` in the
/// picker's form for `language`, keeping the Reckoning and the notes in
/// brackets of `previous_text`, the field's text before the pick. Its
/// `read_date` gives `pick` back. The user's act, never the app's (ADR 0005).
pub fn write_date(pick: &DatePick, language: Lang, previous_text: &str) -> String {
    pick.write(language, previous_text)
}

#[derive(Serialize)]
pub struct NameEntry {
    pub name: String,
    pub id: String,
    #[serde(rename = "type")]
    pub doc_type: DocType,
    pub alias: bool,
}

/// Every title and alias in the vault, for client-side link resolution and autocomplete.
pub fn names(v: &Vault) -> crate::Result<Vec<NameEntry>> {
    let mut out = Vec::new();
    for d in v.list(None)? {
        out.push(NameEntry {
            name: d.title.clone(),
            id: d.id.clone(),
            doc_type: d.doc_type,
            alias: false,
        });
        for a in v.aliases_of(&d.id)? {
            out.push(NameEntry {
                name: a,
                id: d.id.clone(),
                doc_type: d.doc_type,
                alias: true,
            });
        }
    }
    Ok(out)
}

/// Names in the text being written that could become Mentions.
///
/// Takes the live editor body rather than an id: what the writer is looking at
/// has usually not been saved yet, and the caller splices into this exact
/// string, so the offsets come back measured against it — in UTF-16, which is
/// what the editor counts in.
///
/// The body is passed without frontmatter, which is also why a Property
/// holding a name is never offered as prose.
pub fn linkables(v: &Vault, id: &str, text: &str) -> crate::Result<Vec<Linkable>> {
    let mut out = v.linkables(id, text)?;
    for l in &mut out {
        l.start = parser::byte_to_utf16(text, l.start);
        l.end = parser::byte_to_utf16(text, l.end);
    }
    Ok(out)
}

/// Bible places the text being written names that the Vault does not hold,
/// in the order first written (PLAN §51): offered beside the Linkables, and
/// made into a Place when picked.
///
/// Held is a name some page carries as its title or an Alias, whatever page
/// it is; and a Bible place a Place of the Vault already is (PLAN §43) is not
/// offered under another of its names either ("Philippi" when the Vault
/// holds "Philippes"). Offsets are UTF-16, against `text`, as for
/// [`linkables`].
pub fn named_places(v: &Vault, text: &str) -> crate::Result<NamedPlaces> {
    use crate::gazetteer;
    let detected = parser::detect(text);
    let mut out = gazetteer::named_in(text, &detected);
    if out.is_empty() {
        return Ok(NamedPlaces::default());
    }
    let held = v.held_names(&out.iter().map(|n| n.name.as_str()).collect::<Vec<_>>())?;
    out.retain(|n| !held.contains(&crate::index::norm(&n.name)));
    if !out.is_empty() {
        let entries: std::collections::HashSet<&str> = v
            .vault_places()?
            .iter()
            .filter_map(gazetteer::entry_of)
            .collect();
        for n in &mut out {
            n.places.retain(|h| !entries.contains(h.id.as_str()));
        }
        out.retain(|n| !n.places.is_empty());
    }
    let mut hidden = vec![];
    if !out.is_empty() {
        let hidden_folded = crate::hidden_places::folded(v.root());
        let (gone, kept) = out
            .into_iter()
            .partition::<Vec<_>, _>(|n| hidden_folded.contains(&crate::unlinked::fold(&n.name)));
        hidden = gone.into_iter().map(|n| n.name).collect();
        out = kept;
    }
    out.truncate(crate::query::NAMED_PLACE_LIMIT);
    for n in &mut out {
        n.start = parser::byte_to_utf16(text, n.start);
        n.end = parser::byte_to_utf16(text, n.end);
    }
    Ok(NamedPlaces {
        places: out,
        hidden,
    })
}

/// What [`named_places`] answers for one text.
#[derive(Debug, Default, Serialize)]
pub struct NamedPlaces {
    /// The names offered, at most [`crate::query::NAMED_PLACE_LIMIT`].
    pub places: Vec<crate::gazetteer::NamedPlace>,
    /// The names the text would offer but the user hid for the Vault
    /// ([`crate::hidden_places`]), as the gazetteer spells them, in the order
    /// first written. A name the Vault holds is never among them.
    pub hidden: Vec<String>,
}

/// Hide the Bible place `name` from every document's suggestions, for the
/// whole Vault and every Paired Device ([`crate::hidden_places`]).
pub fn hide_named_place(v: &Vault, name: &str) -> crate::Result<()> {
    crate::hidden_places::hide(v.root(), name)
}

/// Offer the Bible place `name` again where the text names it; Undo of
/// [`hide_named_place`].
pub fn show_named_place(v: &Vault, name: &str) -> crate::Result<()> {
    crate::hidden_places::show(v.root(), name)
}

/// Bible places by name for a picker on `page` (PLAN §40): those its
/// Passages name come first ([`crate::gazetteer::search_cited`]). With no
/// page, or one citing no Scripture, by name, then mentions. A query that is
/// a Passage ("Acts 13") then lists the places it names, in verse order.
///
/// Each hit says which of the Vault's Places it is, or may be
/// ([`crate::gazetteer::recognize`], PLAN §43), so the pickers never offer
/// a Place the Vault holds as new. Nothing is written.
pub fn gazetteer(
    v: &Vault,
    query: &str,
    limit: usize,
    page: Option<&str>,
) -> crate::Result<Vec<crate::gazetteer::GazetteerHit>> {
    let cited = match page {
        Some(id) => v.cited_verses(id)?,
        None => vec![],
    };
    let hits = crate::gazetteer::search_cited(query, limit, &cited);
    if hits.is_empty() {
        return Ok(hits);
    }
    Ok(crate::gazetteer::recognize(hits, &v.vault_places()?))
}

/// The verses that name the Place with this `bible_place` ID, by Book, each
/// with whether a document cites it ([`crate::place_verses`], spec #502).
pub fn place_verses(v: &Vault, id: &str) -> crate::Result<Vec<crate::place_verses::BookVerses>> {
    crate::place_verses::place_verses(v, id)
}

/// The sites of a Place whose front matter is `fm`, as its file has it, fences
/// included ([`crate::sites`], ADR 0033). It is the open page's live front
/// matter, not an ID: an edit not saved yet is already in the answer.
pub fn place_sites(fm: &str) -> crate::sites::PlaceSites {
    crate::sites::place_sites(&fields(fm))
}

/// What `edit` changes in the Properties of a Place with this front matter
/// (as [`place_sites`] takes it). It writes nothing: the page applies the
/// changes to its live document, in one save.
pub fn edit_place_sites(
    fm: &str,
    edit: &crate::sites::SiteEdit,
) -> Vec<crate::sites::PropertyChange> {
    crate::sites::edit_place_sites(&fields(fm), edit)
}

/// The Properties of a front matter with its fences.
fn fields(fm: &str) -> serde_json::Map<String, Value> {
    use crate::document::{parse_frontmatter, split_frontmatter};
    let yaml = split_frontmatter(fm).0;
    yaml.map(parse_frontmatter).unwrap_or_default()
}

/// One item of an Artifact's Holds as its page shows it: the text as typed,
/// the Passages it reads as, and whether it was read at all.
#[derive(Debug, Clone, Serialize)]
pub struct HeldInfo {
    pub text: String,
    pub read: bool,
    pub passages: Vec<PassageInfo>,
}

/// The facts of an Artifact the engine reads for its page (ADR 0038).
#[derive(Debug, Clone, Serialize)]
pub struct ArtifactFacts {
    /// One of the five kinds, or null for none or another word.
    pub kind: Option<crate::artifact::ArtifactKind>,
    pub holds: Vec<HeldInfo>,
}

/// What the Artifact with this front matter (as [`place_sites`] takes it) is
/// and Holds, its Passages named in `lang`. The open page's live front
/// matter, so an edit not saved yet is already in the answer.
pub fn artifact_facts(fm: &str, lang: Lang) -> ArtifactFacts {
    let fields = fields(fm);
    ArtifactFacts {
        kind: crate::artifact::kind(&fields),
        holds: crate::artifact::holds(&fields)
            .into_iter()
            .map(|h| HeldInfo {
                read: !h.passages.is_empty(),
                passages: h.passages.iter().map(|p| passage_info(p, lang)).collect(),
                text: h.text,
            })
            .collect(),
    }
}

/// What one linking edit restored, so a batch can be undone.
#[derive(Serialize)]
pub struct LinkedEdit {
    pub id: String,
    /// The document's text before the edit.
    pub before: String,
}

/// The outcome of linking one or more Unlinked mentions.
#[derive(Serialize)]
pub struct LinkResult {
    /// Documents actually rewritten, with the text to restore on undo.
    pub linked: Vec<LinkedEdit>,
    /// Documents skipped because the file had changed since it was indexed.
    pub skipped: Vec<String>,
}

/// One Unlinked mention to link, as the panel lists it.
#[derive(Deserialize)]
pub struct MentionRef {
    pub doc_id: String,
    pub start: usize,
    pub end: usize,
    /// The matched text, checked against the file before anything is written.
    pub matched: String,
}

/// Link some Unlinked mentions of `target_id`.
///
/// One call whether the user clicked a single row or "Link all": a batch that
/// hits a stale offset skips that document and carries on rather than aborting
/// half-done, and reports what it skipped (ADR 0011).
pub fn link_mentions(v: &mut Vault, target_id: &str, mentions: &[MentionRef]) -> LinkResult {
    let mut linked = Vec::new();
    let mut skipped = Vec::new();
    for m in mentions {
        match v.link_mention(&m.doc_id, m.start, m.end, &m.matched, target_id) {
            Ok(before) => linked.push(LinkedEdit {
                id: m.doc_id.clone(),
                before,
            }),
            Err(_) => skipped.push(m.doc_id.clone()),
        }
    }
    LinkResult { linked, skipped }
}

/// Materialise (and return) the page for a Scripture unit, e.g. when the user
/// clicks a detected Passage that has not been written on yet.
pub fn ensure_scripture_page(
    v: &mut Vault,
    book: u8,
    chapter: Option<u16>,
    verse: Option<u16>,
) -> crate::Result<DocSummary> {
    let p = match (chapter, verse) {
        (None, _) => Passage::whole_book(book),
        (Some(c), None) => Passage::chapter(book, c),
        (Some(c), Some(vs)) => Passage::verse(book, c, vs),
    };
    v.materialise(&[p])?;
    v.scripture_doc(book, chapter, verse)?
        .ok_or_else(|| crate::Error::NotFound("scripture page".into()))
}

#[derive(Serialize)]
pub struct BookMeta {
    pub number: u8,
    pub name: String,
    pub english: String,
    pub chapters: Vec<u16>,
    pub hebrew_aramaic: bool,
}

pub fn books(lang: Lang) -> Vec<BookMeta> {
    crate::versification::BOOKS
        .iter()
        .map(|b| BookMeta {
            number: b.number,
            name: crate::names::book_name(b.number, lang).to_string(),
            english: b.english.to_string(),
            chapters: b.chapters.to_vec(),
            hebrew_aramaic: crate::scripture::is_hebrew_aramaic(b.number),
        })
        .collect()
}

/// Copy a dropped, pasted or picked picture into `Attachments/` and return the
/// vault-relative path to write inside `![[…]]` (ADR 0019). `title` is the
/// document the Picture goes into; `file_name` only lends its extension.
pub fn attach_picture(
    root: &std::path::Path,
    title: &str,
    file_name: &str,
    data: &str,
) -> crate::Result<String> {
    use base64::Engine as _;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data.as_bytes())
        .map_err(|e| crate::Error::Invalid(format!("not an image: {e}")))?;
    let now = chrono::Local::now().naive_local();
    crate::attachments::store_picture(root, title, file_name, &bytes, now)
}

/// A Picture's file as a data URL, or `None` when the vault does not hold it
/// (the editor draws "Picture not found" rather than failing).
pub fn read_picture(root: &std::path::Path, target: &str) -> crate::Result<Option<String>> {
    use base64::Engine as _;
    let Some(rel) = crate::attachments::locate_picture(root, target) else {
        return Ok(None);
    };
    let media = crate::attachments::media_type(&rel)
        .ok_or_else(|| crate::Error::Invalid(format!("not an image: {rel}")))?;
    let bytes = std::fs::read(crate::attachments::safe_relative(root, &rel)?)?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
    Ok(Some(format!("data:{media};base64,{b64}")))
}

/// The Place a Border command acts on, with its text and current Border file.
///
/// Refused when `border` already names something that is not a `.geojson`
/// file inside the Vault: a hand-written `border: [[Notes/grace.md]]` must
/// never be overwritten or deleted by a Border command.
fn border_place(v: &Vault, id: &str) -> crate::Result<(DocumentView, Option<String>)> {
    let view = v.read(id)?;
    if view.summary.doc_type != DocType::Place {
        return Err(crate::Error::Invalid(format!(
            "only a Place has a Border, not {}",
            view.summary.title
        )));
    }
    let current = match view.frontmatter.get(crate::border::PROPERTY) {
        None => None,
        Some(value) => match crate::border::link_target(value) {
            None => None,
            Some(target) => Some(
                Vault::border_path(&view.summary.path, value)
                    .ok_or_else(|| crate::Error::Invalid(crate::border::not_a_border(&target)))?,
            ),
        },
    };
    Ok((view, current))
}

/// `border_place`, for a command that gives a Place a Border: only a region
/// has one (ADR 0023).
fn region_place(v: &Vault, id: &str) -> crate::Result<(DocumentView, Option<String>)> {
    let (view, current) = border_place(v, id)?;
    if !crate::border::is_region(view.frontmatter.get("kind")) {
        return Err(crate::Error::Invalid(format!(
            "only a region has a Border; {} is not a region",
            view.summary.title
        )));
    }
    Ok((view, current))
}

/// Write a Border drawn on the Map: the corners, in the order placed, become
/// a `.geojson` file beside the Place, and `border` names it (ADR 0023). A
/// Place that already has a Border keeps its file and has it rewritten.
pub fn save_border(
    v: &mut Vault,
    id: &str,
    corners: &[crate::border::LatLon],
) -> crate::Result<DocumentPayload> {
    // Checked before anything is written, so a refused Border leaves no file.
    crate::border::drawn(corners, 0)?;
    put_border(v, id, |root, rel| crate::border::write(root, rel, corners))
}

/// Import a `.geojson` file picked from disk as a region's Border: copied
/// whole beside the Place, every piece kept, and `border` names it. A Place
/// that already has a Border has that file replaced. A file with no area in
/// it is refused, saying why, and nothing is written.
pub fn import_border(
    v: &mut Vault,
    id: &str,
    file_name: &str,
    text: &str,
) -> crate::Result<DocumentPayload> {
    if let Err(e) = crate::border::parse(text) {
        return Err(crate::Error::Invalid(format!(
            "{file_name} is not a Border: {e}"
        )));
    }
    put_border(v, id, |root, rel| crate::border::import(root, rel, text))
}

/// Give a region the rough Border the app has for it (PLAN §46): the outline
/// becomes a Border file like any other, which says it is a rough one. Only
/// for a region that names no Border, so nothing is ever written over. When
/// the file cannot be written, `border` is taken off again: the region is
/// left as it was, and the rough Border can still be asked for.
pub fn use_rough_border(v: &mut Vault, id: &str) -> crate::Result<DocumentPayload> {
    let (view, current) = region_place(v, id)?;
    let title = &view.summary.title;
    if current.is_some() {
        return Err(crate::Error::Invalid(format!(
            "{title} already has a Border"
        )));
    }
    let place = v.vault_places()?.into_iter().find(|p| p.doc == id);
    let outline = place
        .and_then(|p| crate::rough_border::outline_for(&p))
        .ok_or_else(|| crate::Error::Invalid(format!("no rough Border for {title}")))?;
    let used = put_border(v, id, |root, rel| {
        crate::border::write_rough(root, rel, outline)
    });
    if used.is_err() {
        // The failure told is the first one, whatever becomes of this.
        let _ = v.write(id, &view.text);
    }
    used
}

/// Name a Place's Border file in `border`, then write it with `write`. The
/// file is the one `border` already names, or a new one after the Place's
/// title beside it. Named first so that a save cut short and made again
/// writes the same file: written first, the retry would find the name taken
/// and make a second one beside it.
fn put_border(
    v: &mut Vault,
    id: &str,
    write: impl FnOnce(&std::path::Path, &str) -> crate::Result<()>,
) -> crate::Result<DocumentPayload> {
    let (view, current) = region_place(v, id)?;
    let root = v.root().to_path_buf();
    let rel = match current {
        Some(rel) => rel,
        None => new_border_path(&root, &view)?,
    };
    let link = crate::border::link_to(&view.summary.path, &rel);
    let view = name_border(v, id, view, &link)?;
    write(&root, &rel)?;
    // Written again after a deletion: Pairing carries it, not the tombstone.
    crate::border::revive(v.local_dir(), &rel)?;
    // The Place may be unchanged (a Border rewritten in place): the Places
    // inside it are recomputed from the new file either way.
    v.border_file_changed()?;
    Ok(payload(v, view))
}

/// The Place with `border` set to `link`, written only when it differs.
fn name_border(
    v: &mut Vault,
    id: &str,
    view: DocumentView,
    link: &str,
) -> crate::Result<DocumentView> {
    if view
        .frontmatter
        .get(crate::border::PROPERTY)
        .and_then(Value::as_str)
        == Some(link)
    {
        return Ok(view);
    }
    let text =
        crate::document::set_frontmatter_field(&view.text, crate::border::PROPERTY, Some(link));
    v.write(id, &text)
}

/// A free file beside the Place, after its title, for a Border it does not
/// have yet.
fn new_border_path(root: &std::path::Path, view: &DocumentView) -> crate::Result<String> {
    let name = crate::border::free_name(root, &view.summary.path, &view.summary.title);
    crate::border::path_for(&view.summary.path, &name)
        .ok_or_else(|| crate::Error::Invalid(format!("no place for {name}")))
}

/// Remove a Place's Border: its `border` Property, and its file unless
/// another region names that file too. Any Place may lose a Border, so one
/// whose kind changed can still be cleared.
pub fn delete_border(v: &mut Vault, id: &str) -> crate::Result<DocumentPayload> {
    let (view, current) = border_place(v, id)?;
    if let Some(rel) = current {
        v.drop_border_file(&rel, id)?;
    }
    if !view.frontmatter.contains_key(crate::border::PROPERTY) {
        v.border_file_changed()?;
        return Ok(payload(v, view));
    }
    let text = crate::document::set_frontmatter_field(&view.text, crate::border::PROPERTY, None);
    let view = v.write(id, &text)?;
    Ok(payload(v, view))
}

/// The Timeline's hidden Lanes on this Device (PLAN §16.5): for each Vault id
/// (ADR 0014, not the path), the document ids of the Subjects whose Lane is
/// hidden. Kept in the app settings, never in the Vault.
pub type HiddenLanes = std::collections::BTreeMap<String, Vec<String>>;

/// Replace one Vault's hidden Lanes, keeping the first of any id given twice.
/// An empty list drops the Vault's entry, so the settings file holds only the
/// Vaults with something hidden.
pub fn set_hidden_lanes(all: &mut HiddenLanes, vault_id: &str, ids: Vec<String>) {
    let mut seen = std::collections::HashSet::new();
    let ids: Vec<String> = ids
        .into_iter()
        .filter(|id| seen.insert(id.clone()))
        .collect();
    if ids.is_empty() {
        all.remove(vault_id);
    } else {
        all.insert(vault_id.to_string(), ids);
    }
}

/// How this Device draws the Map (PLAN §44, ADR 0030): Atlas, strong relief
/// on parchment, or Topographic, colours by height and contours in metres.
/// Kept in the app settings, never in the Vault.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MapType {
    #[default]
    Atlas,
    Topographic,
}

/// Reads the map type from the settings file, where a value this version does
/// not know (written by a later one, or by hand) is Atlas rather than a
/// settings file that fails to load. Setting one stays strict.
pub fn map_type_or_atlas<'de, D: serde::Deserializer<'de>>(d: D) -> Result<MapType, D::Error> {
    Ok(serde_json::from_value(Value::deserialize(d)?).unwrap_or_default())
}

/// What the Map's distances are counted in on this Device (spec #544):
/// kilometres, the default, or miles. Kept in the app settings, never in the
/// Vault; heights stay in metres.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DistanceUnit {
    #[default]
    Kilometres,
    Miles,
}

/// Reads the distance unit from the settings file, where a value this version
/// does not know is kilometres rather than a settings file that fails to load,
/// as [`map_type_or_atlas`] does. Setting one stays strict.
pub fn distance_unit_or_kilometres<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> Result<DistanceUnit, D::Error> {
    Ok(serde_json::from_value(Value::deserialize(d)?).unwrap_or_default())
}

/// After a Device was removed (`pairing_remove`, `forget_device`): its
/// folder is no longer counted, so publish every document only it had
/// published, in the short steps merges take
/// ([`crate::turns::publish_in_steps`]), so the other Devices and those that
/// join later still receive them. Then `notify` the peers. `vault` finds the
/// Vault in what `lock` guards. Returns how many documents were published.
pub fn republish_after_removal<T>(
    lock: &crate::turns::FairLock<T>,
    vault: impl FnMut(&mut T) -> Option<&mut Vault>,
    notify: impl FnOnce(),
) -> crate::Result<usize> {
    let published = crate::turns::publish_in_steps(lock, crate::turns::MERGE_STEP, vault, |_| {});
    notify();
    published
}

/// Make the vault folder and the folders each document type is written to.
pub fn prepare_vault_folder(root: &std::path::Path) -> std::io::Result<()> {
    std::fs::create_dir_all(root)?;
    for folder in [
        "Notes",
        "Clippings",
        "Compositions",
        "Sources",
        "Scripture",
        "Places",
        "Characters",
        "Concepts",
        "Events",
        "Journeys",
        "Translations",
        "Artifacts",
        // Pictures the vault owns (ADR 0012, 0019). Referenced by `cover` or
        // `![[…]]`, never indexed: the scanner still reads `.md` only.
        "Attachments",
    ] {
        std::fs::create_dir_all(root.join(folder))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::dates::Certainty::{self, Approximate, Exact, Guess};
    use serde_json::json;

    fn ids(v: &[&str]) -> Vec<String> {
        v.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn a_new_vault_has_a_folder_for_each_topical_subject_and_the_sources() {
        let dir = tempfile::tempdir().unwrap();
        prepare_vault_folder(dir.path()).unwrap();
        for t in DocType::ALL.iter().filter(|t| t.is_linkable_target()) {
            let folder = t.default_folder();
            assert!(dir.path().join(folder).is_dir(), "{folder} missing");
        }
    }

    /// The editor's offsets are counted from one Passage to the next: over
    /// every document of the demo Vault, accents and all, they must be the
    /// ones counted from the start of the text.
    #[test]
    fn passages_of_the_demo_vault_are_where_the_parser_found_them() {
        let demo =
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../examples/demo-vault");
        let mut all = String::new();
        let check = |text: &str| {
            let expected: Vec<(usize, usize, bool)> = parser::detect(text)
                .iter()
                .map(|d| {
                    (
                        parser::byte_to_utf16(text, d.start),
                        parser::byte_to_utf16(text, d.end),
                        d.inferred,
                    )
                })
                .collect();
            let got: Vec<(usize, usize, bool)> = detect_passages(text, Lang::En)
                .iter()
                .map(|r| (r.from, r.to, r.inferred))
                .collect();
            assert_eq!(got, expected);
            got.len()
        };
        for e in walkdir::WalkDir::new(demo).sort_by_file_name() {
            let e = e.unwrap();
            if e.path().extension().is_some_and(|x| x == "md") {
                let text = std::fs::read_to_string(e.path()).unwrap();
                check(&text);
                all.push_str(&text);
                all.push_str("\n🙏 v. 2 à lire\n");
            }
        }
        // The whole Vault as one long Note, an emoji before each bare verse.
        assert!(check(&all) > 100);
    }

    #[test]
    fn the_map_type_is_atlas_until_topographic_is_chosen() {
        assert_eq!(MapType::default(), MapType::Atlas);
        assert_eq!(
            serde_json::to_value(MapType::Atlas).unwrap(),
            json!("atlas")
        );
        assert_eq!(
            serde_json::to_value(MapType::Topographic).unwrap(),
            json!("topographic")
        );
        let chosen: MapType = serde_json::from_value(json!("topographic")).unwrap();
        assert_eq!(chosen, MapType::Topographic);
    }

    #[test]
    fn a_map_type_the_app_does_not_know_is_refused_when_set() {
        assert!(serde_json::from_value::<MapType>(json!("street")).is_err());
        assert!(serde_json::from_value::<MapType>(json!(null)).is_err());
    }

    #[test]
    fn a_settings_file_with_no_or_an_unknown_map_type_reads_as_atlas() {
        #[derive(Deserialize)]
        struct Settings {
            #[serde(default, deserialize_with = "map_type_or_atlas")]
            map_type: MapType,
        }
        let read = |v: Value| serde_json::from_value::<Settings>(v).unwrap().map_type;
        assert_eq!(read(json!({})), MapType::Atlas);
        assert_eq!(read(json!({ "map_type": "street" })), MapType::Atlas);
        assert_eq!(read(json!({ "map_type": 3 })), MapType::Atlas);
        assert_eq!(
            read(json!({ "map_type": "topographic" })),
            MapType::Topographic
        );
    }

    #[test]
    fn distances_are_in_kilometres_until_miles_are_chosen() {
        assert_eq!(DistanceUnit::default(), DistanceUnit::Kilometres);
        assert_eq!(
            serde_json::to_value(DistanceUnit::Kilometres).unwrap(),
            json!("kilometres")
        );
        assert_eq!(
            serde_json::to_value(DistanceUnit::Miles).unwrap(),
            json!("miles")
        );
        // Strict when set: a unit the app does not know is refused.
        assert!(serde_json::from_value::<DistanceUnit>(json!("leagues")).is_err());
    }

    #[test]
    fn a_settings_file_with_no_or_an_unknown_distance_unit_reads_as_kilometres() {
        #[derive(Deserialize)]
        struct Settings {
            #[serde(default, deserialize_with = "distance_unit_or_kilometres")]
            distance_unit: DistanceUnit,
        }
        let read = |v: Value| serde_json::from_value::<Settings>(v).unwrap().distance_unit;
        assert_eq!(read(json!({})), DistanceUnit::Kilometres);
        assert_eq!(
            read(json!({ "distance_unit": "leagues" })),
            DistanceUnit::Kilometres
        );
        assert_eq!(
            read(json!({ "distance_unit": "miles" })),
            DistanceUnit::Miles
        );
    }

    #[test]
    fn hidden_lanes_are_kept_for_each_vault_apart() {
        let mut all = HiddenLanes::new();
        set_hidden_lanes(&mut all, "vault-a", ids(&["paul", "moses"]));
        set_hidden_lanes(&mut all, "vault-b", ids(&["ruth"]));
        assert_eq!(all["vault-a"], ids(&["paul", "moses"]));
        assert_eq!(all["vault-b"], ids(&["ruth"]));
        // Setting one Vault's list replaces it and leaves the other alone.
        set_hidden_lanes(&mut all, "vault-a", ids(&["moses"]));
        assert_eq!(all["vault-a"], ids(&["moses"]));
        assert_eq!(all["vault-b"], ids(&["ruth"]));
    }

    #[test]
    fn an_empty_hidden_lane_list_drops_the_vaults_entry() {
        let mut all = HiddenLanes::new();
        set_hidden_lanes(&mut all, "vault-a", ids(&["paul"]));
        set_hidden_lanes(&mut all, "vault-a", vec![]);
        assert!(all.is_empty());
    }

    #[test]
    fn a_hidden_lane_listed_twice_is_kept_once() {
        let mut all = HiddenLanes::new();
        set_hidden_lanes(&mut all, "v", ids(&["paul", "moses", "paul"]));
        assert_eq!(all["v"], ids(&["paul", "moses"]));
    }

    #[test]
    fn read_date_answers_parts_or_an_error_kind() {
        let v = serde_json::to_value(read_date("c. 1513 BCE", Lang::En)).unwrap();
        assert_eq!(v["ok"], true);
        assert_eq!(v["era_year"], 1513);
        assert_eq!(v["bce"], true);
        assert_eq!(v["certainty"], "approximate");
        assert_eq!(v["precision"], "year");
        assert_eq!(v["reckoning"], "common");
        assert_eq!(v["month"], serde_json::Value::Null);
        let v = serde_json::to_value(read_date("1513–1473 BCE", Lang::En)).unwrap();
        assert_eq!(v["ok"], true);
        assert_eq!(v["last"], json!({ "era_year": 1473, "bce": true }));
        assert_eq!(
            serde_json::to_value(read_date("100–180 BCE", Lang::En)).unwrap(),
            json!({ "ok": false, "error": "backwards_range" })
        );
        assert_eq!(
            serde_json::to_value(read_date("14-15 Nisan 33 CE", Lang::En)).unwrap(),
            json!({ "ok": false, "error": "range_of_days" })
        );
    }

    #[test]
    fn read_date_words_a_range_as_both_its_years() {
        let words = |text: &str, lang: Lang| {
            serde_json::to_value(read_date(text, lang)).unwrap()["words"].clone()
        };
        assert_eq!(words("180-100 BCE", Lang::En), "180–100 BCE");
        assert_eq!(words("180 to 100 BCE", Lang::Fr), "180–100 av. n. è.");
        assert_eq!(words("100 BCE – 50 CE", Lang::En), "100 BCE – 50 CE");
        assert_eq!(
            words("100 av. J.-C. – 50 ap. J.-C.", Lang::En),
            "100 BC – 50 AD"
        );
        assert_eq!(words("c. 180 – c. 100 BCE", Lang::En), "c. 180–100 BCE");
        assert_eq!(words("c. 850–800 BCE", Lang::Fr), "vers 850–800 av. n. è.");
        assert_eq!(words("180–100? BCE", Lang::En), "180–100? BCE");
        assert_eq!(words("180–100? BCE", Lang::Fr), "180–100 ? av. n. è.");
        // A century reads as its years.
        assert_eq!(words("3rd century BCE", Lang::En), "300–201 BCE");
        assert_eq!(words("IVe siècle de n. è.", Lang::Fr), "301–400 de n. è.");
    }

    #[test]
    fn read_date_words_the_date_as_the_picker_writes_it_in_the_language() {
        let words = |text: &str, lang: Lang| {
            serde_json::to_value(read_date(text, lang)).unwrap()["words"].clone()
        };
        // The French forms, whatever spelling was typed.
        assert_eq!(words("v. 1513 av. n. è.", Lang::Fr), "vers 1513 av. n. è.");
        assert_eq!(words("14 nisan 33 CE", Lang::Fr), "14 Nissan 33 de n. è.");
        assert_eq!(words("tammouz 33 CE", Lang::Fr), "Tamouz 33 de n. è.");
        assert_eq!(
            words("14 adar II 33 CE", Lang::Fr),
            "14 Adar II 33 de n. è."
        );
        assert_eq!(words("1 avril 33 CE", Lang::Fr), "1er avril 33 de n. è.");
        assert_eq!(words("~1513 BCE", Lang::En), "c. 1513 BCE");
        // The Reckoning typed, and no notes: the words are the Date alone.
        assert_eq!(
            words("ca. 3 Nissan 33 AD (Jn 19)", Lang::En),
            "c. 3 Nisan 33 AD"
        );
        assert_eq!(words("70 ap. J.-C.", Lang::En), "70 AD");
        assert_eq!(
            serde_json::to_value(read_date("1513", Lang::En)).unwrap(),
            json!({ "ok": false, "error": "no_era" })
        );
    }

    #[test]
    fn date_words_lists_the_sacred_year_with_names_and_civil_months() {
        let fr = serde_json::to_value(date_words(Lang::Fr)).unwrap();
        let hebrew = &fr["hebrew_months"];
        assert_eq!(hebrew.as_array().unwrap().len(), 14);
        assert_eq!(
            hebrew[0],
            json!({ "hebrew_month": "nisan", "name": "Nissan", "civil_month": 4 })
        );
        assert_eq!(
            hebrew[9],
            json!({ "hebrew_month": "tebeth", "name": "Tevet", "civil_month": 1 })
        );
        assert_eq!(
            hebrew[13],
            json!({ "hebrew_month": "adar_ii", "name": "Adar II", "civil_month": 3 })
        );
        assert_eq!(fr["civil_months"][3], "avril");
        assert_eq!(
            fr["eras"],
            json!({
                "common": { "bce": "av. n. è.", "ce": "de n. è." },
                "christian": { "bce": "av. J.-C.", "ce": "ap. J.-C." },
            })
        );
        let en = serde_json::to_value(date_words(Lang::En)).unwrap();
        assert_eq!(en["hebrew_months"][4]["name"], "Ab");
        assert_eq!(en["civil_months"][0], "January");
        assert_eq!(en["eras"]["christian"]["bce"], "BC");
    }

    /// Every word `date_words` lists is exactly the word `write_date` writes
    /// for that pick, so the picker labels its segments with what it writes.
    #[test]
    fn date_words_are_the_words_a_pick_writes() {
        for lang in every_language() {
            let words = date_words(lang);
            let common = &words.eras.common;
            for (previous, eras) in [("", common), ("70 AD", &words.eras.christian)] {
                for (bce, era) in [(true, eras.bce), (false, eras.ce)] {
                    let pick = year(33, bce, Exact);
                    assert_eq!(write_date(&pick, lang, previous), format!("33 {era}"));
                }
            }
            assert_eq!(words.civil_months.len(), 12);
            for (i, name) in words.civil_months.iter().enumerate() {
                let month = u8::try_from(i + 1).unwrap();
                let pick = on(year(33, false, Exact), Some(month), None);
                let text = write_date(&pick, lang, "");
                assert_eq!(text, format!("{name} 33 {}", common.ce));
                let v = serde_json::to_value(read_date(&text, lang)).unwrap();
                assert_eq!(v["month"], month, "{text}");
            }
            assert_eq!(words.hebrew_months.len(), HebrewMonth::ALL.len());
            for entry in &words.hebrew_months {
                let pick = in_hebrew(year(33, false, Exact), entry.hebrew_month, None);
                let text = write_date(&pick, lang, "");
                assert_eq!(text, format!("{} 33 {}", entry.name, common.ce));
                let v = serde_json::to_value(read_date(&text, lang)).unwrap();
                assert_eq!(v["month"], entry.civil_month, "{text}");
            }
        }
    }

    fn year(era_year: u32, bce: bool, certainty: Certainty) -> DatePick {
        DatePick {
            era_year: std::num::NonZeroU32::new(era_year).unwrap(),
            bce,
            certainty,
            month: None,
            hebrew_month: None,
            day: None,
        }
    }

    /// `pick` set to the Hebrew month `name` and `day`.
    fn in_hebrew(pick: DatePick, name: HebrewMonth, day: Option<u8>) -> DatePick {
        DatePick {
            hebrew_month: Some(name),
            day,
            ..pick
        }
    }

    #[test]
    fn write_date_writes_the_hebrew_month_in_the_language() {
        let pick = in_hebrew(year(33, false, Exact), HebrewMonth::Nisan, Some(14));
        assert_eq!(write_date(&pick, Lang::En, ""), "14 Nisan 33 CE");
        assert_eq!(write_date(&pick, Lang::Fr, ""), "14 Nissan 33 de n. è.");
        let adar = in_hebrew(year(33, false, Exact), HebrewMonth::AdarII, Some(30));
        assert_eq!(write_date(&adar, Lang::En, ""), "30 Adar II 33 CE");
        let elul = in_hebrew(year(1513, true, Approximate), HebrewMonth::Elul, Some(1));
        assert_eq!(
            write_date(&elul, Lang::Fr, ""),
            "vers 1er Eloul 1513 av. n. è."
        );
        // A pick regenerates the whole Date part in the picker's form.
        let pick = in_hebrew(year(34, false, Approximate), HebrewMonth::Nisan, Some(3));
        assert_eq!(
            write_date(&pick, Lang::En, "ca. 3 Nissan 33 AD (Jn 19)"),
            "c. 3 Nisan 34 AD (Jn 19)"
        );
    }

    #[test]
    fn write_date_writes_every_hebrew_month_as_the_spec_spells_it() {
        let en = [
            "Nisan", "Iyyar", "Sivan", "Tammuz", "Ab", "Elul", "Tishri", "Heshvan", "Chislev",
            "Tebeth", "Shebat", "Adar", "Adar I", "Adar II",
        ];
        let fr = [
            "Nissan", "Iyar", "Sivan", "Tamouz", "Av", "Eloul", "Tichri", "Hechvan", "Kislev",
            "Tevet", "Chevat", "Adar", "Adar I", "Adar II",
        ];
        for (i, name) in HebrewMonth::ALL.into_iter().enumerate() {
            let pick = in_hebrew(year(33, false, Exact), name, None);
            assert_eq!(write_date(&pick, Lang::En, ""), format!("{} 33 CE", en[i]));
            assert_eq!(
                write_date(&pick, Lang::Fr, ""),
                format!("{} 33 de n. è.", fr[i])
            );
        }
    }

    /// The round trip over everything the picker can set: what `write_date`
    /// writes reads back as the pick, in every language and Reckoning, at
    /// every precision, at every certainty, in either calendar. A language the
    /// parser cannot read fails here.
    #[test]
    fn write_date_round_trips_every_pick() {
        let civil = (1..=12u8).map(|m| (Some(m), None));
        let hebrew = HebrewMonth::ALL.into_iter().map(|h| (None, Some(h)));
        let months: Vec<(Option<u8>, Option<HebrewMonth>)> = std::iter::once((None, None))
            .chain(civil)
            .chain(hebrew)
            .collect();
        for lang in every_language() {
            for (previous, reckoning) in [("", "common"), ("70 ap. J.-C.", "christian")] {
                for (era_year, bce) in [(1513, true), (1, true), (1, false), (33, false)] {
                    for certainty in [Exact, Approximate, Guess] {
                        for &(month, hebrew_month) in &months {
                            let days: &[Option<u8>] = match (month, hebrew_month) {
                                (None, None) => &[None],
                                (_, Some(_)) => &[None, Some(1), Some(14), Some(30)],
                                _ => &[None, Some(1), Some(14), Some(31)],
                            };
                            for &day in days {
                                let pick = DatePick {
                                    month,
                                    hebrew_month,
                                    day,
                                    ..year(era_year, bce, certainty)
                                };
                                let text = write_date(&pick, lang, previous);
                                let v = serde_json::to_value(read_date(&text, lang)).unwrap();
                                let case = format!("{lang:?} {pick:?} -> {text:?}");
                                assert_eq!(v["ok"], true, "{case}");
                                assert_eq!(v["era_year"], era_year, "{case}");
                                assert_eq!(v["bce"], bce, "{case}");
                                assert_eq!(v["certainty"], json!(certainty), "{case}");
                                assert_eq!(v["reckoning"], reckoning, "{case}");
                                assert_eq!(v["hebrew_month"], json!(hebrew_month), "{case}");
                                let civil = month.or(hebrew_month.map(HebrewMonth::civil_month));
                                assert_eq!(v["month"], json!(civil), "{case}");
                                assert_eq!(v["day"], json!(day), "{case}");
                                let precision = match (civil, day) {
                                    (None, _) => "year",
                                    (Some(_), None) => "month",
                                    _ => "day",
                                };
                                assert_eq!(v["precision"], precision, "{case}");
                            }
                        }
                    }
                }
            }
        }
    }

    /// `pick` set to `month` (1–12) and `day`.
    fn on(pick: DatePick, month: Option<u8>, day: Option<u8>) -> DatePick {
        DatePick { month, day, ..pick }
    }

    #[test]
    fn write_date_writes_the_civil_month_and_day_in_the_language() {
        let pick = on(year(33, false, Exact), Some(3), Some(14));
        assert_eq!(write_date(&pick, Lang::En, ""), "14 March 33 CE");
        assert_eq!(write_date(&pick, Lang::Fr, ""), "14 mars 33 de n. è.");
        let month = on(year(1513, true, Approximate), Some(4), None);
        assert_eq!(write_date(&month, Lang::En, ""), "c. April 1513 BCE");
        assert_eq!(
            write_date(&month, Lang::Fr, ""),
            "vers avril 1513 av. n. è."
        );
        // French writes the first of the month as "1er".
        let first = on(year(33, false, Exact), Some(8), Some(1));
        assert_eq!(write_date(&first, Lang::Fr, ""), "1er août 33 de n. è.");
        assert_eq!(write_date(&first, Lang::En, ""), "1 August 33 CE");
        // A day without a month is not a Date the picker writes.
        let stray = on(year(33, false, Exact), None, Some(14));
        assert_eq!(write_date(&stray, Lang::En, ""), "33 CE");
    }

    #[test]
    fn write_date_puts_a_guess_on_the_year_in_place_of_c() {
        let guess = year(2000, true, Guess);
        assert_eq!(write_date(&guess, Lang::En, ""), "2000? BCE");
        assert_eq!(write_date(&guess, Lang::Fr, ""), "2000 ? av. n. è.");
        // The Reckoning and the notes are kept, and "c." gives way to "?".
        assert_eq!(
            write_date(&guess, Lang::En, "c. 1900 BC (Job 42:16)"),
            "2000? BC (Job 42:16)"
        );
        assert_eq!(
            write_date(&guess, Lang::Fr, "vers 1900 av. J.-C."),
            "2000 ? av. J.-C."
        );
        let nisan = in_hebrew(year(33, false, Guess), HebrewMonth::Nisan, Some(14));
        assert_eq!(write_date(&nisan, Lang::En, ""), "14 Nisan 33? CE");
        assert_eq!(write_date(&nisan, Lang::Fr, ""), "14 Nissan 33 ? de n. è.");
    }

    #[test]
    fn read_date_words_a_guess_with_its_question_mark() {
        let words = |text: &str, lang: Lang| {
            serde_json::to_value(read_date(text, lang)).unwrap()["words"].clone()
        };
        assert_eq!(words("? 2000 BCE", Lang::En), "2000? BCE");
        assert_eq!(words("c. 2000? BCE", Lang::En), "2000? BCE");
        assert_eq!(words("2000? BCE", Lang::Fr), "2000 ? av. n. è.");
        let v = serde_json::to_value(read_date("2000 ? av. n. è.", Lang::Fr)).unwrap();
        assert_eq!(v["certainty"], "guess");
    }

    #[test]
    fn write_date_on_empty_text_writes_the_common_era_in_the_language() {
        assert_eq!(
            write_date(&year(1513, true, Approximate), Lang::En, ""),
            "c. 1513 BCE"
        );
        assert_eq!(
            write_date(&year(1513, true, Approximate), Lang::Fr, ""),
            "vers 1513 av. n. è."
        );
        assert_eq!(write_date(&year(33, false, Exact), Lang::En, ""), "33 CE");
        assert_eq!(
            write_date(&year(33, false, Exact), Lang::Fr, "  "),
            "33 de n. è."
        );
    }

    /// Every app language. A new one stops this compiling, so the round trip
    /// below covers it before the picker can write in it.
    fn every_language() -> [Lang; 2] {
        match Lang::En {
            Lang::En | Lang::Fr => [Lang::En, Lang::Fr],
        }
    }

    #[test]
    fn write_date_reads_back_as_the_pick() {
        for lang in every_language() {
            for (previous, reckoning) in [
                ("", "common"),
                ("1000 BC (1 Sam 16)", "christian"),
                ("33 de n. è.", "common"),
                ("70 ap. J.-C.", "christian"),
            ] {
                for (era_year, bce) in [(1513, true), (1, true), (1, false), (2026, false)] {
                    for certainty in [Exact, Approximate, Guess] {
                        let text = write_date(&year(era_year, bce, certainty), lang, previous);
                        let v = serde_json::to_value(read_date(&text, lang)).unwrap();
                        let case = format!("{lang:?} {previous:?} -> {text:?}");
                        assert_eq!(v["ok"], true, "{case}");
                        assert_eq!(v["era_year"], era_year, "{case}");
                        assert_eq!(v["bce"], bce, "{case}");
                        assert_eq!(v["certainty"], json!(certainty), "{case}");
                        assert_eq!(v["reckoning"], reckoning, "{case}");
                        assert_eq!(v["precision"], "year", "{case}");
                    }
                }
            }
        }
    }

    #[test]
    fn write_date_takes_the_pick_as_the_ui_sends_it() {
        let pick: DatePick = serde_json::from_value(
            json!({ "era_year": 1513, "bce": true, "certainty": "approximate" }),
        )
        .unwrap();
        assert_eq!(pick, year(1513, true, Approximate));
        let pick: DatePick =
            serde_json::from_value(json!({ "era_year": 2000, "bce": true, "certainty": "guess" }))
                .unwrap();
        assert_eq!(pick, year(2000, true, Guess));
        // No certainty sent: exact.
        let pick: DatePick =
            serde_json::from_value(json!({ "era_year": 2000, "bce": true })).unwrap();
        assert_eq!(pick, year(2000, true, Exact));
        let pick: DatePick =
            serde_json::from_value(json!({ "era_year": 33, "bce": false, "month": 3, "day": 14 }))
                .unwrap();
        assert_eq!(pick, on(year(33, false, Exact), Some(3), Some(14)));
        // No month 13, no day 32.
        assert!(serde_json::from_value::<DatePick>(
            json!({ "era_year": 1, "bce": false, "month": 13 })
        )
        .is_err());
        assert!(serde_json::from_value::<DatePick>(
            json!({ "era_year": 1, "bce": false, "month": 1, "day": 32 })
        )
        .is_err());
        let pick: DatePick = serde_json::from_value(
            json!({ "era_year": 33, "bce": false, "hebrew_month": "adar_ii", "day": 14 }),
        )
        .unwrap();
        assert_eq!(
            pick,
            in_hebrew(year(33, false, Exact), HebrewMonth::AdarII, Some(14))
        );
        assert!(serde_json::from_value::<DatePick>(
            json!({ "era_year": 1, "bce": false, "hebrew_month": "january" })
        )
        .is_err());
        // There is no year 0.
        assert!(serde_json::from_value::<DatePick>(json!({ "era_year": 0, "bce": true })).is_err());
    }

    #[test]
    fn write_date_keeps_the_reckoning_and_the_note() {
        let y = |n| year(n, true, Exact);
        assert_eq!(
            write_date(&y(1010), Lang::En, "1000 BC (1 Sam 16)"),
            "1010 BC (1 Sam 16)"
        );
        assert_eq!(
            write_date(&y(1010), Lang::Fr, "1000 BC (1 Sam 16)"),
            "1010 av. J.-C. (1 Sam 16)"
        );
        assert_eq!(
            write_date(&year(34, false, Approximate), Lang::En, "33 apr. J.-C."),
            "c. 34 AD"
        );
        assert_eq!(
            write_date(&year(34, false, Exact), Lang::Fr, "c. 33 C.E."),
            "34 de n. è."
        );
        // The picker's own form replaces the Date part, whatever spelling was
        // typed; a note before it moves after it.
        assert_eq!(
            write_date(
                &year(34, false, Approximate),
                Lang::En,
                "(Jn 19) ca. 33 A.D."
            ),
            "c. 34 AD (Jn 19)"
        );
        // Text that names no Reckoning gets the Common Era, and its notes stay.
        assert_eq!(
            write_date(&y(1513), Lang::En, "1513 (Ex 12-13)"),
            "1513 BCE (Ex 12-13)"
        );
        assert_eq!(
            write_date(&y(1513), Lang::En, "(a) whatever (b)"),
            "1513 BCE (a) (b)"
        );
    }
}

#[cfg(test)]
mod border_tests {
    use super::*;
    use crate::border::BorderStatus;
    use crate::query::{Answer, Query};
    use std::fs;

    fn vault() -> (tempfile::TempDir, Vault) {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join("Places")).unwrap();
        fs::write(
            dir.path().join("Places/Judah.md"),
            "---\nid: judah\ntype: place\nkind: region\n---\nThe southern kingdom.\n",
        )
        .unwrap();
        let data = dir.path().join(".data");
        let v = Vault::open(dir.path().join("."), &data, Lang::En).unwrap();
        (dir, v)
    }

    /// `vault`, plus a Note `n`: a document that is not a Place.
    fn vault_with_note() -> (tempfile::TempDir, Vault) {
        let (dir, mut v) = vault();
        fs::create_dir_all(dir.path().join("Notes")).unwrap();
        fs::write(dir.path().join("Notes/N.md"), "---\nid: n\n---\nx\n").unwrap();
        v.scan().unwrap();
        (dir, v)
    }

    fn borders(v: &Vault) -> Vec<crate::border::Border> {
        match v.query(Query::Borders).unwrap() {
            Answer::Borders(b) => b,
            other => panic!("{other:?}"),
        }
    }

    const CORNERS: [[f64; 2]; 3] = [[31.0, 35.0], [31.0, 35.5], [31.6, 35.2]];

    #[test]
    fn writing_a_border_puts_a_geojson_file_beside_the_place_and_links_it() {
        let (dir, mut v) = vault();
        let doc = save_border(&mut v, "judah", &CORNERS).unwrap();
        assert_eq!(doc.frontmatter["border"], "[[Judah.geojson]]");
        let text = fs::read_to_string(dir.path().join("Places/Judah.geojson")).unwrap();
        assert!(text.contains("\"Polygon\""), "{text}");
        // The body is untouched.
        assert!(
            doc.text.ends_with("The southern kingdom.\n"),
            "{}",
            doc.text
        );
        let b = borders(&v);
        assert_eq!(b.len(), 1);
        assert_eq!(b[0].doc, "judah");
        assert_eq!(b[0].status, BorderStatus::Ok);
        assert_eq!(b[0].polygons[0][0][0], [31.0, 35.0]);
        // The link names a file, not a missing document.
        assert!(
            v.unresolved().unwrap().is_empty(),
            "{:?}",
            v.unresolved().unwrap()
        );
    }

    #[test]
    fn editing_a_border_rewrites_the_same_file() {
        let (dir, mut v) = vault();
        save_border(&mut v, "judah", &CORNERS).unwrap();
        let moved = [[30.0, 35.0], [31.0, 35.5], [31.6, 35.2], [31.2, 34.8]];
        let doc = save_border(&mut v, "judah", &moved).unwrap();
        assert_eq!(doc.frontmatter["border"], "[[Judah.geojson]]");
        let files: Vec<_> = fs::read_dir(dir.path().join("Places"))
            .unwrap()
            .flatten()
            .collect();
        assert_eq!(files.len(), 2, "a second Border file was made");
        assert_eq!(borders(&v)[0].polygons[0][0].len(), 5);
    }

    #[test]
    fn a_new_border_never_takes_another_file_s_name() {
        let (dir, mut v) = vault();
        fs::write(dir.path().join("Places/Judah.geojson"), "{}").unwrap();
        let doc = save_border(&mut v, "judah", &CORNERS).unwrap();
        assert_eq!(doc.frontmatter["border"], "[[Judah 2.geojson]]");
        assert_eq!(
            fs::read_to_string(dir.path().join("Places/Judah.geojson")).unwrap(),
            "{}"
        );
    }

    #[test]
    fn deleting_a_border_removes_the_file_and_the_property() {
        let (dir, mut v) = vault();
        save_border(&mut v, "judah", &CORNERS).unwrap();
        let doc = delete_border(&mut v, "judah").unwrap();
        assert!(doc.frontmatter.get("border").is_none());
        assert!(!dir.path().join("Places/Judah.geojson").exists());
        assert!(borders(&v).is_empty());
    }

    #[test]
    fn a_malformed_border_is_reported_on_its_place() {
        let (dir, mut v) = vault();
        save_border(&mut v, "judah", &CORNERS).unwrap();
        fs::write(
            dir.path().join("Places/Judah.geojson"),
            "{\"type\":\"Polygon\"}",
        )
        .unwrap();
        let b = borders(&v);
        assert_eq!(b[0].status, BorderStatus::Malformed);
        assert!(b[0].error.as_deref().unwrap_or("").contains("coordinates"));
    }

    #[test]
    fn only_a_place_takes_a_border() {
        let (dir, mut v) = vault_with_note();
        assert!(save_border(&mut v, "n", &CORNERS).is_err());
        assert!(save_border(&mut v, "judah", &CORNERS[..2]).is_err());
        assert!(!dir.path().join("Places/Judah.geojson").exists());
    }

    const ISLANDS: &str = r#"{"type":"FeatureCollection","features":[
        {"type":"Feature","properties":{"name":"Judah"},"geometry":{"type":"MultiPolygon","coordinates":[
            [[[35.0,31.0],[35.5,31.0],[35.2,31.6],[35.0,31.0]]],
            [[[34.0,30.0],[34.2,30.0],[34.1,30.2],[34.0,30.0]]]]}}]}"#;

    #[test]
    fn importing_a_border_copies_the_file_beside_the_place_and_keeps_every_piece() {
        let (dir, mut v) = vault();
        let doc = import_border(&mut v, "judah", "judah-kingdom.geojson", ISLANDS).unwrap();
        assert_eq!(doc.frontmatter["border"], "[[Judah.geojson]]");
        let text = fs::read_to_string(dir.path().join("Places/Judah.geojson")).unwrap();
        // A copy: the file's own members travel with it.
        assert!(text.contains("\"name\": \"Judah\""), "{text}");
        assert!(
            doc.text.ends_with("The southern kingdom.\n"),
            "{}",
            doc.text
        );
        let b = borders(&v);
        assert_eq!(b.len(), 1);
        assert_eq!(b[0].status, BorderStatus::Ok);
        assert_eq!(b[0].polygons.len(), 2, "a piece of the region was lost");
        assert_eq!(b[0].polygons[1][0][0], [30.0, 34.0]);
    }

    #[test]
    fn an_invalid_file_is_refused_with_its_reason_and_nothing_is_written() {
        let (dir, mut v) = vault();
        for bad in ["{nope", r#"{"type":"Point","coordinates":[35,31]}"#] {
            let e = import_border(&mut v, "judah", "roads.geojson", bad)
                .unwrap_err()
                .to_string();
            assert!(e.contains("roads.geojson"), "{e}");
            assert!(e.contains("not JSON") || e.contains("no Polygon"), "{e}");
        }
        assert!(!dir.path().join("Places/Judah.geojson").exists());
        assert!(v.read("judah").unwrap().frontmatter.get("border").is_none());
    }

    #[test]
    fn importing_over_a_drawn_border_replaces_that_file_and_outranks_it_for_pairing() {
        let (dir, mut v) = vault();
        save_border(&mut v, "judah", &CORNERS).unwrap();
        let p = dir.path().join("Places/Judah.geojson");
        let drawn_stamp: i64 = serde_json::from_str::<Value>(&fs::read_to_string(&p).unwrap())
            .unwrap()["updated"]
            .as_i64()
            .unwrap();
        let doc = import_border(&mut v, "judah", "islands.geojson", ISLANDS).unwrap();
        assert_eq!(doc.frontmatter["border"], "[[Judah.geojson]]");
        let files: Vec<_> = fs::read_dir(dir.path().join("Places"))
            .unwrap()
            .flatten()
            .collect();
        assert_eq!(files.len(), 2, "a second Border file was made");
        let copied: Value = serde_json::from_str(&fs::read_to_string(&p).unwrap()).unwrap();
        assert!(copied["updated"].as_i64().unwrap() > drawn_stamp);
        assert_eq!(borders(&v)[0].polygons.len(), 2);
    }

    #[test]
    fn only_a_place_takes_an_imported_border() {
        let (dir, mut v) = vault_with_note();
        assert!(import_border(&mut v, "n", "islands.geojson", ISLANDS).is_err());
        assert!(!dir.path().join("Notes/N.geojson").exists());
    }

    // ---- Containment (ADR 0023): which Places lie inside a region's Border.

    fn place(dir: &std::path::Path, id: &str, lat: f64, lon: f64) {
        fs::write(
            dir.join(format!("Places/{id}.md")),
            format!("---\nid: {id}\ntype: place\nlat: {lat}\nlon: {lon}\n---\n"),
        )
        .unwrap();
    }

    /// The Places inside `region`, sorted.
    fn members(v: &Vault, region: &str) -> Vec<String> {
        let mut out: Vec<String> = match v.query(Query::Regions).unwrap() {
            Answer::Regions(r) => r
                .into_iter()
                .filter(|m| m.region == region)
                .map(|m| m.place)
                .collect(),
            other => panic!("{other:?}"),
        };
        out.sort();
        out
    }

    /// Judah's Border is lat 31–32, lon 35–36.
    const SQUARE: [[f64; 2]; 4] = [[31.0, 35.0], [31.0, 36.0], [32.0, 36.0], [32.0, 35.0]];

    fn with_places() -> (tempfile::TempDir, Vault) {
        let (dir, mut v) = vault();
        place(dir.path(), "jerusalem", 31.5, 35.5);
        place(dir.path(), "babylon", 32.5, 44.4);
        place(dir.path(), "frontier", 31.0, 35.5);
        v.scan().unwrap();
        (dir, v)
    }

    #[test]
    fn a_region_contains_the_places_inside_and_on_its_border() {
        let (_dir, mut v) = with_places();
        save_border(&mut v, "judah", &SQUARE).unwrap();
        assert_eq!(members(&v, "judah"), ["frontier", "jerusalem"]);
    }

    #[test]
    fn a_place_saved_after_the_border_is_inside_only_where_it_lies() {
        let (dir, mut v) = with_places();
        save_border(&mut v, "judah", &SQUARE).unwrap();
        place(dir.path(), "bethlehem", 31.7, 35.2);
        place(dir.path(), "damascus", 33.5, 36.3);
        v.index_file("Places/bethlehem.md").unwrap();
        v.index_file("Places/damascus.md").unwrap();
        assert_eq!(members(&v, "judah"), ["bethlehem", "frontier", "jerusalem"]);
        // A region lying inside its own Border is not a Place inside itself.
        fs::write(
            dir.path().join("Places/Judah.md"),
            "---\nid: judah\ntype: place\nkind: region\nlat: 31.5\nlon: 35.4\nborder: \"[[Judah.geojson]]\"\n---\nThe southern kingdom.\n",
        )
        .unwrap();
        v.index_file("Places/Judah.md").unwrap();
        assert_eq!(members(&v, "judah"), ["bethlehem", "frontier", "jerusalem"]);
    }

    #[test]
    fn only_a_border_that_changed_is_reported_to_the_views() {
        let (dir, mut v) = with_places();
        save_border(&mut v, "judah", &SQUARE).unwrap();
        assert!(
            v.border_file_changed().unwrap().is_empty(),
            "nothing changed"
        );
        crate::border::write(dir.path(), "Places/Judah.geojson", &SQUARE[..3]).unwrap();
        let changed: Vec<String> = v
            .border_file_changed()
            .unwrap()
            .into_iter()
            .map(|d| d.id)
            .collect();
        assert_eq!(changed, ["judah"]);
    }

    #[test]
    fn a_place_moved_to_another_of_its_sites_takes_its_journeys_and_regions_along() {
        use crate::sites::{SiteEdit, SiteRef};
        let (dir, mut v) = with_places();
        save_border(&mut v, "judah", &SQUARE).unwrap();
        let emmaus = "---\nid: emmaus\ntype: place\nbible_place: ae7274b\nlat: 31.7929\nlon: 35.1642\nmodern_name: Qalunya\n---\nThe road.\n";
        fs::write(dir.path().join("Places/Emmaus.md"), emmaus).unwrap();
        fs::create_dir_all(dir.path().join("Journeys")).unwrap();
        fs::write(
            dir.path().join("Journeys/Walk.md"),
            "---\nid: walk\ntype: journey\nplaces: [\"[[Emmaus]]\"]\n---\n",
        )
        .unwrap();
        v.scan().unwrap();
        let stop = |v: &Vault| match v.query(Query::Journeys).unwrap() {
            Answer::Journeys(j) => {
                let d = j[0].stops[0].doc.clone().unwrap();
                (d.lat.unwrap(), d.lon.unwrap())
            }
            other => panic!("{other:?}"),
        };
        assert_eq!(stop(&v), (31.7929, 35.1642));
        assert!(members(&v, "judah").contains(&"emmaus".to_string()));

        // Emmaus Nicopolis is west of the Border.
        let edit = SiteEdit::UseMain {
            site: SiteRef {
                name: Some("Emmaus Nicopolis".into()),
                lat: 31.8393,
                lon: 34.9895,
                main: false,
            },
            unnamed: String::new(),
        };
        let moved = edit_place_sites(emmaus, &edit)
            .iter()
            .fold(emmaus.to_string(), |text, c| {
                let value = c.value.as_ref().map(|v| v.to_string());
                crate::document::set_frontmatter_field(&text, &c.key, value.as_deref())
            });
        fs::write(dir.path().join("Places/Emmaus.md"), moved).unwrap();
        v.index_file("Places/Emmaus.md").unwrap();
        assert_eq!(stop(&v), (31.8393, 34.9895));
        assert!(!members(&v, "judah").contains(&"emmaus".to_string()));
    }

    #[test]
    fn a_region_without_a_border_contains_nothing() {
        let (_dir, v) = with_places();
        assert!(members(&v, "judah").is_empty());
    }

    #[test]
    fn every_piece_of_an_imported_multipolygon_contains() {
        let (dir, mut v) = with_places();
        place(dir.path(), "isle", 30.1, 34.1);
        v.scan().unwrap();
        import_border(&mut v, "judah", "islands.geojson", ISLANDS).unwrap();
        // The frontier town sits on a corner of the first piece; the isle
        // lies in the second.
        assert_eq!(members(&v, "judah"), ["frontier", "isle"]);
    }

    #[test]
    fn containment_follows_an_edited_border_and_a_moved_place() {
        let (dir, mut v) = with_places();
        save_border(&mut v, "judah", &SQUARE).unwrap();
        // Drawn again, smaller: the frontier town falls outside.
        save_border(
            &mut v,
            "judah",
            &[[31.2, 35.0], [31.2, 36.0], [32.0, 36.0], [32.0, 35.0]],
        )
        .unwrap();
        assert_eq!(members(&v, "judah"), ["jerusalem"]);
        // Babylon moved into it, as an edit in Obsidian would.
        place(dir.path(), "babylon", 31.8, 35.8);
        v.index_file("Places/babylon.md").unwrap();
        assert_eq!(members(&v, "judah"), ["babylon", "jerusalem"]);
        // The Border file changed on disk, with the Place untouched.
        fs::write(
            dir.path().join("Places/Judah.geojson"),
            r#"{"type":"Polygon","coordinates":[[[35,31],[36,31],[36,31.6],[35,31.6],[35,31]]]}"#,
        )
        .unwrap();
        v.border_file_changed().unwrap();
        assert_eq!(members(&v, "judah"), ["frontier", "jerusalem"]);
        // And removed with its Property: nothing is inside any more.
        delete_border(&mut v, "judah").unwrap();
        assert!(members(&v, "judah").is_empty());
    }

    #[test]
    fn a_border_changed_while_closed_is_read_again_on_open() {
        let (dir, mut v) = with_places();
        save_border(&mut v, "judah", &SQUARE).unwrap();
        fs::write(
            dir.path().join("Places/Judah.geojson"),
            r#"{"type":"Polygon","coordinates":[[[44,32],[45,32],[45,33],[44,33],[44,32]]]}"#,
        )
        .unwrap();
        v.scan().unwrap();
        assert_eq!(members(&v, "judah"), ["babylon"]);
    }

    #[test]
    fn a_vanished_place_or_region_leaves_no_containment() {
        let (dir, mut v) = with_places();
        save_border(&mut v, "judah", &SQUARE).unwrap();
        fs::remove_file(dir.path().join("Places/jerusalem.md")).unwrap();
        v.scan().unwrap();
        assert_eq!(members(&v, "judah"), ["frontier"]);
        v.delete("judah").unwrap();
        assert!(members(&v, "judah").is_empty());
    }

    // ---- What a Border command may touch (review of #34).

    fn judah_with_border(dir: &std::path::Path, v: &mut Vault, border: &str) {
        fs::write(
            dir.join("Places/Judah.md"),
            format!("---\nid: judah\ntype: place\nkind: region\nborder: \"{border}\"\n---\nThe southern kingdom.\n"),
        )
        .unwrap();
        v.scan().unwrap();
    }

    #[test]
    fn a_border_naming_a_note_is_never_written_over_or_deleted() {
        let (dir, mut v) = vault();
        fs::create_dir_all(dir.path().join("Notes")).unwrap();
        fs::write(dir.path().join("Notes/grace.md"), "Grace.\n").unwrap();
        judah_with_border(dir.path(), &mut v, "[[Notes/grace.md]]");
        let grace = fs::read_to_string(dir.path().join("Notes/grace.md")).unwrap();
        let e = save_border(&mut v, "judah", &CORNERS)
            .unwrap_err()
            .to_string();
        assert!(
            e.contains("Notes/grace.md") && e.contains(".geojson"),
            "{e}"
        );
        assert!(import_border(&mut v, "judah", "islands.geojson", ISLANDS).is_err());
        assert!(delete_border(&mut v, "judah").is_err());
        assert_eq!(
            fs::read_to_string(dir.path().join("Notes/grace.md")).unwrap(),
            grace
        );
        assert_eq!(
            v.read("judah").unwrap().frontmatter["border"],
            "[[Notes/grace.md]]"
        );
        // The Map says why it draws nothing, and nothing is read as a Border.
        let b = borders(&v);
        assert_eq!(b[0].status, BorderStatus::Malformed);
        assert!(b[0].error.as_deref().unwrap().contains("Notes/grace.md"));
        // Deleting the Place leaves the note alone too.
        v.delete("judah").unwrap();
        assert!(dir.path().join("Notes/grace.md").exists());
    }

    #[test]
    fn a_border_out_of_the_vault_is_refused() {
        let (dir, mut v) = vault();
        let outside = dir.path().parent().unwrap().join("outside.geojson");
        judah_with_border(dir.path(), &mut v, "[[../outside.geojson]]");
        assert!(save_border(&mut v, "judah", &CORNERS).is_err());
        assert!(delete_border(&mut v, "judah").is_err());
        assert!(!outside.exists());
        judah_with_border(dir.path(), &mut v, "[[.bible-study/x.geojson]]");
        assert!(save_border(&mut v, "judah", &CORNERS).is_err());
        assert!(!dir.path().join(".bible-study/x.geojson").exists());
    }

    fn second_region(dir: &std::path::Path, v: &mut Vault) {
        fs::write(
            dir.join("Places/Kingdom.md"),
            "---\nid: kingdom\ntype: place\nkind: region\nborder: \"[[Judah.geojson]]\"\n---\n",
        )
        .unwrap();
        v.scan().unwrap();
    }

    #[test]
    fn deleting_a_border_another_region_names_keeps_the_file() {
        let (dir, mut v) = vault();
        save_border(&mut v, "judah", &CORNERS).unwrap();
        second_region(dir.path(), &mut v);
        let doc = delete_border(&mut v, "judah").unwrap();
        assert!(doc.frontmatter.get("border").is_none());
        assert!(
            dir.path().join("Places/Judah.geojson").exists(),
            "the other region's Border went"
        );
        assert_eq!(borders(&v).len(), 1);
        // The last region to let go of it takes the file with it.
        delete_border(&mut v, "kingdom").unwrap();
        assert!(!dir.path().join("Places/Judah.geojson").exists());
    }

    #[test]
    fn deleting_a_region_deletes_its_border_unless_another_names_it() {
        let (dir, mut v) = vault();
        save_border(&mut v, "judah", &CORNERS).unwrap();
        second_region(dir.path(), &mut v);
        v.delete("judah").unwrap();
        assert!(
            dir.path().join("Places/Judah.geojson").exists(),
            "a Border still named went"
        );
        v.delete("kingdom").unwrap();
        assert!(
            !dir.path().join("Places/Judah.geojson").exists(),
            "the Border outlived its region"
        );
    }

    fn geojson_files(dir: &std::path::Path) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(dir.join("Places"))
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().to_string())
            .filter(|n| n.ends_with(".geojson"))
            .collect();
        names.sort();
        names
    }

    #[test]
    fn a_border_saved_again_after_a_crash_halfway_ends_as_one_save_does() {
        let (dir, mut v) = vault();
        // The app stops after the file is written and before anything else.
        let crashed = put_border(&mut v, "judah", |root, rel| {
            crate::border::write(root, rel, &CORNERS)?;
            Err(crate::Error::Invalid("the app stopped".into()))
        });
        assert!(crashed.is_err());
        let doc = save_border(&mut v, "judah", &CORNERS).unwrap();
        assert_eq!(doc.frontmatter["border"], "[[Judah.geojson]]");
        assert_eq!(
            geojson_files(dir.path()),
            ["Judah.geojson"],
            "a second Border file was made"
        );
        assert_eq!(borders(&v)[0].status, BorderStatus::Ok);
    }

    #[test]
    fn a_region_whose_border_is_downloading_is_not_deleted_halfway() {
        let (dir, mut v) = vault();
        save_border(&mut v, "judah", &CORNERS).unwrap();
        // iCloud evicted the Border: only its placeholder is on disk.
        let file = dir.path().join("Places/Judah.geojson");
        fs::remove_file(&file).unwrap();
        fs::write(crate::cloud::placeholder_of(&file).unwrap(), "").unwrap();
        assert!(v.delete("judah").is_err());
        // Refused whole: the region is still there to delete once it arrives.
        assert!(
            dir.path().join("Places/Judah.md").exists(),
            "the region went without its Border"
        );
        assert!(v.read("judah").is_ok());
    }

    #[test]
    fn a_deleted_border_leaves_a_tombstone_for_pairing() {
        let (dir, mut v) = vault();
        save_border(&mut v, "judah", &CORNERS).unwrap();
        let named = crate::border::manifest(v.root(), v.local_dir());
        assert_eq!(named.len(), 1);
        assert!(!named[0].deleted);
        delete_border(&mut v, "judah").unwrap();
        let m = crate::border::manifest(v.root(), v.local_dir());
        assert_eq!(m.len(), 1);
        assert!(m[0].deleted && m[0].stamp > named[0].stamp, "{m:?}");
        // Drawn again: the file travels, not the tombstone.
        save_border(&mut v, "judah", &CORNERS).unwrap();
        let m = crate::border::manifest(v.root(), v.local_dir());
        assert!(!m[0].deleted);
        assert!(dir.path().join("Places/Judah.geojson").exists());
    }

    #[test]
    fn only_the_border_files_regions_name_are_offered_to_pairing() {
        let (dir, mut v) = vault();
        save_border(&mut v, "judah", &CORNERS).unwrap();
        fs::write(dir.path().join("Places/roads.geojson"), ISLANDS).unwrap();
        // A settlement that sets `border` by hand does not make it a Border.
        fs::write(
            dir.path().join("Places/Town.md"),
            "---\nid: town\ntype: place\nkind: settlement\nborder: \"[[roads.geojson]]\"\n---\n",
        )
        .unwrap();
        v.scan().unwrap();
        let names: Vec<String> = crate::border::manifest(v.root(), v.local_dir())
            .into_iter()
            .map(|e| e.name)
            .collect();
        assert_eq!(names, ["Places/Judah.geojson"]);
        assert_eq!(borders(&v).len(), 1, "a settlement's `border` was drawn");
    }

    #[test]
    fn only_a_region_takes_a_border() {
        let (dir, mut v) = vault();
        fs::write(
            dir.path().join("Places/Town.md"),
            "---\nid: town\ntype: place\nkind: settlement\nlat: 31.5\nlon: 35.2\n---\n",
        )
        .unwrap();
        v.scan().unwrap();
        let e = save_border(&mut v, "town", &CORNERS)
            .unwrap_err()
            .to_string();
        assert!(e.contains("region"), "{e}");
        assert!(import_border(&mut v, "town", "islands.geojson", ISLANDS).is_err());
        assert!(!dir.path().join("Places/Town.geojson").exists());
        // A kind typed by hand still names a region.
        fs::write(
            dir.path().join("Places/Town.md"),
            "---\nid: town\ntype: place\nkind: Région\n---\n",
        )
        .unwrap();
        v.scan().unwrap();
        assert!(save_border(&mut v, "town", &CORNERS).is_ok());
    }

    // ---- Rough Borders (PLAN §46).

    /// `vault`, plus Egypt (a region with an outline) and Places in and out of it.
    fn vault_with_egypt() -> (tempfile::TempDir, Vault) {
        let (dir, mut v) = vault();
        for (id, title, fm) in [
            (
                "egypt",
                "Egypt",
                "kind: region\nbible_place: af301ca\nlat: 30.1294\nlon: 31.3075",
            ),
            (
                "memphis",
                "Memphis",
                "kind: settlement\nlat: 29.8446\nlon: 31.2508",
            ),
            (
                "jerusalem",
                "Jerusalem",
                "kind: settlement\nlat: 31.7767\nlon: 35.2342",
            ),
        ] {
            fs::write(
                dir.path().join(format!("Places/{title}.md")),
                format!("---\nid: {id}\ntype: place\n{fm}\n---\nMy words.\n"),
            )
            .unwrap();
        }
        v.scan().unwrap();
        (dir, v)
    }

    fn egypt_file(dir: &tempfile::TempDir) -> Value {
        let text = fs::read_to_string(dir.path().join("Places/Egypt.geojson")).unwrap();
        serde_json::from_str(&text).unwrap()
    }

    fn offered(v: &Vault) -> Vec<String> {
        match v.query(Query::RoughBorders).unwrap() {
            Answer::Ids(ids) => ids,
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn using_a_rough_border_writes_the_outline_as_an_ordinary_border() {
        let (dir, mut v) = vault_with_egypt();
        let path = dir.path().join("Places/Egypt.md");
        let before = fs::read_to_string(&path).unwrap();
        let doc = use_rough_border(&mut v, "egypt").unwrap();
        assert_eq!(doc.frontmatter["border"], "[[Egypt.geojson]]");
        // Apart from `border`, the Place's text and position are as they were.
        let after = fs::read_to_string(&path).unwrap();
        assert_eq!(after.replace("border: \"[[Egypt.geojson]]\"\n", ""), before);
        // An area like any other, that says it is a rough one and of when it is.
        let file = egypt_file(&dir);
        assert_eq!(file["rough"], "OpenBible.info");
        assert!(file["updated"].as_i64().unwrap() > 0);
        let b = &borders(&v)[0];
        assert_eq!((b.status, b.rough), (BorderStatus::Ok, true));
        assert_eq!(
            b.polygons,
            vec![vec![crate::rough_border::outline("af301ca")
                .unwrap()
                .to_vec()]]
        );
        assert_eq!(members(&v, "egypt"), ["memphis"]);
    }

    #[test]
    fn a_rough_border_drawn_over_is_the_user_s_own() {
        let (dir, mut v) = vault_with_egypt();
        use_rough_border(&mut v, "egypt").unwrap();
        save_border(&mut v, "egypt", &CORNERS).unwrap();
        assert!(egypt_file(&dir).get("rough").is_none());
        assert!(!borders(&v)[0].rough);
        // Another tool's `rough` of its own is not our credit.
        import_border(
            &mut v,
            "egypt",
            "x.geojson",
            &ISLANDS.replacen('{', "{\"rough\":true,", 1),
        )
        .unwrap();
        assert!(!borders(&v)[0].rough);
    }

    #[test]
    fn a_rough_border_is_offered_for_a_region_with_an_outline_and_no_border() {
        let (_dir, mut v) = vault_with_egypt();
        // Judah is a region without an outline; Memphis is no region.
        assert_eq!(offered(&v), ["egypt"]);
        use_rough_border(&mut v, "egypt").unwrap();
        assert!(offered(&v).is_empty());
        delete_border(&mut v, "egypt").unwrap();
        assert_eq!(offered(&v), ["egypt"]);
    }

    #[test]
    fn a_rough_border_is_refused_where_it_is_not_offered() {
        let (dir, mut v) = vault_with_egypt();
        for id in ["judah", "memphis"] {
            assert!(use_rough_border(&mut v, id).is_err(), "{id}");
            assert!(v.read(id).unwrap().frontmatter.get("border").is_none());
        }
        // Never written over a Border the region has.
        save_border(&mut v, "egypt", &CORNERS).unwrap();
        let drawn = egypt_file(&dir);
        assert!(use_rough_border(&mut v, "egypt").is_err());
        assert_eq!(egypt_file(&dir), drawn);
    }

    #[test]
    fn a_rough_border_that_cannot_be_written_leaves_the_place_as_it_was() {
        let (dir, mut v) = vault_with_egypt();
        let path = dir.path().join("Places/Egypt.md");
        let before = fs::read_to_string(&path).unwrap();
        // A folder where the file is prepared: the write fails.
        let blocked = dir.path().join("Places/Egypt.geojson.part");
        fs::create_dir(&blocked).unwrap();
        assert!(use_rough_border(&mut v, "egypt").is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), before);
        // Still offered, and it works once the disk does.
        assert_eq!(offered(&v), ["egypt"]);
        fs::remove_dir(&blocked).unwrap();
        use_rough_border(&mut v, "egypt").unwrap();
    }

    #[test]
    fn border_is_a_built_in_link() {
        assert_eq!(
            crate::properties::PropertySchema::builtin()
                .types
                .get("border"),
            Some(&crate::properties::PropertyType::Link)
        );
    }
}

#[cfg(test)]
mod gazetteer_tests {
    use super::*;
    use crate::gazetteer::Tie;
    use crate::scripture::VerseId;
    use std::fs;

    const SYRIA: &str = "ae41ab4";
    const PISIDIA: &str = "a6c704a";

    /// A Vault of Notes, one per `(id, body)`.
    fn vault(notes: &[(&str, &str)]) -> (tempfile::TempDir, Vault) {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join("Notes")).unwrap();
        for (id, body) in notes {
            fs::write(
                dir.path().join(format!("Notes/{id}.md")),
                format!("---\nid: {id}\n---\n{body}\n"),
            )
            .unwrap();
        }
        let data = dir.path().join(".data");
        let v = Vault::open(dir.path().join("."), &data, Lang::En).unwrap();
        (dir, v)
    }

    fn first_antioch(hits: &[crate::gazetteer::GazetteerHit]) -> &str {
        hits.iter()
            .map(|h| h.id.as_str())
            .find(|id| [SYRIA, PISIDIA].contains(id))
            .unwrap()
    }

    #[test]
    fn places_named_in_the_page_s_cited_verse_come_first() {
        let (_dir, v) = vault(&[
            ("pisidia", "Paul preaches in Acts 13:14."),
            ("syria", "The church of Acts 13:1."),
            ("none", "No Scripture here."),
        ]);
        let hits = |page| gazetteer(&v, "Antioch", 8, page).unwrap();
        assert_eq!(first_antioch(&hits(Some("pisidia"))), PISIDIA);
        assert_eq!(first_antioch(&hits(Some("syria"))), SYRIA);
        // No Scripture on the page, or no page: by name, then mentions.
        assert_eq!(hits(Some("none")), crate::gazetteer::search("Antioch", 8));
        assert_eq!(hits(None), crate::gazetteer::search("Antioch", 8));
    }

    /// The Vault's Places tied to the hit `id`, as (doc, tie).
    fn ties_of(hits: &[crate::gazetteer::GazetteerHit], id: &str) -> Vec<(String, Tie)> {
        let hit = hits.iter().find(|h| h.id == id).unwrap();
        hit.vault.iter().map(|t| (t.doc.clone(), t.tie)).collect()
    }

    #[test]
    fn the_lookup_says_which_bible_places_the_vault_holds() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join("Places")).unwrap();
        let place = |file: &str, fm: &str| {
            fs::write(
                dir.path().join(format!("Places/{file}.md")),
                format!("---\n{fm}\n---\n"),
            )
            .unwrap()
        };
        // Antioch in Syria, renamed and moved, still carries its ID.
        place(
            "Home church",
            "id: syria\ntype: place\nbible_place: ae41ab4\nlat: 1\nlon: 1",
        );
        // Ephesus in French, no ID, at Ephesus.
        place("Éphèse", "id: eph\ntype: place\nlat: 37.94\nlon: 27.34");
        // The ID as a number is still read; no entry has it, so ignored.
        place("Lystra", "id: lys\ntype: place\nbible_place: 12");
        let data = dir.path().join(".data");
        let v = Vault::open(dir.path().join("."), &data, Lang::En).unwrap();
        let hits = gazetteer(&v, "Antioch", 8, None).unwrap();
        assert_eq!(ties_of(&hits, SYRIA), [("syria".into(), Tie::Same)]);
        assert_eq!(ties_of(&hits, PISIDIA), []);
        let hits = gazetteer(&v, "Ephesus", 8, None).unwrap();
        assert_eq!(ties_of(&hits, "a5feb15"), [("eph".into(), Tie::Same)]);
        let hits = gazetteer(&v, "Lystra", 8, None).unwrap();
        assert_eq!(
            ties_of(&hits, &hits[0].id.clone()),
            [("lys".into(), Tie::Name)]
        );
        // Nothing in the file changed.
        let text = fs::read_to_string(dir.path().join("Places/Éphèse.md")).unwrap();
        assert_eq!(
            text,
            "---\nid: eph\ntype: place\nlat: 37.94\nlon: 27.34\n---\n"
        );
    }

    #[test]
    fn a_cited_chapter_cites_each_of_its_verses() {
        let (_dir, v) = vault(&[("acts13", "Read Acts 13 tonight.")]);
        let hits = gazetteer(&v, "Antioch", 8, Some("acts13")).unwrap();
        let verse = |id: &str| hits.iter().find(|h| h.id == id).unwrap().cited_verse;
        assert_eq!(verse(SYRIA), Some(VerseId::new(44, 13, 1)));
        assert_eq!(verse(PISIDIA), Some(VerseId::new(44, 13, 14)));
    }
}

#[cfg(test)]
mod place_sites_tests {
    use super::*;

    #[test]
    fn a_place_s_sites_are_read_from_the_page_s_live_front_matter() {
        let name = |fm: &str| place_sites(fm).sites.first().and_then(|s| s.name.clone());
        let fm = "---\ntype: place\nbible_place: ae7274b\nlat: 31.7929\nlon: 35.1642\n---\n";
        assert_eq!(name(fm).as_deref(), Some("Qalunya"));
        assert_eq!(name(""), None);
    }
}

#[cfg(test)]
mod named_places_tests {
    use super::*;
    use std::fs;

    const PHILIPPI: &str = "a49e1d0";

    /// A Vault holding these files (`path`, front matter and body as written).
    fn vault(files: &[(&str, &str)]) -> (tempfile::TempDir, Vault) {
        let dir = tempfile::tempdir().unwrap();
        for (path, text) in files {
            let p = dir.path().join(path);
            fs::create_dir_all(p.parent().unwrap()).unwrap();
            fs::write(p, text).unwrap();
        }
        let data = dir.path().join(".data");
        let v = Vault::open(dir.path().join("."), &data, Lang::En).unwrap();
        (dir, v)
    }

    const TROAS: (&str, &str) = (
        "Places/Troas.md",
        "---\nid: troas\ntype: place\nbible_place: a91c509\n---\n",
    );

    /// The names offered for `text`, as written.
    fn names(v: &Vault, text: &str) -> Vec<String> {
        named_places(v, text)
            .unwrap()
            .places
            .into_iter()
            .map(|n| n.matched)
            .collect()
    }

    #[test]
    fn a_hidden_name_is_left_out_of_every_document_and_counted() {
        let (d, v) = vault(&[TROAS]);
        hide_named_place(&v, "Philippes").unwrap();
        hide_named_place(&v, "Corinthe").unwrap();
        let found = named_places(&v, "Corinthe, Éphèse, Philippes et Corinthe.").unwrap();
        let shown: Vec<&str> = found.places.iter().map(|n| n.name.as_str()).collect();
        assert_eq!(shown, ["Éphèse"]);
        assert_eq!(
            found.hidden,
            ["Corinthe", "Philippes"],
            "in the order written"
        );
        // Another document of the Vault, another spelling of the same name.
        let other = named_places(&v, "Paul left Troas for PHILIPPES.").unwrap();
        assert!(other.places.is_empty());
        assert_eq!(other.hidden, ["Philippes"]);
        // Kept in the Vault's settings folder, as the gazetteer spells it.
        let text = fs::read_to_string(d.path().join(".bible-study/hidden-places.json")).unwrap();
        assert!(
            text.contains("Philippes") && text.contains("Corinthe"),
            "{text}"
        );
        show_named_place(&v, "philippes").unwrap();
        let back = named_places(&v, "Éphèse, Philippes et Corinthe.").unwrap();
        assert_eq!(
            names(&v, "Éphèse, Philippes et Corinthe."),
            ["Éphèse", "Philippes"]
        );
        assert_eq!(back.hidden, ["Corinthe"]);
    }

    #[test]
    fn a_held_name_is_not_counted_as_hidden() {
        let (_d, v) = vault(&[TROAS]);
        hide_named_place(&v, "Troas").unwrap();
        let found = named_places(&v, "Paul left Troas.").unwrap();
        assert!(found.places.is_empty());
        assert!(found.hidden.is_empty(), "{:?}", found.hidden);
    }

    #[test]
    fn a_bible_place_the_vault_does_not_hold_is_offered_with_a_verse() {
        let (_d, v) = vault(&[TROAS]);
        let text = "Paul quitta Troas pour Philippes.";
        let found = named_places(&v, text).unwrap().places;
        assert_eq!(found.len(), 1, "{found:?}");
        let p = &found[0];
        assert_eq!(p.matched, "Philippes");
        assert_eq!(&text[p.start..p.end], "Philippes");
        assert_eq!(p.places[0].id, PHILIPPI);
        assert!(!p.places[0].first_verses.is_empty());
    }

    #[test]
    fn english_and_french_names_are_found_whatever_the_app_s_language() {
        let (_d, v) = vault(&[TROAS]);
        assert_eq!(names(&v, "Paul left Troas for Philippi."), ["Philippi"]);
        assert_eq!(names(&v, "Paul arriva d'Éphèse."), ["Éphèse"]);
        assert_eq!(names(&v, "Paul's road to Philippi's gate."), ["Philippi's"]);
    }

    #[test]
    fn a_name_without_a_capital_is_never_offered() {
        let (_d, v) = vault(&[TROAS]);
        assert!(names(&v, "de troas à philippes").is_empty());
        // The capital one counts, wherever it is.
        let found = named_places(&v, "philippes, puis Philippes, puis Philippes.")
            .unwrap()
            .places;
        assert_eq!(found.len(), 1);
        assert_eq!((found[0].start, found[0].count), (16, 2));
    }

    #[test]
    fn a_name_any_page_holds_as_a_title_or_alias_is_not_offered() {
        let (_d, v) = vault(&[
            TROAS,
            (
                "Notes/Corinthe.md",
                "---
id: c
title: Corinthe
---
A Note, not a Place.
",
            ),
            (
                "Characters/Lydie.md",
                "---
id: l
type: character
aliases: [Thyatire]
---
",
            ),
        ]);
        assert_eq!(
            names(&v, "De Troas à Corinthe, Thyatire et Philippes."),
            ["Philippes"]
        );
    }

    #[test]
    fn a_bible_place_the_vault_holds_is_not_offered_by_its_other_name() {
        let held = (
            "Places/Philippes.md",
            "---
id: ph
type: place
bible_place: a49e1d0
---
",
        );
        let (_d, v) = vault(&[TROAS, held]);
        assert!(names(&v, "Paul left Troas for Philippi.").is_empty());
    }

    #[test]
    fn a_name_in_a_passage_a_link_or_a_heading_is_not_offered() {
        let (_d, v) = vault(&[TROAS]);
        let text = "# Philippes\n\nVers [[Philippes]] et #Éphèse, puis Dan 1:1.\n";
        assert!(names(&v, text).is_empty(), "{:?}", names(&v, text));
    }

    #[test]
    fn names_come_in_the_order_first_written_once_each() {
        let (_d, v) = vault(&[TROAS]);
        let found = named_places(&v, "Éphèse, Philippes, Éphèse et Corinthe.")
            .unwrap()
            .places;
        let rows: Vec<(&str, u32)> = found
            .iter()
            .map(|n| (n.matched.as_str(), n.count))
            .collect();
        assert_eq!(rows, [("Éphèse", 2), ("Philippes", 1), ("Corinthe", 1)]);
        // UTF-16 offsets, as the editor counts.
        assert_eq!((found[1].start, found[1].end), (8, 17));
    }

    #[test]
    fn a_doubtful_name_is_offered_when_a_cited_verse_names_its_place() {
        // On is Heliopolis, named in Genesis 41:45; "On" is also a word.
        let (_d, v) = vault(&[TROAS]);
        let text = "Joseph married Asenath, daughter of the priest of On (Genesis 41:45).";
        assert_eq!(names(&v, text), ["On"]);
    }

    #[test]
    fn a_doubtful_name_is_offered_when_the_chapter_naming_its_place_is_cited() {
        let (_d, v) = vault(&[TROAS]);
        assert_eq!(names(&v, "The priest of On (Genesis 41)."), ["On"]);
        let found = named_places(&v, "The priest of On (Genesis 41).")
            .unwrap()
            .places;
        assert_eq!(
            found[0].places[0].cited_verse,
            Some(crate::scripture::VerseId::new(1, 41, 45))
        );
        // So does another verse of that Chapter: Genesis 41:1 does not name On.
        let found = named_places(&v, "The priest of On (Genesis 41:1).")
            .unwrap()
            .places;
        assert_eq!(found.len(), 1, "{found:?}");
        assert_eq!(
            found[0].places[0].cited_verse,
            Some(crate::scripture::VerseId::new(1, 41, 45))
        );
        // Another Chapter of the Book is not enough.
        assert!(names(&v, "The priest of On (Genesis 40).").is_empty());
    }

    #[test]
    fn a_doubtful_name_is_not_offered_when_nothing_cites_its_place() {
        let (_d, v) = vault(&[TROAS]);
        assert!(names(&v, "On the road to Philippi.") == ["Philippi"]);
        // A verse that does not name it is no help.
        assert_eq!(
            names(&v, "On the road to Philippi (Acts 16:12)."),
            ["Philippi"]
        );
    }

    #[test]
    fn a_shared_name_lists_its_places_the_cited_ones_first() {
        const SYRIA: &str = "ae41ab4";
        const PISIDIA: &str = "a6c704a";
        let (_d, v) = vault(&[TROAS]);
        let ids = |text: &str| -> Vec<String> {
            let found = named_places(&v, text).unwrap().places;
            let n = found.iter().find(|n| n.name == "Antioch").unwrap();
            n.places.iter().map(|h| h.id.clone()).collect()
        };
        let plain = ids("They came to Antioch.");
        assert!(plain.len() >= 2, "{plain:?}");
        assert_eq!(plain[0], SYRIA, "the most-mentioned first");
        let cited = ids("They came to Antioch (Acts 13:14).");
        assert_eq!(cited[0], PISIDIA);
        let found = named_places(&v, "They came to Antioch (Acts 13:14).")
            .unwrap()
            .places;
        assert_eq!(
            found[0].places[0].cited_verse,
            Some(crate::scripture::VerseId::new(44, 13, 14))
        );
    }
}
