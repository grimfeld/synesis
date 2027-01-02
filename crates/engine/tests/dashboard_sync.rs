//! A Dashboard's cards merge card by card across Devices (ADR 0035, as a
//! Board's nodes do under ADR 0009): each Device has a folder of its own and
//! only the page's Loro snapshots travel.
use engine::dashboard::{Card, Dashboard};
use engine::document::DocType;
use engine::index::DocSummary;
use engine::scripture::Lang;
use engine::Vault;
use serde_json::{json, Map, Value};
use std::fs;
use std::path::Path;

struct Devices {
    tmp: tempfile::TempDir,
}

impl Devices {
    fn new() -> Devices {
        Devices {
            tmp: tempfile::tempdir().unwrap(),
        }
    }

    fn open(&self, d: &str) -> Vault {
        let root = self.tmp.path().join(d);
        fs::create_dir_all(&root).unwrap();
        Vault::open(&root, &self.tmp.path().join(format!("data-{d}")), Lang::En).unwrap()
    }
}

/// Copy `from`'s snapshots into `to`'s folder, then let `to` merge them.
fn sync(from: &Vault, to: &mut Vault) {
    let dir = Path::new(engine::vault::HIDDEN_DIR)
        .join("sync")
        .join(from.device_id().unwrap());
    fs::create_dir_all(to.root().join(&dir)).unwrap();
    for f in fs::read_dir(from.root().join(&dir)).unwrap().flatten() {
        fs::copy(f.path(), to.root().join(&dir).join(f.file_name())).unwrap();
    }
    to.apply_remote().unwrap();
}

fn card(id: &str, title: &str) -> Card {
    serde_json::from_value(json!({ "id": id, "kind": "article", "title": title })).unwrap()
}

fn json_at(v: &Vault, rel: &str) -> Value {
    serde_json::from_str(&fs::read_to_string(v.root().join(rel)).unwrap()).unwrap()
}

fn title_of(d: &Dashboard, id: &str) -> String {
    d.cards
        .iter()
        .find(|c| c.id == id)
        .map(|c| c.title.clone())
        .unwrap_or_else(|| panic!("no card {id} in {d:?}"))
}

fn retitle(v: &mut Vault, id: &str, card: &str, title: &str) {
    let mut d = v.read_dashboard(id).unwrap();
    d.cards.iter_mut().find(|c| c.id == card).unwrap().title = title.into();
    v.write_dashboard(id, &d).unwrap();
}

/// A Dashboard with cards c1, c2, c3 made on A, and known to B.
fn shared(devices: &Devices) -> (Vault, Vault, DocSummary) {
    let (mut a, mut b) = (devices.open("a"), devices.open("b"));
    let d = a
        .create(DocType::Dashboard, "Romans", &Map::new(), "")
        .unwrap()
        .summary;
    let mut cards = a.read_dashboard(&d.id).unwrap();
    for c in ["c1", "c2", "c3"] {
        cards.cards.push(card(c, "first"));
    }
    a.write_dashboard(&d.id, &cards).unwrap();
    sync(&a, &mut b);
    assert_eq!(b.read_dashboard(&d.id).unwrap().cards.len(), 3);
    (a, b, d)
}

const CARDS: &str = "Dashboards/romans.dashboard.json";

#[test]
fn different_cards_changed_on_two_devices_are_both_kept() {
    let devices = Devices::new();
    let (mut a, mut b, d) = shared(&devices);
    retitle(&mut a, &d.id, "c1", "A's");
    retitle(&mut b, &d.id, "c2", "B's");
    sync(&a, &mut b);
    sync(&b, &mut a);
    for v in [&mut a, &mut b] {
        let merged = v.read_dashboard(&d.id).unwrap();
        assert_eq!(title_of(&merged, "c1"), "A's");
        assert_eq!(title_of(&merged, "c2"), "B's");
        assert_eq!(title_of(&merged, "c3"), "first");
        // The file on each Device holds the merge too.
        let on_disk = json_at(v, CARDS);
        assert_eq!(on_disk["cards"][0]["title"], "A's");
        assert_eq!(on_disk["cards"][1]["title"], "B's");
    }
}

/// Merge two Devices' changes, `a`'s reaching `b` first or the other way.
fn meet(a: &mut Vault, b: &mut Vault, a_first: bool) {
    if a_first {
        sync(a, b);
        sync(b, a);
    } else {
        sync(b, a);
        sync(a, b);
    }
}

/// Change the card `card` of the Dashboard `id` on one Device.
fn change(v: &mut Vault, id: &str, card: &str, f: impl FnOnce(&mut Card)) {
    let mut d = v.read_dashboard(id).unwrap();
    f(d.cards.iter_mut().find(|c| c.id == card).unwrap());
    v.write_dashboard(id, &d).unwrap();
}

fn remove(v: &mut Vault, id: &str, card: &str) {
    let mut d = v.read_dashboard(id).unwrap();
    d.cards.retain(|c| c.id != card);
    v.write_dashboard(id, &d).unwrap();
}

fn place_of(c: &Card) -> (i64, i64, i64, i64) {
    (c.x, c.y, c.w, c.h)
}

#[test]
fn a_card_pushed_aside_on_one_device_keeps_what_another_changed_in_it() {
    for a_first in [true, false] {
        let devices = Devices::new();
        let (mut a, mut b, d) = shared(&devices);
        // A drops c1 onto c2 and c3, which go down.
        let mut on_a = a.read_dashboard(&d.id).unwrap();
        (on_a.cards[0].x, on_a.cards[0].w) = (1, 2);
        on_a.cards[1].y = 2;
        on_a.cards[2].y = 4;
        a.write_dashboard(&d.id, &on_a).unwrap();
        // Meanwhile B retitles c2, and points c3 at another page.
        retitle(&mut b, &d.id, "c2", "B's");
        change(&mut b, &d.id, "c3", |c| {
            c.choices.insert("page".into(), json!("01PAGE"));
            c.extra.insert("colour".into(), json!("amber"));
        });
        meet(&mut a, &mut b, a_first);
        for v in [&mut a, &mut b] {
            let merged = v.read_dashboard(&d.id).unwrap();
            let [c1, c2, c3] = &merged.cards[..] else {
                panic!("{merged:?}")
            };
            assert_eq!(place_of(c1), (1, 0, 2, 1));
            assert_eq!((c2.title.as_str(), place_of(c2)), ("B's", (0, 2, 1, 1)));
            assert_eq!(c3.choices["page"], "01PAGE");
            assert_eq!(c3.extra["colour"], "amber");
            assert_eq!(place_of(c3), (0, 4, 1, 1));
            let on_disk = json_at(v, CARDS);
            assert_eq!(on_disk["cards"][1]["title"], "B's");
            assert_eq!(on_disk["cards"][1]["y"], 2);
        }
    }
}

#[test]
fn a_card_removed_on_one_device_and_moved_on_another_stays_removed() {
    for a_first in [true, false] {
        // Whichever Device wrote last: B's move comes before or after.
        for moved_twice in [true, false] {
            let devices = Devices::new();
            let (mut a, mut b, d) = shared(&devices);
            remove(&mut a, &d.id, "c2");
            change(&mut b, &d.id, "c2", |c| c.y = 5);
            if moved_twice {
                change(&mut b, &d.id, "c2", |c| c.y = 6);
            }
            meet(&mut a, &mut b, a_first);
            for v in [&mut a, &mut b] {
                let merged = v.read_dashboard(&d.id).unwrap();
                let ids: Vec<&str> = merged.cards.iter().map(|c| c.id.as_str()).collect();
                assert_eq!(ids, ["c1", "c3"]);
                assert_eq!(json_at(v, CARDS)["cards"].as_array().unwrap().len(), 2);
            }
            // Nor does it come back with the next change.
            retitle(&mut b, &d.id, "c1", "B's");
            sync(&b, &mut a);
            assert_eq!(a.read_dashboard(&d.id).unwrap().cards.len(), 2);
        }
    }
}

#[test]
fn a_card_removed_on_one_device_and_retitled_on_another_never_comes_back_without_its_place() {
    let devices = Devices::new();
    let (mut a, mut b, d) = shared(&devices);
    change(&mut a, &d.id, "c2", |c| (c.x, c.y, c.w, c.h) = (2, 3, 2, 4));
    sync(&a, &mut b);
    remove(&mut a, &d.id, "c2");
    // B writes last, so its title wins over the removal.
    retitle(&mut b, &d.id, "c2", "B's");
    retitle(&mut b, &d.id, "c2", "B's again");
    meet(&mut a, &mut b, true);
    for v in [&mut a, &mut b] {
        let merged = v.read_dashboard(&d.id).unwrap();
        let c2 = merged.cards.iter().find(|c| c.id == "c2").expect("c2");
        assert_eq!(c2.title, "B's again");
        assert_eq!(place_of(c2), (2, 3, 2, 4));
    }
}

#[test]
fn the_same_card_changed_on_two_devices_takes_its_content_and_its_place_whole() {
    let devices = Devices::new();
    let (mut a, mut b, d) = shared(&devices);
    change(&mut a, &d.id, "c1", |c| {
        c.title = "A's".into();
        c.kind = "a".into();
        c.x = 4;
    });
    change(&mut b, &d.id, "c1", |c| {
        c.title = "B's".into();
        c.kind = "b".into();
        c.y = 7;
    });
    retitle(&mut b, &d.id, "c3", "B's third");
    sync(&a, &mut b);
    sync(&b, &mut a);
    let (ma, mb) = (
        a.read_dashboard(&d.id).unwrap(),
        b.read_dashboard(&d.id).unwrap(),
    );
    assert_eq!(ma, mb, "the two Devices disagree");
    // One side's content wins whole, and one side's place: never A's title
    // with B's kind, nor A's column with B's row.
    let c1 = &ma.cards[0];
    assert!(
        [("A's", "a"), ("B's", "b")].contains(&(c1.title.as_str(), c1.kind.as_str())),
        "{c1:?}"
    );
    assert!(
        [(4, 0, 1, 1), (0, 7, 1, 1)].contains(&place_of(c1)),
        "{c1:?}"
    );
    assert_eq!(title_of(&ma, "c2"), "first");
    assert_eq!(title_of(&ma, "c3"), "B's third");
}

#[test]
fn reading_a_merged_card_back_records_nothing_however_many_keys_it_has() {
    let devices = Devices::new();
    let (mut a, mut b, d) = shared(&devices);
    change(&mut a, &d.id, "c1", |c| {
        for k in ["zeta", "alpha", "mid", "beta"] {
            c.extra.insert(k.into(), json!(k));
        }
    });
    sync(&a, &mut b);
    // The order of the keys is the file's own, so it is no change of B's.
    assert!(b.fold_dashboard_file(CARDS).unwrap().is_none());
    assert_eq!(
        fs::read_to_string(a.root().join(CARDS)).unwrap(),
        fs::read_to_string(b.root().join(CARDS)).unwrap()
    );
}

#[test]
fn keys_the_app_does_not_know_survive_a_merge() {
    let devices = Devices::new();
    let (mut a, mut b, d) = shared(&devices);
    // A newer version of the app on A wrote keys this one doesn't know.
    let newer = json!({
        "page": d.id,
        "layout": { "columns": 12 },
        "cards": [
            { "id": "c1", "kind": "article", "title": "first", "colour": "amber" },
            { "id": "c2", "kind": "article", "title": "first" },
            { "id": "c3", "kind": "article", "title": "first" }
        ]
    });
    fs::write(a.root().join(CARDS), newer.to_string()).unwrap();
    a.read_dashboard(&d.id).unwrap();
    retitle(&mut b, &d.id, "c2", "B's");
    sync(&a, &mut b);
    sync(&b, &mut a);
    for v in [&mut a, &mut b] {
        let on_disk = json_at(v, CARDS);
        assert_eq!(on_disk["layout"], json!({ "columns": 12 }));
        assert_eq!(on_disk["cards"][0]["colour"], "amber");
        assert_eq!(on_disk["cards"][1]["title"], "B's");
    }
}

#[test]
fn the_cards_file_follows_a_renamed_dashboard_with_what_changed_meanwhile() {
    let devices = Devices::new();
    let (mut a, mut b, d) = shared(&devices);
    a.rename(&d.id, "Letter to Rome").unwrap();
    retitle(&mut a, &d.id, "c1", "A's");
    retitle(&mut b, &d.id, "c2", "B's");
    sync(&a, &mut b);
    sync(&b, &mut a);
    for v in [&mut a, &mut b] {
        assert!(!v.root().join(CARDS).exists());
        let on_disk = json_at(v, "Dashboards/letter to rome.dashboard.json");
        assert_eq!(on_disk["page"], json!(d.id));
        assert_eq!(on_disk["cards"][0]["title"], "A's");
        assert_eq!(on_disk["cards"][1]["title"], "B's");
    }
}

#[test]
fn a_dashboard_made_on_another_device_arrives_with_its_cards_file() {
    let devices = Devices::new();
    let (_a, b, _d) = shared(&devices);
    let on_disk = json_at(&b, CARDS);
    assert_eq!(on_disk["cards"].as_array().unwrap().len(), 3);
}

#[test]
fn an_outside_edit_is_folded_in_by_the_watcher_and_reaches_the_other_device() {
    let devices = Devices::new();
    let (mut a, mut b, d) = shared(&devices);
    // The echo of the app's own write announces nothing.
    retitle(&mut a, &d.id, "c3", "A's");
    assert!(a.fold_dashboard_file(CARDS).unwrap().is_none());

    let mut edited = json_at(&a, CARDS);
    edited["cards"][0]["title"] = json!("edited outside");
    fs::write(a.root().join(CARDS), edited.to_string()).unwrap();
    let folded = a.fold_dashboard_file(CARDS).unwrap().expect("announced");
    assert_eq!(folded.id, d.id);
    assert!(a.fold_dashboard_file(CARDS).unwrap().is_none());
    // A file beside no Dashboard, or one that cannot be read, is left alone.
    assert!(a
        .fold_dashboard_file("Notes/x.dashboard.json")
        .unwrap()
        .is_none());
    retitle(&mut b, &d.id, "c2", "B's");
    sync(&a, &mut b);
    let merged = b.read_dashboard(&d.id).unwrap();
    assert_eq!(title_of(&merged, "c1"), "edited outside");
    assert_eq!(title_of(&merged, "c2"), "B's");
    assert_eq!(title_of(&merged, "c3"), "A's");
}

#[test]
fn an_unreadable_cards_file_is_left_alone_by_the_watcher_and_by_a_merge() {
    let devices = Devices::new();
    let (mut a, mut b, d) = shared(&devices);
    let broken = "{ \"cards\": [ { \"kind\": ";
    fs::write(b.root().join(CARDS), broken).unwrap();
    assert!(b.fold_dashboard_file(CARDS).unwrap().is_none());
    retitle(&mut a, &d.id, "c1", "A's");
    sync(&a, &mut b);
    assert_eq!(fs::read_to_string(b.root().join(CARDS)).unwrap(), broken);
    b.scan().unwrap();
    assert_eq!(fs::read_to_string(b.root().join(CARDS)).unwrap(), broken);
    assert!(b.read_dashboard(&d.id).is_err());
}

#[test]
fn an_edit_made_while_the_app_was_closed_merges_with_another_devices_change() {
    let devices = Devices::new();
    let (mut a, b, d) = shared(&devices);
    drop(b);
    retitle(&mut a, &d.id, "c1", "A's");
    let b_root = devices.tmp.path().join("b");
    let mut edited: Value =
        serde_json::from_str(&fs::read_to_string(b_root.join(CARDS)).unwrap()).unwrap();
    edited["cards"][1]["title"] = json!("edited outside");
    fs::write(b_root.join(CARDS), edited.to_string()).unwrap();
    let mut b = devices.open("b");
    sync(&a, &mut b);
    sync(&b, &mut a);
    for v in [&mut a, &mut b] {
        let merged = v.read_dashboard(&d.id).unwrap();
        assert_eq!(title_of(&merged, "c1"), "A's");
        assert_eq!(title_of(&merged, "c2"), "edited outside");
    }
}

#[test]
fn a_cards_file_icloud_evicted_is_never_written_beside_and_is_merged_once_back() {
    let devices = Devices::new();
    let (mut a, mut b, d) = shared(&devices);
    let file = b.root().join(CARDS);
    let kept = fs::read_to_string(&file).unwrap();
    let placeholder = engine::cloud::placeholder_of(&file).unwrap();
    fs::rename(&file, &placeholder).unwrap();
    assert!(b.read_dashboard(&d.id).is_err());
    assert!(b
        .write_dashboard(&d.id, &Dashboard::for_page(&d.id))
        .is_err());
    retitle(&mut a, &d.id, "c1", "A's");
    sync(&a, &mut b);
    assert!(!file.exists(), "written beside iCloud's placeholder");
    // iCloud brings back the copy it had, older than A's snapshot: a stale
    // copy, replaced by the merge rather than folded in over it.
    fs::remove_file(&placeholder).unwrap();
    fs::write(&file, kept).unwrap();
    let earlier = std::time::SystemTime::now() - std::time::Duration::from_secs(3600);
    fs::File::options()
        .write(true)
        .open(&file)
        .unwrap()
        .set_modified(earlier)
        .unwrap();
    assert_eq!(title_of(&b.read_dashboard(&d.id).unwrap(), "c1"), "A's");
}

#[test]
fn an_older_copy_icloud_brings_back_is_replaced_at_a_rescan_not_recorded_over_the_merge() {
    let devices = Devices::new();
    let (mut a, mut b, d) = shared(&devices);
    let file = b.root().join(CARDS);
    let kept = fs::read_to_string(&file).unwrap();
    let placeholder = engine::cloud::placeholder_of(&file).unwrap();
    fs::rename(&file, &placeholder).unwrap();
    retitle(&mut a, &d.id, "c1", "A's");
    sync(&a, &mut b);
    // iCloud restores the copy it had, older than A's snapshot, and the
    // app rescans without merging (what the iCloud watcher does).
    fs::remove_file(&placeholder).unwrap();
    fs::write(&file, kept).unwrap();
    let earlier = std::time::SystemTime::now() - std::time::Duration::from_secs(3600);
    fs::File::options()
        .write(true)
        .open(&file)
        .unwrap()
        .set_modified(earlier)
        .unwrap();
    b.scan_without_merging().unwrap();
    sync(&b, &mut a);
    for v in [&mut a, &mut b] {
        assert_eq!(title_of(&v.read_dashboard(&d.id).unwrap(), "c1"), "A's");
    }
    assert_eq!(json_at(&b, CARDS)["cards"][0]["title"], json!("A's"));
}

#[test]
fn a_merge_that_changes_only_cards_announces_the_dashboard() {
    let devices = Devices::new();
    let (mut a, mut b, d) = shared(&devices);
    retitle(&mut a, &d.id, "c1", "A's");
    let dir = Path::new(engine::vault::HIDDEN_DIR)
        .join("sync")
        .join(a.device_id().unwrap());
    for f in fs::read_dir(a.root().join(&dir)).unwrap().flatten() {
        fs::copy(f.path(), b.root().join(&dir).join(f.file_name())).unwrap();
    }
    let changed = b.apply_remote().unwrap();
    assert!(changed.iter().any(|c| c.id == d.id), "{changed:?}");
}
