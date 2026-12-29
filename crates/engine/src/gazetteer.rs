//! Bundled gazetteer of Bible places (PLAN §14.6, §40): name, coordinates,
//! modern name, other Bible spellings and the verses naming each identifiable
//! place in Scripture, derived from the OpenBible.info geocoding data (CC BY
//! 4.0, see data/GAZETTEER-NOTICE.txt), and French names from ACAI (CC BY-SA
//! 4.0, see data/GAZETTEER-FR-NOTICE.txt), by `scripts/gazetteer.mjs`. Works
//! offline; the user picks a hit and the Place gets its coordinates.

use crate::names::normalize;
use crate::parser;
use crate::scripture::{Passage, VerseId};
use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

const DATA: &str = include_str!("../data/gazetteer.tsv");
/// French names by ID: `id  name_fr  names_fr  note_fr` (the spellings a
/// correction replaced, `|`-separated, searchable only; what tells the place
/// apart from others of its name, in French).
const FR_DATA: &str = include_str!("../data/gazetteer-fr.tsv");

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
    /// when picked (PLAN §41).
    pub share_en: NameShare,
    /// The same for its French title ("Antioche"; its English one where it
    /// has no French name).
    pub share_fr: NameShare,
}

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
    hit: GazetteerHit,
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
            },
        });
    }
    for p in &mut places {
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
        key(name
            .unwrap_or(&p.hit.name)
            .trim_end_matches(|c: char| c.is_ascii_digit())
            .trim_end())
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
    let row = ROWS.iter().find(|r| r.id == id)?;
    let id = row.same_as.as_deref().unwrap_or(id);
    PLACES
        .iter()
        .find(|p| p.hit.id == id)
        .map(|p| p.hit.clone())
}

/// The kind the gazetteer gives a Place of this title (PLAN §27.13), or None
/// when it cannot say which entry is meant.
///
/// Several entries share a name ("Antioch 1" on the Orontes, "Antioch 2" in
/// Pisidia). With coordinates, the entry nearest the Place wins, if it lies
/// within half a degree: further than that, the Place is somewhere the
/// gazetteer does not know. Without them, the entries must all agree.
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
            (d(near) <= 0.5).then(|| near.kind.clone()).flatten()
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
            let (band, verse) = match p.verses.iter().find(|v| verses.contains(v)) {
                Some(v) => (0, Some(*v)),
                None => match p
                    .verses
                    .iter()
                    .find(|v| chapters.contains(&(v.book(), v.chapter())))
                {
                    Some(v) => (1, Some(*v)),
                    None => (2, None),
                },
            };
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
        // The app's table gives Matthew 2 22 verses where English Bibles have
        // 23 ("He shall be called a Nazarene"): the table's fault, not the
        // source's, so Nazareth keeps the verse.
        let missing_from_table = [VerseId::new(40, 2, 23)];
        for p in PLACES.iter() {
            for v in p.verses.iter().filter(|v| !missing_from_table.contains(v)) {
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
        // the first takes the plain title in both languages (PLAN §41).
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
                let (title, share) = if fr {
                    (
                        key(p.hit.name_fr.as_deref().unwrap_or(&p.hit.name)),
                        p.hit.share_fr,
                    )
                } else {
                    (key(&p.hit.name), p.hit.share_en)
                };
                let title = title
                    .trim_end_matches(|c: char| c.is_ascii_digit())
                    .to_string();
                by_title.entry(title).or_default().push(share);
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
            },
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
}
