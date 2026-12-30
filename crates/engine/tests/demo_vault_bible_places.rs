//! The demo vault's Places from the Bible places list name their entry
//! (`bible_place`, ADR 0029): each ID leads to the place of that name, at
//! the Place's position when it has one. Only read, never opened as a Vault.

use engine::border::{contains, LatLon};
use engine::{gazetteer, rough_border};
use std::fs;
use std::path::Path;

/// `key: value` of the front matter, quotes taken off.
fn field<'a>(text: &'a str, key: &str) -> Option<&'a str> {
    let fm = text.strip_prefix("---\n")?.split("\n---").next()?;
    fm.lines()
        .find_map(|l| l.strip_prefix(key)?.strip_prefix(": "))
        .map(|v| v.trim().trim_matches('"'))
}

#[test]
fn every_demo_place_from_the_list_names_its_entry() {
    let places = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../examples/demo-vault/Places");
    let mut named = 0;
    for e in fs::read_dir(&places).unwrap().flatten() {
        if e.path().extension().is_none_or(|x| x != "md") {
            continue;
        }
        let text = fs::read_to_string(e.path()).unwrap();
        let title = field(&text, "title").unwrap();
        let Some(id) = field(&text, "bible_place") else {
            continue;
        };
        named += 1;
        let hit = gazetteer::by_id(id).unwrap_or_else(|| panic!("{title}: no entry {id}"));
        let plain = hit
            .name
            .trim_end_matches(|c: char| c.is_ascii_digit())
            .trim_end();
        assert_eq!(plain, title, "{id}");
        if let (Some(lat), Some(lon)) = (field(&text, "lat"), field(&text, "lon")) {
            let (lat, lon): (f64, f64) = (lat.parse().unwrap(), lon.parse().unwrap());
            // Within the half degree the kind lookup uses (PLAN §27.13), or for
            // a region, which the list puts in the middle of its outline
            // (§46.5), anywhere inside that.
            let near = (hit.lat - lat).hypot(hit.lon - lon) < 0.5;
            let inside = |ring: &[LatLon]| contains(&[vec![ring.to_vec()]], lat, lon);
            let region = hit.kind.as_deref() == Some("region");
            assert!(
                near || region && rough_border::outline(id).is_some_and(inside),
                "{title}"
            );
        }
    }
    assert_eq!(named, 16);
}
