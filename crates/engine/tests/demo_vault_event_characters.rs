//! The demo vault's Events and where they show (ADR 0028, spec #361): the
//! well-known one-Character Events are switched on for everyone's Timeline,
//! and six are left on their Character's Timeline only. Opened on a copy,
//! never the checked-in folder.

use engine::query::{Answer, Query};
use engine::vault::Vault;
use std::fs;
use std::path::Path;

fn copy(from: &Path, to: &Path) {
    fs::create_dir_all(to).unwrap();
    for e in fs::read_dir(from).unwrap().flatten() {
        let name = e.file_name();
        if name.to_string_lossy().starts_with('.') {
            continue;
        }
        let (src, dst) = (e.path(), to.join(&name));
        if src.is_dir() {
            copy(&src, &dst);
        } else {
            fs::copy(&src, &dst).unwrap();
        }
    }
}

#[test]
fn one_character_events_are_switched_as_the_spec_says() {
    let demo = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../examples/demo-vault");
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("vault");
    copy(&demo, &root);
    let v = Vault::open(&root, &dir.path().join("data"), engine::scripture::Lang::En).unwrap();
    let Answer::EventCharacters(all) = v.query(Query::EventCharacters).unwrap() else {
        panic!("not EventCharacters");
    };
    let of = |title: &str| {
        let id = v.resolve(title).unwrap().unwrap().id;
        all.iter().find(|x| x.event == id).unwrap().clone()
    };
    for title in [
        "Creation of Adam",
        "The Flood",
        "The Exodus",
        "Law covenant at Sinai",
        "David king over all Israel",
        "Solomon's temple built",
        "Death of Jesus",
        "Pentecost 33",
    ] {
        let e = of(title);
        assert_eq!((e.count, e.characters.len()), (1, 1), "{title}");
        assert_eq!(e.on_all_timelines, Some(true), "{title}");
    }
    for title in [
        "Abraham crosses the Euphrates",
        "David anointed king",
        "Paul's conversion",
        "John on Patmos",
        // Jesus' Places on the Map (spec #545); the second has no Date.
        "Flight into Egypt",
        "Jesus on the road to Emmaus",
    ] {
        let e = of(title);
        assert_eq!((e.count, e.characters.len()), (1, 1), "{title}");
        assert_eq!(e.on_all_timelines, None, "{title}");
    }
    // No other Event carries the switch: the rest name none or several.
    let switched = all.iter().filter(|x| x.on_all_timelines.is_some()).count();
    assert_eq!(switched, 8);
    let one = all.iter().filter(|x| x.count == 1).count();
    assert_eq!(one, 14, "the 8 switched on, and the 6 above");
}
