//! A Place's possible sites (ADR 0033): its main site, which is its position,
//! and the other places it may have been, from the bundled list and from the
//! user, with how sure the main one is.
//!
//! The list's sites (OpenBible's, `data/gazetteer-sites.tsv`, built by
//! `scripts/gazetteer.mjs`) are read through the Place's `bible_place` ID and
//! never copied into its file. The file holds only what the user says: their
//! own sites in `possible_sites`, and `site_certainty` where they overrule
//! the list. Everything here is a function of the front matter alone.

use crate::gazetteer;
use crate::index::{number_field, scalar_text};
use crate::names::normalize;
use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::HashMap;

const DATA: &str = include_str!("../data/gazetteer-sites.tsv");

/// A site this near the Place's position is the one the position names:
/// positions are written to four decimals, some 10 m.
const AT_SITE_KM: f64 = 0.1;

/// A site of the list scored under this is a long shot, shown on request.
pub const LOW_SCORE: i32 = 50;

/// What a Place's page says of its sites.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct PlaceSites {
    /// The main one first, then the list's by score, then the user's own.
    pub sites: Vec<Site>,
    /// How sure the main site is; `None` where neither the list nor the user
    /// says, or there is no main site.
    pub certainty: Option<SiteCertainty>,
    /// The main site is well established, and nothing worth weighing against
    /// it is left: no other site of the list but long shots, none of the
    /// user's own.
    pub settled: bool,
    /// The entries of `possible_sites` that could not be read, as written.
    pub unreadable: Vec<String>,
    /// `site_certainty` holds something other than one of its three values,
    /// and is ignored.
    pub certainty_unreadable: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Site {
    /// `None` for a main site at a position the user set without a name for
    /// it: the app then says so in plain words.
    pub name: Option<String>,
    pub lat: f64,
    pub lon: f64,
    pub origin: SiteOrigin,
    /// The one at the Place's position. At most one is.
    pub main: bool,
    /// The list's score out of 1,000, which can be below 0.
    pub score: Option<i32>,
    /// A long shot: scored under [`LOW_SCORE`].
    pub low: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SiteOrigin {
    /// One of the bundled list's.
    List,
    /// An entry of `possible_sites`.
    Own,
    /// The Place's position, which is neither.
    Position,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct SiteCertainty {
    pub level: CertaintyLevel,
    /// The user's word, over the list's.
    pub by_user: bool,
}

/// How sure a site is (glossary words of the page, not a score).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CertaintyLevel {
    WellEstablished,
    Likely,
    Uncertain,
}

impl CertaintyLevel {
    /// The word for a score of the list.
    fn of_score(score: i32) -> CertaintyLevel {
        match score {
            700.. => CertaintyLevel::WellEstablished,
            500.. => CertaintyLevel::Likely,
            _ => CertaintyLevel::Uncertain,
        }
    }

    /// `site_certainty` as written: English in every language (ADR 0003).
    fn read(text: &str) -> Option<CertaintyLevel> {
        match text.trim().to_lowercase().as_str() {
            "well established" => Some(CertaintyLevel::WellEstablished),
            "likely" => Some(CertaintyLevel::Likely),
            "uncertain" => Some(CertaintyLevel::Uncertain),
            _ => None,
        }
    }
}

/// One line of the data: a site the list proposes for a place.
struct Listed {
    name: &'static str,
    lat: f64,
    lon: f64,
    score: i32,
}

/// Each place's sites by its ID, merged entries' too, the best scored first.
static LISTED: Lazy<HashMap<&'static str, Vec<Listed>>> = Lazy::new(|| {
    let mut out: HashMap<&str, Vec<Listed>> = HashMap::new();
    for l in DATA.lines().filter(|l| !l.starts_with('#')) {
        let f: Vec<&str> = l.split('\t').collect();
        let [id, name, lat, lon, score] = f[..] else {
            continue;
        };
        if let (Ok(lat), Ok(lon), Ok(score)) = (lat.parse(), lon.parse(), score.parse()) {
            out.entry(id).or_default().push(Listed {
                name,
                lat,
                lon,
                score,
            });
        }
    }
    out
});

/// The list's sites for this ID: its own, else those of the entry it leads to.
fn listed(id: &str) -> &'static [Listed] {
    LISTED
        .get(id)
        .or_else(|| LISTED.get(gazetteer::by_id(id)?.id.as_str()))
        .map_or(&[], Vec::as_slice)
}

/// The entries of `possible_sites`, as text: a list, or one written alone.
fn entries(v: Option<&Value>) -> Vec<String> {
    let text = |v: &Value| match v {
        Value::String(s) => s.clone(),
        other => other.to_string(),
    };
    match v {
        None => vec![],
        Some(Value::Array(a)) => a.iter().filter(|v| !v.is_null()).map(text).collect(),
        Some(v) => Some(text(v))
            .filter(|s| !v.is_null() && !s.trim().is_empty())
            .into_iter()
            .collect(),
    }
}

/// `Har Karkom (30.28, 34.73)`: a name, then a latitude and a longitude.
fn read_entry(s: &str) -> Option<(String, f64, f64)> {
    let (name, at) = s.trim().strip_suffix(')')?.rsplit_once('(')?;
    let (lat, lon) = at.split_once(',')?;
    let (lat, lon): (f64, f64) = (lat.trim().parse().ok()?, lon.trim().parse().ok()?);
    let name = name.trim();
    (!name.is_empty() && on_earth(lat, lon)).then(|| (name.to_string(), lat, lon))
}

fn on_earth(lat: f64, lon: f64) -> bool {
    (-90.0..=90.0).contains(&lat) && (-180.0..=180.0).contains(&lon)
}

/// The sites of a Place with this front matter.
///
/// The main one is the site at its position (`lat`, `lon`), the list's or the
/// user's own; when there is none, the position itself, which stays the main
/// site whatever the list holds.
pub fn place_sites(fm: &Map<String, Value>) -> PlaceSites {
    let text = |key| fm.get(key).and_then(scalar_text);
    let mut sites: Vec<Site> = text("bible_place")
        .iter()
        .flat_map(|id| listed(id))
        .map(|l| Site {
            name: Some(l.name.to_string()),
            lat: l.lat,
            lon: l.lon,
            origin: SiteOrigin::List,
            main: false,
            score: Some(l.score),
            low: l.score < LOW_SCORE,
        })
        .collect();
    let mut unreadable = vec![];
    for entry in entries(fm.get("possible_sites")) {
        match read_entry(&entry) {
            Some((name, lat, lon)) => sites.push(Site {
                name: Some(name),
                lat,
                lon,
                origin: SiteOrigin::Own,
                main: false,
                score: None,
                low: false,
            }),
            None => unreadable.push(entry),
        }
    }

    let at = number_field(fm, "lat")
        .zip(number_field(fm, "lon"))
        .filter(|(lat, lon)| on_earth(*lat, *lon));
    if let Some((lat, lon)) = at {
        let nearest = sites
            .iter()
            .map(|s| gazetteer::km((lat, lon), (s.lat, s.lon)))
            .enumerate()
            .filter(|(_, km)| *km <= AT_SITE_KM)
            .min_by(|a, b| a.1.total_cmp(&b.1));
        let mut main = match nearest {
            Some((i, _)) => sites.remove(i),
            None => Site {
                name: position_name(text("modern_name"), &sites),
                lat,
                lon,
                origin: SiteOrigin::Position,
                main: true,
                score: None,
                low: false,
            },
        };
        main.main = true;
        sites.insert(0, main);
    }

    let main = sites.first().filter(|s| s.main);
    let by_user = text("site_certainty").and_then(|t| CertaintyLevel::read(&t));
    let level = |level, by_user| SiteCertainty { level, by_user };
    let certainty = main.and_then(|m| {
        by_user
            .map(|c| level(c, true))
            .or(m.score.map(|s| level(CertaintyLevel::of_score(s), false)))
    });
    let weighed = sites.iter().any(|s| {
        s.origin == SiteOrigin::Own || (!s.main && s.origin == SiteOrigin::List && !s.low)
    });
    PlaceSites {
        settled: certainty.is_some_and(|c| c.level == CertaintyLevel::WellEstablished) && !weighed,
        certainty,
        unreadable,
        certainty_unreadable: by_user.is_none() && !entries(fm.get("site_certainty")).is_empty(),
        sites,
    }
}

/// The name of a position that is at no site: the Place's modern name, unless
/// it is that of one of `sites`, left from before the position was moved.
fn position_name(modern: Option<String>, sites: &[Site]) -> Option<String> {
    modern.filter(|m| {
        let taken = |s: &Site| s.name.as_deref().map(normalize) == Some(normalize(m));
        !sites.iter().any(taken)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::document::parse_frontmatter;

    const EMMAUS: &str = "bible_place: ae7274b\nlat: 31.7929\nlon: 35.1642\nmodern_name: Qalunya\n";
    const SINAI: &str = "bible_place: abfba2a\nlat: 28.5397\nlon: 33.9733\n";
    const CAPERNAUM: &str = "bible_place: af2161c\nlat: 32.8811\nlon: 35.5750\n";
    const CANA: &str = "bible_place: a031bda\nlat: 32.8222\nlon: 35.3027\n";

    const MAMRE: &str = "bible_place: aeb9e97\nlat: 31.5565\nlon: 35.1053\n";

    fn of(yaml: &str) -> PlaceSites {
        place_sites(&parse_frontmatter(yaml))
    }

    /// The names shown at first: all but the long shots, the main one always.
    fn first(p: &PlaceSites) -> Vec<&str> {
        let shown = p.sites.iter().filter(|s| s.main || !s.low);
        shown.map(|s| s.name.as_deref().unwrap_or("?")).collect()
    }

    fn main(p: &PlaceSites) -> Option<&Site> {
        let mut all = p.sites.iter().filter(|s| s.main);
        let one = all.next();
        assert_eq!(all.next(), None, "one main site");
        one
    }

    fn list_says(level: CertaintyLevel) -> Option<SiteCertainty> {
        Some(SiteCertainty {
            level,
            by_user: false,
        })
    }

    #[test]
    fn emmaus_lists_its_main_site_then_the_others_the_list_gives_weight() {
        let p = of(EMMAUS);
        assert_eq!(first(&p), ["Qalunya", "Emmaus Nicopolis", "El Qubeibeh"]);
        let m = main(&p).unwrap();
        assert_eq!(m.name.as_deref(), Some("Qalunya"));
        assert_eq!((m.lat, m.lon), (31.7929, 35.1642));
        assert_eq!((m.score, m.origin), (Some(338), SiteOrigin::List));
        // The long shots are there, marked.
        assert_eq!(p.sites.len(), 6);
        assert!(p.sites[3..].iter().all(|s| s.low));
        assert!(!p.settled);
    }

    #[test]
    fn mount_sinai_lists_five_at_first() {
        assert_eq!(
            first(&of(SINAI)),
            [
                "Jebel Musa",
                "Har Karkom",
                "Jebel Sin Bishar",
                "Ras es Safsafeh",
                "Jebel Serbal"
            ]
        );
    }

    #[test]
    fn an_entry_of_the_source_that_is_no_site_is_never_listed() {
        // Eden: OpenBible's first identification is "unknown location".
        let p = of("bible_place: af3daeb\nlat: 40.3833\nlon: 44.95\n");
        assert_eq!(first(&p), ["Armenia", "Babylon", "Tell el Muqayyar"]);
        assert!(!DATA.to_lowercase().contains("unknown"));
    }

    #[test]
    fn the_words_follow_the_main_sites_score() {
        assert_eq!(
            of(CAPERNAUM).certainty,
            list_says(CertaintyLevel::WellEstablished)
        );
        assert_eq!(of(CANA).certainty, list_says(CertaintyLevel::Likely));
        assert_eq!(of(SINAI).certainty, list_says(CertaintyLevel::Uncertain));
        assert_eq!(of(EMMAUS).certainty, list_says(CertaintyLevel::Uncertain));
        for (score, level) in [
            (700, CertaintyLevel::WellEstablished),
            (699, CertaintyLevel::Likely),
            (500, CertaintyLevel::Likely),
            (499, CertaintyLevel::Uncertain),
        ] {
            assert_eq!(CertaintyLevel::of_score(score), level, "{score}");
        }
    }

    #[test]
    fn capernaum_is_settled_its_other_site_a_long_shot() {
        let p = of(CAPERNAUM);
        assert!(p.settled);
        assert_eq!(first(&p), ["Tell Hum"]);
        assert_eq!(p.sites[1].name.as_deref(), Some("Khirbet Minyeh"));
        assert!(p.sites[1].low);
        // Mamre has only long shots beside its main site too, but that one
        // is no more than likely.
        let p = of(MAMRE);
        assert_eq!(first(&p), ["Ramat el Khalil"]);
        assert!(p.sites.len() > 1);
        assert!(!p.settled);
    }

    #[test]
    fn a_long_shot_made_the_main_site_is_shown_and_says_how_sure_it_is() {
        // At Abu Ghosh, -21 in the list.
        let p = of("bible_place: ae7274b\nlat: 31.8074\nlon: 35.1075\n");
        assert_eq!(main(&p).unwrap().name.as_deref(), Some("Abu Ghosh"));
        assert_eq!(first(&p)[0], "Abu Ghosh");
        assert_eq!(p.certainty, list_says(CertaintyLevel::Uncertain));
    }

    #[test]
    fn a_position_that_is_not_one_of_the_lists_sites_is_the_main_site() {
        let p = of("bible_place: ae7274b\nlat: 31.9\nlon: 35.0\nmodern_name: Latrun\n");
        let m = main(&p).unwrap();
        assert_eq!(m.name.as_deref(), Some("Latrun"));
        assert_eq!((m.lat, m.lon), (31.9, 35.0));
        assert_eq!((m.score, m.origin), (None, SiteOrigin::Position));
        // The list's first stays among the others, and nobody said how sure.
        assert_eq!(
            first(&p),
            ["Latrun", "Qalunya", "Emmaus Nicopolis", "El Qubeibeh"]
        );
        assert_eq!(p.certainty, None);
        assert!(!p.settled);
        // Even in a place the list is sure of.
        assert!(!of("bible_place: af2161c\nlat: 32\nlon: 35\n").settled);
    }

    #[test]
    fn a_position_still_named_after_a_site_elsewhere_has_no_name() {
        // Set location moved the pin and left the modern name.
        let p = of("bible_place: ae7274b\nlat: 31.9\nlon: 35.0\nmodern_name: qalunya\n");
        assert_eq!(main(&p).unwrap().name, None);
        assert_eq!(main(&of("lat: 1\nlon: 2\n")).unwrap().name, None);
    }

    #[test]
    fn a_position_near_a_site_is_at_it() {
        // Some 80 m from Qalunya, then some 200 m.
        let near = |lat| of(&format!("bible_place: ae7274b\nlat: {lat}\nlon: 35.1642\n"));
        assert_eq!(main(&near(31.7936)).unwrap().origin, SiteOrigin::List);
        assert_eq!(main(&near(31.7947)).unwrap().origin, SiteOrigin::Position);
    }

    #[test]
    fn the_users_own_sites_follow_the_lists_and_are_never_settled() {
        let p = of(&format!(
            "{CAPERNAUM}possible_sites:\n  - Har (north) (30.28, 34.73)\n  - \"Bethsaida (-1, 2.5)\"\n"
        ));
        assert_eq!(first(&p), ["Tell Hum", "Har (north)", "Bethsaida"]);
        let own = p.sites.last().unwrap();
        assert_eq!((own.lat, own.lon, own.origin), (-1.0, 2.5, SiteOrigin::Own));
        assert!(!p.settled);
        assert!(p.unreadable.is_empty());
        // One written without a list, on a Place without an ID.
        let p = of("lat: 30.28\nlon: 34.73\npossible_sites: Har Karkom (30.28, 34.73)\n");
        assert_eq!(first(&p), ["Har Karkom"]);
        assert_eq!(main(&p).unwrap().origin, SiteOrigin::Own);
        assert_eq!(p.certainty, None);
    }

    #[test]
    fn an_entry_that_cannot_be_read_is_reported_as_written() {
        let p = of(
            "possible_sites:\n  - Har Karkom\n  - Jebel (95, 10)\n  - (1, 2)\n  - X (NaN, 2)\n  - 12\n  - Here (1, 2)\n",
        );
        assert_eq!(first(&p), ["Here"]);
        assert_eq!(
            p.unreadable,
            ["Har Karkom", "Jebel (95, 10)", "(1, 2)", "X (NaN, 2)", "12"]
        );
        assert_eq!(of("possible_sites:\n"), PlaceSites::default());
    }

    #[test]
    fn the_users_word_on_the_main_site_overrules_the_list() {
        let says = |fm: &str, word: &str| of(&format!("{fm}site_certainty: {word}\n"));
        let user = |level| {
            Some(SiteCertainty {
                level,
                by_user: true,
            })
        };
        assert_eq!(
            says(CAPERNAUM, "uncertain").certainty,
            user(CertaintyLevel::Uncertain)
        );
        assert!(!says(CAPERNAUM, "uncertain").settled);
        // Well established, by the user, settles a Place with only long shots.
        assert!(says(MAMRE, "Well established").settled);
        assert!(!says(EMMAUS, "well established").settled);
        // Of a site of the user's own too.
        assert_eq!(
            says("lat: 1\nlon: 2\n", "likely").certainty,
            user(CertaintyLevel::Likely)
        );
    }

    #[test]
    fn any_other_word_for_certainty_is_ignored_and_said() {
        for word in ["incertain", "[likely]", "3"] {
            let p = of(&format!("{SINAI}site_certainty: {word}\n"));
            assert_eq!(p.certainty, list_says(CertaintyLevel::Uncertain), "{word}");
            assert!(p.certainty_unreadable, "{word}");
        }
        assert!(!of(SINAI).certainty_unreadable);
        assert!(!of(&format!("{SINAI}site_certainty:\n")).certainty_unreadable);
    }

    #[test]
    fn a_place_with_no_position_has_sites_and_no_main_one() {
        let p = of("bible_place: ae7274b\n");
        assert_eq!(main(&p), None);
        assert_eq!(first(&p)[0], "Qalunya");
        assert_eq!(p.certainty, None);
        assert!(!p.settled);
    }

    #[test]
    fn every_place_of_the_list_starts_at_its_best_site() {
        // The two files are one build's: a picked Place is at the first of
        // its sites, under that site's name. A merged entry's ID works too.
        let mut merged = 0;
        for (id, sites) in LISTED.iter() {
            let hit = gazetteer::by_id(id).expect(id);
            merged += usize::from(hit.id != *id);
            let p = of(&format!(
                "bible_place: {id}\nlat: {}\nlon: {}\n",
                hit.lat, hit.lon
            ));
            assert_eq!(main(&p).unwrap().origin, SiteOrigin::List, "{id}");
            if hit.id == *id {
                assert_eq!(
                    p.sites[0].name.as_deref(),
                    Some(hit.modern_name.as_str()),
                    "{id}"
                );
            }
            assert!(sites.windows(2).all(|w| w[0].score >= w[1].score), "{id}");
        }
        assert_eq!((LISTED.len(), merged), (1335, 58));
        // A region added by hand has none.
        assert!(of("bible_place: synesis-judah\n").sites.is_empty());
    }
}
