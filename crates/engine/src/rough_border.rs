//! The rough outlines of regions that come with the app (PLAN §46): one per
//! region OpenBible.info outlines, offered as a starting Border when the user
//! asks for one. They say about where a region was, not where its edge ran.
//! Built by `scripts/rough-borders.mjs` (CC BY 4.0, see
//! data/ROUGH-BORDERS-NOTICE.txt).

use crate::border::LatLon;
use crate::gazetteer::{self, VaultPlace};
use once_cell::sync::Lazy;
use std::collections::HashMap;

/// `geometry  name  places  outline`: the OpenBible IDs it outlines,
/// `|`-separated, and a closed ring of `lat,lon` pairs.
const DATA: &str = include_str!("../data/rough-borders.tsv");

/// The outlines, by the ID of each row of the gazetteer they outline.
static OUTLINES: Lazy<HashMap<&'static str, Vec<LatLon>>> = Lazy::new(|| {
    let mut out = HashMap::new();
    for line in DATA.lines().filter(|l| !l.starts_with('#')) {
        let f: Vec<&str> = line.split('\t').collect();
        let [_, _, places, outline] = f[..] else {
            continue;
        };
        let ring: Option<Vec<LatLon>> = outline.split(' ').map(position).collect();
        let Some(ring) = ring else { continue };
        out.extend(places.split('|').map(|id| (id, ring.clone())));
    }
    out
});

fn position(s: &str) -> Option<LatLon> {
    let (lat, lon) = s.split_once(',')?;
    Some([lat.parse().ok()?, lon.parse().ok()?])
}

/// The outline of the Bible place this ID leads to, a closed ring: its own,
/// or that of a row merged into it (Judea 2 is outlined, and merged into
/// Judea 1). `None` when the app has none for it.
pub fn outline(id: &str) -> Option<&'static [LatLon]> {
    gazetteer::row_ids(id)
        .iter()
        .find_map(|row| OUTLINES.get(row))
        .map(Vec::as_slice)
}

/// The outline of a Vault's region: that of the one Bible place it is
/// ([`gazetteer::entry_of`]), so none where its name could mean several.
pub fn outline_for(p: &VaultPlace) -> Option<&'static [LatLon]> {
    outline(gazetteer::entry_of(p)?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::border::contains;
    use crate::gazetteer::search;

    /// Whether the outline of the region `id` holds the Bible place `name`.
    fn holds(id: &str, name: &str) -> bool {
        let at = &search(name, 1)[0];
        assert!(at.name.starts_with(name), "{name} found {}", at.name);
        contains(&[vec![outline(id).unwrap().to_vec()]], at.lat, at.lon)
    }

    const EGYPT: &str = "af301ca";

    #[test]
    fn an_outline_holds_the_places_known_to_lie_in_its_region() {
        for name in ["Memphis", "Zoan", "Thebes"] {
            assert!(holds(EGYPT, name), "{name} is not in Egypt");
        }
        assert!(!holds(EGYPT, "Jerusalem"));
        let assyria = &search("Assyria", 1)[0].id;
        for name in ["Nineveh", "Calah", "Asshur"] {
            assert!(holds(assyria, name), "{name} is not in Assyria");
        }
        // Judea 2, outlined, is merged into Judea 1: either ID leads to it.
        let judea = &search("Judea", 1)[0].id;
        for id in [judea, "ab86a69"] {
            assert!(holds(id, "Jerusalem"));
            assert!(!holds(id, "Samaria"));
        }
    }

    #[test]
    fn every_outline_reads_and_names_places_of_the_list() {
        let lines = DATA.lines().filter(|l| !l.starts_with('#'));
        assert_eq!(lines.count(), 73);
        assert_eq!(OUTLINES.len(), 96);
        for (id, ring) in OUTLINES.iter() {
            assert!(!gazetteer::row_ids(id).is_empty(), "{id} is not listed");
            assert!(ring.len() >= 4 && ring.first() == ring.last(), "{id}");
        }
    }

    #[test]
    fn two_names_of_one_region_share_an_outline_and_a_place_inside_one_has_none() {
        let of = |name: &str| outline(&search(name, 1)[0].id);
        assert_eq!(of("Shinar"), of("Babylonia"));
        assert!(of("Shinar").is_some());
        // Uz is somewhere in Edom.
        assert!(of("Edom").is_some());
        assert_eq!(of("Uz"), None);
        assert_eq!(outline("synesis-judah"), None);
        assert_eq!(outline("nope"), None);
    }

    fn place(name: &str, at: Option<(f64, f64)>, bible_place: Option<&str>) -> VaultPlace {
        VaultPlace {
            doc: "p".into(),
            names: vec![name.into()],
            at,
            bible_place: bible_place.map(String::from),
        }
    }

    #[test]
    fn a_vault_place_is_matched_by_its_id_whatever_its_name_and_pin() {
        let renamed = place("Land of the Nile", Some((0.0, 0.0)), Some(EGYPT));
        assert_eq!(outline_for(&renamed), outline(EGYPT));
        // An ID that leads to a region without an outline is not second-guessed by name.
        assert_eq!(
            outline_for(&place("Egypt", None, Some("synesis-judah"))),
            None
        );
    }

    #[test]
    fn a_vault_place_without_an_id_is_matched_by_name_as_the_pickers_do() {
        assert_eq!(outline_for(&place("Égypte", None, None)), outline(EGYPT));
        // Two regions are named Moab: the position says which.
        let ids: Vec<String> = search("Moab", 9)
            .into_iter()
            .filter(|h| h.name.starts_with("Moab "))
            .map(|h| h.id)
            .collect();
        assert_eq!(ids.len(), 2, "{ids:?}");
        assert_eq!(outline_for(&place("Moab", None, None)), None);
        for id in &ids {
            let hit = gazetteer::by_id(id).unwrap();
            let there = place("Moab", Some((hit.lat, hit.lon)), None);
            assert_eq!(outline_for(&there), outline(id));
            assert!(outline(id).is_some());
        }
        assert_eq!(outline_for(&place("Moab", Some((0.0, 0.0)), None)), None);
        assert_eq!(outline_for(&place("Atlantis", None, None)), None);
    }
}
