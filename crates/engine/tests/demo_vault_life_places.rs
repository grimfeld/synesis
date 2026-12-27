//! The demo vault's birth and death Places (spec #355): Jesus was born in
//! Bethlehem and died in Jerusalem, and both Hubs read it from the Ties.
//! Opened on a copy, never the checked-in folder.

use engine::index::TieKind;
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
fn jesus_is_born_in_bethlehem_and_dies_in_jerusalem() {
    let demo = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../examples/demo-vault");
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("vault");
    copy(&demo, &root);
    let v = Vault::open(&root, &dir.path().join("data"), engine::scripture::Lang::En).unwrap();
    let id = |title: &str| v.resolve(title).unwrap().unwrap().id;
    let life = |of: &str| {
        let Answer::PlaceTies(ties) = v.query(Query::PlaceTies { id: Some(id(of)) }).unwrap()
        else {
            panic!("not PlaceTies");
        };
        ties.into_iter()
            .filter(|t| matches!(t.kind, TieKind::Born | TieKind::Died))
            .map(|t| (t.character.title, t.place.title, t.kind, t.date))
            .collect::<Vec<_>>()
    };
    let born = (
        "Jesus".to_string(),
        "Bethlehem".to_string(),
        TieKind::Born,
        Some("2 BCE".to_string()),
    );
    let died = (
        "Jesus".to_string(),
        "Jerusalem".to_string(),
        TieKind::Died,
        Some("14 Nisan 33 CE".to_string()),
    );
    assert_eq!(life("Jesus"), vec![born.clone(), died.clone()]);
    assert_eq!(life("Bethlehem"), vec![born]);
    assert_eq!(life("Jerusalem"), vec![died]);
}
