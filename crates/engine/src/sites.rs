//! A Place's possible sites (ADR 0033): its main site, which is its position,
//! and the other places it may have been, from the bundled list and from the
//! user, with how sure the main one is.
//!
//! The list's sites (OpenBible's, `data/gazetteer-sites.tsv`, built by
//! `scripts/gazetteer.mjs`) are read through the Place's `bible_place` ID and
//! never copied into its file. The file holds only what the user says: their
//! own sites in `possible_sites`, and `site_certainty` where they overrule
//! the list. Everything here is a function of the front matter alone: reading
//! ([`place_sites`]), and what an edit changes in it ([`edit_place_sites`]).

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
    /// What the list says of the main site, whatever the user says of it.
    pub list_certainty: Option<CertaintyLevel>,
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
        let text = text.trim().to_lowercase();
        [Self::WellEstablished, Self::Likely, Self::Uncertain]
            .into_iter()
            .find(|l| l.written() == text)
    }

    /// The word `site_certainty` holds for it.
    fn written(self) -> &'static str {
        match self {
            CertaintyLevel::WellEstablished => "well established",
            CertaintyLevel::Likely => "likely",
            CertaintyLevel::Uncertain => "uncertain",
        }
    }
}

/// A change the user makes to a Place's sites, from its page.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum SiteEdit {
    /// Make `site` the main one: the Place moves to it.
    UseMain {
        site: SiteRef,
        /// What to call the old main site once it is one of the user's own,
        /// when it was a position nobody named: the page's words for it.
        unnamed: String,
    },
    /// Move the Place to this position (Set location), whatever is there. A
    /// position it leaves that is in no list is not kept.
    Move {
        lat: f64,
        lon: f64,
        /// `None` leaves the one it has.
        modern_name: Option<String>,
    },
    /// How sure the user is of the main site; `None` goes back to the list's
    /// word, or to none.
    Certainty { level: Option<CertaintyLevel> },
    /// Add a site of the user's own.
    Add { name: String, lat: f64, lon: f64 },
    /// Rename or move one of the user's own sites; the Place goes with it when
    /// it is the main one.
    Update {
        site: SiteRef,
        name: String,
        lat: f64,
        lon: f64,
    },
    /// Take one of the user's own sites out, which is not the main one.
    Remove { site: SiteRef },
}

/// Which site an edit is about: the one [`place_sites`] gave with this name
/// at this position.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SiteRef {
    pub name: Option<String>,
    pub lat: f64,
    pub lon: f64,
    /// Whether it is the main one: an entry written twice is two sites.
    #[serde(default)]
    pub main: bool,
}

/// One Property an edit writes, or removes (`None`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PropertyChange {
    pub key: String,
    pub value: Option<Value>,
}

/// What `edit` changes in this front matter, to be written in one save;
/// nothing when it is already so, or the site is no longer there.
pub fn edit_place_sites(fm: &Map<String, Value>, edit: &SiteEdit) -> Vec<PropertyChange> {
    let p = place_sites(fm);
    let main = p.sites.first().filter(|s| s.main);
    let set = |key: &str, value: Value| PropertyChange {
        key: key.into(),
        value: Some(value),
    };
    let remove = |key: &str| PropertyChange {
        key: key.into(),
        value: None,
    };
    match edit {
        SiteEdit::UseMain { site, unnamed } => {
            let Some(to) = p.sites.iter().find(|s| site.is(s) && !s.main) else {
                return vec![];
            };
            let mut out = vec![set("lat", to.lat.into()), set("lon", to.lon.into())];
            if let Some(name) = &to.name {
                out.push(set("modern_name", one_line(name).into()));
            }
            // The user's word was said of the site that is no longer the main
            // one. Any other text there says nothing the app reads: it stays.
            if p.certainty.is_some_and(|c| c.by_user) {
                out.push(remove("site_certainty"));
            }
            // Only a position is written nowhere else.
            if let Some(old) = main.filter(|m| m.origin == SiteOrigin::Position) {
                let mut own = entries(fm.get("possible_sites"));
                let name = old.name.as_deref().unwrap_or(unnamed);
                own.push(write_entry(name, old.lat, old.lon));
                out.push(set("possible_sites", own.into()));
            }
            out
        }
        SiteEdit::Move {
            lat,
            lon,
            modern_name,
        } => {
            if !on_earth(*lat, *lon) {
                return vec![];
            }
            let mut out = vec![set("lat", (*lat).into()), set("lon", (*lon).into())];
            let name = modern_name.as_deref().map(one_line);
            if let Some(name) = name.filter(|n| !n.is_empty()) {
                out.push(set("modern_name", name.into()));
            }
            let mut moved = fm.clone();
            moved.extend(
                out.iter()
                    .filter_map(|c| Some((c.key.clone(), c.value.clone()?))),
            );
            let after = place_sites(&moved);
            let stays = main
                .zip(after.sites.first())
                .is_some_and(|(a, b)| a.same(b));
            // As for `UseMain`: a word said of the site it was at.
            if p.certainty.is_some_and(|c| c.by_user) && !stays {
                out.push(remove("site_certainty"));
            }
            out
        }
        SiteEdit::Certainty { level } => {
            if main.is_none() {
                return vec![];
            }
            let written = fm.contains_key("site_certainty");
            match level.filter(|l| p.list_certainty != Some(*l)) {
                Some(l) if p.certainty.is_some_and(|c| c.by_user && c.level == l) => vec![],
                Some(l) => vec![set("site_certainty", l.written().into())],
                None if written => vec![remove("site_certainty")],
                None => vec![],
            }
        }
        SiteEdit::Add { name, lat, lon } => {
            let name = one_line(name);
            let there = |s: &Site| {
                s.origin != SiteOrigin::Position
                    && s.name.as_deref() == Some(&name)
                    && at(s, *lat, *lon)
            };
            if name.is_empty() || !on_earth(*lat, *lon) || p.sites.iter().any(there) {
                return vec![];
            }
            let mut own = entries(fm.get("possible_sites"));
            own.push(write_entry(&name, *lat, *lon));
            vec![set("possible_sites", own.into())]
        }
        SiteEdit::Update {
            site,
            name,
            lat,
            lon,
        } => {
            let name = one_line(name);
            let mut own = entries(fm.get("possible_sites"));
            let Some((i, old)) = own_entry(&p, &own, site) else {
                return vec![];
            };
            let renamed = old.name.as_deref() != Some(&name);
            let moved = !at(old, *lat, *lon);
            if name.is_empty() || !on_earth(*lat, *lon) || !(renamed || moved) {
                return vec![];
            }
            own[i] = write_entry(&name, *lat, *lon);
            let mut out = vec![set("possible_sites", own.into())];
            if old.main {
                if moved {
                    out.push(set("lat", (*lat).into()));
                    out.push(set("lon", (*lon).into()));
                }
                if fm.get("modern_name").and_then(scalar_text).as_ref() != Some(&name) {
                    out.push(set("modern_name", name.into()));
                }
            }
            out
        }
        SiteEdit::Remove { site } => {
            let mut own = entries(fm.get("possible_sites"));
            match own_entry(&p, &own, site) {
                Some((i, old)) if !old.main => {
                    own.remove(i);
                }
                _ => return vec![],
            }
            if own.is_empty() {
                return vec![remove("possible_sites")];
            }
            vec![set("possible_sites", own.into())]
        }
    }
}

impl Site {
    /// Whether two readings of one Place, before and after it moved, have this
    /// site in common. A listed one is told by its name and score: a region's
    /// can be at either of two positions ([`place_region`]).
    fn same(&self, other: &Site) -> bool {
        if self.origin != other.origin {
            return false;
        }
        match self.origin {
            SiteOrigin::List => (&self.name, self.score) == (&other.name, other.score),
            SiteOrigin::Own => self.name == other.name && at(self, other.lat, other.lon),
            SiteOrigin::Position => {
                gazetteer::km((self.lat, self.lon), (other.lat, other.lon)) <= AT_SITE_KM
            }
        }
    }
}

impl SiteRef {
    fn is(&self, s: &Site) -> bool {
        self.name == s.name && self.main == s.main && at(s, self.lat, self.lon)
    }
}

/// Whether the site is at this position, but for what a float loses on its
/// way to the page and back.
fn at(s: &Site, lat: f64, lon: f64) -> bool {
    (s.lat - lat).abs() < 1e-9 && (s.lon - lon).abs() < 1e-9
}

/// The user's own site an edit is about, and where it stands in `entries`. Of
/// one written twice, the main one is the first ([`place_sites`]).
fn own_entry<'a>(p: &'a PlaceSites, entries: &[String], r: &SiteRef) -> Option<(usize, &'a Site)> {
    let is_own = |s: &&Site| s.origin == SiteOrigin::Own && r.is(s);
    let site = p.sites.iter().find(is_own)?;
    let named = |e: &String| {
        read_entry(e).is_some_and(|(name, lat, lon)| Some(name) == site.name && at(site, lat, lon))
    };
    let i = if site.main {
        entries.iter().position(named)
    } else {
        entries.iter().rposition(named)
    };
    Some((i?, site))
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

/// The user's own sites on `other` that `kept` lacks, as written: what a Merge
/// of the two Places adds.
pub(crate) fn own_sites_lacking(
    kept: &Map<String, Value>,
    other: &Map<String, Value>,
) -> Vec<String> {
    let key = |e: &String| match read_entry(e) {
        Some((name, lat, lon)) => write_entry(&name, lat, lon),
        None => one_line(e),
    };
    let mut have: Vec<String> = entries(kept.get("possible_sites"))
        .iter()
        .map(key)
        .collect();
    let mut out = Vec::new();
    for e in entries(other.get("possible_sites")) {
        if !have.contains(&key(&e)) {
            have.push(key(&e));
            out.push(e);
        }
    }
    out
}

/// The entry that keeps the position of `lost`, a Place merged into the one
/// `fm` is about or the position it gave up, as a site of the user's own:
/// named by its modern name, else by `title`. `None` when it has none, or `fm`
/// already has a site there.
pub(crate) fn as_own_site(
    fm: &Map<String, Value>,
    lost: &Map<String, Value>,
    title: &str,
) -> Option<String> {
    let (lat, lon) = number_field(lost, "lat")
        .zip(number_field(lost, "lon"))
        .filter(|(lat, lon)| on_earth(*lat, *lon))?;
    let there = place_sites(fm)
        .sites
        .iter()
        .any(|s| gazetteer::km((s.lat, s.lon), (lat, lon)) <= AT_SITE_KM);
    let name = lost.get("modern_name").and_then(scalar_text);
    (!there).then(|| write_entry(name.as_deref().unwrap_or(title), lat, lon))
}

/// Whether `site_certainty` holds nothing, or a word the app reads.
pub(crate) fn certainty_reads(fm: &Map<String, Value>) -> bool {
    match fm.get("site_certainty") {
        None | Some(Value::Null) => true,
        Some(v) => scalar_text(v).is_some_and(|t| CertaintyLevel::read(&t).is_some()),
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

/// The entry [`read_entry`] reads back, on one line.
fn write_entry(name: &str, lat: f64, lon: f64) -> String {
    format!("{} ({lat}, {lon})", one_line(name))
}

fn one_line(name: &str) -> String {
    name.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn on_earth(lat: f64, lon: f64) -> bool {
    (-90.0..=90.0).contains(&lat) && (-180.0..=180.0).contains(&lon)
}

/// The sites of a Place with this front matter.
///
/// The main one is the site at its position (`lat`, `lon`), the list's or the
/// user's own; when there is none, the position itself, which stays the main
/// site whatever the list holds. Of two sites at one point, the main one is
/// the one the modern name names.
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

    let position = number_field(fm, "lat")
        .zip(number_field(fm, "lon"))
        .filter(|(lat, lon)| on_earth(*lat, *lon));
    if let Some(id) = text("bible_place") {
        place_region(&mut sites, &id, position);
    }
    if let Some(position) = position {
        let main = take_main(&mut sites, position, text("modern_name"));
        sites.insert(0, main);
    }

    let main = sites.first().filter(|s| s.main);
    let user_level = text("site_certainty").and_then(|t| CertaintyLevel::read(&t));
    let level = |level, by_user| SiteCertainty { level, by_user };
    let list_certainty = main.and_then(|m| m.score).map(CertaintyLevel::of_score);
    let certainty = main.and_then(|_| {
        user_level
            .map(|c| level(c, true))
            .or(list_certainty.map(|c| level(c, false)))
    });
    let weighed = sites.iter().any(|s| {
        s.origin == SiteOrigin::Own || (!s.main && s.origin == SiteOrigin::List && !s.low)
    });
    PlaceSites {
        settled: certainty.is_some_and(|c| c.level == CertaintyLevel::WellEstablished) && !weighed,
        certainty,
        list_certainty,
        unreadable,
        certainty_unreadable: user_level.is_none() && !entries(fm.get("site_certainty")).is_empty(),
        sites,
    }
}

/// The list's best site for a region is in the middle of its outline, where
/// the list puts the region (PLAN §46.5), so it comes back there after a swap.
/// Only a Place still at the source's position, from before outlines, has the
/// site there.
fn place_region(sites: &mut [Site], id: &str, position: Option<(f64, f64)>) {
    let Some(hit) = gazetteer::by_id(id).filter(|h| h.kind.as_deref() == Some("region")) else {
        return;
    };
    let Some(best) = sites
        .first_mut()
        .filter(|s| s.origin == SiteOrigin::List && s.name.as_ref() == Some(&hit.modern_name))
    else {
        return;
    };
    let at_source = |p| gazetteer::km(p, (best.lat, best.lon)) <= AT_SITE_KM;
    if !position.is_some_and(at_source) {
        (best.lat, best.lon) = (hit.lat, hit.lon);
    }
}

/// The main site, taken out of `sites`: the nearest one at `position`, of two
/// at one point the one `modern` names, else the position itself.
fn take_main(sites: &mut Vec<Site>, position: (f64, f64), modern: Option<String>) -> Site {
    let nearest = sites
        .iter()
        .map(|s| gazetteer::km(position, (s.lat, s.lon)))
        .enumerate()
        .filter(|(_, km)| *km <= AT_SITE_KM)
        .min_by(|a, b| {
            let other = |i: usize| sites[i].name != modern;
            a.1.total_cmp(&b.1).then(other(a.0).cmp(&other(b.0)))
        });
    if let Some((i, _)) = nearest {
        return Site {
            main: true,
            ..sites.remove(i)
        };
    }
    Site {
        name: position_name(modern, sites),
        lat: position.0,
        lon: position.1,
        origin: SiteOrigin::Position,
        main: true,
        score: None,
        low: false,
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
    fn a_region_picked_from_the_list_is_at_the_lists_site() {
        // Egypt sits in the middle of its outline, 200 km from Ain Shams.
        let hit = gazetteer::by_id("af301ca").unwrap();
        let egypt = |lat, lon| of(&format!("bible_place: af301ca\nlat: {lat}\nlon: {lon}\n"));
        let p = egypt(hit.lat, hit.lon);
        assert!(p.settled && p.sites.len() == 1, "{p:?}");
        let m = main(&p).unwrap();
        assert_eq!((m.lat, m.lon, m.score), (hit.lat, hit.lon, Some(1000)));
        // One a Vault has where the list used to put it, and one the user moved.
        assert!(egypt(30.1294, 31.3075).settled);
        let moved = egypt(25.7, 32.6);
        assert_eq!(main(&moved).unwrap().origin, SiteOrigin::Position);
        assert_eq!((moved.sites[1].lat, moved.sites[1].lon), (hit.lat, hit.lon));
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

    // ---- Edits

    fn site(p: &PlaceSites, name: &str) -> SiteRef {
        let s = p.sites.iter().find(|s| s.name.as_deref() == Some(name));
        let s = s.expect(name);
        SiteRef {
            name: s.name.clone(),
            lat: s.lat,
            lon: s.lon,
            main: s.main,
        }
    }

    fn use_main(p: &PlaceSites, name: &str) -> SiteEdit {
        SiteEdit::UseMain {
            site: site(p, name),
            unnamed: "The position you set".into(),
        }
    }

    /// `fm` once `edit` is written.
    fn edited(fm: &Map<String, Value>, edit: &SiteEdit) -> Map<String, Value> {
        let mut fm = fm.clone();
        for c in edit_place_sites(&fm.clone(), edit) {
            match c.value {
                Some(v) => fm.insert(c.key, v),
                None => fm.remove(&c.key),
            };
        }
        fm
    }

    fn swap(yaml: &str, name: &str) -> Map<String, Value> {
        edited(&parse_frontmatter(yaml), &use_main(&of(yaml), name))
    }

    fn keys(changes: &[PropertyChange]) -> Vec<&str> {
        changes.iter().map(|c| c.key.as_str()).collect()
    }

    #[test]
    fn using_another_site_moves_the_place_and_its_modern_name_together() {
        let changes = edit_place_sites(
            &parse_frontmatter(EMMAUS),
            &use_main(&of(EMMAUS), "El Qubeibeh"),
        );
        assert_eq!(
            serde_json::to_value(&changes).unwrap(),
            serde_json::json!([
                { "key": "lat", "value": 31.8399 },
                { "key": "lon", "value": 35.1369 },
                { "key": "modern_name", "value": "El Qubeibeh" },
            ])
        );
        let p = place_sites(&swap(EMMAUS, "El Qubeibeh"));
        // The old main site is one of the list's: it stays, nothing written.
        assert_eq!(first(&p), ["El Qubeibeh", "Qalunya", "Emmaus Nicopolis"]);
    }

    #[test]
    fn every_place_of_the_list_comes_back_from_any_other_site_to_where_it_was() {
        let mut moved_by_a_swap = vec![];
        for id in LISTED.keys() {
            let hit = gazetteer::by_id(id).unwrap();
            let start = parse_frontmatter(&format!(
                "bible_place: {id}\nlat: {}\nlon: {}\n",
                hit.lat, hit.lon
            ));
            let p = place_sites(&start);
            for other in &p.sites[1..] {
                let to = |sites: &PlaceSites, s: &Site| {
                    let same = |x: &&Site| (&x.name, x.score) == (&s.name, s.score);
                    let s = sites.sites.iter().find(same).unwrap();
                    SiteEdit::UseMain {
                        site: SiteRef {
                            name: s.name.clone(),
                            lat: s.lat,
                            lon: s.lon,
                            main: s.main,
                        },
                        unnamed: String::new(),
                    }
                };
                let away = edited(&start, &to(&p, other));
                let back = edited(&away, &to(&place_sites(&away), &p.sites[0]));
                let at = number_field(&back, "lat").zip(number_field(&back, "lon"));
                if at != Some((hit.lat, hit.lon)) {
                    moved_by_a_swap.push(format!("{} by {:?}", hit.name, other.name));
                }
            }
        }
        assert_eq!(moved_by_a_swap, Vec::<String>::new());
    }

    #[test]
    fn a_name_with_a_line_break_goes_into_the_modern_name_on_one_line() {
        let fm = format!("{EMMAUS}possible_sites: [\"Tell\\nnorth (1, 2)\"]\n");
        let after = swap(&fm, "Tell\nnorth");
        assert_eq!(after["modern_name"], "Tell north");
    }

    #[test]
    fn the_users_word_goes_with_the_site_it_was_said_of() {
        let fm = format!("{EMMAUS}site_certainty: likely\n");
        let p = place_sites(&swap(&fm, "Emmaus Nicopolis"));
        assert_eq!(p.certainty, list_says(CertaintyLevel::Uncertain));
        // Any other text says nothing of a site: left as written.
        let fm = format!("{EMMAUS}site_certainty: see Dalman\n");
        let after = swap(&fm, "Emmaus Nicopolis");
        assert_eq!(after["site_certainty"], "see Dalman");
    }

    #[test]
    fn a_position_the_user_set_stays_among_their_own_sites_after_a_swap() {
        let fm = "bible_place: ae7274b\nlat: 31.9\nlon: 35.0\nmodern_name: Latrun (north)\npossible_sites:\n  - Motza\n  - Abu (31.8, 35.1)\n";
        let after = swap(fm, "Qalunya");
        assert_eq!(
            after["possible_sites"],
            serde_json::json!(["Motza", "Abu (31.8, 35.1)", "Latrun (north) (31.9, 35)"])
        );
        let p = place_sites(&after);
        assert_eq!(main(&p).unwrap().name.as_deref(), Some("Qalunya"));
        assert_eq!(p.unreadable, ["Motza"]);
        // Back again: it is where it was, and written once.
        let back = edited(&after, &use_main(&p, "Latrun (north)"));
        assert_eq!((&back["lat"], &back["lon"]), (&31.9.into(), &35.0.into()));
        assert_eq!(back["modern_name"], "Latrun (north)");
        assert_eq!(back["possible_sites"], after["possible_sites"]);
    }

    #[test]
    fn a_position_nobody_named_is_kept_under_the_pages_words_for_it() {
        // Its modern name is a listed site's, left from before it was moved.
        let after = swap(
            "bible_place: ae7274b\nlat: 31.9\nlon: 35\nmodern_name: Qalunya\n",
            "Qalunya",
        );
        assert_eq!(
            after["possible_sites"],
            serde_json::json!(["The position you set (31.9, 35)"])
        );
    }

    #[test]
    fn one_of_the_users_own_sites_swaps_and_stays_theirs() {
        let fm = format!("{EMMAUS}possible_sites: Latrun (31.838, 34.98)\n");
        let after = swap(&fm, "Latrun");
        assert_eq!(after["modern_name"], "Latrun");
        assert_eq!(after["possible_sites"], "Latrun (31.838, 34.98)");
        let p = place_sites(&after);
        assert_eq!(main(&p).unwrap().origin, SiteOrigin::Own);
        let p = place_sites(&edited(&after, &use_main(&p, "Qalunya")));
        assert_eq!(p.sites.last().unwrap().name.as_deref(), Some("Latrun"));
    }

    #[test]
    fn a_site_of_the_users_at_the_same_position_as_a_listed_one_can_be_the_main_one() {
        let fm = format!("{EMMAUS}possible_sites: Motza (31.7929, 35.1642)\n");
        let p = place_sites(&swap(&fm, "Motza"));
        assert_eq!(main(&p).unwrap().name.as_deref(), Some("Motza"));
    }

    #[test]
    fn a_place_with_no_position_takes_the_sites() {
        let after = swap("bible_place: ae7274b\n", "Emmaus Nicopolis");
        assert!(!after.contains_key("possible_sites"));
        let p = place_sites(&after);
        assert_eq!(main(&p).unwrap().name.as_deref(), Some("Emmaus Nicopolis"));
    }

    #[test]
    fn using_the_main_site_or_one_no_longer_there_changes_nothing() {
        let fm = parse_frontmatter(&format!("{EMMAUS}site_certainty: likely\n"));
        let p = place_sites(&fm);
        assert_eq!(edit_place_sites(&fm, &use_main(&p, "Qalunya")), []);
        let gone = SiteEdit::UseMain {
            site: SiteRef {
                name: Some("Latrun".into()),
                lat: 31.838,
                lon: 34.98,
                main: false,
            },
            unnamed: String::new(),
        };
        assert_eq!(edit_place_sites(&fm, &gone), []);
    }

    #[test]
    fn the_users_word_is_written_only_when_it_differs_from_the_lists() {
        let say = |level| SiteEdit::Certainty { level };
        let emmaus = parse_frontmatter(EMMAUS);
        let likely = edited(&emmaus, &say(Some(CertaintyLevel::Likely)));
        assert_eq!(likely["site_certainty"], "likely");
        let p = place_sites(&likely);
        assert_eq!(p.list_certainty, Some(CertaintyLevel::Uncertain));
        for back in [None, Some(CertaintyLevel::Uncertain)] {
            assert_eq!(edited(&likely, &say(back)), emmaus);
            assert_eq!(edit_place_sites(&emmaus, &say(back)), []);
        }
        let sure = edited(&emmaus, &say(Some(CertaintyLevel::WellEstablished)));
        assert_eq!(sure["site_certainty"], "well established");
        assert_eq!(
            edit_place_sites(&sure, &say(Some(CertaintyLevel::WellEstablished))),
            []
        );
    }

    #[test]
    fn a_site_the_list_does_not_rate_takes_any_word_and_loses_it() {
        let fm = parse_frontmatter("lat: 1\nlon: 2\n");
        assert_eq!(place_sites(&fm).list_certainty, None);
        let say = |level| SiteEdit::Certainty { level };
        let said = edited(&fm, &say(Some(CertaintyLevel::Uncertain)));
        assert_eq!(said["site_certainty"], "uncertain");
        assert_eq!(edited(&said, &say(None)), fm);
        // With no main site there is nothing to be sure of.
        let none = parse_frontmatter("bible_place: ae7274b\n");
        let changes = edit_place_sites(&none, &say(Some(CertaintyLevel::Likely)));
        assert_eq!(keys(&changes), Vec::<&str>::new());
    }

    // ---- Set location

    fn move_to(lat: f64, lon: f64, modern_name: Option<&str>) -> SiteEdit {
        SiteEdit::Move {
            lat,
            lon,
            modern_name: modern_name.map(Into::into),
        }
    }

    #[test]
    fn moving_the_place_writes_its_position_and_the_modern_name_it_is_given() {
        let fm = parse_frontmatter(EMMAUS);
        let changes = edit_place_sites(&fm, &move_to(31.9, 35.0, None));
        assert_eq!(
            serde_json::to_value(&changes).unwrap(),
            serde_json::json!([
                { "key": "lat", "value": 31.9 },
                { "key": "lon", "value": 35.0 },
            ])
        );
        // The position it leaves was in no list, and is not kept.
        let after = edited(
            &edited(&fm, &move_to(31.9, 35.0, None)),
            &move_to(32.8811, 35.575, Some("Tell\nHum")),
        );
        assert_eq!(after["modern_name"], "Tell Hum");
        assert!(!after.contains_key("possible_sites"));
        // A Place with no position yet; nowhere on earth.
        let none = parse_frontmatter("title: Our garden\n");
        assert_eq!(edited(&none, &move_to(1.5, 2.5, None))["lat"], 1.5);
        assert_eq!(edit_place_sites(&none, &move_to(91.0, 2.0, None)), []);
    }

    #[test]
    fn moving_the_place_to_another_site_takes_the_users_word_with_it() {
        let word_after = |yaml: &str, edit: &SiteEdit| {
            let fm = parse_frontmatter(&format!("{yaml}site_certainty: likely\n"));
            edited(&fm, edit).contains_key("site_certainty")
        };
        // Another of the list's, a position in no list, and from one such to another.
        assert!(!word_after(EMMAUS, &move_to(31.8399, 35.1369, None)));
        assert!(!word_after(EMMAUS, &move_to(31.9, 35.0, None)));
        let bare = "lat: 31.9\nlon: 35.0\n";
        assert!(!word_after(bare, &move_to(32.0, 35.0, None)));
        // Two sites at one point: the modern name says which one it is now.
        let twin = format!("{EMMAUS}possible_sites: Motza (31.7929, 35.1642)\n");
        assert!(!word_after(
            &twin,
            &move_to(31.7929, 35.1642, Some("Motza"))
        ));
        // Some 80 m away, or not at all: still the same site.
        assert!(word_after(EMMAUS, &move_to(31.7936, 35.1642, None)));
        assert!(word_after(
            EMMAUS,
            &move_to(31.7929, 35.1642, Some("Qalunya"))
        ));
        assert!(word_after(bare, &move_to(31.9007, 35.0, None)));
        // A region, from where the list used to put it to the middle of its outline.
        let egypt = gazetteer::by_id("af301ca").unwrap();
        let old = "bible_place: af301ca\nlat: 30.1294\nlon: 31.3075\n";
        assert!(word_after(old, &move_to(egypt.lat, egypt.lon, None)));
        // Any other text says nothing of a site: left as written.
        let fm = parse_frontmatter(&format!("{EMMAUS}site_certainty: see Dalman\n"));
        let after = edited(&fm, &move_to(31.9, 35.0, None));
        assert_eq!(after["site_certainty"], "see Dalman");
    }

    // ---- The user's own sites

    fn add(name: &str, lat: f64, lon: f64) -> SiteEdit {
        SiteEdit::Add {
            name: name.into(),
            lat,
            lon,
        }
    }

    #[test]
    fn an_added_site_is_written_as_text_and_read_back_whatever_its_name_holds() {
        let fm = parse_frontmatter("title: Our garden\n");
        let after = edited(&fm, &add("Har  Karkom ", 30.28, 34.73));
        assert_eq!(
            after["possible_sites"],
            serde_json::json!(["Har Karkom (30.28, 34.73)"])
        );
        let names = [
            "Tell (north), by the road",
            "X (1, 2)",
            ")(",
            "a, b",
            "#1: \"y\"",
        ];
        let all = names
            .iter()
            .fold(after, |fm, n| edited(&fm, &add(n, -1.5, 2.0)));
        assert_eq!(first(&place_sites(&all))[1..], names);
        // No name, or nowhere on earth: nothing to write.
        assert_eq!(edit_place_sites(&fm, &add(" ", 1.0, 2.0)), []);
        assert_eq!(edit_place_sites(&fm, &add("X", 91.0, 2.0)), []);
    }

    #[test]
    fn adding_keeps_every_entry_and_a_site_already_there_is_not_written_twice() {
        let fm = parse_frontmatter(&format!(
            "{EMMAUS}possible_sites:\n  - Motza\n  - Latrun (31.838,34.98)\n"
        ));
        assert_eq!(
            edited(&fm, &add("Har Karkom", 30.28, 34.73))["possible_sites"],
            serde_json::json!([
                "Motza",
                "Latrun (31.838,34.98)",
                "Har Karkom (30.28, 34.73)"
            ])
        );
        assert_eq!(edit_place_sites(&fm, &add("Latrun", 31.838, 34.98)), []);
        // One of the list's.
        assert_eq!(edit_place_sites(&fm, &add("Qalunya", 31.7929, 35.1642)), []);
    }

    fn update(site: SiteRef, name: &str, lat: f64, lon: f64) -> SiteEdit {
        SiteEdit::Update {
            site,
            name: name.into(),
            lat,
            lon,
        }
    }

    const OWN: &str =
        "possible_sites:\n  - Motza\n  - Latrun (31.838, 34.98)\n  - Abu (31.8, 35.1)\n";

    #[test]
    fn an_own_site_is_edited_where_it_stands_and_no_other_entry_changes() {
        let yaml = format!("{EMMAUS}{OWN}");
        let fm = parse_frontmatter(&yaml);
        let latrun = site(&of(&yaml), "Latrun");
        let changes = edit_place_sites(&fm, &update(latrun.clone(), "Latrun, abbey", 31.84, 34.98));
        assert_eq!(keys(&changes), ["possible_sites"]);
        assert_eq!(
            changes[0].value,
            Some(serde_json::json!([
                "Motza",
                "Latrun, abbey (31.84, 34.98)",
                "Abu (31.8, 35.1)"
            ]))
        );
        // As it was, or one of the list's: nothing.
        assert_eq!(
            edit_place_sites(&fm, &update(latrun, "Latrun", 31.838, 34.98)),
            []
        );
        let listed = site(&of(&yaml), "El Qubeibeh");
        assert_eq!(edit_place_sites(&fm, &update(listed, "Mine", 1.0, 2.0)), []);
    }

    #[test]
    fn editing_the_main_site_moves_the_place_and_keeps_the_users_word_on_it() {
        let yaml =
            format!("lat: 31.838\nlon: 34.98\nmodern_name: Latrun\nsite_certainty: likely\n{OWN}");
        let fm = parse_frontmatter(&yaml);
        let latrun = site(&of(&yaml), "Latrun");
        assert!(latrun.main);
        let after = edited(&fm, &update(latrun.clone(), "Latrun abbey", 32.0, 35.0));
        let p = place_sites(&after);
        let m = main(&p).unwrap();
        assert_eq!((m.name.as_deref(), m.lat), (Some("Latrun abbey"), 32.0));
        assert_eq!(m.origin, SiteOrigin::Own);
        assert_eq!(after["modern_name"], "Latrun abbey");
        assert!(p.certainty.unwrap().by_user);
        // A new name alone leaves the position as it is written.
        let changes = edit_place_sites(&fm, &update(latrun, "Abbey", 31.838, 34.98));
        assert_eq!(keys(&changes), ["possible_sites", "modern_name"]);
    }

    #[test]
    fn removing_takes_one_entry_out_never_the_main_site_or_the_lists() {
        let remove = |fm: &Map<String, Value>, name: &str| {
            let site = site(&place_sites(fm), name);
            edit_place_sites(fm, &SiteEdit::Remove { site })
        };
        let fm = parse_frontmatter(&format!("{EMMAUS}{OWN}"));
        assert_eq!(
            remove(&fm, "Latrun")[0].value,
            Some(serde_json::json!(["Motza", "Abu (31.8, 35.1)"]))
        );
        assert_eq!(remove(&fm, "El Qubeibeh"), []);
        // The last one takes the Property with it.
        let one = parse_frontmatter("possible_sites: Latrun (31.838, 34.98)\n");
        let changes = remove(&one, "Latrun");
        assert_eq!(
            (keys(&changes), &changes[0].value),
            (vec!["possible_sites"], &None)
        );
        let main = parse_frontmatter(&format!("lat: 31.838\nlon: 34.98\n{OWN}"));
        assert_eq!(remove(&main, "Latrun"), []);
    }

    #[test]
    fn of_an_entry_written_twice_only_the_one_asked_for_changes() {
        let fm = parse_frontmatter(
            "lat: 1\nlon: 2\nmodern_name: A\npossible_sites:\n  - A (1, 2)\n  - A (1.0, 2)\n",
        );
        let p = place_sites(&fm);
        let refs: Vec<SiteRef> = (p.sites.iter())
            .map(|s| SiteRef {
                name: s.name.clone(),
                lat: s.lat,
                lon: s.lon,
                main: s.main,
            })
            .collect();
        assert_eq!(
            refs.iter().map(|r| r.main).collect::<Vec<_>>(),
            [true, false]
        );
        let twin = edit_place_sites(&fm, &update(refs[1].clone(), "B", 3.0, 4.0));
        assert_eq!(keys(&twin), ["possible_sites"]);
        assert_eq!(
            twin[0].value,
            Some(serde_json::json!(["A (1, 2)", "B (3, 4)"]))
        );
        let gone = SiteEdit::Remove {
            site: refs[1].clone(),
        };
        assert_eq!(
            edit_place_sites(&fm, &gone)[0].value,
            Some(serde_json::json!(["A (1, 2)"]))
        );
    }
}
