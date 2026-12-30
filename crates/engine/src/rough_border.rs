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

/// Where a region picked from the list sits (PLAN §46.5): the middle of its
/// outline, given its row IDs, its own then the merged ones. Takes the IDs
/// because the list asks while it is being built, when [`outline`] cannot
/// look them up. To four decimals, as the list writes positions.
pub(crate) fn middle(rows: &[&str]) -> Option<LatLon> {
    let ring = rows.iter().find_map(|row| OUTLINES.get(row))?;
    Some(middle_of(ring).map(|d| (d * 1e4).round() / 1e4))
}

/// The middle of a closed ring's area or, where the ring bends around it,
/// the middle of the widest stretch inside the ring at that latitude. Planar,
/// in degrees, as [`crate::border::contains`] is.
fn middle_of(ring: &[LatLon]) -> LatLon {
    // Measured from the first corner, which keeps the products small.
    let [lat0, lon0] = ring[0];
    let (mut area, mut lat, mut lon) = (0.0, 0.0, 0.0);
    for side in ring.windows(2) {
        let [a, b] = [side[0], side[1]].map(|[y, x]| [y - lat0, x - lon0]);
        let cross = a[0] * b[1] - b[0] * a[1];
        area += cross;
        lat += (a[0] + b[0]) * cross;
        lon += (a[1] + b[1]) * cross;
    }
    if area == 0.0 {
        return ring[0];
    }
    let (lat, lon) = (lat0 + lat / (3.0 * area), lon0 + lon / (3.0 * area));
    let mut edges: Vec<f64> = ring
        .windows(2)
        .filter(|side| (side[0][0] > lat) != (side[1][0] > lat))
        .map(|side| {
            let ([y1, x1], [y2, x2]) = (side[0], side[1]);
            x1 + (x2 - x1) * (lat - y1) / (y2 - y1)
        })
        .collect();
    edges.sort_by(f64::total_cmp);
    // Inside the ring from every other edge to the next.
    let stretches = || {
        edges
            .as_chunks()
            .0
            .iter()
            .map(|[west, east]| (*west, *east))
    };
    if stretches().any(|(west, east)| (west..=east).contains(&lon)) {
        return [lat, lon];
    }
    let widest = stretches().max_by(|a, b| (a.1 - a.0).total_cmp(&(b.1 - b.0)));
    widest.map_or(ring[0], |(west, east)| [lat, (west + east) / 2.0])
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

    #[test]
    fn the_middle_of_an_outline_is_inside_it_even_when_it_bends() {
        // The middle of the area, not of the corners: they crowd on one side.
        let square = [
            [30.0, 34.0],
            [30.0, 35.0],
            [30.0, 35.5],
            [30.0, 36.0],
            [32.0, 36.0],
            [32.0, 34.0],
            [30.0, 34.0],
        ];
        assert_eq!(middle_of(&square), [31.0, 35.0]);
        // A horseshoe open to the north: the middle of its area is in the gap.
        let horseshoe = [
            [30.0, 30.0],
            [30.0, 40.0],
            [40.0, 40.0],
            [40.0, 38.0],
            [31.0, 38.0],
            [31.0, 31.0],
            [40.0, 31.0],
            [40.0, 30.0],
            [30.0, 30.0],
        ];
        let [lat, lon] = middle_of(&horseshoe);
        assert!(contains(&[vec![horseshoe.to_vec()]], lat, lon));
        // In the wider arm, halfway across it.
        assert_eq!(lon, 39.0);
    }
}
