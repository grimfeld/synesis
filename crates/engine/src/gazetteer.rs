//! Bundled gazetteer of Bible places (PLAN §14.6, §40): name, coordinates,
//! modern name, other Bible spellings and the verses naming each identifiable
//! place in Scripture, derived from the OpenBible.info geocoding data (CC BY
//! 4.0, see data/GAZETTEER-NOTICE.txt), and French names from ACAI (CC BY-SA
//! 4.0, see data/GAZETTEER-FR-NOTICE.txt), by `scripts/gazetteer.mjs`. Works
//! offline; the user picks a hit and the Place gets its coordinates.

use crate::names::normalize;
use crate::parser;
use crate::rough_border;
use crate::scripture::{Passage, VerseId};
use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

const DATA: &str = include_str!("../data/gazetteer.tsv");
/// French names by ID: `id  name_fr  names_fr  note_fr` (the spellings a
/// correction replaced, `|`-separated, searchable only; what tells the place
/// apart from others of its name, in French).
const FR_DATA: &str = include_str!("../data/gazetteer-fr.tsv");
/// The names prose may use for something else: `name  why` (an ordinary
/// word in English or French, a person in the Bible, very short), from
/// `scripts/gazetteer.mjs` (PLAN §51).
const DOUBTFUL_DATA: &str = include_str!("../data/gazetteer-doubtful.tsv");

/// How many of a place's verses a hit carries; the rest are counted.
pub const FIRST_VERSES: usize = 3;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct GazetteerHit {
    /// The place's ID in the source (OpenBible's, or `synesis-…` for a
    /// region added by hand). A row merged into this one has its own ID,
    /// which [`by_id`] also leads here.
    pub id: String,
    /// The source's name, numbered where several places share it ("Antioch 2").
    pub name: String,
    pub lat: f64,
    pub lon: f64,
    pub modern_name: String,
    /// Its plain name in French ("Éphèse"), or `None` where the source gives
    /// no certain one: the place is then offered under its English name.
    pub name_fr: Option<String>,
    /// How many verses mention the place: a proxy for how likely the user
    /// means it.
    pub verses: u32,
    /// The first of those verses in canonical order, at most [`FIRST_VERSES`].
    pub first_verses: Vec<VerseId>,
    /// Other names it is found by: Bible spellings, most used first. Never
    /// the name itself, nor the modern name.
    pub names: Vec<String>,
    /// What tells it apart from the other places of its name ("in Pisidia");
    /// `None` when the name is its own, or the source says nothing short.
    pub note: Option<String>,
    /// The same in French ("de Pisidie"), from ACAI; `None` where it gives
    /// none that tells the place apart, and the English note is shown.
    pub note_fr: Option<String>,
    /// One of the built-in Place kinds (PLAN §27.3), or `None` where
    /// OpenBible's classification has no clear kind (a campsite, a valley).
    pub kind: Option<String>,
    /// The verse that put it near the top for the page it is searched from
    /// ([`search_cited`]): the first of its verses the page cites, else its
    /// first verse in a Chapter the page cites; `None` for neither. Found by
    /// a typed Passage, the first verse of it that names the place.
    pub cited_verse: Option<VerseId>,
    /// Whether other places have its English title ("Antioch"), and if so
    /// whether it is the most-mentioned of them, which takes the plain title
    /// when picked (PLAN §43).
    pub share_en: NameShare,
    /// The same for its French title ("Antioche"; its English one where it
    /// has no French name).
    pub share_fr: NameShare,
    /// The Vault's Places tied to it ([`recognize`]): empty from a plain
    /// search, filled in by the picker's lookup (`api::gazetteer`).
    #[serde(default)]
    pub vault: Vec<VaultTie>,
}

/// A Vault Place as recognition reads it (PLAN §43).
#[derive(Debug, Clone, PartialEq)]
pub struct VaultPlace {
    /// The Place's document ID.
    pub doc: String,
    /// Its title, then its Aliases.
    pub names: Vec<String>,
    /// Its position, when it has one.
    pub at: Option<(f64, f64)>,
    /// Its `bible_place` Property (ADR 0029), as written.
    pub bible_place: Option<String>,
}

/// How a Vault Place stands to a Bible place (PLAN §43).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct VaultTie {
    /// The Place's document ID.
    pub doc: String,
    pub tie: Tie,
    /// For [`Tie::Unsure`], every Bible place of its name within
    /// [`SAME_PLACE_KM`] of it, the most-mentioned first, for the app to ask
    /// which one it is; empty otherwise.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub near: Vec<GazetteerHit>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Tie {
    /// The Vault's Place is this Bible place: by its ID, or by name and
    /// position. The picker offers the Place, never the entry as new.
    Same,
    /// It has the name, but not the position (or none): maybe another place.
    /// The picker shows both.
    Name,
    /// It has the name, and lies within [`SAME_PLACE_KM`] of this and of
    /// another Bible place of that name (the two Jerichos): the app asks.
    Unsure,
}

/// The same name this near is the same place (PLAN §43): about the half
/// degree [`kind_for`] uses.
pub const SAME_PLACE_KM: f64 = 50.0;

/// How a place's title in one language stands among the places offered
/// (merged rows aside): its own, or shared, and then the most-mentioned
/// of those sharing it or not.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NameShare {
    Alone,
    MostMentioned,
    Other,
}

/// One line of the data: a place of the source, or one added by hand.
struct Row {
    id: String,
    name: String,
    /// `name` without its number, normalized: the title it gives a Place.
    base: String,
    lat: f64,
    lon: f64,
    modern_name: String,
    kind: Option<String>,
    /// The earlier row of the same name at the same spot, which offers this one.
    same_as: Option<String>,
    names: Vec<String>,
    note: Option<String>,
    verses: Vec<VerseId>,
}

impl Row {
    fn by_hand(&self) -> bool {
        self.id.starts_with("synesis-")
    }
}

/// A place as it is offered: one row, with the rows merged into it.
struct Place {
    /// Its position is where the list puts it: for a region with an outline,
    /// the middle of that (PLAN §46.5).
    hit: GazetteerHit,
    /// Where the source puts it: where the list put every place before §46,
    /// so where a Vault may have it.
    source: (f64, f64),
    /// Every verse of its rows, canonical order.
    verses: Vec<VerseId>,
    /// Its own ID, then those of the rows merged into it.
    ids: Vec<&'static str>,
    /// Its names, normalized for search ([`key`]): its own first (the
    /// English one without its number, "Antioch 1" is "antioch", and the
    /// French one), then its other names, the French spellings a correction
    /// replaced and its modern name.
    keys: Vec<Key>,
}

struct Key {
    text: String,
    /// One of the place's own names, which ranks before its other names.
    own: bool,
}

/// A name as search compares it: no accents, case, spaces or dots, and a
/// French apostrophe (’) is a straight one.
fn key(s: &str) -> String {
    normalize(s).replace('’', "'")
}

/// A place's French name, the spellings a correction replaced and its note.
struct French {
    name: &'static str,
    old: Vec<&'static str>,
    note: Option<String>,
}

/// The French name of each ID.
static FRENCH: Lazy<HashMap<&'static str, French>> = Lazy::new(|| {
    FR_DATA
        .lines()
        .filter(|l| !l.starts_with('#') && !l.trim().is_empty())
        .filter_map(|l| {
            let mut f = l.split('\t');
            let (id, name) = (f.next()?, f.next()?);
            let old = f.next().unwrap_or("").split('|').filter(|s| !s.is_empty());
            let note = some(f.next().unwrap_or(""));
            Some((
                id,
                French {
                    name,
                    old: old.collect(),
                    note,
                },
            ))
        })
        .collect()
});

/// The name without its disambiguating number ("Antioch 1" is "antioch"),
/// which is the title a Place made from it carries.
fn base(name: &str) -> String {
    normalize(
        name.trim_end_matches(|c: char| c.is_ascii_digit())
            .trim_end(),
    )
}

/// `book:chapter.verse,verse;chapter.verse book:…` (`scripts/gazetteer.mjs`).
fn parse_verses(s: &str) -> Option<Vec<VerseId>> {
    let mut out = vec![];
    for book in s.split_whitespace() {
        let (b, chapters) = book.split_once(':')?;
        let b: u8 = b.parse().ok()?;
        for chapter in chapters.split(';') {
            let (c, verses) = chapter.split_once('.')?;
            let c: u16 = c.parse().ok()?;
            for v in verses.split(',') {
                out.push(VerseId::new(b, c, v.parse().ok()?));
            }
        }
    }
    Some(out)
}

fn some(s: &str) -> Option<String> {
    Some(s.trim()).filter(|s| !s.is_empty()).map(String::from)
}

static ROWS: Lazy<Vec<Row>> = Lazy::new(|| {
    DATA.lines()
        .filter(|l| !l.starts_with('#') && !l.trim().is_empty())
        .filter_map(|l| {
            let f: Vec<&str> = l.split('\t').collect();
            let [id, name, lat, lon, modern_name, kind, same_as, _slug, names, note, verses] =
                f[..]
            else {
                return None;
            };
            Some(Row {
                id: id.to_string(),
                name: name.to_string(),
                base: base(name),
                lat: lat.parse().ok()?,
                lon: lon.parse().ok()?,
                modern_name: modern_name.to_string(),
                kind: some(kind),
                same_as: some(same_as),
                names: names.split('|').filter_map(some).collect(),
                note: some(note),
                verses: parse_verses(verses)?,
            })
        })
        .collect()
});

static PLACES: Lazy<Vec<Place>> = Lazy::new(|| {
    let mut places: Vec<Place> = vec![];
    let mut at: HashMap<&str, usize> = HashMap::new();
    for row in ROWS.iter() {
        if let Some(i) = row.same_as.as_deref().and_then(|id| at.get(id).copied()) {
            let p = &mut places[i];
            p.verses.extend(&row.verses);
            p.hit.names.extend(row.names.iter().cloned());
            p.ids.push(&row.id);
            at.insert(&row.id, i);
            continue;
        }
        at.insert(&row.id, places.len());
        places.push(Place {
            source: (row.lat, row.lon),
            verses: row.verses.clone(),
            keys: vec![],
            ids: vec![&row.id],
            hit: GazetteerHit {
                id: row.id.clone(),
                name: row.name.clone(),
                lat: row.lat,
                lon: row.lon,
                modern_name: row.modern_name.clone(),
                name_fr: None,
                verses: 0,
                first_verses: vec![],
                names: row.names.clone(),
                note: row.note.clone(),
                note_fr: None,
                kind: row.kind.clone(),
                cited_verse: None,
                share_en: NameShare::Alone,
                share_fr: NameShare::Alone,
                vault: vec![],
            },
        });
    }
    for p in &mut places {
        if p.hit.kind.as_deref() == Some("region") {
            if let Some([lat, lon]) = rough_border::middle(&p.ids) {
                (p.hit.lat, p.hit.lon) = (lat, lon);
            }
        }
        p.verses.sort();
        p.verses.dedup();
        p.hit.verses = p.verses.len() as u32;
        p.hit.first_verses = p.verses.iter().take(FIRST_VERSES).copied().collect();
        let own = base(&p.hit.name);
        let mut seen = vec![own.clone()];
        p.hit.names.retain(|n| {
            let k = normalize(n);
            let new = !seen.contains(&k);
            seen.push(k);
            new
        });
        // Its French name, or that of a row merged into it.
        let french = p.ids.iter().find_map(|id| FRENCH.get(id));
        p.hit.name_fr = french.map(|f| f.name.to_string());
        p.hit.note_fr = french.and_then(|f| f.note.clone());
        let modern = Some(&p.hit.modern_name).filter(|m| !m.is_empty());
        let own_names = std::iter::once(key(&own)).chain(french.map(|f| key(f.name)));
        let others = p
            .hit
            .names
            .iter()
            .map(String::as_str)
            .chain(french.into_iter().flat_map(|f| f.old.iter().copied()))
            .chain(modern.map(String::as_str))
            .map(key);
        p.keys = own_names
            .map(|text| Key { text, own: true })
            .chain(others.map(|text| Key { text, own: false }))
            .collect();
    }
    share_titles(&mut places);
    places
});

/// Marks each place's title in each language as its own or shared, and the
/// most-mentioned of those sharing one ([`by_mentions`]).
fn share_titles(places: &mut [Place]) {
    let title = |p: &Place, fr: bool| {
        let name = if fr { p.hit.name_fr.as_deref() } else { None };
        title_key(name.unwrap_or(&p.hit.name))
    };
    for fr in [false, true] {
        let mut by_title: HashMap<String, Vec<usize>> = HashMap::new();
        for (i, p) in places.iter().enumerate() {
            by_title.entry(title(p, fr)).or_default().push(i);
        }
        for mut group in by_title.into_values().filter(|g| g.len() > 1) {
            group.sort_by(|a, b| by_mentions(&places[*a], &places[*b]));
            for (n, i) in group.into_iter().enumerate() {
                let share = if n == 0 {
                    NameShare::MostMentioned
                } else {
                    NameShare::Other
                };
                let hit = &mut places[i].hit;
                if fr {
                    hit.share_fr = share;
                } else {
                    hit.share_en = share;
                }
            }
        }
    }
}

/// The place this ID leads to: its own, or that of a row merged into it.
pub fn by_id(id: &str) -> Option<GazetteerHit> {
    place_of(id).map(|i| PLACES[i].hit.clone())
}

/// Every verse naming the place this ID leads to, merged rows' included,
/// canonical order; none for an ID no entry has.
pub fn verses_of(id: &str) -> &'static [VerseId] {
    place_of(id).map_or(&[], |i| &PLACES[i].verses)
}

/// The ID of the place this ID leads to, then those of the rows merged into
/// it; empty for an ID the list does not have.
pub fn row_ids(id: &str) -> &'static [&'static str] {
    place_of(id).map_or(&[], |i| &PLACES[i].ids)
}

/// The index in [`PLACES`] of the place this ID leads to.
fn place_of(id: &str) -> Option<usize> {
    BY_ID.get(id).copied()
}

/// Every ID, merged rows' too, to the index in [`PLACES`] of its place:
/// recognition looks up each Vault Place's `bible_place` on every keystroke.
static BY_ID: Lazy<HashMap<&'static str, usize>> = Lazy::new(|| {
    let at: HashMap<&str, usize> = PLACES
        .iter()
        .enumerate()
        .map(|(i, p)| (p.hit.id.as_str(), i))
        .collect();
    ROWS.iter()
        .filter_map(|r| {
            let id = r.same_as.as_deref().unwrap_or(&r.id);
            Some((r.id.as_str(), *at.get(id)?))
        })
        .collect()
});

/// The places by title in each language ([`title_key`]): what a Vault
/// Place's title or Alias is compared with.
static BY_TITLE: Lazy<HashMap<String, Vec<usize>>> = Lazy::new(|| {
    let mut out: HashMap<String, Vec<usize>> = HashMap::new();
    for (i, p) in PLACES.iter().enumerate() {
        let en = title_key(&p.hit.name);
        let fr = p.hit.name_fr.as_deref().map(title_key);
        for k in std::iter::once(en.clone()).chain(fr.filter(|f| *f != en)) {
            out.entry(k).or_default().push(i);
        }
    }
    out
});

/// A name as a title compares: [`key`], without the source's number.
fn title_key(name: &str) -> String {
    key(plain_name(name))
}

/// A source name without its number ("Antioch 2" is "Antioch"): what a
/// Place is called.
pub fn plain_name(name: &str) -> &str {
    name.trim_end_matches(|c: char| c.is_ascii_digit())
        .trim_end()
}

/// Great-circle distance in km.
pub(crate) fn km((lat1, lon1): (f64, f64), (lat2, lon2): (f64, f64)) -> f64 {
    let (p1, p2) = (lat1.to_radians(), lat2.to_radians());
    let dp = p2 - p1;
    let dl = (lon2 - lon1).to_radians();
    let a = (dp / 2.0).sin().powi(2) + p1.cos() * p2.cos() * (dl / 2.0).sin().powi(2);
    6371.0 * 2.0 * a.sqrt().asin()
}

/// The Bible places one Vault Place is tied to, as `(index in PLACES, tie)`.
///
/// By its `bible_place` ID when an entry has it, whatever its name and pin.
/// Else by its title and Aliases, in either language, with its position: the
/// one place of that name within [`SAME_PLACE_KM`] is it, measured from where
/// the source puts it, else from the middle of its outline; two or more there
/// are a question; none there (or no position) leaves each a name only,
/// unless the name is a region's that no other place has.
fn ties_of(p: &VaultPlace) -> Vec<(usize, Tie)> {
    if let Some(i) = p.bible_place.as_deref().and_then(place_of) {
        return vec![(i, Tie::Same)];
    }
    let mut named: Vec<usize> = p
        .names
        .iter()
        .filter_map(|n| BY_TITLE.get(&title_key(n)))
        .flatten()
        .copied()
        .collect();
    named.sort_by(|a, b| by_mentions(&PLACES[*a], &PLACES[*b]));
    named.dedup();
    if let [only] = named[..] {
        if PLACES[only].hit.kind.as_deref() == Some("region") {
            return vec![(only, Tie::Same)];
        }
    }
    let near_by = |position: fn(&Place) -> (f64, f64)| -> Vec<usize> {
        let Some(at) = p.at else { return vec![] };
        let near = |i: &usize| km(at, position(&PLACES[*i])) <= SAME_PLACE_KM;
        named.iter().copied().filter(near).collect()
    };
    // The source's positions first: a Place made when the list gave those is
    // still what it was. Then the middles of the outlines.
    let mut near = near_by(|p| p.source);
    if near.is_empty() {
        near = near_by(|p| (p.hit.lat, p.hit.lon));
    }
    match near[..] {
        [] => named.into_iter().map(|i| (i, Tie::Name)).collect(),
        [one] => vec![(one, Tie::Same)],
        _ => near.into_iter().map(|i| (i, Tie::Unsure)).collect(),
    }
}

/// The ID of the one Bible place a Vault Place is ([`recognize`]): the one it
/// is the same as, else, for a Place with no position, the only one of its
/// name. `None` when there is none, or its name could mean several.
pub fn entry_of(p: &VaultPlace) -> Option<&'static str> {
    match ties_of(p)[..] {
        [(i, Tie::Same)] => Some(&PLACES[i].hit.id),
        [(i, Tie::Name)] if p.at.is_none() => Some(&PLACES[i].hit.id),
        _ => None,
    }
}

/// The Bible place a Vault Place is the same as, for listing likely
/// duplicates: the entry of its `bible_place` ID (a merged row's ID names
/// the row it was merged into), an ID the list does not have as itself,
/// else the one entry its names and position say it is ([`Tie::Same`]). A
/// shared name, or a name without a position, is no entry: it may be
/// another place.
pub fn same_entry(p: &VaultPlace) -> Option<String> {
    if let Some(id) = &p.bible_place {
        return Some(place_of(id).map_or_else(|| id.clone(), |i| PLACES[i].hit.id.clone()));
    }
    match ties_of(p)[..] {
        [(i, Tie::Same)] => Some(PLACES[i].hit.id.clone()),
        _ => None,
    }
}

/// What linking a Place without an ID offers (PLAN §50): the Bible places it
/// may be, by the rule [`recognize`] follows, and whether the review ticks
/// the one it is. Ticked only when that one is the same by name and
/// position, within [`SAME_PLACE_KM`] (a region's too); a shared name with
/// no single place nearby, a position far from it, or no position, leaves
/// every choice unticked. `None` for a Place with a `bible_place`, or
/// a name the list does not have.
pub fn link_choices(p: &VaultPlace) -> Option<(Vec<GazetteerHit>, bool)> {
    if p.bible_place.is_some() {
        return None;
    }
    let ties = ties_of(p);
    if ties.is_empty() {
        return None;
    }
    // A region is the same by its name alone; ticked only when the Place is
    // put close to it too, measured as [`ties_of`] measures.
    let close = |i: usize| {
        p.at.is_some_and(|at| {
            let place = &PLACES[i];
            km(at, place.source) <= SAME_PLACE_KM
                || km(at, (place.hit.lat, place.hit.lon)) <= SAME_PLACE_KM
        })
    };
    let sure = matches!(ties[..], [(i, Tie::Same)] if close(i));
    Some((
        ties.into_iter()
            .map(|(i, _)| PLACES[i].hit.clone())
            .collect(),
        sure,
    ))
}

/// `hits` with the Vault's Places tied to each ([`GazetteerHit::vault`]).
pub fn recognize(mut hits: Vec<GazetteerHit>, vault: &[VaultPlace]) -> Vec<GazetteerHit> {
    for p in vault {
        let ties = ties_of(p);
        let near: Vec<GazetteerHit> = ties
            .iter()
            .filter(|(_, t)| *t == Tie::Unsure)
            .map(|(i, _)| PLACES[*i].hit.clone())
            .collect();
        for (i, tie) in ties {
            let id = &PLACES[i].hit.id;
            for hit in hits.iter_mut().filter(|h| &h.id == id) {
                hit.vault.push(VaultTie {
                    doc: p.doc.clone(),
                    tie,
                    near: if tie == Tie::Unsure {
                        near.clone()
                    } else {
                        vec![]
                    },
                });
            }
        }
    }
    hits
}

/// The kind the gazetteer gives a Place of this title (PLAN §27.13), or None
/// when it cannot say which entry is meant.
///
/// Several entries share a name ("Antioch 1" on the Orontes, "Antioch 2" in
/// Pisidia). With coordinates, the entry nearest the Place wins, if it lies
/// within half a degree: further than that, the Place is somewhere the
/// gazetteer does not know. Only a Place in the middle of a region's
/// outline, where the list now puts it (PLAN §46.5), is that region however
/// far that is. Without coordinates, the entries must all agree.
///
/// It reads every row of the source, merged ones too, and none added by
/// hand, so its answers are the ones it gave before rows were merged.
pub fn kind_for(title: &str, at: Option<(f64, f64)>) -> Option<String> {
    let key = normalize(title);
    if key.is_empty() {
        return None;
    }
    let hits: Vec<&Row> = ROWS
        .iter()
        .filter(|r| !r.by_hand() && r.base == key)
        .collect();
    if hits.is_empty() {
        return None;
    }
    match at {
        Some((lat, lon)) => {
            let d = |r: &Row| (r.lat - lat).hypot(r.lon - lon);
            let near = hits.iter().min_by(|a, b| d(a).total_cmp(&d(b)))?;
            if d(near) <= 0.5 {
                return near.kind.clone();
            }
            let in_the_middle = |r: &&&Row| {
                place_of(&r.id).is_some_and(|i| {
                    let p = &PLACES[i];
                    let at = (p.hit.lat, p.hit.lon);
                    at != p.source && (at.0 - lat).hypot(at.1 - lon) <= 0.05
                })
            };
            hits.iter().find(in_the_middle)?.kind.clone()
        }
        None => {
            let first = hits[0].kind.as_ref()?;
            hits.iter()
                .all(|r| r.kind.as_ref() == Some(first))
                .then(|| first.clone())
        }
    }
}

pub fn len() -> usize {
    PLACES.len()
}

/// Places one of whose names is `query` (accent- and case-insensitive), then
/// those with a name starting with it, then containing it, then, when it is a
/// Passage, the places it names ([`search_cited`]). At each step a
/// place's own names, English or French, come before its other names and its
/// modern name; then the most-mentioned first.
pub fn search(query: &str, limit: usize) -> Vec<GazetteerHit> {
    search_cited(query, limit, &[])
}

/// [`search`] for a page citing these verses (a cited Chapter is each of its
/// verses): places named in a cited verse first, then those named in the
/// Chapter of one, then the rest; within each band, the order of [`search`].
/// Each hit carries the verse that put it in its band.
///
/// A query that is a Passage ("Acts 13", "Actes 13", "Ac 13:4-14") then
/// lists every other place named in it, by the first of its verses there
/// (the verse it carries), the most-mentioned first at the same verse.
pub fn search_cited(query: &str, limit: usize, cited: &[VerseId]) -> Vec<GazetteerHit> {
    search_in(&PLACES, query, limit, cited)
}

fn search_in(places: &[Place], query: &str, limit: usize, cited: &[VerseId]) -> Vec<GazetteerHit> {
    let q = key(query);
    if q.is_empty() {
        return vec![];
    }
    let verses: HashSet<VerseId> = cited.iter().copied().collect();
    let chapters: HashSet<(u8, u16)> = cited.iter().map(|v| (v.book(), v.chapter())).collect();
    let mut scored: Vec<(u8, usize, Option<VerseId>, &Place)> = places
        .iter()
        .filter_map(|p| {
            let rank = p.keys.iter().filter_map(|k| {
                let other = !k.own as usize;
                if k.text == q {
                    Some(other)
                } else if k.text.starts_with(&q) {
                    Some(2 + other)
                } else if k.text.contains(&q) {
                    Some(4 + other)
                } else {
                    None
                }
            });
            let rank = rank.min()?;
            let (band, verse) = band(p, &verses, &chapters);
            Some((band, rank, verse, p))
        })
        .collect();
    scored.sort_by(|a, b| {
        a.0.cmp(&b.0)
            .then(a.1.cmp(&b.1))
            .then(by_mentions(a.3, b.3))
    });
    let named: HashSet<&str> = scored.iter().map(|s| s.3.hit.id.as_str()).collect();
    let in_passage = typed_passage(query).map(|passages| {
        let mut found: Vec<(VerseId, &Place)> = places
            .iter()
            .filter(|p| !named.contains(p.hit.id.as_str()))
            .filter_map(|p| {
                let first = p
                    .verses
                    .iter()
                    .find(|v| passages.iter().any(|ps| ps.covers(**v)))?;
                Some((*first, p))
            })
            .collect();
        found.sort_by(|a, b| a.0.cmp(&b.0).then(by_mentions(a.1, b.1)));
        found
    });
    scored
        .into_iter()
        .map(|(_, _, verse, p)| (verse, p))
        .chain(
            in_passage
                .into_iter()
                .flatten()
                .map(|(verse, p)| (Some(verse), p)),
        )
        .take(limit)
        .map(|(verse, p)| GazetteerHit {
            cited_verse: verse,
            ..p.hit.clone()
        })
        .collect()
}

/// Where `p` stands for a page citing `verses` and `chapters`: 0 when one of
/// its verses is cited, 1 when one is in a cited Chapter, else 2; with the
/// first such verse.
fn band(
    p: &Place,
    verses: &HashSet<VerseId>,
    chapters: &HashSet<(u8, u16)>,
) -> (u8, Option<VerseId>) {
    match p.verses.iter().find(|v| verses.contains(v)) {
        Some(v) => (0, Some(*v)),
        None => match p
            .verses
            .iter()
            .find(|v| chapters.contains(&(v.book(), v.chapter())))
        {
            Some(v) => (1, Some(*v)),
            None => (2, None),
        },
    }
}

/// A Bible place name written in a text (PLAN §51): one per name, at its
/// first occurrence that starts with a capital.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct NamedPlace {
    /// The name as the list spells it ("Philippes", "Antioch").
    pub name: String,
    /// Offsets of its first occurrence in the text searched: bytes from
    /// [`named_in`], UTF-16 from `api::named_places`.
    pub start: usize,
    pub end: usize,
    /// That occurrence as written, a possessive `'s` included.
    pub matched: String,
    /// How many times it is written with a capital.
    pub count: u32,
    /// Every Bible place of that name: those the text's Passages cite first,
    /// then those in a cited Chapter, then the rest, the most-mentioned first
    /// in each band ([`search_cited`]); each carries the verse that put it
    /// there as `cited_verse`.
    pub places: Vec<GazetteerHit>,
}

/// The names prose calls a Bible place by: each place's own title, in English
/// without its number and in French, and its other Bible spellings ("On" is
/// Heliopolis). One needle per spelling, with every place that carries it, so
/// the two Antiochs are one name.
struct ProseNames {
    matcher: crate::unlinked::Matcher,
    /// Each needle's spelling, and the index in [`PLACES`] of its places.
    names: Vec<(String, Vec<usize>)>,
    /// The needles that are doubtful names ([`DOUBTFUL_DATA`]): offered only
    /// for a place the text cites a verse or Chapter of.
    doubtful: HashSet<usize>,
}

static PROSE_NAMES: Lazy<ProseNames> = Lazy::new(|| {
    let doubtful_names: HashSet<String> = DOUBTFUL_DATA
        .lines()
        .filter(|l| !l.starts_with('#') && !l.trim().is_empty())
        .filter_map(|l| l.split('\t').next())
        .map(crate::unlinked::fold)
        .collect();
    let mut at: HashMap<String, usize> = HashMap::new();
    let mut names: Vec<(String, Vec<usize>)> = vec![];
    let mut doubtful = HashSet::new();
    for (i, p) in PLACES.iter().enumerate() {
        let en = p
            .hit
            .name
            .trim_end_matches(|c: char| c.is_ascii_digit())
            .trim_end()
            .to_string();
        let others = p.hit.names.iter().cloned();
        for name in std::iter::once(en)
            .chain(p.hit.name_fr.clone())
            .chain(others)
        {
            let k = crate::unlinked::fold(&name);
            let is_doubtful = doubtful_names.contains(&k);
            let n = *at.entry(k).or_insert_with(|| {
                names.push((name, vec![]));
                names.len() - 1
            });
            if is_doubtful {
                doubtful.insert(n);
            }
            if !names[n].1.contains(&i) {
                names[n].1.push(i);
            }
        }
    }
    let matcher =
        crate::unlinked::Matcher::new(&names.iter().map(|(n, _)| n.as_str()).collect::<Vec<_>>());
    ProseNames {
        matcher,
        names,
        doubtful,
    }
});

/// The Bible place names written in `body`, in the order first written
/// (PLAN §51). The text that counts is a Linkable's (ADR 0011): nothing in a
/// Passage, a link or a heading, a French elision before a name does not
/// hide it. A name written without a capital is not one: "pont" is a bridge.
///
/// `detected` is `body`'s Passages ([`parser::detect`]): what is inside one
/// is skipped, and the verses they cite rank the places of a shared name. A
/// doubtful name ("On", "Pont", "Abel") stands for only those of its places
/// that a cited verse names or a cited Chapter does, and is left out when
/// there is none.
/// Which of the names the Vault already holds is the caller's to know.
pub fn named_in(body: &str, detected: &[parser::Detected]) -> Vec<NamedPlace> {
    let names = &*PROSE_NAMES;
    let mut out: Vec<NamedPlace> = vec![];
    let mut row: HashMap<usize, usize> = HashMap::new();
    for o in names.matcher.find_beside(body, detected) {
        if !o.matched.chars().next().is_some_and(char::is_uppercase) {
            continue;
        }
        if let Some(&r) = row.get(&o.name_index) {
            out[r].count += 1;
            continue;
        }
        row.insert(o.name_index, out.len());
        out.push(NamedPlace {
            name: names.names[o.name_index].0.clone(),
            start: o.start,
            end: o.end,
            matched: o.matched,
            count: 1,
            places: vec![],
        });
    }
    if out.is_empty() {
        return out;
    }
    let cited: HashSet<VerseId> = detected
        .iter()
        .flat_map(|d| &d.passages)
        .flat_map(|p| p.verses())
        .collect();
    let chapters: HashSet<(u8, u16)> = cited.iter().map(|v| (v.book(), v.chapter())).collect();
    for (&n, &r) in &row {
        let doubtful = names.doubtful.contains(&n);
        let mut places: Vec<(u8, Option<VerseId>, &Place)> = names.names[n]
            .1
            .iter()
            .map(|&i| {
                let (b, v) = band(&PLACES[i], &cited, &chapters);
                (b, v, &PLACES[i])
            })
            .filter(|(b, _, _)| !doubtful || *b < 2)
            .collect();
        places.sort_by(|a, b| a.0.cmp(&b.0).then(by_mentions(a.2, b.2)));
        out[r].places = places
            .into_iter()
            .map(|(_, verse, p)| GazetteerHit {
                cited_verse: verse,
                ..p.hit.clone()
            })
            .collect();
    }
    out.retain(|n| !n.places.is_empty());
    out
}

/// The most-mentioned place first, then by name: the tie-break of every band.
fn by_mentions(a: &Place, b: &Place) -> std::cmp::Ordering {
    b.hit
        .verses
        .cmp(&a.hit.verses)
        .then(a.hit.name.cmp(&b.hit.name))
}

/// The Passages the whole query is, read by the Passage parser in either
/// language ("Acts 13", "Actes 13", "Ac 13:4-14"), whatever its case; `None`
/// when it is not one. A Passage needs a number, so a bare Book name ("Dan")
/// is only ever a name.
fn typed_passage(query: &str) -> Option<Vec<Passage>> {
    let query = query.trim();
    let mut chars = query.chars();
    // The parser wants a Book name to start with a capital, as in prose;
    // typed in a picker, "acts 13" means the same.
    let text: String = chars.next()?.to_uppercase().chain(chars).collect();
    let [found] = &parser::detect(&text)[..] else {
        return None;
    };
    // One Passage alone has nothing before it to be inferred from.
    (found.start == 0 && found.end == text.len()).then(|| found.passages.clone())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::border;

    /// Name and position of every row the source gives (not those added by hand).
    fn source_rows() -> Vec<(String, f64, f64)> {
        ROWS.iter()
            .filter(|r| !r.by_hand())
            .map(|r| (r.name.clone(), r.lat, r.lon))
            .collect()
    }

    #[test]
    fn bundled_data_loads() {
        assert!(len() > 1200, "{}", len());
    }

    #[test]
    fn prefix_search_ranks_exact_then_by_verses() {
        let hits = search("Eph", 5);
        assert_eq!(hits[0].name, "Ephesus");
        assert!((hits[0].lat - 37.9391).abs() < 0.01);
        assert!((hits[0].lon - 27.3407).abs() < 0.01);
        assert_eq!(hits[0].modern_name, "Ephesus");
        let b = search("bethlehem", 5);
        assert!(b[0].name.starts_with("Bethlehem"), "{:?}", b[0]);
        assert!(b[0].verses >= b[1].verses);
        // Exact match wins over longer names sharing the prefix.
        let j = search("Jerusalem", 3);
        assert_eq!(j[0].name, "Jerusalem");
    }

    #[test]
    fn hits_carry_their_kind() {
        let kind = |q: &str| search(q, 1)[0].kind.clone();
        assert_eq!(kind("Jerusalem").as_deref(), Some("settlement"));
        assert_eq!(kind("Mount Sinai").as_deref(), Some("mountain"));
        assert_eq!(kind("Sea of Galilee").as_deref(), Some("water"));
        assert_eq!(kind("Egypt").as_deref(), Some("region"));
        assert_eq!(kind("Gethsemane").as_deref(), Some("site"));
        // A valley is not one of the five: blank, so it draws the plain pin.
        assert_eq!(kind("Jordan Valley"), None);
        let kinds = ["settlement", "mountain", "water", "region", "site"];
        assert!(PLACES
            .iter()
            .filter_map(|p| p.hit.kind.as_deref())
            .all(|k| kinds.contains(&k)));
        let with = PLACES.iter().filter(|p| p.hit.kind.is_some()).count();
        assert!(with * 10 > len() * 9, "{with} of {} have a kind", len());
    }

    #[test]
    fn kind_for_a_title_picks_the_entry_nearest_the_place() {
        assert_eq!(kind_for("Mount Sinai", None).as_deref(), Some("mountain"));
        assert_eq!(
            kind_for("jerusalem", Some((31.78, 35.23))).as_deref(),
            Some("settlement")
        );
        // Tabor names a mountain and, near Bethel, a site: coordinates decide.
        assert_eq!(
            kind_for("Tabor", Some((32.68, 35.33))).as_deref(),
            Some("mountain")
        );
        assert_eq!(
            kind_for("Tabor", Some((31.92, 35.24))).as_deref(),
            Some("site")
        );
        // Without coordinates, entries that disagree give no answer.
        assert_eq!(kind_for("Tabor", None), None);
        // Far from every entry of that name: not this gazetteer's place.
        assert_eq!(kind_for("Jerusalem", Some((51.5, -0.1))), None);
        assert_eq!(kind_for("Atlantis", None), None);
        assert_eq!(kind_for("", None), None);
    }

    #[test]
    fn finds_a_place_by_another_bible_spelling_or_its_modern_name() {
        let first = |q: &str| search(q, 3)[0].name.clone();
        assert_eq!(first("Konya"), "Iconium");
        assert_eq!(first("jaffa"), "Joppa");
        assert_eq!(first("Kinnereth Sea"), "Sea of Galilee");
        assert_eq!(first("Lake of Gennesaret"), "Sea of Galilee");
        // Accents and case do not matter.
        assert_eq!(first("KÓNYA"), "Iconium");
        assert_eq!(first("kinnéreth sea"), "Sea of Galilee");
        // The other names are searchable, and carried for the row to show.
        let galilee = &search("Sea of Galilee", 1)[0];
        assert!(
            galilee.names.iter().any(|n| n == "Sea of Tiberias"),
            "{:?}",
            galilee.names
        );
        assert!(!galilee.names.iter().any(|n| n == "Sea of Galilee"));
    }

    #[test]
    fn its_own_name_ranks_before_another_name_matching_as_well() {
        // Tiberias the town, before the Sea of Galilee ("Sea of Tiberias",
        // "Tiberias" in some translations), which is far more mentioned.
        let hits = search("Tiberias", 5);
        assert_eq!(hits[0].name, "Tiberias");
        assert_eq!(hits[1].name, "Sea of Galilee");
    }

    #[test]
    fn hits_carry_their_source_id_and_verses() {
        let joppa = &search("Joppa", 1)[0];
        assert_eq!(joppa.id, "ae023a9");
        assert_eq!(joppa.verses, 14);
        // In canonical order: Joshua 19:46 first.
        assert_eq!(joppa.first_verses[0], VerseId::new(6, 19, 46));
        assert!(joppa.first_verses.len() <= FIRST_VERSES);
        assert!(joppa.first_verses.windows(2).all(|w| w[0] < w[1]));
    }

    #[test]
    fn every_verse_exists_in_english_versification() {
        for p in PLACES.iter() {
            for v in &p.verses {
                let max = crate::scripture::verse_count(v.book(), v.chapter());
                assert!(
                    max.is_some_and(|m| v.verse() >= 1 && v.verse() <= m),
                    "{} cites {v:?}",
                    p.hit.name
                );
            }
            assert!(p.verses.windows(2).all(|w| w[0] < w[1]), "{}", p.hit.name);
            assert_eq!(p.hit.verses as usize, p.verses.len());
        }
    }

    #[test]
    fn a_place_at_the_same_spot_under_the_same_name_is_offered_once() {
        // Samaria 1 and 2 (a041bb3, a282dce) share a name and a spot.
        let hits = search("Samaria", 8);
        let here: Vec<_> = hits
            .iter()
            .filter(|h| h.name.starts_with("Samaria") && (h.lat - 32.2761).abs() < 1e-4)
            .collect();
        assert_eq!(here.len(), 1, "{hits:?}");
        assert_eq!(here[0].id, "a041bb3");
        // With the verses of both: 113 and 13, none shared.
        assert_eq!(here[0].verses, 126);
        // The merged row's ID leads to the place it was merged into.
        assert_eq!(by_id("a282dce").map(|h| h.id), Some("a041bb3".into()));
        assert_eq!(by_id("a041bb3").map(|h| h.name), Some("Samaria 1".into()));
        assert_eq!(by_id("nope"), None);
        // Four Ramahs at Al Ram are one.
        assert_eq!(by_id("ad42cdc").map(|h| h.verses), Some(16 + 13 + 1 + 1));
        // 58 rows of the source are merged into others.
        assert_eq!(PLACES.len(), 1335 - 58 + 2);
    }

    #[test]
    fn israel_and_judah_are_regions_in_the_middle_of_the_land() {
        let israel = &search("israel", 1)[0];
        assert_eq!(israel.name, "Israel");
        let judah = &search("Judah", 1)[0];
        assert_eq!(judah.name, "Judah");
        assert_eq!((judah.lat, judah.lon), (31.55, 35.0));
        for h in [israel, judah] {
            assert_eq!(h.kind.as_deref(), Some("region"));
            assert_eq!(h.verses, 0);
            assert!(h.first_verses.is_empty());
            assert!((31.0..33.5).contains(&h.lat) && (34.5..36.0).contains(&h.lon));
            assert_eq!(by_id(&h.id).as_ref(), Some(h));
        }
        // Added by hand, they give "Fill in kinds" no new answer.
        assert_eq!(kind_for("Israel", None), None);
        assert_eq!(kind_for("Judah", Some((31.55, 35.0))), None);
    }

    #[test]
    fn a_shared_name_carries_what_tells_it_apart() {
        let antioch = search("Antioch", 2);
        let note = |id: &str| {
            antioch
                .iter()
                .find(|h| h.id == id)
                .and_then(|h| h.note.clone())
        };
        assert_eq!(note("ae41ab4").as_deref(), Some("in Syria"));
        assert_eq!(note("a6c704a").as_deref(), Some("in Pisidia"));
        // A name nobody else has needs none.
        assert_eq!(search("Iconium", 1)[0].note, None);
    }

    #[test]
    fn among_places_sharing_a_title_the_most_mentioned_is_first() {
        // Antioch in Syria is named in 18 verses, Antioch in Pisidia in 4:
        // the first takes the plain title in both languages (PLAN §43).
        let syria = by_id(SYRIA).unwrap();
        let pisidia = by_id(PISIDIA).unwrap();
        assert_eq!(
            (syria.share_en, syria.share_fr),
            (NameShare::MostMentioned, NameShare::MostMentioned)
        );
        assert_eq!(
            (pisidia.share_en, pisidia.share_fr),
            (NameShare::Other, NameShare::Other)
        );
        // A name nobody else has.
        let ephesus = by_id("a5feb15").unwrap();
        assert_eq!(
            (ephesus.share_en, ephesus.share_fr),
            (NameShare::Alone, NameShare::Alone)
        );
        // Search answers carry it too.
        let hit = search("Antioch", 8)
            .into_iter()
            .find(|h| h.id == PISIDIA)
            .unwrap();
        assert_eq!(hit.share_en, NameShare::Other);
    }

    #[test]
    fn a_place_merged_into_another_does_not_share_its_name() {
        // Bethlehem 3 is merged into Bethlehem 2: Bethlehem has two places, not three.
        let shares: Vec<NameShare> = PLACES
            .iter()
            .filter(|p| base(&p.hit.name) == "bethlehem")
            .map(|p| p.hit.share_en)
            .collect();
        assert_eq!(shares.len(), 2);
        assert_eq!(
            shares
                .iter()
                .filter(|s| **s == NameShare::MostMentioned)
                .count(),
            1
        );
    }

    #[test]
    fn a_title_is_shared_in_each_language_on_its_own() {
        // Every title of a language shared by several places has exactly one
        // most-mentioned among them, and a title of its own is alone.
        for fr in [false, true] {
            let mut by_title: HashMap<String, Vec<NameShare>> = HashMap::new();
            for p in PLACES.iter() {
                let (name, share) = if fr {
                    (
                        p.hit.name_fr.as_deref().unwrap_or(&p.hit.name),
                        p.hit.share_fr,
                    )
                } else {
                    (p.hit.name.as_str(), p.hit.share_en)
                };
                by_title.entry(title_key(name)).or_default().push(share);
            }
            for (title, shares) in by_title {
                if shares.len() == 1 {
                    assert_eq!(shares, [NameShare::Alone], "{title}");
                } else {
                    let first = shares.iter().filter(|s| **s == NameShare::MostMentioned);
                    assert_eq!(first.count(), 1, "{title} {shares:?}");
                    assert!(!shares.contains(&NameShare::Alone), "{title}");
                }
            }
        }
    }

    const SYRIA: &str = "ae41ab4";
    const PISIDIA: &str = "a6c704a";

    fn ids(hits: &[GazetteerHit]) -> Vec<&str> {
        hits.iter().map(|h| h.id.as_str()).collect()
    }

    #[test]
    fn ordinary_words_people_and_short_names_are_doubtful() {
        let names = &*PROSE_NAMES;
        let doubtful = |name: &str| {
            let k = crate::unlinked::fold(name);
            let n = names
                .names
                .iter()
                .position(|(s, _)| crate::unlinked::fold(s) == k);
            n.map(|n| names.doubtful.contains(&n))
        };
        for name in ["On", "Pont", "Midi", "Dan", "Juda", "Abel"] {
            assert_eq!(doubtful(name), Some(true), "{name}");
        }
        for name in ["Philippes", "Philippi", "Jerusalem", "Éphèse", "Antioch"] {
            assert_eq!(doubtful(name), Some(false), "{name}");
        }
    }

    #[test]
    fn a_place_named_in_a_cited_verse_comes_first() {
        // Acts 13:14 names Antioch in Pisidia, Acts 13:1 Antioch in Syria.
        let pisidia = search_cited("Antioch", 8, &[VerseId::new(44, 13, 14)]);
        assert_eq!(pisidia[0].id, PISIDIA);
        // So does Pisidia the region, found by its modern name "Antioch in
        // Pisidia": named in the verse, it comes before Syria's, which is
        // only in the same Chapter.
        assert_eq!(ids(&pisidia)[..3], [PISIDIA, "a55aded", SYRIA]);
        let syria = search_cited("Antioch", 2, &[VerseId::new(44, 13, 1)]);
        assert_eq!(ids(&syria), [SYRIA, PISIDIA]);
    }

    #[test]
    fn then_a_place_named_in_the_same_chapter_then_the_rest() {
        // 2 Timothy 3:11 names Antioch in Pisidia; 3:1 names neither.
        let hits = search_cited("Antioch", 2, &[VerseId::new(55, 3, 1)]);
        assert_eq!(ids(&hits), [PISIDIA, SYRIA]);
        // A cited verse beats the same Chapter: Acts 13:1 names Syria's,
        // and Pisidia's is in Acts 13 too (13:14).
        let hits = search_cited(
            "Antioch",
            2,
            &[VerseId::new(44, 13, 1), VerseId::new(55, 3, 1)],
        );
        assert_eq!(ids(&hits), [SYRIA, PISIDIA]);
    }

    #[test]
    fn a_hit_carries_the_verse_that_matched() {
        let verse = |hits: &[GazetteerHit], id: &str| {
            hits.iter().find(|h| h.id == id).and_then(|h| h.cited_verse)
        };
        let hits = search_cited("Antioch", 8, &[VerseId::new(44, 13, 14)]);
        assert_eq!(verse(&hits, PISIDIA), Some(VerseId::new(44, 13, 14)));
        // Named in the same Chapter: its first verse there.
        assert_eq!(verse(&hits, SYRIA), Some(VerseId::new(44, 13, 1)));
        let hits = search_cited("Antioch", 8, &[VerseId::new(55, 3, 1)]);
        assert_eq!(verse(&hits, PISIDIA), Some(VerseId::new(55, 3, 11)));
        assert_eq!(verse(&hits, SYRIA), None);
    }

    #[test]
    fn within_a_band_the_best_name_match_then_the_most_mentioned() {
        // Acts 13, cited whole, names both Antiochs: in the one band, the
        // most-mentioned comes first.
        let cited: Vec<VerseId> = (1..=52).map(|v| VerseId::new(44, 13, v)).collect();
        let hits = search_cited("Antioch", 2, &cited);
        assert_eq!(ids(&hits), [SYRIA, PISIDIA]);
        // An exact name in the band beats a longer one starting the same.
        let j = search_cited("Jerusalem", 3, &[VerseId::new(44, 13, 13)]);
        assert_eq!(j[0].name, "Jerusalem");
    }

    #[test]
    fn no_passages_gives_the_order_by_name_then_mentions() {
        assert_eq!(search_cited("Antioch", 8, &[]), search("Antioch", 8));
        assert_eq!(ids(&search("Antioch", 2)), [SYRIA, PISIDIA]);
        assert!(search("Antioch", 2).iter().all(|h| h.cited_verse.is_none()));
    }

    /// Every title and position the list knew before it gained names and
    /// merged rows, with the kind "Fill in kinds" gave them (PLAN §27.13),
    /// folded into one number so a change to any answer shows.
    #[test]
    fn fill_kinds_answers_are_unchanged() {
        let mut probes: Vec<(String, Option<(f64, f64)>)> = vec![];
        for (name, lat, lon) in source_rows() {
            let title = name
                .trim_end_matches(|c: char| c.is_ascii_digit())
                .trim_end();
            probes.push((title.to_string(), None));
            for (dlat, dlon) in [(0.0, 0.0), (0.3, 0.0), (0.0, -0.45), (0.6, 0.0)] {
                probes.push((title.to_string(), Some((lat + dlat, lon + dlon))));
            }
        }
        probes.sort_by(|a, b| format!("{a:?}").cmp(&format!("{b:?}")));
        probes.dedup();
        let mut hash: u64 = 0xcbf29ce484222325;
        let mut found = 0;
        for (title, at) in &probes {
            let kind = kind_for(title, *at);
            found += kind.is_some() as usize;
            let line = format!("{title}\t{at:?}\t{kind:?}\n");
            for b in line.bytes() {
                hash = (hash ^ b as u64).wrapping_mul(0x100000001b3);
            }
        }
        assert_eq!(
            (probes.len(), found, hash),
            (6262, 4726, 17778843309143408454)
        );
    }

    #[test]
    fn finds_a_place_by_its_french_name_and_carries_it() {
        let first = |q: &str| search(q, 3)[0].clone();
        for q in ["Éphèse", "ephese", "EPHÈSE", "Ephesus"] {
            let hit = first(q);
            assert_eq!(hit.name, "Ephesus", "{q}");
            assert_eq!(hit.name_fr.as_deref(), Some("Éphèse"), "{q}");
        }
        assert_eq!(first("Égypte").name, "Egypt");
        assert_eq!(first("Judée").name_fr.as_deref(), Some("Judée"));
        assert!(first("Judée").name.starts_with("Judea"));
        assert_eq!(first("Antioche").name_fr.as_deref(), Some("Antioche"));
        // A French apostrophe or a straight one.
        assert_eq!(
            first("Torrent de l'Araba").name_fr.as_deref(),
            Some("Torrent de l’Araba")
        );
    }

    #[test]
    fn israel_and_judah_are_found_by_their_french_names() {
        let israel = &search("Israël", 1)[0];
        assert_eq!(israel.id, "synesis-israel");
        assert_eq!(israel.name_fr.as_deref(), Some("Israël"));
        let judah = &search("Juda", 1)[0];
        assert_eq!(judah.id, "synesis-judah");
        assert_eq!(judah.name_fr.as_deref(), Some("Juda"));
    }

    #[test]
    fn places_that_share_a_name_carry_a_french_note_that_tells_them_apart() {
        let antioch = |id: &str| by_id(id).unwrap();
        assert_eq!(antioch("ae41ab4").note_fr.as_deref(), Some("de Syrie"));
        assert_eq!(antioch("a6c704a").note_fr.as_deref(), Some("de Pisidie"));
        // A place whose name is its own needs no note, in either language.
        let ephesus = &search("Éphèse", 1)[0];
        assert_eq!(
            (ephesus.note.as_deref(), ephesus.note_fr.as_deref()),
            (None, None)
        );
        // A note is a plain label: never one two places of a name share.
        let mut seen = std::collections::HashSet::new();
        for p in PLACES.iter() {
            if let Some(n) = &p.hit.note_fr {
                assert_eq!(n.trim(), n);
                assert!(!n.contains(['(', ')']), "{n}");
                assert!(
                    seen.insert((base(&p.hit.name), n.clone())),
                    "{} {n}",
                    p.hit.name
                );
            }
        }
        assert!(seen.len() > 100, "{}", seen.len());
    }

    #[test]
    fn a_place_acai_gives_no_certain_french_name_stays_english() {
        // ACAI's one Hamath names OpenBible's Hamath-zobah: no certain match.
        let hamath = &search("Hamath", 1)[0];
        assert_eq!(hamath.name, "Hamath 1");
        assert_eq!(hamath.name_fr, None);
    }

    #[test]
    fn french_names_are_plain_titles() {
        let names: Vec<&str> = PLACES
            .iter()
            .filter_map(|p| p.hit.name_fr.as_deref())
            .collect();
        assert!(names.len() > 1100, "{}", names.len());
        for n in &names {
            assert!(n.chars().next().is_some_and(char::is_uppercase), "{n}");
            assert!(!n.contains('(') && !n.contains("Testament"), "{n}");
            assert_eq!(n.trim(), *n);
        }
        let fr = |q: &str| search(q, 1)[0].name_fr.clone();
        assert_eq!(fr("Mount Sinai").as_deref(), Some("Mont Sinaï"));
        assert_eq!(fr("Red Sea").as_deref(), Some("Mer Rouge"));
        assert_eq!(fr("Jericho").as_deref(), Some("Jéricho"));
    }

    #[test]
    fn a_corrected_french_name_is_shown_and_the_replaced_one_still_finds_it() {
        let arabah = &search("Araba", 1)[0];
        assert_eq!(arabah.id, "a2bb5ef");
        assert_eq!(arabah.name_fr.as_deref(), Some("Araba"));
        // A name ACAI does not give, added by a correction.
        let zion = &search("Mont Sion", 1)[0];
        assert_eq!(zion.id, "abd9596");
        assert_eq!(zion.name_fr.as_deref(), Some("Mont Sion"));
        // Every replaced spelling still finds its place.
        for line in FR_DATA.lines().filter(|l| !l.starts_with('#')) {
            let f: Vec<&str> = line.split('\t').collect();
            for old in f[2].split('|').filter(|s| !s.is_empty()) {
                let hits = search(old, 50);
                let id = by_id(f[0]).map(|h| h.id);
                assert!(hits.iter().any(|h| Some(&h.id) == id.as_ref()), "{old}");
            }
        }
    }

    #[test]
    fn its_french_name_ranks_as_its_own() {
        // "Assur" is Asshur's French name, and one of Assyria's other names:
        // the place it names comes first, though Assyria is far more mentioned.
        let hits = search("Assur", 2);
        assert_eq!(hits[0].name, "Asshur");
        assert_eq!(hits[1].name, "Assyria");
    }

    const ACTS_13: (u8, u16) = (44, 13);

    /// The verse each hit was found by, which must lie in this Chapter.
    fn found_in(hits: &[GazetteerHit], (book, chapter): (u8, u16)) -> Vec<VerseId> {
        hits.iter()
            .map(|h| {
                let v = h
                    .cited_verse
                    .unwrap_or_else(|| panic!("{} has no verse", h.name));
                assert_eq!((v.book(), v.chapter()), (book, chapter), "{}", h.name);
                v
            })
            .collect()
    }

    #[test]
    fn a_passage_lists_the_places_it_names_in_verse_order() {
        let hits = search("Acts 13", 50);
        let verses = found_in(&hits, ACTS_13);
        assert!(verses.windows(2).all(|w| w[0] <= w[1]), "{verses:?}");
        // Acts 13:1 names Antioch in Syria; 13:4 Seleucia and Cyprus;
        // 13:6 Paphos; 13:14 Antioch in Pisidia.
        assert_eq!(hits[0].id, SYRIA);
        assert_eq!(hits[0].cited_verse, Some(VerseId::new(44, 13, 1)));
        let at = |name: &str| {
            hits.iter()
                .position(|h| h.name == name)
                .unwrap_or_else(|| panic!("{name} missing: {:?}", ids(&hits)))
        };
        assert!(at("Seleucia") < at("Paphos"));
        assert!(at("Cyprus") < at("Paphos"));
        let pisidia = hits.iter().find(|h| h.id == PISIDIA).unwrap();
        assert_eq!(pisidia.cited_verse, Some(VerseId::new(44, 13, 14)));
        // Each place once.
        let mut seen = HashSet::new();
        assert!(hits.iter().all(|h| seen.insert(h.id.clone())));
    }

    #[test]
    fn a_passage_reads_in_either_language_and_case() {
        let english = search("Acts 13", 50);
        assert!(!english.is_empty());
        assert_eq!(search("Actes 13", 50), english);
        assert_eq!(search("actes 13", 50), english);
        assert_eq!(search("  Ac 13 ", 50), english);
        // A range of verses: only the places named in it, from 13:4.
        let range = search("Ac 13:4-14", 50);
        let verses = found_in(&range, ACTS_13);
        assert!(
            verses.iter().all(|v| (4..=14).contains(&v.verse())),
            "{verses:?}"
        );
        assert_eq!(range[0].cited_verse, Some(VerseId::new(44, 13, 4)));
        assert!(!ids(&range).contains(&SYRIA));
        assert!(ids(&range).contains(&PISIDIA));
        assert_eq!(search("Actes 13:4-14", 50), range);
    }

    #[test]
    fn a_bare_book_name_is_searched_as_a_name_only() {
        let dan = search("Dan", 8);
        assert!(dan[0].name.starts_with("Dan"), "{:?}", dan[0]);
        assert!(dan.iter().all(|h| h.cited_verse.is_none()));
        assert!(dan.iter().all(|h| h.name.to_lowercase().contains("dan")
            || h.names
                .iter()
                .chain([&h.modern_name])
                .any(|n| key(n).contains("dan"))
            || h.name_fr.as_deref().is_some_and(|n| key(n).contains("dan"))));
        // With a number it is the Chapter: Daniel 5 names Babylon.
        let chapter = search("Dan 5", 20);
        found_in(&chapter, (27, 5));
        assert!(
            chapter.iter().any(|h| h.name.starts_with("Babylon")),
            "{chapter:?}"
        );
    }

    #[test]
    fn only_a_query_that_is_wholly_a_passage_lists_its_places() {
        for query in ["near Acts 13", "Acts 13 foo"] {
            assert!(
                search(query, 50).iter().all(|h| h.cited_verse.is_none()),
                "{query}"
            );
        }
        assert!(typed_passage("Acts 13 foo").is_none());
        assert!(typed_passage("near Acts 13").is_none());
        assert!(typed_passage("Acts 13").is_some());
    }

    #[test]
    fn the_picker_limit_applies_to_a_passage() {
        let all = search("Acts 13", 50);
        assert!(all.len() > 3);
        assert_eq!(search("Acts 13", 3), all[..3]);
    }

    #[test]
    fn a_name_match_comes_before_the_passages_places() {
        // No place of the list has a name a Passage matches, so two made up:
        // one called after "Dan 5" that Daniel 5:2 names too, one Daniel 5:1
        // names; each listed once, the name match first and as a name match.
        let place = |id: &'static str, name: &str, verses: Vec<VerseId>| Place {
            hit: GazetteerHit {
                id: id.into(),
                name: name.into(),
                lat: 0.0,
                lon: 0.0,
                modern_name: String::new(),
                name_fr: None,
                verses: verses.len() as u32,
                first_verses: verses.clone(),
                names: vec![],
                note: None,
                note_fr: None,
                kind: None,
                cited_verse: None,
                share_en: NameShare::Alone,
                share_fr: NameShare::Alone,
                vault: vec![],
            },
            source: (0.0, 0.0),
            keys: vec![Key {
                text: key(name),
                own: true,
            }],
            ids: vec![id],
            verses,
        };
        let places = [
            place("named", "Daniel 5:1", vec![VerseId::new(27, 5, 1)]),
            // Matches both ways: by name, and by Daniel 5:2.
            place("tell", "Dan 5 Tell", vec![VerseId::new(27, 5, 2)]),
        ];
        let hits = search_in(&places, "Dan 5", 8, &[]);
        assert_eq!(ids(&hits), ["tell", "named"]);
        assert_eq!(hits[0].cited_verse, None);
        assert_eq!(hits[1].cited_verse, Some(VerseId::new(27, 5, 1)));
    }

    #[test]
    fn accents_and_empty() {
        assert!(search("", 5).is_empty());
        assert_eq!(search("éphesus", 1)[0].name, "Ephesus");
        assert!(search("zzzzqqq", 5).is_empty());
    }

    // ---- recognizing what the Vault holds (PLAN §43)

    const EPHESUS: &str = "a5feb15";
    const JERICHO_1: &str = "a231f80";
    const JERICHO_2: &str = "aaf03fa";
    const CAPPADOCIA: &str = "a33fbde";

    fn vault_place(
        doc: &str,
        names: &[&str],
        at: Option<(f64, f64)>,
        id: Option<&str>,
    ) -> VaultPlace {
        VaultPlace {
            doc: doc.into(),
            names: names.iter().map(|n| n.to_string()).collect(),
            at,
            bible_place: id.map(String::from),
        }
    }

    /// What `vault` holds of the Bible place `id`: each tie as (doc, tie).
    fn ties(id: &str, vault: &[VaultPlace]) -> Vec<(String, Tie)> {
        let hit = recognize(vec![by_id(id).unwrap()], vault).remove(0);
        hit.vault.into_iter().map(|t| (t.doc, t.tie)).collect()
    }

    #[test]
    fn a_place_with_the_id_is_recognized_after_a_rename_and_a_move() {
        // Renamed and moved far from Ephesus: the ID still ties it.
        let vault = [vault_place(
            "mine",
            &["My city"],
            Some((10.0, 10.0)),
            Some(EPHESUS),
        )];
        assert_eq!(ties(EPHESUS, &vault), [("mine".into(), Tie::Same)]);
        // An ID merged into another leads to that one (Samaria 2 is Samaria 1).
        let vault = [vault_place("s", &["Sebaste"], None, Some("a282dce"))];
        assert_eq!(ties("a041bb3", &vault), [("s".into(), Tie::Same)]);
        // An ID no entry has is ignored: then name and position decide.
        let vault = [vault_place(
            "e",
            &["Éphèse"],
            Some((37.94, 27.34)),
            Some("nope"),
        )];
        assert_eq!(ties(EPHESUS, &vault), [("e".into(), Tie::Same)]);
    }

    #[test]
    fn the_id_says_which_of_two_places_sharing_a_name_it_is() {
        // Antioch in Syria, with its ID: Antioch in Pisidia is not it.
        let vault = [vault_place(
            "a",
            &["Antioch"],
            Some((36.2, 36.2)),
            Some(SYRIA),
        )];
        assert_eq!(ties(SYRIA, &vault), [("a".into(), Tie::Same)]);
        assert_eq!(ties(PISIDIA, &vault), []);
    }

    #[test]
    fn without_the_id_a_name_within_50_km_is_the_same_place() {
        // Its French title, or an Alias, in either language, near Ephesus.
        for names in [&["Éphèse"][..], &["Ephesus"], &["Old town", "ephese"]] {
            let vault = [vault_place("e", names, Some((38.1, 27.5)), None)];
            assert_eq!(
                ties(EPHESUS, &vault),
                [("e".into(), Tie::Same)],
                "{names:?}"
            );
        }
        // Antioch by the Orontes is Antioch in Syria, not the one in Pisidia.
        let vault = [vault_place("a", &["Antioche"], Some((36.25, 36.15)), None)];
        assert_eq!(ties(SYRIA, &vault), [("a".into(), Tie::Same)]);
        assert_eq!(ties(PISIDIA, &vault), []);
    }

    #[test]
    fn a_name_far_away_or_without_a_position_is_only_a_name() {
        // About 100 km from Ephesus.
        let far = [vault_place("e", &["Ephesus"], Some((38.8, 27.4)), None)];
        assert_eq!(ties(EPHESUS, &far), [("e".into(), Tie::Name)]);
        let nowhere = [vault_place("e", &["Ephesus"], None, None)];
        assert_eq!(ties(EPHESUS, &nowhere), [("e".into(), Tie::Name)]);
        // Antioch with no position may be either.
        let either = [vault_place("a", &["Antioch"], None, None)];
        assert_eq!(ties(SYRIA, &either), [("a".into(), Tie::Name)]);
        assert_eq!(ties(PISIDIA, &either), [("a".into(), Tie::Name)]);
        // Another name entirely is no tie.
        let other = [vault_place("x", &["Smyrna"], Some((37.94, 27.34)), None)];
        assert_eq!(ties(EPHESUS, &other), []);
    }

    #[test]
    fn a_region_whose_name_only_one_place_has_is_it_wherever_its_pin() {
        let pinned = [vault_place("c", &["Cappadoce"], Some((40.5, 30.0)), None)];
        assert_eq!(ties(CAPPADOCIA, &pinned), [("c".into(), Tie::Same)]);
        let unpinned = [vault_place("c", &["Cappadocia"], None, None)];
        assert_eq!(ties(CAPPADOCIA, &unpinned), [("c".into(), Tie::Same)]);
        // A town is not a region: far from Ephesus it stays a name.
        let town = [vault_place("e", &["Ephesus"], Some((40.5, 30.0)), None)];
        assert_eq!(ties(EPHESUS, &town), [("e".into(), Tie::Name)]);
    }

    #[test]
    fn two_places_of_the_name_within_50_km_are_a_question() {
        let vault = [vault_place("j", &["Jericho"], Some((31.86, 35.44)), None)];
        let hit = recognize(vec![by_id(JERICHO_1).unwrap()], &vault).remove(0);
        let [tie] = &hit.vault[..] else {
            panic!("{:?}", hit.vault)
        };
        assert_eq!((tie.doc.as_str(), tie.tie), ("j", Tie::Unsure));
        // Both, the most-mentioned first, for the question to show with their verses.
        let near: Vec<&str> = tie.near.iter().map(|h| h.id.as_str()).collect();
        assert_eq!(near, [JERICHO_1, JERICHO_2]);
        assert!(tie.near.iter().all(|h| h.vault.is_empty() && h.verses > 0));
        assert_eq!(ties(JERICHO_2, &vault), [("j".into(), Tie::Unsure)]);
    }

    /// The places that sit in the middle of an outline, not where the source
    /// puts them (PLAN §46).
    fn moved() -> Vec<&'static Place> {
        PLACES
            .iter()
            .filter(|p| (p.hit.lat, p.hit.lon) != p.source)
            .collect()
    }

    #[test]
    fn only_a_region_with_an_outline_sits_in_the_middle_of_it() {
        let judea = &search("Judea", 1)[0];
        let jerusalem = &search("Jerusalem", 1)[0];
        let apart = km((judea.lat, judea.lon), (jerusalem.lat, jerusalem.lon));
        assert!(apart > 3.0, "Judea is {apart} km from Jerusalem");
        for p in PLACES.iter() {
            let (lat, lon) = (p.hit.lat, p.hit.lon);
            match rough_border::outline(&p.hit.id) {
                Some(ring) if p.hit.kind.as_deref() == Some("region") => {
                    let inside = border::contains(&[vec![ring.to_vec()]], lat, lon);
                    assert!(inside, "{} is outside its outline", p.hit.name);
                }
                _ => assert_eq!((lat, lon), p.source, "{}", p.hit.name),
            }
        }
        assert_eq!(moved().len(), 84);
    }

    #[test]
    fn a_region_is_recognized_where_the_list_puts_it_and_where_it_did() {
        for p in moved() {
            for at in [p.source, (p.hit.lat, p.hit.lon)] {
                for name in [Some(&p.hit.name), p.hit.name_fr.as_ref()] {
                    let Some(name) = name else { continue };
                    let title = name.trim_end_matches(|c: char| c.is_ascii_digit());
                    let vault = [vault_place("r", &[title], Some(at), None)];
                    let same = [("r".into(), Tie::Same)];
                    assert_eq!(ties(&p.hit.id, &vault), same, "{name} at {at:?}");
                }
            }
        }
    }

    #[test]
    fn a_region_placed_in_the_middle_of_its_outline_is_still_a_region() {
        for p in moved() {
            let title = p.hit.name.trim_end_matches(|c: char| c.is_ascii_digit());
            let kind = kind_for(title, Some((p.hit.lat, p.hit.lon)));
            assert_eq!(kind.as_deref(), Some("region"), "{}", p.hit.name);
        }
    }
}
