//! A Dashboard's page and the cards file beside it (ADR 0035), through the
//! Vault's public commands.
use engine::dashboard::{Card, Dashboard};
use engine::document::DocType;
use engine::scripture::Lang;
use engine::Vault;
use serde_json::{json, Map, Value};
use std::fs;
use std::path::Path;

fn open(root: &Path, data: &Path) -> Vault {
    Vault::open(root, data, Lang::En).unwrap()
}

fn vault() -> (tempfile::TempDir, Vault) {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let v = open(&root, &tmp.path().join("data"));
    (tmp, v)
}

fn json_at(root: &Path, rel: &str) -> Value {
    serde_json::from_str(&fs::read_to_string(root.join(rel)).unwrap()).unwrap()
}

fn card(id: &str) -> Card {
    serde_json::from_value(json!({ "id": id, "kind": "article" })).unwrap()
}

#[test]
fn making_a_dashboard_writes_its_page_and_an_empty_cards_file_beside_it() {
    let (tmp, mut v) = vault();
    let root = v.root().to_path_buf();
    let d = v
        .create(
            DocType::Dashboard,
            "Paul's Journeys",
            &Map::new(),
            "An introduction.",
        )
        .unwrap()
        .summary;
    assert_eq!(d.path, "Dashboards/paul's journeys.md");
    let page = fs::read_to_string(root.join(&d.path)).unwrap();
    assert!(page.contains("type: dashboard"), "{page}");
    assert!(page.contains("Paul's Journeys"), "{page}");
    assert!(page.ends_with("An introduction.\n"), "{page}");
    assert_eq!(
        json_at(&root, "Dashboards/paul's journeys.dashboard.json"),
        json!({ "page": d.id, "cards": [] })
    );
    assert_eq!(v.read_dashboard(&d.id).unwrap(), Dashboard::for_page(&d.id));

    drop(v);
    let v = open(&root, &tmp.path().join("data"));
    let listed = v.get(&d.id).unwrap().unwrap();
    assert_eq!(listed.doc_type, DocType::Dashboard);
    // And on a Device that never saw it made.
    let fresh = open(&root, &tmp.path().join("other-data"));
    assert_eq!(
        fresh.get_by_path(&d.path).unwrap().unwrap().doc_type,
        DocType::Dashboard
    );
}

#[test]
fn a_vault_is_unchanged_until_a_first_dashboard_is_made() {
    let (_tmp, mut v) = vault();
    v.create(DocType::Note, "Seed", &Map::new(), "").unwrap();
    assert!(!v.root().join("Dashboards").exists());
}

fn make(v: &mut Vault, title: &str) -> engine::index::DocSummary {
    v.create(DocType::Dashboard, title, &Map::new(), "")
        .unwrap()
        .summary
}

fn with_card(v: &mut Vault, id: &str, card_id: &str) {
    let mut d = v.read_dashboard(id).unwrap();
    d.cards.push(card(card_id));
    v.write_dashboard(id, &d).unwrap();
}

#[test]
fn renaming_the_page_renames_its_cards_file() {
    let (_tmp, mut v) = vault();
    let root = v.root().to_path_buf();
    let d = make(&mut v, "Romans");
    with_card(&mut v, &d.id, "c1");
    v.rename(&d.id, "Letter to Rome").unwrap();
    assert!(!root.join("Dashboards/romans.dashboard.json").exists());
    assert!(!root.join("Dashboards/romans.md").exists());
    let cards = json_at(&root, "Dashboards/letter to rome.dashboard.json");
    assert_eq!(cards["page"], json!(d.id));
    assert_eq!(cards["cards"][0]["id"], "c1");
    assert_eq!(v.read_dashboard(&d.id).unwrap().cards[0].id, "c1");
}

#[test]
fn a_new_page_is_never_named_after_a_cards_file_already_there() {
    let (_tmp, mut v) = vault();
    let root = v.root().to_path_buf();
    fs::create_dir_all(root.join("Dashboards")).unwrap();
    let left = r#"{ "page": "SOMEONE-ELSE", "cards": [ { "id": "theirs" } ] }"#;
    fs::write(root.join("Dashboards/romans.dashboard.json"), left).unwrap();
    let d = make(&mut v, "Romans");
    assert_eq!(d.path, "Dashboards/romans 2.md");
    assert_eq!(
        fs::read_to_string(root.join("Dashboards/romans.dashboard.json")).unwrap(),
        left
    );
}

#[test]
fn deleting_the_page_deletes_its_cards_file_and_touches_no_other_page() {
    let (_tmp, mut v) = vault();
    let root = v.root().to_path_buf();
    let d = make(&mut v, "Romans");
    let other = make(&mut v, "Galatians");
    with_card(&mut v, &other.id, "kept");
    let note = v
        .create(DocType::Note, "Romans", &Map::new(), "Mine.")
        .unwrap()
        .summary;
    let before: Vec<_> = [
        &other.path,
        &"Dashboards/galatians.dashboard.json".to_string(),
        &note.path,
    ]
    .iter()
    .map(|p| fs::read_to_string(root.join(p)).unwrap())
    .collect();
    v.delete(&d.id).unwrap();
    assert!(!root.join("Dashboards/romans.md").exists());
    assert!(!root.join("Dashboards/romans.dashboard.json").exists());
    let after: Vec<_> = [
        &other.path,
        &"Dashboards/galatians.dashboard.json".to_string(),
        &note.path,
    ]
    .iter()
    .map(|p| fs::read_to_string(root.join(p)).unwrap())
    .collect();
    assert_eq!(before, after);
}

#[test]
fn writing_keeps_keys_the_app_does_not_know_at_the_top_and_in_each_card() {
    let (_tmp, mut v) = vault();
    let root = v.root().to_path_buf();
    let d = make(&mut v, "Romans");
    let rel = "Dashboards/romans.dashboard.json";
    let newer = json!({
        "page": d.id,
        "layout": { "columns": 12 },
        "cards": [
            { "id": "c1", "kind": "timeline", "title": "", "x": 0, "y": 0, "w": 2, "h": 1,
              "choices": { "from": "AD 30" }, "colour": "amber" }
        ]
    });
    fs::write(root.join(rel), newer.to_string()).unwrap();
    let mut cards = v.read_dashboard(&d.id).unwrap();
    cards.cards[0].title = "Paul's life".into();
    cards.cards.push(card("c2"));
    v.write_dashboard(&d.id, &cards).unwrap();
    let on_disk = json_at(&root, rel);
    assert_eq!(on_disk["layout"], json!({ "columns": 12 }));
    assert_eq!(on_disk["cards"][0]["colour"], "amber");
    assert_eq!(on_disk["cards"][0]["choices"], json!({ "from": "AD 30" }));
    assert_eq!(on_disk["cards"][0]["title"], "Paul's life");
    assert_eq!(on_disk["cards"][1]["id"], "c2");
}

#[test]
fn the_page_id_written_is_always_the_page_s_own() {
    let (_tmp, mut v) = vault();
    let root = v.root().to_path_buf();
    let d = make(&mut v, "Romans");
    let mut cards = Dashboard::for_page("SOMEONE-ELSE");
    cards.cards.push(card("c1"));
    v.write_dashboard(&d.id, &cards).unwrap();
    assert_eq!(
        json_at(&root, "Dashboards/romans.dashboard.json")["page"],
        json!(d.id)
    );
}

#[test]
fn a_cards_file_that_cannot_be_read_is_reported_and_never_written_over() {
    let (tmp, mut v) = vault();
    let root = v.root().to_path_buf();
    let d = make(&mut v, "Romans");
    let rel = "Dashboards/romans.dashboard.json";
    for broken in ["{ \"cards\": [ { \"kind\": ", "{ \"cards\": 3 }"] {
        fs::write(root.join(rel), broken).unwrap();
        let err = v.read_dashboard(&d.id).unwrap_err().to_string();
        assert!(err.contains("dashboard"), "{err}");
        assert!(v
            .write_dashboard(&d.id, &Dashboard::for_page(&d.id))
            .is_err());
        v.rename(&d.id, "Romans again").unwrap();
        v.rename(&d.id, "Romans").unwrap();
        v.scan().unwrap();
        drop(v);
        v = open(&root, &tmp.path().join("data"));
        assert!(v.read_dashboard(&d.id).is_err());
        assert_eq!(fs::read_to_string(root.join(rel)).unwrap(), broken);
    }
}

#[test]
fn a_card_id_the_sync_keeps_for_itself_makes_the_file_unreadable_never_rewritten() {
    // "#order" and "#extra" name the sync's own keys beside the cards: a card
    // called "#order" would be dropped, one called "#extra" would spill its
    // keys into the file's top level.
    let (tmp, mut v) = vault();
    let root = v.root().to_path_buf();
    let d = make(&mut v, "Romans");
    let rel = "Dashboards/romans.dashboard.json";
    for id in ["#order", "#extra", "#anything"] {
        let text = json!({
            "page": d.id,
            "cards": [ { "id": "c1", "kind": "article" }, { "id": id, "kind": "article", "cards": 5 } ]
        })
        .to_string();
        fs::write(root.join(rel), &text).unwrap();
        let err = v.read_dashboard(&d.id).unwrap_err().to_string();
        assert!(err.contains(id), "{err}");
        assert!(v.fold_dashboard_file(rel).unwrap().is_none());
        let mut cards = Dashboard::for_page(&d.id);
        cards.cards.push(card(id));
        assert!(v.write_dashboard(&d.id, &cards).is_err());
        v.scan().unwrap();
        drop(v);
        v = open(&root, &tmp.path().join("data"));
        assert!(v.read_dashboard(&d.id).is_err());
        assert_eq!(fs::read_to_string(root.join(rel)).unwrap(), text);
    }
}

#[test]
fn a_cards_file_pairs_with_its_page_again_when_only_the_page_was_renamed() {
    let (_tmp, mut v) = vault();
    let root = v.root().to_path_buf();
    let d = make(&mut v, "Romans");
    with_card(&mut v, &d.id, "c1");
    // An older version of the app renames the page and leaves the file.
    fs::rename(
        root.join("Dashboards/romans.md"),
        root.join("Dashboards/letter.md"),
    )
    .unwrap();
    v.scan().unwrap();
    assert!(!root.join("Dashboards/romans.dashboard.json").exists());
    assert_eq!(
        json_at(&root, "Dashboards/letter.dashboard.json")["cards"][0]["id"],
        "c1"
    );
    assert_eq!(v.read_dashboard(&d.id).unwrap().cards[0].id, "c1");
}

#[test]
fn reading_pairs_the_file_again_before_a_scan_does() {
    let (_tmp, mut v) = vault();
    let root = v.root().to_path_buf();
    let d = make(&mut v, "Romans");
    with_card(&mut v, &d.id, "c1");
    fs::rename(
        root.join("Dashboards/romans.md"),
        root.join("Dashboards/letter.md"),
    )
    .unwrap();
    v.index_file("Dashboards/letter.md").unwrap();
    assert_eq!(v.read_dashboard(&d.id).unwrap().cards[0].id, "c1");
    assert!(root.join("Dashboards/letter.dashboard.json").exists());
}

#[test]
fn a_cards_file_naming_another_page_is_never_taken() {
    let (_tmp, mut v) = vault();
    let root = v.root().to_path_buf();
    let a = make(&mut v, "Romans");
    with_card(&mut v, &a.id, "theirs");
    let b = make(&mut v, "Letter");
    fs::remove_file(root.join("Dashboards/letter.dashboard.json")).unwrap();
    let own = fs::read_to_string(root.join("Dashboards/romans.dashboard.json")).unwrap();
    v.scan().unwrap();
    assert!(v.read_dashboard(&b.id).unwrap().cards.is_empty());
    assert!(!root.join("Dashboards/letter.dashboard.json").exists());
    assert_eq!(
        fs::read_to_string(root.join("Dashboards/romans.dashboard.json")).unwrap(),
        own
    );
}

#[test]
fn another_devices_move_and_delete_carry_the_cards_file() {
    let tmp = tempfile::tempdir().unwrap();
    let open_at = |d: &str| {
        let root = tmp.path().join(d);
        fs::create_dir_all(&root).unwrap();
        open(&root, &tmp.path().join(format!("data-{d}")))
    };
    // Each Device has a folder of its own: only snapshots travel.
    let send = |from: &Vault, to: &Vault| {
        let dir = Path::new(engine::vault::HIDDEN_DIR)
            .join("sync")
            .join(from.device_id().unwrap());
        fs::create_dir_all(to.root().join(&dir)).unwrap();
        for f in fs::read_dir(from.root().join(&dir)).unwrap().flatten() {
            fs::copy(f.path(), to.root().join(&dir).join(f.file_name())).unwrap();
        }
    };
    let (mut a, mut b) = (open_at("a"), open_at("b"));
    let d = make(&mut a, "Romans");
    send(&a, &b);
    b.apply_remote().unwrap();
    with_card(&mut b, &d.id, "c1");
    assert!(b.root().join("Dashboards/romans.dashboard.json").exists());

    a.rename(&d.id, "Letter").unwrap();
    send(&a, &b);
    b.apply_remote().unwrap();
    assert!(!b.root().join("Dashboards/romans.dashboard.json").exists());
    assert_eq!(b.read_dashboard(&d.id).unwrap().cards[0].id, "c1");
    assert!(b.root().join("Dashboards/letter.dashboard.json").exists());

    a.delete(&d.id).unwrap();
    send(&a, &b);
    b.apply_remote().unwrap();
    assert!(!b.root().join("Dashboards/letter.md").exists());
    assert!(!b.root().join("Dashboards/letter.dashboard.json").exists());
}
