//! Two devices sharing one folder (what a cloud-synced vault looks like once
//! the provider has copied everything). Each device has its own data dir.
use engine::canvas::{Canvas, Node, NodeKind};
use engine::document::DocType;
use engine::query::{Answer, Query};
use engine::scripture::Lang;
use engine::Vault;
use serde_json::Map;
use std::fs;

/// The Compositions whose Board holds this document, through the one read seam.
fn boards_referencing(v: &Vault, id: &str) -> Vec<engine::index::DocSummary> {
    match v
        .query(Query::BoardsReferencing { id: id.to_string() })
        .unwrap()
    {
        Answer::Docs(d) => d,
        other => panic!("unexpected answer: {other:?}"),
    }
}

fn open(root: &std::path::Path, data: &std::path::Path) -> Vault {
    Vault::open(root, data, Lang::En).unwrap()
}

#[test]
fn concurrent_edits_merge_and_converge() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let (da, db) = (tmp.path().join("devA"), tmp.path().join("devB"));

    let mut a = open(&root, &da);
    let doc = a
        .create(DocType::Note, "Shared", &Map::new(), "Base line.")
        .unwrap();
    let id = doc.summary.id.clone();
    // The file name is the lowercased title, so ask the document for its path
    // rather than guessing (case matters on Linux).
    let file = root.join(&doc.summary.path);
    assert_ne!(a.device_id(), None);

    // B comes online, sees the file and A's snapshot.
    let mut b = open(&root, &db);
    assert_ne!(a.device_id(), b.device_id());
    let on_b = b.read(&id).unwrap();
    assert!(on_b.text.ends_with("Base line.\n"));

    // Both edit while "offline" (no import in between). B's file write clobbers A's.
    let base = on_b.text.clone();
    a.write(&id, &format!("{base}A line.\n")).unwrap();
    b.write(&id, &format!("{base}B line.\n")).unwrap();
    assert!(!fs::read_to_string(&file).unwrap().contains("A line"));

    // Sync: each device imports the other's snapshot; the merged text is materialised.
    let changed = a.apply_remote().unwrap();
    assert_eq!(changed.len(), 1);
    let merged_a = a.read(&id).unwrap().text;
    assert!(
        merged_a.contains("A line.") && merged_a.contains("B line."),
        "{merged_a}"
    );
    b.apply_remote().unwrap();
    let merged_b = b.read(&id).unwrap().text;
    assert_eq!(merged_a, merged_b);
    assert_eq!(fs::read_to_string(&file).unwrap(), merged_a);

    // Nothing more to import.
    assert!(a.apply_remote().unwrap().is_empty());
    assert!(b.apply_remote().unwrap().is_empty());
}

/// Rewrite the path in every snapshot B published for `id`, as a hostile or
/// broken peer would.
fn forge_path(root: &std::path::Path, b: &Vault, id: &str, path: &str) {
    let snap = root
        .join(engine::vault::HIDDEN_DIR)
        .join("sync")
        .join(b.device_id().unwrap())
        .join(format!("{id}.loro"));
    let doc = loro::LoroDoc::new();
    doc.import(&fs::read(&snap).unwrap()).unwrap();
    doc.get_map("meta").insert("path", path).unwrap();
    let body = doc.get_text("body");
    body.insert(body.len_unicode(), "Forged.\n").unwrap();
    doc.commit();
    fs::write(&snap, doc.export(loro::ExportMode::Snapshot).unwrap()).unwrap();
}

#[test]
fn a_peer_path_cannot_leave_the_vault() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let mut a = open(&root, &tmp.path().join("devA"));
    let doc = a
        .create(DocType::Note, "Kept", &Map::new(), "Mine.")
        .unwrap();
    let (id, file) = (doc.summary.id.clone(), root.join(&doc.summary.path));
    let mut b = open(&root, &tmp.path().join("devB"));
    let text = b.read(&id).unwrap().text;
    b.write(&id, &text.replace("Mine.", "Mine, and B's."))
        .unwrap();

    let outside = tmp.path().join("escaped.md");
    for path in [
        "../escaped.md".to_string(),
        outside.to_string_lossy().to_string(),
        format!("{}/vault.json", engine::vault::HIDDEN_DIR),
        "Notes/evil.sh".to_string(),
    ] {
        forge_path(&root, &b, &id, &path);
        a.apply_remote().unwrap();
        assert!(
            !outside.exists(),
            "{path}: a file was written outside the vault"
        );
        assert!(
            file.is_file(),
            "{path}: the Note was moved away from {}",
            file.display()
        );
        assert!(
            !root.join("Notes/evil.sh").exists(),
            "{path}: a non-markdown file was written"
        );
    }
    let config = root.join(engine::vault::HIDDEN_DIR).join("vault.json");
    if let Ok(c) = fs::read_to_string(&config) {
        assert!(!c.contains("Forged."), "the vault config was overwritten");
    }
}

/// The same offline edit as above, but the importing Device saved last: its
/// file is newer than the other Device's snapshot only because it was saved
/// later, not because it holds an edit the CRDT has not seen. Both lines
/// must survive on both Devices.
#[test]
fn concurrent_edits_survive_when_the_importer_saved_last() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let mut a = open(&root, &tmp.path().join("devA"));
    let doc = a
        .create(DocType::Note, "Shared", &Map::new(), "Base line.")
        .unwrap();
    let (id, file) = (doc.summary.id.clone(), root.join(&doc.summary.path));
    let mut b = open(&root, &tmp.path().join("devB"));
    let base = b.read(&id).unwrap().text;

    b.write(&id, &format!("{base}B line.\n")).unwrap();
    std::thread::sleep(std::time::Duration::from_millis(20));
    a.write(&id, &format!("{base}A line.\n")).unwrap();
    // A's save is the newest thing on disk, well after B's snapshot.
    let later = std::time::SystemTime::now() + std::time::Duration::from_secs(5);
    fs::File::options()
        .write(true)
        .open(&file)
        .unwrap()
        .set_modified(later)
        .unwrap();

    a.apply_remote().unwrap();
    let merged_a = a.read(&id).unwrap().text;
    assert!(
        merged_a.contains("A line.") && merged_a.contains("B line."),
        "B's edit was lost on A: {merged_a}"
    );
    b.apply_remote().unwrap();
    let merged_b = b.read(&id).unwrap().text;
    assert!(
        merged_b.contains("B line."),
        "B's edit was lost on B: {merged_b}"
    );
    assert_eq!(merged_a, merged_b);
}

#[test]
fn rename_and_delete_propagate() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let mut a = open(&root, &tmp.path().join("devA"));
    let id = a
        .create(
            DocType::Concept,
            "Grace",
            &Map::new(),
            "Undeserved kindness.",
        )
        .unwrap()
        .summary
        .id;
    let mut b = open(&root, &tmp.path().join("devB"));
    assert!(b.get(&id).unwrap().is_some());

    a.rename(&id, "Undeserved kindness").unwrap();
    // Simulate the provider having synced only the snapshot, not yet the rename.
    b.apply_remote().unwrap();
    assert_eq!(
        b.get(&id).unwrap().unwrap().path,
        "Concepts/undeserved kindness.md"
    );
    assert!(root.join("Concepts/undeserved kindness.md").exists());

    a.delete(&id).unwrap();
    b.apply_remote().unwrap();
    assert!(b.get(&id).unwrap().is_none());
    assert!(!root.join("Concepts/undeserved kindness.md").exists());
}

/// A document moved into a Folder on one Device arrives at that path on the
/// other with its Board beside it; other Boards' cards follow it; the old
/// Folder goes when that move emptied it, and a Folder the user left empty
/// stays (#146).
#[test]
fn a_move_arrives_with_its_board_and_tidies_the_old_folder() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let mut a = open(&root, &tmp.path().join("devA"));

    // A Composition in a Folder of its own, with a Board, and a Note in another.
    fs::create_dir_all(root.join("Compositions/Old")).unwrap();
    fs::write(
        root.join("Compositions/Old/talk.md"),
        "---\ntype: composition\n---\nBody.\n",
    )
    .unwrap();
    fs::create_dir_all(root.join("Notes/Drafts")).unwrap();
    fs::write(root.join("Notes/Drafts/seed.md"), "A thought.\n").unwrap();
    a.scan().unwrap();
    let talk = a.get_by_path("Compositions/Old/talk.md").unwrap().unwrap();
    let seed = a.get_by_path("Notes/Drafts/seed.md").unwrap().unwrap();
    let mut own = Canvas::default();
    let mut n = Node::new("n1", NodeKind::Text, 0, 0, 300, 120);
    n.text = Some("Opening".into());
    own.nodes.push(n);
    a.write_board(&talk.id, &own).unwrap();
    // Another Composition whose Board holds a card for the Talk.
    let series = a
        .create(DocType::Composition, "Series", &Map::new(), "")
        .unwrap()
        .summary;
    let mut board = Canvas::default();
    let mut card = Node::new("c1", NodeKind::File, 0, 0, 300, 120);
    card.file = Some(talk.path.clone());
    board.nodes.push(card);
    a.write_board(&series.id, &board).unwrap();

    // B is paired and up to date, with a Folder of its own it keeps empty.
    let mut b = open(&root, &tmp.path().join("devB"));
    assert!(b.read_board(&series.id).unwrap().is_some());
    fs::create_dir_all(root.join("Notes/Kept")).unwrap();

    // A moves both documents into `A/B/` (as moving them in Finder would),
    // and the Talk's Board with it.
    let snapshot = |rel: &str| fs::read_to_string(root.join(rel)).unwrap();
    let (talk_md, talk_canvas, series_canvas, seed_md) = (
        snapshot("Compositions/Old/talk.md"),
        snapshot("Compositions/Old/talk.canvas"),
        snapshot("Compositions/series.canvas"),
        snapshot("Notes/Drafts/seed.md"),
    );
    fs::create_dir_all(root.join("Compositions/A/B")).unwrap();
    fs::create_dir_all(root.join("Notes/A/B")).unwrap();
    for (from, to) in [
        ("Compositions/Old/talk.md", "Compositions/A/B/talk.md"),
        (
            "Compositions/Old/talk.canvas",
            "Compositions/A/B/talk.canvas",
        ),
        ("Notes/Drafts/seed.md", "Notes/A/B/seed.md"),
    ] {
        fs::rename(root.join(from), root.join(to)).unwrap();
    }
    a.scan().unwrap();
    assert_eq!(
        a.get(&talk.id).unwrap().unwrap().path,
        "Compositions/A/B/talk.md"
    );

    // The provider has delivered A's snapshots but none of its file moves:
    // B's disk still looks as it did.
    fs::remove_dir_all(root.join("Compositions/A")).unwrap();
    fs::remove_dir_all(root.join("Notes/A")).unwrap();
    fs::write(root.join("Compositions/Old/talk.md"), talk_md).unwrap();
    fs::write(root.join("Compositions/Old/talk.canvas"), talk_canvas).unwrap();
    fs::write(root.join("Compositions/series.canvas"), series_canvas).unwrap();
    fs::write(root.join("Notes/Drafts/seed.md"), seed_md).unwrap();

    b.apply_remote().unwrap();

    assert_eq!(
        b.get(&talk.id).unwrap().unwrap().path,
        "Compositions/A/B/talk.md"
    );
    assert_eq!(b.get(&seed.id).unwrap().unwrap().path, "Notes/A/B/seed.md");
    assert!(root.join("Compositions/A/B/talk.md").exists());
    assert!(root.join("Notes/A/B/seed.md").exists());
    assert!(!root.join("Notes/Drafts/seed.md").exists());
    // The Board came along and opens as before.
    assert!(root.join("Compositions/A/B/talk.canvas").exists());
    let moved = b.read_board(&talk.id).unwrap().unwrap();
    assert_eq!(moved.node("n1").unwrap().text.as_deref(), Some("Opening"));
    // The other Board's card follows, on disk and in the index.
    let series_board = b.read_board(&series.id).unwrap().unwrap();
    assert_eq!(
        series_board.node("c1").unwrap().file.as_deref(),
        Some("Compositions/A/B/talk.md")
    );
    assert!(fs::read_to_string(root.join("Compositions/series.canvas"))
        .unwrap()
        .contains("Compositions/A/B/talk.md"));
    assert_eq!(boards_referencing(&b, &talk.id).len(), 1);
    // The Folders the moves emptied are gone; the one B kept empty stays,
    // and so do the types' own folders.
    assert!(!root.join("Compositions/Old").exists());
    assert!(!root.join("Notes/Drafts").exists());
    assert!(root.join("Notes/Kept").is_dir());
    assert!(root.join("Notes").is_dir());
}

/// A Composition renamed on one Device brings its Board along on the other.
#[test]
fn a_renamed_composition_arrives_with_its_board() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let mut a = open(&root, &tmp.path().join("devA"));
    let comp = a
        .create(DocType::Composition, "Talk", &Map::new(), "Body.")
        .unwrap()
        .summary;
    let mut own = Canvas::default();
    own.nodes
        .push(Node::new("n1", NodeKind::Text, 0, 0, 300, 120));
    a.write_board(&comp.id, &own).unwrap();
    let mut b = open(&root, &tmp.path().join("devB"));

    let old_md = fs::read_to_string(root.join(&comp.path)).unwrap();
    let old_board = engine::canvas::board_path(&comp.path);
    let old_canvas = fs::read_to_string(root.join(&old_board)).unwrap();
    let renamed = a.rename(&comp.id, "Talk on endurance").unwrap().summary;
    // The provider has not delivered the rename to B's disk yet.
    fs::remove_file(root.join(&renamed.path)).unwrap();
    fs::remove_file(root.join(engine::canvas::board_path(&renamed.path))).unwrap();
    fs::write(root.join(&comp.path), old_md).unwrap();
    fs::write(root.join(&old_board), old_canvas).unwrap();

    b.apply_remote().unwrap();
    assert_eq!(b.get(&comp.id).unwrap().unwrap().path, renamed.path);
    assert!(root
        .join(engine::canvas::board_path(&renamed.path))
        .exists());
    assert!(!root.join(&old_board).exists());
    assert_eq!(b.read_board(&comp.id).unwrap().unwrap().nodes.len(), 1);
    // A rename keeps the folder: `Compositions/` itself is never removed.
    assert!(root.join("Compositions").is_dir());
}

/// A move from another Device never writes over a different document that
/// already holds the target path here: both stay, each with its own words.
#[test]
fn a_move_never_overwrites_another_document() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let mut a = open(&root, &tmp.path().join("devA"));
    let moved = a
        .create(DocType::Note, "Seed", &Map::new(), "A's seed.")
        .unwrap()
        .summary;
    let mut b = open(&root, &tmp.path().join("devB"));
    let old_md = fs::read_to_string(root.join(&moved.path)).unwrap();

    // A moves its Note into `Later/`.
    fs::create_dir_all(root.join("Notes/Later")).unwrap();
    fs::rename(root.join(&moved.path), root.join("Notes/Later/seed.md")).unwrap();
    a.scan().unwrap();
    // On B, the move has not arrived, and B has a Note of its own there.
    fs::remove_dir_all(root.join("Notes/Later")).unwrap();
    fs::write(root.join(&moved.path), &old_md).unwrap();
    fs::create_dir_all(root.join("Notes/Later")).unwrap();
    fs::write(root.join("Notes/Later/seed.md"), "B's own seed.\n").unwrap();
    b.scan().unwrap();
    let mine = b.get_by_path("Notes/Later/seed.md").unwrap().unwrap();
    assert_ne!(mine.id, moved.id);

    b.apply_remote().unwrap();
    assert!(b.read(&mine.id).unwrap().text.contains("B's own seed."));
    assert_eq!(b.get(&moved.id).unwrap().unwrap().path, moved.path);
    assert!(b.read(&moved.id).unwrap().text.contains("A's seed."));
}

/// The same, when this Device no longer has the moved document's old file:
/// nothing is written at the occupied path, and nothing is forgotten.
#[test]
fn a_move_with_no_old_file_never_overwrites_another_document() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let mut a = open(&root, &tmp.path().join("devA"));
    let moved = a
        .create(DocType::Note, "Seed", &Map::new(), "A's seed.")
        .unwrap()
        .summary;
    let mut b = open(&root, &tmp.path().join("devB"));
    fs::create_dir_all(root.join("Notes/Later")).unwrap();
    fs::rename(root.join(&moved.path), root.join("Notes/Later/seed.md")).unwrap();
    a.scan().unwrap();
    // B's copy is gone, and B holds a Note of its own at the new path.
    fs::write(root.join("Notes/Later/seed.md"), "B's own seed.\n").unwrap();
    b.scan().unwrap();
    let mine = b.get_by_path("Notes/Later/seed.md").unwrap().unwrap();
    assert_ne!(mine.id, moved.id);

    b.apply_remote().unwrap();
    assert_eq!(
        fs::read_to_string(root.join("Notes/Later/seed.md")).unwrap(),
        b.read(&mine.id).unwrap().text
    );
    assert!(b.read(&mine.id).unwrap().text.contains("B's own seed."));
    assert!(!b.read(&mine.id).unwrap().text.contains("A's seed."));
}

/// A provider that carried everything before the snapshot leaves nothing for
/// this Device to move, so the old Folder, already empty, is the user's to
/// keep: only a move made here prunes.
#[test]
fn a_folder_emptied_by_the_provider_is_left_alone() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let mut a = open(&root, &tmp.path().join("devA"));
    fs::create_dir_all(root.join("Notes/Old")).unwrap();
    fs::write(root.join("Notes/Old/seed.md"), "A thought.\n").unwrap();
    a.scan().unwrap();
    let seed = a.get_by_path("Notes/Old/seed.md").unwrap().unwrap();
    let mut b = open(&root, &tmp.path().join("devB"));
    fs::create_dir_all(root.join("Notes/New")).unwrap();
    fs::rename(
        root.join("Notes/Old/seed.md"),
        root.join("Notes/New/seed.md"),
    )
    .unwrap();
    a.scan().unwrap();

    b.apply_remote().unwrap();
    assert_eq!(b.get(&seed.id).unwrap().unwrap().path, "Notes/New/seed.md");
    assert!(root.join("Notes/Old").is_dir());
}

/// The provider delivered the moved `.md` before its Board: the Board still
/// follows, and the Folder they both left is removed. A `.canvas` beside a
/// Note is the user's own and never travels with it.
#[test]
fn a_board_left_behind_by_the_provider_still_follows() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let mut a = open(&root, &tmp.path().join("devA"));
    fs::create_dir_all(root.join("Compositions/Old")).unwrap();
    fs::write(
        root.join("Compositions/Old/talk.md"),
        "---\ntype: composition\n---\nBody.\n",
    )
    .unwrap();
    fs::create_dir_all(root.join("Notes/Drafts")).unwrap();
    fs::write(root.join("Notes/Drafts/plan.md"), "A plan.\n").unwrap();
    fs::write(
        root.join("Notes/Drafts/plan.canvas"),
        r#"{"nodes":[],"edges":[]}"#,
    )
    .unwrap();
    a.scan().unwrap();
    let talk = a.get_by_path("Compositions/Old/talk.md").unwrap().unwrap();
    let plan = a.get_by_path("Notes/Drafts/plan.md").unwrap().unwrap();
    let mut own = Canvas::default();
    own.nodes
        .push(Node::new("n1", NodeKind::Text, 0, 0, 300, 120));
    a.write_board(&talk.id, &own).unwrap();
    let mut b = open(&root, &tmp.path().join("devB"));
    assert!(b.get(&plan.id).unwrap().is_some());

    // A moves both; the provider has carried the `.md` files but not the Board.
    fs::create_dir_all(root.join("Compositions/New")).unwrap();
    fs::rename(
        root.join("Compositions/Old/talk.md"),
        root.join("Compositions/New/talk.md"),
    )
    .unwrap();
    fs::create_dir_all(root.join("Notes/Done")).unwrap();
    fs::rename(
        root.join("Notes/Drafts/plan.md"),
        root.join("Notes/Done/plan.md"),
    )
    .unwrap();
    a.scan().unwrap();

    b.apply_remote().unwrap();
    assert!(root.join("Compositions/New/talk.canvas").exists());
    assert!(!root.join("Compositions/Old").exists());
    assert_eq!(b.read_board(&talk.id).unwrap().unwrap().nodes.len(), 1);
    // The Note's neighbouring canvas is not a Board: it stays, and so does
    // the Folder holding it.
    assert_eq!(b.get(&plan.id).unwrap().unwrap().path, "Notes/Done/plan.md");
    assert!(root.join("Notes/Drafts/plan.canvas").exists());
    assert!(!root.join("Notes/Done/plan.canvas").exists());
}

#[test]
fn stale_file_is_replaced_by_newer_snapshot() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let mut a = open(&root, &tmp.path().join("devA"));
    let summary = a
        .create(DocType::Note, "N", &Map::new(), "v1")
        .unwrap()
        .summary;
    let (id, file) = (summary.id, root.join(&summary.path));
    let mut b = open(&root, &tmp.path().join("devB"));
    // A edits; the provider delivers A's snapshot but the markdown file is still the old one.
    let old = fs::read_to_string(&file).unwrap();
    std::thread::sleep(std::time::Duration::from_millis(20));
    a.write(&id, &old.replace("v1", "v2")).unwrap();
    fs::write(&file, &old).unwrap();
    // Make the stale file older than the snapshot.
    let past = filetime_ago(2);
    let _ = std::process::Command::new("touch")
        .arg("-t")
        .arg(&past)
        .arg(&file)
        .status();
    b.scan().unwrap();
    assert!(b.read(&id).unwrap().text.contains("v2"));
}

fn filetime_ago(minutes: i64) -> String {
    let t = chrono::Local::now() - chrono::Duration::minutes(minutes);
    t.format("%Y%m%d%H%M.%S").to_string()
}

#[test]
fn versions_travel_with_the_document() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let mut a = open(&root, &tmp.path().join("devA"));
    let id = a
        .create(DocType::Composition, "Talk", &Map::new(), "First draft.")
        .unwrap()
        .summary
        .id;
    let v1 = a.read(&id).unwrap().text;

    // Name the moment, then keep editing.
    let saved = a.save_version(&id, "As delivered").unwrap();
    assert_eq!(saved.label, "As delivered");
    a.write(&id, &v1.replace("First draft.", "Second draft."))
        .unwrap();
    let now = a.read(&id).unwrap().text;
    assert!(now.contains("Second draft."));

    // The Version still reads as the text of that moment; history has both moments.
    let list = a.versions(&id).unwrap();
    assert_eq!(list.len(), 1);
    assert_eq!(a.text_at(&id, &list[0].frontier).unwrap(), v1);
    let hist = a.history(&id).unwrap();
    assert!(hist.len() >= 2, "{hist:?}");
    assert!(hist
        .iter()
        .any(|h| a.text_at(&id, &h.frontier).unwrap() == v1));
    assert_eq!(a.text_at(&id, &hist[0].frontier).unwrap(), now);

    // Another device sees the Version after importing the snapshot.
    let mut b = open(&root, &tmp.path().join("devB"));
    b.apply_remote().unwrap();
    let on_b = b.versions(&id).unwrap();
    assert_eq!(on_b, list);
    assert_eq!(b.text_at(&id, &on_b[0].frontier).unwrap(), v1);

    // Deleting on B reaches A; restoring is an ordinary new edit.
    b.delete_version(&id, &on_b[0].key).unwrap();
    a.apply_remote().unwrap();
    assert!(a.versions(&id).unwrap().is_empty());
    a.write(&id, &v1).unwrap();
    assert_eq!(a.read(&id).unwrap().text, v1);
    assert!(a.history(&id).unwrap().len() >= 3);
}

#[test]
fn newer_file_survives_a_first_import() {
    // The file was edited (by hand, or on a device that never imported the
    // snapshot) after the remote snapshot arrived: the edit must win and be
    // folded into the merged state, not overwritten by the older snapshot.
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let mut a = open(&root, &tmp.path().join("devA"));
    let id = a
        .create(DocType::Character, "David", &Map::new(), "Shepherd.")
        .unwrap()
        .summary
        .id;
    let path = root.join("Characters/david.md");
    let v1 = fs::read_to_string(&path).unwrap();

    // Hand edit after A's snapshot was published; make sure the file is newer.
    let v2 = v1.replace(
        "---
Shepherd.",
        "born: \"c. 1107 BCE\"
---
Shepherd.",
    );
    assert_ne!(v1, v2);
    fs::write(&path, &v2).unwrap();
    let later = std::time::SystemTime::now() + std::time::Duration::from_secs(5);
    fs::File::options()
        .write(true)
        .open(&path)
        .unwrap()
        .set_modified(later)
        .unwrap();

    // A device that has never seen this document opens the folder.
    let b = open(&root, &tmp.path().join("devB"));
    assert_eq!(
        fs::read_to_string(&path).unwrap(),
        v2,
        "file overwritten by stale snapshot"
    );
    assert_eq!(b.read(&id).unwrap().text, v2);

    // The edit reached B's history and therefore A after a sync.
    a.apply_remote().unwrap();
    assert_eq!(a.read(&id).unwrap().text, v2);
}

/// Two Devices drag two different nodes of the same Board while offline.
/// Both drags must survive: this is the whole reason a Board is a node-keyed
/// map rather than text (ADR 0009).
#[test]
fn concurrent_drags_of_different_nodes_both_win() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let (da, db) = (tmp.path().join("devA"), tmp.path().join("devB"));

    let mut a = open(&root, &da);
    let doc = a
        .create(DocType::Composition, "Talk", &Map::new(), "Body.")
        .unwrap();
    let id = doc.summary.id.clone();

    let mut board = Canvas::default();
    board
        .nodes
        .push(Node::new("n1", NodeKind::Text, 0, 0, 200, 100));
    board
        .nodes
        .push(Node::new("n2", NodeKind::Text, 400, 0, 200, 100));
    a.write_board(&id, &board).unwrap();

    // B comes online and sees the Board.
    let mut b = open(&root, &db);
    let on_b = b.read_board(&id).unwrap().unwrap();
    assert_eq!(on_b.nodes.len(), 2);

    // Offline: A drags n1 down, B drags n2 up. B's file write clobbers A's.
    let mut ba = a.read_board(&id).unwrap().unwrap();
    ba.nodes[0].y = 500;
    a.write_board(&id, &ba).unwrap();

    let mut bb = b.read_board(&id).unwrap().unwrap();
    bb.nodes[1].y = -500;
    b.write_board(&id, &bb).unwrap();

    a.apply_remote().unwrap();
    b.apply_remote().unwrap();

    let merged = a.read_board(&id).unwrap().unwrap();
    assert_eq!(merged.node("n1").unwrap().y, 500, "A's drag lost");
    assert_eq!(merged.node("n2").unwrap().y, -500, "B's drag lost");

    // And the two Devices agree.
    let merged_b = b.read_board(&id).unwrap().unwrap();
    assert_eq!(merged.node("n1").unwrap().y, merged_b.node("n1").unwrap().y);
    assert_eq!(merged.node("n2").unwrap().y, merged_b.node("n2").unwrap().y);
}

/// A Board edited in Obsidian is folded in structurally, and the fields
/// Synesis does not understand survive (PLAN §17.8, §17.14).
#[test]
fn an_external_edit_folds_in_and_keeps_unknown_fields() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let mut a = open(&root, &tmp.path().join("devA"));
    let doc = a
        .create(DocType::Composition, "Talk", &Map::new(), "Body.")
        .unwrap();
    let id = doc.summary.id.clone();

    let mut board = Canvas::default();
    board
        .nodes
        .push(Node::new("n1", NodeKind::Text, 0, 0, 200, 100));
    a.write_board(&id, &board).unwrap();

    // Obsidian adds a node carrying a key this app knows nothing about.
    let file = root.join(engine::canvas::board_path(&doc.summary.path));
    let raw = fs::read_to_string(&file).unwrap();
    let mut parsed: serde_json::Value = serde_json::from_str(&raw).unwrap();
    parsed["nodes"]
        .as_array_mut()
        .unwrap()
        .push(serde_json::json!({
            "id": "n2", "type": "text", "text": "added in Obsidian",
            "x": 300, "y": 0, "width": 200, "height": 100,
            "styleAttributes": {"shape": "diamond"}
        }));
    fs::write(&file, serde_json::to_string_pretty(&parsed).unwrap()).unwrap();

    let board = a.read_board(&id).unwrap().unwrap();
    assert_eq!(board.nodes.len(), 2, "external node not folded in");
    let n2 = board.node("n2").unwrap();
    assert_eq!(n2.text.as_deref(), Some("added in Obsidian"));
    assert_eq!(n2.extra["styleAttributes"]["shape"], "diamond");

    // Saving from Synesis must not destroy the key it never understood.
    a.write_board(&id, &board).unwrap();
    let after = fs::read_to_string(&file).unwrap();
    assert!(after.contains("diamond"), "unknown field destroyed on save");
}

/// A node deleted on one Device is deleted everywhere, rather than coming
/// back from the other Device's copy of the map.
#[test]
fn a_deleted_node_stays_deleted_after_sync() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let (da, db) = (tmp.path().join("devA"), tmp.path().join("devB"));

    let mut a = open(&root, &da);
    let doc = a
        .create(DocType::Composition, "Talk", &Map::new(), "Body.")
        .unwrap();
    let id = doc.summary.id.clone();

    let mut board = Canvas::default();
    board
        .nodes
        .push(Node::new("n1", NodeKind::Text, 0, 0, 200, 100));
    board
        .nodes
        .push(Node::new("n2", NodeKind::Text, 400, 0, 200, 100));
    a.write_board(&id, &board).unwrap();

    let mut b = open(&root, &db);
    assert_eq!(b.read_board(&id).unwrap().unwrap().nodes.len(), 2);

    let mut ba = a.read_board(&id).unwrap().unwrap();
    ba.nodes.retain(|n| n.id != "n2");
    a.write_board(&id, &ba).unwrap();

    b.apply_remote().unwrap();
    let on_b = b.read_board(&id).unwrap().unwrap();
    assert_eq!(on_b.nodes.len(), 1, "deleted node came back");
    assert!(on_b.node("n2").is_none());
}

/// A Composition that never got a Board writes no `.canvas` file: opening the
/// Board tab must not litter the vault.
#[test]
fn an_empty_board_writes_no_file() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let mut a = open(&root, &tmp.path().join("devA"));
    let doc = a
        .create(DocType::Composition, "Talk", &Map::new(), "Body.")
        .unwrap();
    let id = doc.summary.id.clone();

    assert!(a.read_board(&id).unwrap().is_none());
    a.write_board(&id, &Canvas::default()).unwrap();
    assert!(!root
        .join(engine::canvas::board_path(&doc.summary.path))
        .exists());
    assert!(a.read_board(&id).unwrap().is_none());
}

/// Renaming a document rewrites the `file` nodes of every Board that pointed
/// at it, and a Composition's own Board follows it (PLAN §16.13).
#[test]
fn renaming_follows_boards() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let mut a = open(&root, &tmp.path().join("devA"));

    let note = a
        .create(DocType::Note, "Steadfast", &Map::new(), "On endurance.")
        .unwrap();
    let comp = a
        .create(DocType::Composition, "Talk", &Map::new(), "Body.")
        .unwrap();
    let (note_id, comp_id) = (note.summary.id.clone(), comp.summary.id.clone());

    let mut board = Canvas::default();
    let mut n = Node::new("n1", NodeKind::File, 0, 0, 300, 120);
    n.file = Some(note.summary.path.clone());
    board.nodes.push(n);
    a.write_board(&comp_id, &board).unwrap();

    // The Note is on the Board, and the Composition is findable from the Note.
    assert_eq!(boards_referencing(&a, &note_id).len(), 1);

    // Rename the Note: the node must follow it, not dangle.
    let renamed = a.rename(&note_id, "Steadfastness").unwrap();
    assert_ne!(renamed.summary.path, note.summary.path);
    let after = a.read_board(&comp_id).unwrap().unwrap();
    assert_eq!(
        after.node("n1").unwrap().file.as_deref(),
        Some(renamed.summary.path.as_str()),
        "board node left pointing at the old path"
    );
    assert_eq!(boards_referencing(&a, &note_id).len(), 1);

    // Rename the Composition: its own Board file moves with it.
    let moved = a.rename(&comp_id, "Talk on endurance").unwrap();
    assert!(
        root.join(engine::canvas::board_path(&moved.summary.path))
            .exists(),
        "board file did not follow its Composition"
    );
    assert!(!root
        .join(engine::canvas::board_path(&comp.summary.path))
        .exists());
    assert_eq!(a.read_board(&comp_id).unwrap().unwrap().nodes.len(), 1);
}

/// A document deleted out from under a Board leaves its node in place, to be
/// rendered as missing. Never silently remove what the user placed.
#[test]
fn deleting_a_target_leaves_the_node_as_missing() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let mut a = open(&root, &tmp.path().join("devA"));

    let note = a
        .create(DocType::Note, "Steadfast", &Map::new(), "On endurance.")
        .unwrap();
    let comp = a
        .create(DocType::Composition, "Talk", &Map::new(), "Body.")
        .unwrap();
    let comp_id = comp.summary.id.clone();

    let mut board = Canvas::default();
    let mut n = Node::new("n1", NodeKind::File, 0, 0, 300, 120);
    n.file = Some(note.summary.path.clone());
    board.nodes.push(n);
    a.write_board(&comp_id, &board).unwrap();

    a.delete(&note.summary.id).unwrap();

    let after = a.read_board(&comp_id).unwrap().unwrap();
    assert_eq!(
        after.nodes.len(),
        1,
        "node removed when its target was deleted"
    );
    assert_eq!(
        after.node("n1").unwrap().file.as_deref(),
        Some(note.summary.path.as_str())
    );
    // The ref itself is gone from the index: it names no document any more.
    assert!(boards_referencing(&a, &note.summary.id).is_empty());
}

/// Deleting a Composition takes its Board with it.
#[test]
fn deleting_a_composition_removes_its_board() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let mut a = open(&root, &tmp.path().join("devA"));
    let comp = a
        .create(DocType::Composition, "Talk", &Map::new(), "Body.")
        .unwrap();

    let mut board = Canvas::default();
    board
        .nodes
        .push(Node::new("n1", NodeKind::Text, 0, 0, 200, 100));
    a.write_board(&comp.summary.id, &board).unwrap();
    let file = root.join(engine::canvas::board_path(&comp.summary.path));
    assert!(file.exists());

    a.delete(&comp.summary.id).unwrap();
    assert!(!file.exists(), "board outlived its Composition");
}

/// Opening a Vault whose index was written before Boards existed. This is the
/// upgrade path a user takes on installing a new release, and it reaches the
/// schema through `Vault::open` rather than `Index::open` alone.
#[test]
fn a_vault_indexed_by_an_older_build_still_opens() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    let data = tmp.path().join("data");
    fs::create_dir_all(&root).unwrap();

    // A vault with one Note and one Clipping, indexed by the current build.
    let clipping_id = {
        let mut v = open(&root, &data);
        v.create(DocType::Note, "Steadfast", &Map::new(), "On endurance.")
            .unwrap();
        let mut fields = Map::new();
        fields.insert("source".into(), "[[The Watchtower]]".into());
        fields.insert("locator".into(), "par. 12".into());
        v.create(
            DocType::Clipping,
            "",
            &fields,
            "> Endurance is remaining steadfast.",
        )
        .unwrap()
        .summary
        .id
    };

    // Rewrite `links` the way a pre-Boards build had it: no `kind` column.
    let index = engine::vault::local_dir_for(&data, &root).join("index.sqlite");
    {
        let conn = rusqlite::Connection::open(&index).unwrap();
        conn.execute_batch(
            "DROP INDEX IF EXISTS links_kind;
             CREATE TABLE links_old(from_id TEXT NOT NULL, target TEXT NOT NULL, norm TEXT NOT NULL,
               alias TEXT, embed INTEGER NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL,
               property TEXT);
             INSERT INTO links_old SELECT from_id, target, norm, alias, embed, start, end, property FROM links;
             DROP TABLE links;
             ALTER TABLE links_old RENAME TO links;",
        )
        .unwrap();
        // And drop `documents.label`, the way a build before ADR 0013 had it.
        conn.execute_batch("ALTER TABLE documents DROP COLUMN label")
            .unwrap();
    }

    // The upgrade: opening it must migrate rather than fail.
    let mut v = open(&root, &data);
    assert!(!v.list(None).unwrap().is_empty(), "vault came back empty");
    // The backfill: a Note labels itself with its title, a Clipping with its
    // own words, without re-reading a single file (ADR 0013).
    let labelled = v.list(None).unwrap();
    let note = labelled.iter().find(|d| d.title == "Steadfast").unwrap();
    assert_eq!(note.label, "Steadfast");
    let clip = labelled.iter().find(|d| d.id == clipping_id).unwrap();
    assert_eq!(clip.label, "Endurance is remaining steadfast.");

    // And Boards work on it afterwards.
    let comp = v
        .create(DocType::Composition, "Talk", &Map::new(), "Body.")
        .unwrap();
    let mut board = Canvas::default();
    board
        .nodes
        .push(Node::new("n1", NodeKind::Text, 0, 0, 200, 100));
    v.write_board(&comp.summary.id, &board).unwrap();
    assert_eq!(
        v.read_board(&comp.summary.id).unwrap().unwrap().nodes.len(),
        1
    );
}

// ---- a retired Device's folder (step 1 of removing a Vault from a Device) ---

/// Write the pairing roster `sync::Roster` reads, marking `removed` as retired.
///
/// The real one is written by `p2p::Membership`; only the removed device ids
/// matter here, and `#[serde(default)]` on the rest is what lets this be small.
fn retire(data: &std::path::Path, root: &std::path::Path, removed: &[&str]) {
    let local = engine::vault::local_dir_for(data, root);
    fs::create_dir_all(&local).unwrap();
    let json = serde_json::json!({ "removed_devices": removed });
    fs::write(local.join("pairing.json"), json.to_string()).unwrap();
}

/// The bug this exists for: a phone left the Vault, its snapshots stayed in
/// `sync/`, and the next device to open the Vault materialised documents the
/// Vault no longer had. A folder is not a claim.
#[test]
fn a_retired_devices_snapshots_are_not_imported() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let (da, db) = (tmp.path().join("devA"), tmp.path().join("devB"));

    // B publishes a document, then its folder is all that is left of it.
    let mut b = open(&root, &db);
    let doc = b
        .create(DocType::Note, "From the phone", &Map::new(), "Gone.")
        .unwrap();
    let id = doc.summary.id.clone();
    let path = doc.summary.path.clone();
    let retired = b.device_id().unwrap().to_string();
    drop(b);
    // The document is removed from the Vault the way losing the phone leaves it:
    // the file is gone, the snapshot is not.
    fs::remove_file(root.join(&path)).unwrap();
    assert!(root
        .join(engine::vault::HIDDEN_DIR)
        .join("sync")
        .join(&retired)
        .join(format!("{id}.loro"))
        .is_file());

    // A, with B retired, must not bring the file back.
    retire(&da, &root, &[&retired]);
    let mut a = open(&root, &da);
    assert!(
        a.apply_remote().unwrap().is_empty(),
        "a retired Device's snapshots were imported"
    );
    assert!(
        !root.join(&path).exists(),
        "a retired Device's document was materialised"
    );
    assert!(
        a.read(&id).is_err(),
        "a retired Device's document reached the index"
    );
}

/// The other half: a Device that is merely unknown to the roster is still
/// trusted. That is what every folder-synced Vault looks like (no roster at
/// all), and what a Device paired while this one was offline looks like before
/// the two memberships meet.
#[test]
fn an_unknown_device_is_still_trusted() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let (da, db) = (tmp.path().join("devA"), tmp.path().join("devB"));

    let mut b = open(&root, &db);
    let doc = b
        .create(DocType::Note, "From a new device", &Map::new(), "Here.")
        .unwrap();
    let id = doc.summary.id.clone();

    // A's roster names some other Device as retired, not B.
    retire(&da, &root, &["01SOMEOTHERDEVICE"]);
    let a = open(&root, &da);
    assert!(
        a.read(&id).unwrap().text.contains("Here."),
        "an unknown Device was refused"
    );
}

/// A Vault with no roster is unpaired (Syncthing, iCloud, a plain folder) and
/// behaves exactly as it did before trust existed.
#[test]
fn without_a_roster_every_folder_is_trusted() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let (da, db) = (tmp.path().join("devA"), tmp.path().join("devB"));

    let mut b = open(&root, &db);
    let doc = b
        .create(DocType::Note, "Folder synced", &Map::new(), "Plain.")
        .unwrap();
    let id = doc.summary.id.clone();

    let a = open(&root, &da);
    assert!(!engine::vault::local_dir_for(&da, &root)
        .join("pairing.json")
        .exists());
    assert!(a.read(&id).unwrap().text.contains("Plain."));
}

/// A removal that lands while the Vault is open takes effect on the next
/// import: the roster is re-read, not cached from open.
#[test]
fn a_removal_takes_effect_without_reopening_the_vault() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let (da, db) = (tmp.path().join("devA"), tmp.path().join("devB"));

    let mut b = open(&root, &db);
    let first = b
        .create(DocType::Note, "Before", &Map::new(), "Before.")
        .unwrap();
    let retired = b.device_id().unwrap().to_string();

    // A opens unpaired and imports normally.
    let mut a = open(&root, &da);
    assert!(a.read(&first.summary.id).unwrap().text.contains("Before."));

    // B publishes again, and only then is it retired.
    let second = b
        .create(DocType::Note, "After", &Map::new(), "After.")
        .unwrap();
    let second_path = second.summary.path.clone();
    fs::remove_file(root.join(&second_path)).unwrap();
    retire(&da, &root, &[&retired]);

    assert!(
        a.apply_remote().unwrap().is_empty(),
        "the roster was cached from open"
    );
    assert!(!root.join(&second_path).exists());
}

/// Evicting a Device removes its folder from the Vault. Its documents stay:
/// a Device leaving takes its history with it, not the work.
#[test]
fn forgetting_a_device_removes_its_folder_and_keeps_the_documents() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let (da, db) = (tmp.path().join("devA"), tmp.path().join("devB"));

    let mut b = open(&root, &db);
    let doc = b
        .create(DocType::Note, "From the phone", &Map::new(), "Kept.")
        .unwrap();
    let id = doc.summary.id.clone();
    let retired = b.device_id().unwrap().to_string();
    drop(b);

    let mut a = open(&root, &da);
    assert!(
        a.read(&id).unwrap().text.contains("Kept."),
        "A never saw the document"
    );
    let folder = root
        .join(engine::vault::HIDDEN_DIR)
        .join("sync")
        .join(&retired);
    assert!(folder.is_dir());

    assert!(
        a.forget_device(&retired).unwrap(),
        "the folder was reported missing"
    );
    assert!(!folder.exists(), "the retired Device's folder survived");
    assert!(
        a.read(&id).unwrap().text.contains("Kept."),
        "forgetting a Device took its documents"
    );
    // Idempotent: nothing left to remove.
    assert!(!a.forget_device(&retired).unwrap());
}

/// Forgetting a Device drops what this one had imported from it, so nothing is
/// resumed from a stamp that no longer describes anything once the Device is
/// re-admitted. Re-admission itself is the pairing roster's business
/// (`p2p::Node::approve`); here the manifest is what must be clean.
#[test]
fn forgetting_a_device_clears_what_was_imported_from_it() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let (da, db) = (tmp.path().join("devA"), tmp.path().join("devB"));

    let mut b = open(&root, &db);
    let doc = b
        .create(DocType::Note, "Shared", &Map::new(), "First.")
        .unwrap();
    let id = doc.summary.id.clone();
    let device = b.device_id().unwrap().to_string();

    let mut a = open(&root, &da);
    assert!(a.read(&id).unwrap().text.contains("First."));
    let manifest = engine::vault::local_dir_for(&da, &root)
        .join("crdt")
        .join("imported.json");
    assert!(
        fs::read_to_string(&manifest).unwrap().contains(&device),
        "A never recorded the import"
    );

    a.forget_device(&device).unwrap();
    assert!(
        !fs::read_to_string(&manifest).unwrap().contains(&device),
        "the import manifest still names the forgotten Device"
    );
}

/// A Device cannot forget itself: leaving a Vault is its own operation with
/// its own order, and doing it through this path would drop the folder while
/// the CRDT went on publishing into it.
#[test]
fn a_device_cannot_forget_itself() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let mut a = open(&root, &tmp.path().join("devA"));
    let me = a.device_id().unwrap().to_string();
    assert!(a.forget_device(&me).is_err());
    assert!(root
        .join(engine::vault::HIDDEN_DIR)
        .join("sync")
        .join(&me)
        .is_dir());
}

/// #82: forgetting a Device takes a Device id and nothing else. A name that
/// climbs out of `sync/`, is absolute, or is not an id deletes nothing and
/// writes nothing to the roster.
#[test]
fn forgetting_refuses_anything_but_a_device_id() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let da = tmp.path().join("devA");
    let mut a = open(&root, &da);
    let precious = tmp.path().join("precious");
    fs::create_dir_all(&precious).unwrap();
    fs::write(precious.join("keep.txt"), "keep").unwrap();
    let sync = root.join(engine::vault::HIDDEN_DIR).join("sync");
    fs::create_dir_all(sync.join("phone")).unwrap();
    for bad in [
        "../../precious",
        precious.to_str().unwrap(),
        "a/b",
        "phone",
        "..",
        "",
    ] {
        assert!(a.forget_device(bad).is_err(), "{bad:?} was accepted");
    }
    assert!(
        precious.join("keep.txt").is_file(),
        "a folder outside sync/ was deleted"
    );
    assert!(
        sync.join("phone").is_dir(),
        "a folder that is not a Device's was deleted"
    );
    assert!(
        !engine::vault::local_dir_for(&da, &root)
            .join("pairing.json")
            .exists(),
        "a refused name reached the roster"
    );
}

/// #82: a Device's folder that is a symlink is unlinked, never followed.
#[cfg(unix)]
#[test]
fn forgetting_a_symlinked_folder_does_not_follow_it() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let mut a = open(&root, &tmp.path().join("devA"));
    let elsewhere = tmp.path().join("elsewhere");
    fs::create_dir_all(&elsewhere).unwrap();
    fs::write(elsewhere.join("keep.txt"), "keep").unwrap();
    let id = engine::device_id::DeviceId::generate();
    let link = root
        .join(engine::vault::HIDDEN_DIR)
        .join("sync")
        .join(id.as_str());
    std::os::unix::fs::symlink(&elsewhere, &link).unwrap();
    a.forget_device(id.as_str()).unwrap();
    assert!(fs::symlink_metadata(&link).is_err(), "the link survived");
    assert!(
        elsewhere.join("keep.txt").is_file(),
        "the link was followed"
    );
}

/// #90: a retired Device's folder spelled in lower case is the same Device,
/// and is not trusted; a folder that is no Device's id is not read at all.
#[test]
fn a_retired_device_cannot_return_in_lower_case() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let (da, db) = (tmp.path().join("devA"), tmp.path().join("devB"));

    let mut b = open(&root, &db);
    let doc = b
        .create(DocType::Note, "From the phone", &Map::new(), "Gone.")
        .unwrap();
    let (id, path) = (doc.summary.id.clone(), doc.summary.path.clone());
    let retired = b.device_id().unwrap().to_string();
    drop(b);
    let sync = root.join(engine::vault::HIDDEN_DIR).join("sync");
    let snapshot = fs::read(sync.join(&retired).join(format!("{id}.loro"))).unwrap();
    fs::remove_dir_all(sync.join(&retired)).unwrap();
    fs::remove_file(root.join(&path)).unwrap();

    retire(&da, &root, &[&retired]);
    let mut a = open(&root, &da);
    for name in [retired.to_lowercase(), "not-a-device".to_string()] {
        fs::create_dir_all(sync.join(&name)).unwrap();
        fs::write(sync.join(&name).join(format!("{id}.loro")), &snapshot).unwrap();
        assert!(a.apply_remote().unwrap().is_empty(), "{name} was imported");
        assert!(
            !root.join(&path).exists(),
            "{name}'s document was materialised"
        );
        fs::remove_dir_all(sync.join(&name)).unwrap();
    }
    assert!(
        !a.devices().iter().any(|d| d.id == "not-a-device"),
        "a folder that is no Device's was listed"
    );
}

/// #66: a damaged roster pauses sync from other Devices rather than reading
/// as "not paired" and trusting every folder, retired ones included, and it
/// is not overwritten by the next retirement.
#[test]
fn a_damaged_roster_trusts_no_one() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let (da, db) = (tmp.path().join("devA"), tmp.path().join("devB"));

    let mut b = open(&root, &db);
    let doc = b
        .create(DocType::Note, "From the phone", &Map::new(), "Gone.")
        .unwrap();
    let path = doc.summary.path.clone();
    let device = b.device_id().unwrap().to_string();
    drop(b);
    fs::remove_file(root.join(&path)).unwrap();

    let local = engine::vault::local_dir_for(&da, &root);
    fs::create_dir_all(&local).unwrap();
    let torn = "{\"version\": 4, \"removed_devi";
    fs::write(local.join("pairing.json"), torn).unwrap();
    let mut a = open(&root, &da);
    assert!(
        a.apply_remote().unwrap().is_empty(),
        "a damaged roster trusted a folder"
    );
    assert!(
        !root.join(&path).exists(),
        "a document came back through a damaged roster"
    );
    assert!(
        a.forget_device(&device).is_err(),
        "a damaged roster was written over"
    );
    assert_eq!(
        fs::read_to_string(local.join("pairing.json")).unwrap(),
        torn
    );
}

// ---- leaving a Vault (step 3) ----------------------------------------------

/// Leaving without deleting: sync stops, the folder is left as Obsidian would
/// find it (ADR 0003), and the other Devices stop mirroring this one.
#[test]
fn leaving_a_vault_keeps_the_documents_and_withdraws_the_snapshots() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let (da, db) = (tmp.path().join("devA"), tmp.path().join("devB"));

    let mut a = open(&root, &da);
    let doc = a
        .create(DocType::Note, "My work", &Map::new(), "Mine.")
        .unwrap();
    let file = root.join(&doc.summary.path);
    let leaving = a.device_id().unwrap().to_string();
    let own = root
        .join(engine::vault::HIDDEN_DIR)
        .join("sync")
        .join(&leaving);
    assert!(own.is_dir());
    let local = engine::vault::local_dir_for(&da, &root);
    assert!(local.is_dir());

    a.leave(false).unwrap();

    assert!(
        !own.exists(),
        "the leaving Device kept publishing into the Vault"
    );
    assert!(
        !local.exists(),
        "this Device's state for the Vault survived"
    );
    assert!(file.is_file(), "leaving took the documents with it");
    assert!(fs::read_to_string(&file).unwrap().contains("Mine."));

    // B still has the Vault, and no longer sees A as a Device in it.
    let b = open(&root, &db);
    assert!(
        !b.devices().iter().any(|d| d.id == leaving),
        "the Vault still lists the Device that left"
    );
}

/// Leaving with the documents: the Vault is gone from this Device entirely.
#[test]
fn leaving_a_vault_can_take_the_documents_too() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let da = tmp.path().join("devA");

    let mut a = open(&root, &da);
    a.create(DocType::Note, "My work", &Map::new(), "Mine.")
        .unwrap();
    let local = engine::vault::local_dir_for(&da, &root);

    a.leave(true).unwrap();

    assert!(
        !root.exists(),
        "the Vault folder survived a leave that asked for it"
    );
    assert!(!local.exists());
}

/// Leaving with the documents takes what the Vault owns, never the folder
/// whole (#91): a Vault opened on a folder that holds other things, a home
/// folder by mistake, leaves those things where they were.
#[test]
fn leaving_with_the_documents_keeps_files_the_vault_does_not_own() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("home");
    fs::create_dir_all(root.join("Notes")).unwrap();
    fs::create_dir_all(root.join(".ssh")).unwrap();
    fs::create_dir_all(root.join("Photos")).unwrap();
    fs::write(root.join(".ssh/id_rsa"), "key").unwrap();
    fs::write(root.join("Photos/beach.jpg"), "jpg").unwrap();
    fs::write(root.join("Notes/todo.txt"), "not markdown").unwrap();
    fs::write(root.join("Notes/old.md"), "An old note.\n").unwrap();
    let da = tmp.path().join("devA");

    let mut a = open(&root, &da);
    a.create(DocType::Composition, "Talk", &Map::new(), "Mine.")
        .unwrap();
    a.create(DocType::Note, "Romans", &Map::new(), "Romans 8:28")
        .unwrap();
    a.leave(true).unwrap();

    assert_eq!(fs::read_to_string(root.join(".ssh/id_rsa")).unwrap(), "key");
    assert!(root.join("Photos/beach.jpg").is_file());
    assert!(
        root.join("Notes/todo.txt").is_file(),
        "a file in a Vault folder that is not the Vault's"
    );
    assert!(
        !root.join("Notes/old.md").exists(),
        "an indexed document survived"
    );
    assert!(
        !root.join("Compositions").exists(),
        "an emptied type folder was kept"
    );
    assert!(
        !root.join("Scripture").exists(),
        "materialised Scripture pages were kept"
    );
    assert!(!root.join(engine::vault::HIDDEN_DIR).exists());
}

/// A Vault left and then reopened at the same folder is a fresh start for this
/// Device: no snapshots of its own, no imported history, and the documents
/// read from disk. It keeps its identity, because the folder is still the same
/// Vault (ADR 0014).
#[test]
fn a_vault_reopened_after_leaving_starts_clean() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let da = tmp.path().join("devA");

    let mut a = open(&root, &da);
    let doc = a
        .create(DocType::Note, "Kept", &Map::new(), "Still here.")
        .unwrap();
    let id = doc.summary.id.clone();
    let was = a.meta().id.clone();
    a.leave(false).unwrap();

    let mut again = open(&root, &da);
    assert_eq!(
        again.meta().id,
        was,
        "reopening the folder invented a new Vault"
    );
    assert!(
        again.read(&id).unwrap().text.contains("Still here."),
        "the document did not come back from disk"
    );
    assert!(
        again.versions(&id).unwrap().is_empty(),
        "history survived leaving"
    );
}

/// Eviction has to stick with sync switched off, which is exactly where a
/// stale folder sits unnoticed: the roster is written by the engine, not by a
/// running pairing node, so a folder that comes back is not trusted again.
#[test]
fn forgetting_a_device_survives_the_folder_coming_back() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let (da, db) = (tmp.path().join("devA"), tmp.path().join("devB"));

    let mut b = open(&root, &db);
    let doc = b
        .create(DocType::Note, "From the phone", &Map::new(), "Ghost.")
        .unwrap();
    let id = doc.summary.id.clone();
    let path = doc.summary.path.clone();
    let retired = b.device_id().unwrap().to_string();
    let folder = root
        .join(engine::vault::HIDDEN_DIR)
        .join("sync")
        .join(&retired);
    let snapshot = folder.join(format!("{id}.loro"));
    let bytes = fs::read(&snapshot).unwrap();
    drop(b);

    let mut a = open(&root, &da);
    a.forget_device(&retired).unwrap();
    assert!(!folder.exists());

    // A provider (or a peer that had not merged the removal) puts it back, and
    // the document is gone from disk the way losing the phone leaves it.
    fs::create_dir_all(&folder).unwrap();
    fs::write(&snapshot, &bytes).unwrap();
    fs::remove_file(root.join(&path)).unwrap();

    assert!(
        a.apply_remote().unwrap().is_empty(),
        "a retired Device's folder was trusted again"
    );
    assert!(!root.join(&path).exists(), "the ghost document came back");

    // And it is still refused by a Device opening the Vault afresh.
    let mut again = open(&root, &da);
    assert!(
        again.apply_remote().unwrap().is_empty(),
        "the retirement did not persist"
    );
}

/// A paired Device whose clock runs ahead stamps its snapshots in this
/// Device's future (P2P keeps the sender's mtime). A save made through the app
/// is the user's newest text all the same: it must not be mistaken for a stale
/// copy and replaced by the older merged text. On Android this read as typing
/// that vanished, then a reload from disk with the caret at the start.
#[test]
fn a_save_survives_a_snapshot_from_a_clock_that_runs_ahead() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let a = open(&root, &tmp.path().join("devA"));
    let summary = {
        let mut a = a;
        let s = a
            .create(DocType::Note, "Skew", &Map::new(), "First.")
            .unwrap()
            .summary;
        // A edits once more so it has a published snapshot of its own.
        let text = a.read(&s.id).unwrap().text;
        a.write(&s.id, &text.replace("First.", "First, from A."))
            .unwrap();
        s
    };
    let (id, file) = (summary.id, root.join(&summary.path));

    let mut b = open(&root, &tmp.path().join("devB"));
    b.apply_remote().unwrap();
    // A's snapshots carry A's clock, a minute ahead of B's.
    let ahead = std::time::SystemTime::now() + std::time::Duration::from_secs(60);
    let sync_dir = root.join(engine::vault::HIDDEN_DIR).join("sync");
    for dev in fs::read_dir(&sync_dir).unwrap().flatten() {
        let snap = dev.path().join(format!("{id}.loro"));
        if dev.file_name().to_string_lossy() != b.device_id().unwrap() && snap.is_file() {
            fs::File::options()
                .write(true)
                .open(&snap)
                .unwrap()
                .set_modified(ahead)
                .unwrap();
        }
    }

    let before = b.read(&id).unwrap().text;
    let typed = before.replace("First, from A.", "First, from A. Then B typed this.");
    let saved = b.write(&id, &typed).unwrap();
    assert!(saved.text.contains("Then B typed this."), "{}", saved.text);
    assert!(
        fs::read_to_string(&file)
            .unwrap()
            .contains("Then B typed this."),
        "the save was replaced by the older merged text"
    );
    // A second save in the same window, with the CRDT now a step behind again.
    let more = typed.replace("typed this.", "typed this, and more.");
    b.write(&id, &more).unwrap();
    assert!(fs::read_to_string(&file).unwrap().contains("and more."));
}

/// Pairing stamps a received snapshot with the sender's clock, which may run
/// up to a day ahead of this one. An edit made in Obsidian after the snapshot
/// arrived is the user's newest text all the same: it must be folded in, not
/// mistaken for a stale copy and overwritten (#83).
#[test]
fn an_obsidian_edit_survives_a_snapshot_stamped_a_day_ahead() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let summary = {
        let mut a = open(&root, &tmp.path().join("devA"));
        a.create(DocType::Note, "Skew", &Map::new(), "First.")
            .unwrap()
            .summary
    };
    let (id, file) = (summary.id, root.join(&summary.path));
    let mut b = open(&root, &tmp.path().join("devB"));
    b.apply_remote().unwrap();

    // A's snapshot arrives stamped as far ahead as Pairing lets it.
    let ahead = std::time::SystemTime::now() + std::time::Duration::from_secs(24 * 60 * 60);
    let sync_dir = root.join(engine::vault::HIDDEN_DIR).join("sync");
    for dev in fs::read_dir(&sync_dir).unwrap().flatten() {
        let snap = dev.path().join(format!("{id}.loro"));
        if dev.file_name().to_string_lossy() != b.device_id().unwrap() && snap.is_file() {
            fs::File::options()
                .write(true)
                .open(&snap)
                .unwrap()
                .set_modified(ahead)
                .unwrap();
        }
    }
    std::thread::sleep(std::time::Duration::from_millis(20));

    let edited = fs::read_to_string(&file)
        .unwrap()
        .replace("First.", "First. Edited in Obsidian.");
    fs::write(&file, &edited).unwrap();
    b.index_file(&summary.path).unwrap();
    assert_eq!(
        fs::read_to_string(&file).unwrap(),
        edited,
        "the Obsidian edit was overwritten"
    );
    assert!(b.read(&id).unwrap().text.contains("Edited in Obsidian."));
}

// ---- An index behind the files (a power cut loses its last commits) ----------

/// Device A holds "Alpha" on file and in its index, B has it too. Then, with
/// A's index put back afterwards as a power cut would leave it: Alpha is
/// renamed to Beta, and another Note is made under the file name it had.
/// `on_b` is what B does to Alpha, before or after it hears of the rename.
struct Behind {
    _tmp: tempfile::TempDir,
    a: Vault,
    id: String,
    old: std::path::PathBuf,
}

const OTHER: &str = "Another Note altogether.\n";

fn index_behind_a_reused_name(b_hears_of_it: bool, on_b: impl FnOnce(&mut Vault, &str)) -> Behind {
    index_behind_a_name_reused_by(OTHER.as_bytes(), b_hears_of_it, on_b)
}

fn index_behind_a_name_reused_by(
    other: &[u8],
    b_hears_of_it: bool,
    on_b: impl FnOnce(&mut Vault, &str),
) -> Behind {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let (da, db) = (tmp.path().join("devA"), tmp.path().join("devB"));
    let mut a = open(&root, &da);
    let doc = a
        .create(DocType::Note, "Alpha", &Map::new(), "Alpha's words.")
        .unwrap();
    let id = doc.summary.id.clone();
    let old = root.join(&doc.summary.path);
    let mut b = open(&root, &db);
    drop(a);
    let index = engine::vault::local_dir_for(&da, &root).join("index.sqlite");
    let before = fs::read(&index).unwrap();

    let mut a = open(&root, &da);
    if !b_hears_of_it {
        on_b(&mut b, &id);
        // What B did to the shared file has not reached A, only its snapshot.
        fs::write(&old, &doc.text).unwrap();
        a.rename(&id, "Beta").unwrap();
    } else {
        a.rename(&id, "Beta").unwrap();
        b.scan().unwrap();
        on_b(&mut b, &id);
    }
    drop(a);
    fs::write(&old, other).unwrap();
    for f in ["index.sqlite-wal", "index.sqlite-shm"] {
        let _ = fs::remove_file(index.with_file_name(f));
    }
    fs::write(&index, before).unwrap();
    Behind {
        a: open(&root, &da),
        _tmp: tmp,
        id,
        old,
    }
}

impl Behind {
    /// The other Note is its own document, its words untouched.
    fn assert_other_untouched(&self) {
        let text = fs::read_to_string(&self.old).expect("the other Note's file is gone");
        assert!(text.ends_with(OTHER), "{text}");
        assert!(!text.contains(&self.id), "it took the renamed Note's id");
    }
}

#[test]
fn a_renamed_note_keeps_its_id_when_the_index_missed_the_rename() {
    let v = index_behind_a_reused_name(true, |_, _| {});
    let d =
        v.a.get(&v.id)
            .unwrap()
            .expect("the renamed Note lost its id");
    assert_eq!(d.title, "Beta");
    assert!(v.a.read(&v.id).unwrap().text.contains("Alpha's words."));
    v.assert_other_untouched();
}

#[test]
fn a_remote_edit_never_lands_in_a_file_that_took_the_old_name() {
    for b_hears_of_it in [true, false] {
        let mut v = index_behind_a_reused_name(b_hears_of_it, |b, id| {
            let text = b.read(id).unwrap().text;
            b.write(id, &format!("{text}B's line.\n")).unwrap();
        });
        v.assert_other_untouched();
        v.a.scan().unwrap();
        v.assert_other_untouched();
        let text = v.a.read(&v.id).unwrap().text;
        assert!(
            text.contains("Alpha's words.") && text.contains("B's line."),
            "B heard of the rename: {b_hears_of_it}\n{text}"
        );
    }
}

#[test]
fn a_remote_delete_never_removes_a_file_that_took_the_old_name() {
    for b_hears_of_it in [true, false] {
        let v = index_behind_a_reused_name(b_hears_of_it, |b, id| b.delete(id).unwrap());
        v.assert_other_untouched();
        // The Note B deleted is the one that goes.
        assert!(
            v.a.get(&v.id).unwrap().is_none(),
            "B heard of the rename: {b_hears_of_it}"
        );
        assert!(!v.old.with_file_name("beta.md").exists());
    }
}

/// The renamed Note was edited here after B's edit arrived: the change waits
/// for the walk to find the Note, and both sides' words are kept.
#[test]
fn a_remote_edit_and_a_later_one_here_both_reach_a_note_whose_old_name_was_taken() {
    let mut v = edited_on_b();
    let beta = v.file.with_file_name("beta.md");
    fs::write(&beta, v.text.replace("Alpha's", "A's own")).unwrap();
    fs::write(&v.file, OTHER).unwrap();
    v.a.apply_remote().unwrap();
    assert!(v.a.changes_waiting());
    v.a.scan().unwrap();
    assert!(!v.a.changes_waiting());
    let d = v.a.read(&v.id).unwrap();
    assert_eq!(d.summary.path, "Notes/beta.md");
    assert!(
        d.text.contains("A's own words.") && d.text.contains("B's line."),
        "{}",
        d.text
    );
    let other = fs::read_to_string(&v.file).unwrap();
    assert!(
        other.ends_with(OTHER) && !other.contains(&v.id),
        "it took the renamed Note's id or words:\n{other}"
    );
}

/// Files that cannot say which document they are: YAML that does not parse,
/// an `id` holding nothing usable, bytes that are not UTF-8.
const UNIDENTIFIED: [&[u8]; 4] = [
    b"---\ntitle: [unclosed\n---\nAnother Note.\n",
    b"---\nid:\n---\nAnother Note.\n",
    b"---\nid: []\n---\nAnother Note.\n",
    b"Another Note, in Latin-1: \xe9t\xe9.\n",
];

#[test]
fn a_remote_edit_never_lands_in_a_file_that_cannot_say_what_it_is() {
    for other in UNIDENTIFIED {
        for b_hears_of_it in [true, false] {
            let case = format!(
                "{:?}, B heard of the rename: {b_hears_of_it}",
                String::from_utf8_lossy(other)
            );
            let mut v = index_behind_a_name_reused_by(other, b_hears_of_it, |b, id| {
                let text = b.read(id).unwrap().text;
                b.write(id, &format!("{text}B's line.\n")).unwrap();
            });
            assert_eq!(fs::read(&v.old).unwrap(), other, "{case}");
            v.a.scan().unwrap();
            assert_eq!(fs::read(&v.old).unwrap(), other, "{case}");
            // B's edit reached the Note it was made to, under its new name.
            let d = v.a.read(&v.id).expect(&case);
            assert_eq!(d.summary.title, "Beta", "{case}");
            assert!(
                d.text.contains("Alpha's words.") && d.text.contains("B's line."),
                "{case}\n{}",
                d.text
            );
        }
    }
}

#[test]
fn a_remote_delete_never_removes_a_file_that_cannot_say_what_it_is() {
    for other in UNIDENTIFIED {
        let v = index_behind_a_name_reused_by(other, true, |b, id| b.delete(id).unwrap());
        let case = String::from_utf8_lossy(other);
        assert_eq!(fs::read(&v.old).ok().as_deref(), Some(other), "{case}");
        // The Note B deleted is the one that goes.
        assert!(v.a.get(&v.id).unwrap().is_none(), "{case}");
    }
}

/// A Note both Devices hold, edited by B. The shared file is as A left it:
/// only B's snapshot has reached A.
struct Edited {
    _tmp: tempfile::TempDir,
    a: Vault,
    b: Vault,
    id: String,
    file: std::path::PathBuf,
    text: String,
}

fn edited_on_b() -> Edited {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let mut a = open(&root, &tmp.path().join("devA"));
    let doc = a
        .create(DocType::Note, "Alpha", &Map::new(), "Alpha's words.")
        .unwrap();
    let (id, file) = (doc.summary.id.clone(), root.join(&doc.summary.path));
    let mut b = open(&root, &tmp.path().join("devB"));
    let text = b.read(&id).unwrap().text;
    b.write(&id, &format!("{text}B's line.\n")).unwrap();
    fs::write(&file, &text).unwrap();
    Edited {
        _tmp: tmp,
        a,
        b,
        id,
        file,
        text,
    }
}

/// The file is the Note after all, its YAML broken by hand. B's edit waits,
/// and once the YAML is mended both sides' words are there, on both Devices.
#[test]
fn a_remote_edit_waits_for_a_note_whose_yaml_is_broken() {
    let mut v = edited_on_b();
    let mended = v.text.replace("Alpha's words.", "Alpha's words, mended.");
    let broken = mended.replacen("---\n", "---\ntitle: [unclosed\n", 1);
    fs::write(&v.file, &broken).unwrap();
    v.a.scan().unwrap();
    v.a.apply_remote().unwrap();
    assert_eq!(fs::read_to_string(&v.file).unwrap(), broken);
    assert!(v.a.changes_waiting());

    fs::write(&v.file, &mended).unwrap();
    v.a.scan().unwrap();
    assert!(!v.a.changes_waiting());
    let on_a = v.a.read(&v.id).unwrap().text;
    assert!(
        on_a.contains("Alpha's words, mended.") && on_a.contains("B's line."),
        "{on_a}"
    );
    v.b.apply_remote().unwrap();
    assert_eq!(v.b.read(&v.id).unwrap().text, on_a);
}

/// The same, with everything done to the file while the app was closed.
#[test]
fn a_waiting_edit_survives_a_restart() {
    let v = edited_on_b();
    let Edited { _tmp: tmp, a, .. } = v;
    let (root, data) = (tmp.path().join("vault"), tmp.path().join("devA"));
    let mended = v.text.replace("Alpha's words.", "Alpha's words, mended.");
    drop(a);
    fs::write(
        &v.file,
        mended.replacen("---\n", "---\ntitle: [unclosed\n", 1),
    )
    .unwrap();
    assert!(open(&root, &data).changes_waiting());
    fs::write(&v.file, &mended).unwrap();
    let a = open(&root, &data);
    assert!(!a.changes_waiting());
    let text = a.read(&v.id).unwrap().text;
    assert!(
        text.contains("Alpha's words, mended.") && text.contains("B's line."),
        "{text}"
    );
}

/// The sync folder is out of reach for a moment (a drive unplugged, the
/// provider restarting): what waited is still known to be waiting.
#[test]
fn a_change_still_waits_after_the_sync_folder_was_out_of_reach() {
    let mut v = edited_on_b();
    let mended = v.text.replace("Alpha's words.", "Alpha's words, mended.");
    let broken = mended.replacen("---\n", "---\ntitle: [unclosed\n", 1);
    fs::write(&v.file, broken).unwrap();
    v.a.scan().unwrap();
    assert!(v.a.changes_waiting());

    let sync = v._tmp.path().join("vault/.bible-study/sync");
    let away = v._tmp.path().join("away");
    fs::rename(&sync, &away).unwrap();
    v.a.apply_remote().unwrap();
    assert!(v.a.changes_waiting());

    fs::rename(&away, &sync).unwrap();
    fs::write(&v.file, &mended).unwrap();
    v.a.apply_remote().unwrap();
    assert!(!v.a.changes_waiting());
    let text = v.a.read(&v.id).unwrap().text;
    assert!(
        text.contains("Alpha's words, mended.") && text.contains("B's line."),
        "{text}"
    );
}

/// iCloud evicts the waiting snapshot during one import: the change still
/// waits, and an edit made here before it comes back is kept with it.
#[test]
fn a_change_still_waits_while_its_snapshot_is_evicted() {
    let mut v = edited_on_b();
    let mended = v.text.replace("Alpha's words.", "Alpha's words, mended.");
    let broken = mended.replacen("---\n", "---\ntitle: [unclosed\n", 1);
    fs::write(&v.file, broken).unwrap();
    v.a.scan().unwrap();
    assert!(v.a.changes_waiting());

    let snapshot = v
        ._tmp
        .path()
        .join("vault/.bible-study/sync")
        .join(v.b.device_id().unwrap())
        .join(format!("{}.loro", v.id));
    let evicted = engine::cloud::placeholder_of(&snapshot).unwrap();
    fs::rename(&snapshot, &evicted).unwrap();
    v.a.apply_remote().unwrap();
    assert!(v.a.changes_waiting());

    fs::rename(&evicted, &snapshot).unwrap();
    fs::write(&v.file, &mended).unwrap();
    v.a.scan().unwrap();
    assert!(!v.a.changes_waiting());
    let text = v.a.read(&v.id).unwrap().text;
    assert!(
        text.contains("Alpha's words, mended.") && text.contains("B's line."),
        "{text}"
    );
}

/// A path the walk would never index is refused as the place of a document,
/// also when a change is tried again: a file in a hidden folder stays out.
#[test]
fn a_change_never_waits_for_a_file_in_a_hidden_folder() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(root.join(".trash")).unwrap();
    let mut a = open(&root, &tmp.path().join("devA"));
    let mut b = open(&root, &tmp.path().join("devB"));
    let doc = b
        .create(DocType::Note, "Alpha", &Map::new(), "Alpha's words.")
        .unwrap();
    let id = doc.summary.id;
    fs::remove_file(root.join(&doc.summary.path)).unwrap();
    let hidden = root.join(".trash/x.md");
    let broken = doc.text.replacen("---\n", "---\ntitle: [unclosed\n", 1);
    fs::write(&hidden, broken).unwrap();
    // Refused, but recorded as where the document is; then B edits it again.
    for _ in 0..2 {
        forge_path(&root, &b, &id, ".trash/x.md");
        a.apply_remote().unwrap();
    }
    assert!(!a.changes_waiting());
    fs::write(&hidden, &doc.text).unwrap();
    a.apply_remote().unwrap();
    assert!(a.get(&id).unwrap().is_none(), "a hidden file was indexed");
    assert_eq!(fs::read_to_string(&hidden).unwrap(), doc.text);
}

/// The provider replaces the broken file with B's own: B's edit is in the file
/// and in the waiting snapshot, and lands once.
#[test]
fn a_waiting_edit_the_provider_already_delivered_lands_once() {
    for watcher_first in [true, false] {
        let mut v = edited_on_b();
        let broken = v.text.replacen("---\n", "---\ntitle: [unclosed\n", 1);
        fs::write(&v.file, &broken).unwrap();
        v.a.scan().unwrap();
        assert!(v.a.changes_waiting());
        let from_b = format!("{}B's line.\n", v.text);
        fs::write(&v.file, &from_b).unwrap();
        if watcher_first {
            v.a.index_file("Notes/alpha.md").unwrap();
        }
        v.a.apply_remote().unwrap();
        assert_eq!(fs::read_to_string(&v.file).unwrap(), from_b);
        assert_eq!(v.a.read(&v.id).unwrap().text, from_b);
    }
}

/// The same under a new name given here: the name is kept.
#[test]
fn a_rename_here_is_kept_when_the_file_already_holds_the_waiting_edit() {
    let mut v = edited_on_b();
    let from_b = format!("{}B's line.\n", v.text);
    fs::write(&v.file, UNIDENTIFIED[0]).unwrap();
    let beta = v.file.with_file_name("beta.md");
    fs::write(&beta, &from_b).unwrap();
    v.a.scan().unwrap();
    assert!(!v.a.changes_waiting());
    assert_eq!(v.a.get(&v.id).unwrap().unwrap().path, "Notes/beta.md");
    assert_eq!(fs::read_to_string(&beta).unwrap(), from_b);
    assert_eq!(fs::read(&v.file).unwrap(), UNIDENTIFIED[0]);
}

/// A file that cannot be read for now (a lock, permissions) is neither
/// overwritten nor deleted, and the change lands once it can be, though the
/// file itself has not moved since.
#[cfg(unix)]
#[test]
fn a_remote_change_waits_for_a_file_that_cannot_be_read() {
    use std::os::unix::fs::PermissionsExt;
    let allow = |f: &std::path::Path, mode| {
        fs::set_permissions(f, fs::Permissions::from_mode(mode)).unwrap()
    };
    for delete in [false, true] {
        let mut v = edited_on_b();
        if delete {
            v.b.delete(&v.id).unwrap();
            fs::write(&v.file, &v.text).unwrap();
        }
        allow(&v.file, 0o000);
        if fs::read(&v.file).is_ok() {
            // Root reads everything: nothing to test as root.
            return;
        }
        v.a.apply_remote().unwrap();
        allow(&v.file, 0o644);
        assert_eq!(fs::read_to_string(&v.file).unwrap(), v.text);

        if delete {
            v.a.apply_remote().unwrap();
            assert!(!v.file.exists());
            assert!(v.a.get(&v.id).unwrap().is_none());
            continue;
        }
        // A save made here before the change lands does not undo it.
        v.a.write(&v.id, &v.text.replace("Alpha's", "A's own"))
            .unwrap();
        v.a.apply_remote().unwrap();
        let text = v.a.read(&v.id).unwrap().text;
        assert!(
            text.contains("A's own words.") && text.contains("B's line."),
            "{text}"
        );
    }
}

/// The file can be read but not replaced or removed for now (another program
/// holds it, a read-only folder): the change waits, and an edit made in the
/// file meanwhile is kept with it.
#[cfg(unix)]
#[test]
fn a_remote_change_waits_for_a_file_that_cannot_be_written() {
    use std::os::unix::fs::PermissionsExt;
    let allow = |f: &std::path::Path, mode| {
        fs::set_permissions(f, fs::Permissions::from_mode(mode)).unwrap()
    };
    for delete in [false, true] {
        let mut v = edited_on_b();
        if delete {
            v.b.delete(&v.id).unwrap();
            fs::write(&v.file, &v.text).unwrap();
        }
        let folder = v.file.parent().unwrap().to_path_buf();
        allow(&folder, 0o555);
        if fs::write(folder.join("probe"), "").is_ok() {
            // Root writes everywhere: nothing to test as root.
            return;
        }
        let applied = v.a.apply_remote();
        allow(&folder, 0o755);
        applied.unwrap();
        assert!(v.a.changes_waiting());
        assert_eq!(fs::read_to_string(&v.file).unwrap(), v.text);

        fs::write(&v.file, v.text.replace("Alpha's", "A's own")).unwrap();
        v.a.apply_remote().unwrap();
        assert!(!v.a.changes_waiting());
        if delete {
            assert!(!v.file.exists());
            continue;
        }
        let text = v.a.read(&v.id).unwrap().text;
        assert!(
            text.contains("A's own words.") && text.contains("B's line."),
            "{text}"
        );
    }
}

/// While B's change waits, its snapshot says nothing about how fresh A's file
/// is: an edit made here before that snapshot arrived is kept.
#[test]
fn an_edit_made_here_survives_while_a_newer_remote_change_waits() {
    let mut v = edited_on_b();
    let beta = v.file.with_file_name("beta.md");
    fs::write(&beta, v.text.replace("Alpha's", "A's own")).unwrap();
    fs::File::options()
        .write(true)
        .open(&beta)
        .unwrap()
        .set_modified(std::time::SystemTime::now() - std::time::Duration::from_secs(60))
        .unwrap();
    fs::write(&v.file, UNIDENTIFIED[0]).unwrap();
    v.a.scan().unwrap();
    assert_eq!(fs::read(&v.file).unwrap(), UNIDENTIFIED[0]);
    let text = v.a.read(&v.id).unwrap().text;
    assert!(
        text.contains("A's own words.") && text.contains("B's line."),
        "{text}"
    );
}

/// A Note whose file never took an `id` is known by its path, and the file at
/// that path is that Note: another Device's edit and delete of it apply.
#[test]
fn remote_changes_reach_a_note_that_has_no_id_in_its_file() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(root.join("Notes")).unwrap();
    let file = root.join("Notes/alpha.md");
    let text = "---\ntitle: [unclosed\n---\nAlpha's words.\n";
    fs::write(&file, text).unwrap();
    let mut a = open(&root, &tmp.path().join("devA"));
    let id = a.get_by_path("Notes/alpha.md").unwrap().unwrap().id;
    let mut b = open(&root, &tmp.path().join("devB"));
    fs::write(&file, format!("{text}B's line.\n")).unwrap();
    b.index_file("Notes/alpha.md").unwrap();
    fs::write(&file, text).unwrap();

    a.apply_remote().unwrap();
    assert!(!a.changes_waiting());
    assert_eq!(
        fs::read_to_string(&file).unwrap(),
        format!("{text}B's line.\n")
    );
    b.delete(&id).unwrap();
    fs::write(&file, format!("{text}B's line.\n")).unwrap();
    a.apply_remote().unwrap();
    assert!(!file.exists());
}

/// A file that is gone is not one that cannot be identified: an edit from
/// another Device puts the Note back, a delete drops it from the index.
#[test]
fn remote_changes_apply_when_the_file_is_already_gone() {
    let mut v = edited_on_b();
    fs::remove_file(&v.file).unwrap();
    v.a.apply_remote().unwrap();
    assert!(fs::read_to_string(&v.file).unwrap().contains("B's line."));
    v.b.delete(&v.id).unwrap();
    v.a.apply_remote().unwrap();
    assert!(v.a.get(&v.id).unwrap().is_none());
}

// ---- Paths that differ only by case ------------------------------------------

/// B holds the Note at `Alpha.md`, A's index says `alpha.md`, and on A both
/// name one file, holding `on_a` (the Note's own text when `None`). A hard
/// link stands in for a case-insensitive disk.
#[cfg(unix)]
fn case_only_rename(on_a: Option<&[u8]>) -> (Edited, std::path::PathBuf) {
    let v = edited_on_b();
    let upper = v.file.with_file_name("Alpha.md");
    let mut v = v;
    fs::rename(&v.file, &upper).unwrap();
    fs::write(&upper, format!("{}B's line.\n", v.text)).unwrap();
    v.b.scan().unwrap();
    assert_eq!(v.b.get(&v.id).unwrap().unwrap().path, "Notes/Alpha.md");
    fs::remove_file(&upper).unwrap();
    fs::write(&v.file, on_a.unwrap_or(v.text.as_bytes())).unwrap();
    fs::hard_link(&v.file, &upper).unwrap();
    (v, upper)
}

#[cfg(unix)]
#[test]
fn a_path_that_differs_by_case_never_overwrites_another_file() {
    let named: &[u8] = b"---\nid: 01OTHER\n---\nAnother Note.\n";
    for other in [OTHER.as_bytes(), named].into_iter().chain(UNIDENTIFIED) {
        let (mut v, upper) = case_only_rename(Some(other));
        v.a.apply_remote().unwrap();
        let case = String::from_utf8_lossy(other);
        assert_eq!(fs::read(&v.file).unwrap(), other, "{case}");
        assert_eq!(fs::read(&upper).unwrap(), other, "{case}");
    }
}

#[cfg(unix)]
#[test]
fn a_rename_that_only_changes_case_still_applies() {
    let (mut v, upper) = case_only_rename(None);
    v.a.apply_remote().unwrap();
    assert!(!v.a.changes_waiting());
    assert_eq!(v.a.get(&v.id).unwrap().unwrap().path, "Notes/Alpha.md");
    assert!(fs::read_to_string(&upper).unwrap().contains("B's line."));
}
/// Mirror the snapshots one Vault folder holds into another, every Device's,
/// as Pairing does. The receiver's own folder is its own to write.
fn mirror(from: &std::path::Path, to: &std::path::Path, receiver: &Vault) {
    let sync = std::path::Path::new(engine::vault::HIDDEN_DIR).join("sync");
    for dev in fs::read_dir(from.join(&sync)).unwrap().flatten() {
        if !dev.path().is_dir() || dev.file_name().to_str() == receiver.device_id() {
            continue;
        }
        let dir = to.join(&sync).join(dev.file_name());
        fs::create_dir_all(&dir).unwrap();
        for f in fs::read_dir(dev.path()).unwrap().flatten() {
            fs::copy(f.path(), dir.join(f.file_name())).unwrap();
        }
    }
}

/// Three Devices, each with a Vault folder of its own, as Pairing leaves them.
struct Three {
    tmp: tempfile::TempDir,
    vaults: [Vault; 3],
}

impl Three {
    fn new() -> Self {
        let tmp = tempfile::tempdir().unwrap();
        let vaults = [0, 1, 2].map(|i| {
            let root = tmp.path().join(format!("vault{i}"));
            fs::create_dir_all(&root).unwrap();
            open(&root, &tmp.path().join(format!("data{i}")))
        });
        Three { tmp, vaults }
    }

    fn root(&self, i: usize) -> std::path::PathBuf {
        self.tmp.path().join(format!("vault{i}"))
    }

    /// A Note made on the first Device.
    fn note(&mut self, title: &str) -> engine::index::DocSummary {
        self.vaults[0]
            .create(DocType::Note, title, &Map::new(), "Base line.")
            .unwrap()
            .summary
    }

    fn mirror(&self, from: usize, to: usize) {
        mirror(&self.root(from), &self.root(to), &self.vaults[to]);
    }

    /// The first Device's snapshots reach the other two, which merge them.
    fn share(&mut self) {
        for i in [1, 2] {
            self.mirror(0, i);
            self.vaults[i].apply_remote().unwrap();
        }
    }

    /// Both other Devices' snapshots are there before the first merges once.
    fn merge_together(&mut self) -> Vec<engine::index::DocSummary> {
        self.mirror(1, 0);
        self.mirror(2, 0);
        self.vaults[0].apply_remote().unwrap()
    }

    fn append(&mut self, i: usize, id: &str, line: &str) {
        let base = self.text(i, id);
        self.vaults[i]
            .write(id, &format!("{base}{line}\n"))
            .unwrap();
    }

    fn text(&self, i: usize, id: &str) -> String {
        self.vaults[i].read(id).unwrap().text
    }
}

/// #295: only the first Device's snapshot reached the file; saving that text
/// back then removed the second Device's edit everywhere.
#[test]
fn edits_from_two_other_devices_arriving_together_are_both_kept() {
    let mut t = Three::new();
    let id = t.note("Shared").id;
    t.share();
    t.append(1, &id, "B line.");
    t.append(2, &id, "C line.");

    let changed = t.merge_together();
    assert_eq!(changed.len(), 1, "one document changed, reported once");
    let merged = t.text(0, &id);
    assert!(
        merged.contains("B line.") && merged.contains("C line."),
        "an edit was lost: {merged}"
    );

    // And nobody loses their own words when the merge comes back.
    t.share();
    assert_eq!(t.text(1, &id), merged);
    assert_eq!(t.text(2, &id), merged);
}

/// #295: this Device's own last save, newer on disk than both snapshots, is
/// still recognised as such and not folded back in over the second one.
#[test]
fn edits_arriving_together_survive_a_file_saved_after_them() {
    let mut t = Three::new();
    let note = t.note("Shared");
    t.share();
    t.append(1, &note.id, "B line.");
    t.append(2, &note.id, "C line.");
    let later = std::time::SystemTime::now() + std::time::Duration::from_secs(5);
    fs::File::options()
        .write(true)
        .open(t.root(0).join(&note.path))
        .unwrap()
        .set_modified(later)
        .unwrap();

    t.merge_together();
    let merged = t.text(0, &note.id);
    assert!(
        merged.contains("B line.") && merged.contains("C line."),
        "an edit was lost: {merged}"
    );
}

/// #295: a rename or a delete counts whichever Device's snapshot is read
/// last. That order is the folder's, so each is made once on either Device,
/// with the other one editing.
#[test]
fn a_rename_or_delete_arriving_with_another_devices_edit_is_kept() {
    let mut t = Three::new();
    let made: Vec<_> = [(1, 2), (2, 1)]
        .into_iter()
        .map(|(by, editor)| {
            let renamed = t.note(&format!("Old name {by}"));
            let deleted = t.note(&format!("Doomed {by}"));
            (by, editor, renamed, deleted)
        })
        .collect();
    t.share();
    for (by, editor, renamed, deleted) in &made {
        t.vaults[*by]
            .rename(&renamed.id, &format!("New name {by}"))
            .unwrap();
        t.vaults[*by].delete(&deleted.id).unwrap();
        t.append(*editor, &renamed.id, "Edited.");
        t.append(*editor, &deleted.id, "Edited.");
    }

    t.merge_together();
    for (by, _, renamed, deleted) in &made {
        let here = t.vaults[0].get(&renamed.id).unwrap().unwrap();
        assert_eq!(here.path, format!("Notes/new name {by}.md"));
        assert!(!t.root(0).join(&renamed.path).exists());
        assert!(t.text(0, &renamed.id).contains("Edited."));
        assert!(
            t.vaults[0].get(&deleted.id).unwrap().is_none(),
            "a Note deleted on Device {by} came back"
        );
        assert!(!t.root(0).join(&deleted.path).exists());
    }
}

/// Every Device's snapshots reach every other, until nothing more changes.
fn converge(t: &mut Three) {
    for _ in 0..2 {
        for to in 0..3 {
            for from in (0..3).filter(|f| *f != to) {
                t.mirror(from, to);
            }
            t.vaults[to].apply_remote().unwrap();
        }
    }
}

/// Two Places made on the first Device and shared: the one to keep, and the
/// one a Merge removes.
fn two_places(t: &mut Three, n: usize) -> (engine::index::DocSummary, engine::index::DocSummary) {
    let mut place = |title: &str| {
        t.vaults[0]
            .create(DocType::Place, title, &Map::new(), "Base line.")
            .unwrap()
            .summary
    };
    (place(&format!("Kept {n}")), place(&format!("Removed {n}")))
}

/// #492 (ADR 0032): a Merge means the removed page's words to stay. An edit
/// another Device made to it meanwhile brings it back, with the edit, on
/// every Device, whichever snapshot is read first; the kept page is left as
/// the Merge wrote it.
#[test]
fn a_page_merged_away_while_another_device_edits_it_comes_back_with_the_edit() {
    let mut t = Three::new();
    let made: Vec<_> = [(1, 2), (2, 1)]
        .into_iter()
        .map(|(by, editor)| (by, editor, two_places(&mut t, by)))
        .collect();
    t.share();
    let mut kept_after = Vec::new();
    for (by, editor, (keep, other)) in &made {
        t.vaults[*by]
            .merge_places(&keep.id, &other.id, &Default::default())
            .unwrap();
        kept_after.push(t.text(*by, &keep.id));
        t.append(*editor, &other.id, "Edited.");
    }

    t.merge_together();
    for ((by, _, (keep, other)), kept_text) in made.iter().zip(&kept_after) {
        let back = t.vaults[0].get(&other.id).unwrap();
        assert!(
            back.is_some(),
            "the page merged away on Device {by} stayed gone"
        );
        assert!(t.text(0, &other.id).contains("Edited."));
        assert_eq!(&t.text(0, &keep.id), kept_text);
    }
    converge(&mut t);
    for i in 0..3 {
        for ((by, _, (keep, other)), kept_text) in made.iter().zip(&kept_after) {
            assert!(
                t.root(i).join(&other.path).exists(),
                "Device {i} lost the page merged away on Device {by}"
            );
            assert!(t.text(i, &other.id).contains("Edited."), "Device {i}");
            assert_eq!(&t.text(i, &keep.id), kept_text, "Device {i}");
        }
    }
}

/// #486: a page brought back that way shares the kept page's names and ID,
/// so the Device that merged lists the two as likely duplicates again, with
/// no record of its own.
#[test]
fn a_page_brought_back_after_a_merge_is_listed_as_a_likely_duplicate() {
    let mut t = Three::new();
    let mut place = |title: &str| {
        let mut fields = Map::new();
        fields.insert("bible_place".into(), "ae41ab4".into());
        t.vaults[0]
            .create(DocType::Place, title, &fields, "Base line.")
            .unwrap()
            .summary
    };
    let (keep, other) = (place("Antioch"), place("Antioch on the Orontes"));
    t.share();
    t.vaults[1]
        .merge_places(&keep.id, &other.id, &Default::default())
        .unwrap();
    assert!(t.vaults[1].place_duplicates().unwrap().is_empty());
    t.append(2, &other.id, "Edited.");

    t.mirror(2, 1);
    t.vaults[1].apply_remote().unwrap();
    let pairs = t.vaults[1].place_duplicates().unwrap();
    let ids: Vec<_> = pairs
        .iter()
        .map(|p| (p.a.id.as_str(), p.b.id.as_str()))
        .collect();
    assert_eq!(ids, [(keep.id.as_str(), other.id.as_str())]);
}

/// #492: the same, one Device at a time: the editor reads the Merge after its
/// edit, and the merging Device reads the edit after its Merge.
#[test]
fn a_merge_and_an_edit_of_the_removed_page_meet_in_either_order() {
    let mut t = Three::new();
    let (keep, other) = two_places(&mut t, 0);
    t.share();
    t.vaults[1]
        .merge_places(&keep.id, &other.id, &Default::default())
        .unwrap();
    let kept_text = t.text(1, &keep.id);
    t.append(2, &other.id, "Edited.");

    t.mirror(1, 2);
    t.vaults[2].apply_remote().unwrap();
    assert!(t.text(2, &other.id).contains("Edited."));
    assert!(t.root(2).join(&other.path).exists());
    assert_eq!(t.text(2, &keep.id), kept_text);

    t.mirror(2, 1);
    t.vaults[1].apply_remote().unwrap();
    assert!(t.text(1, &other.id).contains("Edited."));
    assert!(t.root(1).join(&other.path).exists());
    assert_eq!(t.text(1, &keep.id), kept_text);
}

/// #492: with nobody editing the removed page, a Merge reaches the other
/// Devices as one page.
#[test]
fn a_merge_reaches_the_other_devices_as_one_page() {
    let mut t = Three::new();
    let (keep, other) = two_places(&mut t, 0);
    t.share();
    t.vaults[1]
        .merge_places(&keep.id, &other.id, &Default::default())
        .unwrap();
    let kept_text = t.text(1, &keep.id);
    converge(&mut t);
    for i in 0..3 {
        assert!(t.vaults[i].get(&other.id).unwrap().is_none(), "Device {i}");
        assert!(!t.root(i).join(&other.path).exists(), "Device {i}");
        assert_eq!(t.text(i, &keep.id), kept_text, "Device {i}");
    }
}

/// #485: Undo reaches a Device that has already applied the Merge: both pages
/// are back everywhere, as they were.
#[test]
fn an_undone_merge_brings_the_page_back_on_the_other_devices() {
    let mut t = Three::new();
    let (keep, other) = two_places(&mut t, 0);
    t.share();
    let before = [&keep, &other].map(|d| t.text(1, &d.id));
    let done = t.vaults[1]
        .merge_places(&keep.id, &other.id, &Default::default())
        .unwrap();
    converge(&mut t);
    assert!(t.vaults[2].get(&other.id).unwrap().is_none());
    let undone = t.vaults[1].undo_merge(&done.undo).unwrap();
    assert!(undone.skipped.is_empty() && undone.failed.is_empty());
    converge(&mut t);
    for i in 0..3 {
        assert!(t.root(i).join(&other.path).exists(), "Device {i}");
        let now = [&keep, &other].map(|d| t.text(i, &d.id));
        assert_eq!(now, before, "Device {i}");
    }
}

/// #485: Undo after another Device's edit brought the page back leaves that
/// page alone, and still puts the kept one back.
#[test]
fn undo_after_the_page_came_back_keeps_the_edit() {
    let mut t = Three::new();
    let (keep, other) = two_places(&mut t, 0);
    t.share();
    let kept = t.text(1, &keep.id);
    let done = t.vaults[1]
        .merge_places(&keep.id, &other.id, &Default::default())
        .unwrap();
    t.append(2, &other.id, "Edited.");
    converge(&mut t);
    let undone = t.vaults[1].undo_merge(&done.undo).unwrap();
    assert_eq!(undone.skipped.len(), 1);
    assert_eq!(undone.skipped[0].id, other.id);
    converge(&mut t);
    for i in 0..3 {
        assert!(t.text(i, &other.id).contains("Edited."), "Device {i}");
        assert_eq!(t.text(i, &keep.id), kept, "Device {i}");
    }
}

/// #492: an ordinary deletion still wins over an edit made meanwhile, on
/// every Device; so does one of a page a Merge's late edit brought back.
#[test]
fn a_plain_deletion_still_wins_over_an_edit_made_meanwhile() {
    let mut t = Three::new();
    let doomed = t.note("Doomed");
    let (keep, other) = two_places(&mut t, 0);
    t.share();
    t.vaults[1].delete(&doomed.id).unwrap();
    t.append(2, &doomed.id, "Edited.");
    t.vaults[1]
        .merge_places(&keep.id, &other.id, &Default::default())
        .unwrap();
    t.append(2, &other.id, "Edited.");
    converge(&mut t);
    assert!(
        t.vaults[0].get(&other.id).unwrap().is_some(),
        "not brought back"
    );

    t.vaults[1].delete(&other.id).unwrap();
    t.append(2, &other.id, "Edited again.");
    converge(&mut t);
    for i in 0..3 {
        for d in [&doomed, &other] {
            assert!(
                t.vaults[i].get(&d.id).unwrap().is_none(),
                "{} came back on Device {i}",
                d.title
            );
            assert!(!t.root(i).join(&d.path).exists(), "Device {i}");
        }
    }
}

/// #485: a plain deletion made at the same time as a Merge of the same page
/// wins, as any does: over an edit the deleting Device had made and not
/// shared yet, and over one a third Device makes meanwhile.
#[test]
fn a_plain_deletion_made_at_the_same_time_as_a_merge_still_wins() {
    for (merges, deletes, editor) in [(1, 2, 2), (2, 1, 1), (1, 2, 0), (2, 1, 0)] {
        let mut t = Three::new();
        let (keep, other) = two_places(&mut t, 0);
        t.share();
        t.append(editor, &other.id, "Edited.");
        t.vaults[merges]
            .merge_places(&keep.id, &other.id, &Default::default())
            .unwrap();
        t.vaults[deletes].delete(&other.id).unwrap();
        converge(&mut t);
        for i in 0..3 {
            assert!(
                t.vaults[i].get(&other.id).unwrap().is_none()
                    && !t.root(i).join(&other.path).exists(),
                "merged on {merges}, deleted on {deletes}, edited on {editor}: \
                 the page came back on Device {i}"
            );
        }
    }
}

/// A change that cannot land (a file where its Folder should go) waits, and
/// the others that came with it land whatever their order.
#[test]
fn a_move_that_fails_waits_and_leaves_the_other_changes_alone() {
    let mut t = Three::new();
    let moved = t.note("Moved");
    let edited: Vec<_> = (0..6).map(|i| t.note(&format!("Edited {i}"))).collect();
    t.share();
    t.vaults[1].create_folder(DocType::Note, "", "Sub").unwrap();
    let to = t.vaults[1].move_document(&moved.id, "Sub").unwrap();
    for d in &edited {
        t.append(1, &d.id, "B's line.");
    }
    let obstacle = t.root(0).join("Notes/Sub");
    fs::write(&obstacle, "in the way").unwrap();

    t.mirror(1, 0);
    t.vaults[0].apply_remote().unwrap();
    assert!(t.vaults[0].changes_waiting());
    assert_eq!(fs::read_to_string(&obstacle).unwrap(), "in the way");
    for d in &edited {
        t.append(0, &d.id, "A's line.");
        let text = t.text(0, &d.id);
        assert!(
            text.contains("A's line.") && text.contains("B's line."),
            "{text}"
        );
    }
    // The Note stays where it is, and an edit made to it here is kept.
    t.append(0, &moved.id, "A's line.");
    assert!(t.root(0).join(&moved.path).exists());

    fs::remove_file(&obstacle).unwrap();
    t.vaults[0].apply_remote().unwrap();
    assert!(!t.vaults[0].changes_waiting());
    assert_eq!(
        t.vaults[0].get(&moved.id).unwrap().unwrap().path,
        to.summary.path
    );
    assert!(!t.root(0).join(&moved.path).exists());
    assert!(t.text(0, &moved.id).contains("A's line."));
}

/// The clock moves on: what was saved before a snapshot arrived, and what
/// after, is told by the times on the files.
fn tick() {
    std::thread::sleep(std::time::Duration::from_millis(4));
}

/// A path this Device cannot use (a control character, a Folder that is a link
/// out of the Vault here) is refused, not tried for ever: the Vault opens, the
/// other changes land, and the words that came with it are in the Note.
#[cfg(unix)]
#[test]
fn a_peer_path_this_device_cannot_use_never_blocks_the_vault() {
    for path in ["Notes/a\u{1}b.md", "Notes/Out/x.md"] {
        let mut v = edited_on_b();
        let root = v._tmp.path().join("vault");
        let outside = v._tmp.path().join("outside");
        fs::create_dir_all(&outside).unwrap();
        std::os::unix::fs::symlink(&outside, root.join("Notes/Out")).unwrap();
        let other =
            v.b.create(DocType::Note, "Other", &Map::new(), "Other words.")
                .unwrap()
                .summary;
        fs::remove_file(root.join(&other.path)).unwrap();
        forge_path(&root, &v.b, &v.id, path);

        v.a.apply_remote().unwrap();
        assert!(!v.a.changes_waiting(), "{path:?}");
        assert!(v.a.get(&other.id).unwrap().is_some(), "{path:?}");
        drop(v.a);
        let mut a = open(&root, &v._tmp.path().join("devA"));
        assert_eq!(a.get(&v.id).unwrap().unwrap().path, "Notes/alpha.md");
        // Kept through a save made here, too.
        let text = a.read(&v.id).unwrap().text;
        let text = a.write(&v.id, &format!("{text}A's line.\n")).unwrap().text;
        for words in ["Forged.", "B's line.", "A's line."] {
            assert!(text.contains(words), "{path:?}: {words} lost: {text}");
        }
        assert_eq!(fs::read_dir(&outside).unwrap().count(), 0);
    }
}

/// A name this disk cannot hold (300 characters) is a path this Device cannot
/// use like any other: the other Device's words reach the Note where it is.
/// One it can hold (240) is taken, however little room it leaves beside it.
#[test]
fn a_note_renamed_to_a_very_long_name_still_receives_edits() {
    let long = "n".repeat(300);
    for (to, kept) in [
        (format!("Notes/{}.md", "n".repeat(240)), true),
        (format!("Notes/{long}.md"), false),
        (format!("Notes/{long}/x.md"), false),
    ] {
        let mut t = Three::new();
        let (note, other) = (t.note("Shared"), t.note("Other"));
        t.share();
        t.append(1, &note.id, "B's line.");
        t.append(1, &other.id, "B's line.");
        t.mirror(1, 0);
        forge_path(&t.root(0), &t.vaults[1], &note.id, &to);
        t.vaults[0].apply_remote().unwrap();

        let case = to.len();
        assert!(!t.vaults[0].changes_waiting(), "{case}");
        let path = t.vaults[0].get(&note.id).unwrap().unwrap().path;
        assert_eq!(path, if kept { to } else { note.path.clone() }, "{case}");
        t.append(0, &note.id, "A's line.");
        let text = t.text(0, &note.id);
        for words in ["Base line.", "B's line.", "A's line."] {
            assert!(text.contains(words), "{case}: {words} lost: {text}");
        }
        assert!(t.text(0, &other.id).contains("B's line."), "{case}");
        // Only the two Notes: nothing half made is left beside them.
        let files = fs::read_dir(t.root(0).join("Notes")).unwrap().count();
        assert_eq!(files, 2, "{case}");

        // The other Devices take the name that works everywhere, and nobody
        // loses a word.
        t.share();
        assert_eq!(t.text(1, &note.id), text, "{case}");
    }
}

/// A Note this Device never had, under a name its disk cannot hold, has no
/// place here. It arrives, whole, once it is given one that has.
#[test]
fn a_new_note_with_a_very_long_name_arrives_once_it_is_renamed() {
    let mut t = Three::new();
    let id = t.note("New").id;
    t.mirror(0, 1);
    forge_path(
        &t.root(1),
        &t.vaults[0],
        &id,
        &format!("Notes/{}.md", "n".repeat(300)),
    );
    t.vaults[1].apply_remote().unwrap();
    assert!(t.vaults[1].get(&id).unwrap().is_none());
    assert!(!t.vaults[1].changes_waiting());
    t.vaults[1].scan().unwrap();

    t.append(0, &id, "A's line.");
    t.mirror(0, 1);
    forge_path(&t.root(1), &t.vaults[0], &id, "Notes/short.md");
    t.vaults[1].apply_remote().unwrap();
    assert!(!t.vaults[1].changes_waiting());
    assert_eq!(
        t.vaults[1].get(&id).unwrap().unwrap().path,
        "Notes/short.md"
    );
    let text = t.text(1, &id);
    assert!(
        text.contains("Base line.") && text.contains("A's line."),
        "{text}"
    );
}

/// A Board's name is a little longer than its Composition's: one that does not
/// fit keeps the two where they are, together.
#[test]
fn a_board_is_never_left_behind_by_a_name_too_long_for_it() {
    let mut t = Three::new();
    let talk = t.vaults[0]
        .create(DocType::Composition, "Talk", &Map::new(), "The words.")
        .unwrap()
        .summary;
    let mut board = engine::canvas::Canvas::default();
    board.nodes.push(engine::canvas::Node::new(
        "n1",
        engine::canvas::NodeKind::Text,
        0,
        0,
        300,
        120,
    ));
    t.vaults[0].write_board(&talk.id, &board).unwrap();
    t.share();
    t.append(1, &talk.id, "B's line.");
    t.mirror(1, 0);
    let long = format!("Compositions/{}.md", "n".repeat(250));
    forge_path(&t.root(0), &t.vaults[1], &talk.id, &long);
    t.vaults[0].apply_remote().unwrap();

    assert!(!t.vaults[0].changes_waiting());
    assert_eq!(t.vaults[0].get(&talk.id).unwrap().unwrap().path, talk.path);
    assert!(t.text(0, &talk.id).contains("B's line."));
    let kept = t.vaults[0].read_board(&talk.id).unwrap().unwrap();
    assert_eq!(kept.nodes.len(), 1);
    assert!(t
        .root(0)
        .join(engine::canvas::board_path(&talk.path))
        .exists());
}

/// One change fails (its Verse page cannot be made). The app hears of every
/// file that was written all the same, that Note's own too: an open Note it
/// did not hear of would be saved back over the other Device's words.
#[test]
fn a_change_that_fails_never_hides_the_ones_that_landed() {
    let mut t = Three::new();
    let fails = t.note("Fails");
    let others: Vec<_> = (0..4).map(|i| t.note(&format!("Other {i}"))).collect();
    t.share();
    let page = engine::templates::scripture_path(43, None, None);
    let folder = t.root(0).join(page.split('/').next().unwrap());
    let _ = fs::remove_dir_all(&folder);
    fs::write(&folder, "in the way").unwrap();
    t.append(1, &fails.id, "B's line, on John 3:16.");
    for d in &others {
        t.append(1, &d.id, "B's line.");
    }
    t.mirror(1, 0);

    let applied = t.vaults[0].apply_remote().unwrap_err();
    for d in others.iter().chain([&fails]) {
        assert!(t.text(0, &d.id).contains("B's line"), "{}", d.title);
        assert!(
            applied.changed.iter().any(|c| c.id == d.id),
            "{} was written and not said",
            d.title
        );
    }
}

/// One file that cannot be indexed (here, a Verse page that cannot be made)
/// holds back neither the other changes nor its own Vault's opening.
#[test]
fn a_waiting_note_that_cannot_be_indexed_leaves_the_others_alone() {
    let mut t = Three::new();
    let (waits, other) = (t.note("Waits"), t.note("Other"));
    t.share();
    let file = t.root(0).join(&waits.path);
    let text = t.text(0, &waits.id);
    fs::write(&file, text.replacen("---\n", "---\ntitle: [unclosed\n", 1)).unwrap();
    t.append(1, &waits.id, "B's line.");
    t.mirror(1, 0);
    t.vaults[0].apply_remote().unwrap();
    assert!(t.vaults[0].changes_waiting());

    let page = engine::templates::scripture_path(43, None, None);
    let folder = t.root(0).join(page.split('/').next().unwrap());
    let _ = fs::remove_dir_all(&folder);
    fs::write(&folder, "in the way").unwrap();
    tick();
    fs::write(&file, format!("{text}A's line, on John 3:16.\n")).unwrap();
    t.append(1, &other.id, "B's line.");
    t.mirror(1, 0);
    assert!(t.vaults[0].apply_remote().is_err());
    assert!(t.text(0, &other.id).contains("B's line."));

    fs::remove_file(&folder).unwrap();
    t.vaults[0].scan().unwrap();
    assert!(!t.vaults[0].changes_waiting());
    let text = t.text(0, &waits.id);
    assert!(
        text.contains("A's line, on John 3:16.") && text.contains("B's line."),
        "{text}"
    );
}

/// The broken Note is mended to the very text B sent. Whether that text was
/// merged here before or waits with C's, C's edit is kept.
#[test]
fn a_waiting_edit_survives_a_note_restored_to_another_devices_text() {
    for b_waits in [false, true] {
        let mut t = Three::new();
        let d = t.note("Shared");
        t.share();
        let file = t.root(0).join(&d.path);
        t.append(1, &d.id, "B line.");
        let from_b = t.text(1, &d.id);
        if !b_waits {
            t.mirror(1, 0);
            t.vaults[0].apply_remote().unwrap();
            t.append(0, &d.id, "A line.");
        }
        fs::write(
            &file,
            from_b.replacen("---\n", "---\ntitle: [unclosed\n", 1),
        )
        .unwrap();
        t.append(2, &d.id, "C line.");
        if b_waits {
            t.mirror(1, 0);
        }
        t.mirror(2, 0);
        t.vaults[0].apply_remote().unwrap();
        assert!(t.vaults[0].changes_waiting());

        tick();
        fs::write(&file, &from_b).unwrap();
        t.vaults[0].apply_remote().unwrap();
        let text = t.text(0, &d.id);
        assert!(!t.vaults[0].changes_waiting());
        assert!(
            text.contains("C line.") && text.matches("B line.").count() == 1,
            "b_waits: {b_waits}: {text}"
        );
        assert!(!text.contains("A line."), "the user took it out: {text}");
    }
}

/// Random edits, renames, deletes and mishaps on three Devices whose snapshots
/// reach each other in any order. Every line is unique, so each can be looked
/// for: when all is mended and sent, every Vault opens, nothing waits, the
/// three hold the same text, and no line is gone that nobody took out.
/// `SYNC_SEED=n` runs one seed, `SYNC_SEEDS=n` that many.
#[test]
fn no_line_is_ever_lost_whatever_happens_on_three_devices() {
    let var = |k: &str| std::env::var(k).ok().and_then(|s| s.parse::<u64>().ok());
    let seeds = match var("SYNC_SEED") {
        Some(s) => s..s + 1,
        None => 0..var("SYNC_SEEDS").unwrap_or(12),
    };
    for seed in seeds {
        Storm::new(seed).run();
    }
}

const BROKEN: &str = "title: [unclosed\n";

struct Storm {
    t: Three,
    rng: rand::rngs::StdRng,
    ids: Vec<String>,
    /// Lines that must be there at the end, by document.
    lines: std::collections::HashSet<(usize, String)>,
    /// Documents deleted on some Device: their lines may go.
    deleted: std::collections::HashSet<usize>,
    /// `(Device, document)` -> the broken file and the text before it broke.
    broken: std::collections::HashMap<(usize, usize), (std::path::PathBuf, String)>,
    evicted: Vec<(std::path::PathBuf, std::path::PathBuf)>,
    log: Vec<String>,
}

impl Storm {
    fn new(seed: u64) -> Self {
        let mut t = Three::new();
        let ids = (0..3).map(|i| t.note(&format!("Note {i}")).id).collect();
        t.share();
        Storm {
            t,
            rng: rand::SeedableRng::seed_from_u64(seed),
            ids,
            lines: Default::default(),
            deleted: Default::default(),
            broken: Default::default(),
            evicted: vec![],
            log: vec![format!("seed {seed}")],
        }
    }

    fn below(&mut self, n: usize) -> usize {
        rand::Rng::gen_range(&mut self.rng, 0..n)
    }

    /// What the app does when a file changes while it runs.
    fn watcher(&mut self, dev: usize, file: &std::path::Path) {
        let rel = file.strip_prefix(self.t.root(dev)).unwrap();
        let rel = rel.to_string_lossy().to_string();
        self.t.vaults[dev].index_file(&rel).unwrap();
        if self.t.vaults[dev].changes_waiting() {
            self.t.vaults[dev].apply_remote().unwrap();
        }
    }

    fn reopen(&mut self, dev: usize) {
        let (root, data) = (
            self.t.root(dev),
            self.t.tmp.path().join(format!("data{dev}")),
        );
        self.t.vaults[dev] =
            Vault::open(&root, &data, Lang::En).unwrap_or_else(|e| panic!("{e}: {:#?}", self.log));
    }

    fn mend(&mut self, dev: usize, doc: usize, restore: bool) {
        let Some((file, before)) = self.broken.remove(&(dev, doc)) else {
            return;
        };
        let now = fs::read_to_string(&file).unwrap();
        assert!(now.contains(BROKEN), "a broken file was written to");
        let mut mended = now.replacen(BROKEN, "", 1);
        let from = (dev + 1) % 3;
        if restore && self.t.vaults[from].get(&self.ids[doc]).unwrap().is_some() {
            // The user puts back a text another Device has: what this Device
            // held and that text does not is taken out by hand.
            mended = self.t.text(from, &self.ids[doc]);
            let gone = |l: &String| (before.contains(l) || now.contains(l)) && !mended.contains(l);
            self.lines.retain(|(d, l)| *d != doc || !gone(l));
        }
        fs::write(&file, mended).unwrap();
        self.watcher(dev, &file);
    }

    fn step(&mut self, n: usize) {
        tick();
        // Mostly one Note, so that what happens to it piles up.
        let (dev, doc) = (self.below(3), self.below(6).saturating_sub(3));
        let id = self.ids[doc].clone();
        let here = self.t.vaults[dev].get(&id).unwrap();
        let here = here.filter(|_| !self.broken.contains_key(&(dev, doc)));
        // Letters of its own: a merge is by character, and lines that look
        // alike would be spliced into each other.
        let letter = char::from_u32(0x4e00 + n as u32).unwrap();
        let line = String::from_iter([letter; 3]);
        let op = self.below(26);
        self.log
            .push(format!("{n}: op {op} on Device {dev}, Note {doc}"));
        match (op, here) {
            (0..=4, Some(_)) => {
                self.t.append(dev, &id, &line);
                self.lines.insert((doc, line));
            }
            // In another app.
            (5..=6, Some(d)) => {
                let file = self.t.root(dev).join(d.path);
                let text = fs::read_to_string(&file).unwrap();
                fs::write(&file, format!("{text}{line}\n")).unwrap();
                self.watcher(dev, &file);
                self.lines.insert((doc, line));
            }
            // Into a Folder: where a file is in the way of it, the move waits.
            (7, Some(_)) if n.is_multiple_of(2) => {
                let v = &mut self.t.vaults[dev];
                if v.create_folder(DocType::Note, "", "Sub").is_ok()
                    || v.root().join("Notes/Sub").is_dir()
                {
                    // Refused when a file of that name is there.
                    let _ = v.move_document(&id, "Sub");
                }
            }
            (7, Some(_)) => {
                self.t.vaults[dev]
                    .rename(&id, &format!("Renamed {n}"))
                    .unwrap();
            }
            (8, Some(_)) if self.below(8) == 0 => {
                self.t.vaults[dev].delete(&id).unwrap();
                self.deleted.insert(doc);
            }
            // On one Device at a time: a file that cannot say which document
            // it is goes by its path, on every Device, and two of them would
            // be one document.
            (9..=10, Some(d)) if !self.broken.keys().any(|(_, o)| *o == doc) => {
                let file = self.t.root(dev).join(d.path);
                let text = fs::read_to_string(&file).unwrap();
                let broken = text.replacen("---\n", &format!("---\n{BROKEN}"), 1);
                fs::write(&file, format!("{broken}{line}\n")).unwrap();
                self.watcher(dev, &file);
                self.lines.insert((doc, line));
                self.broken.insert((dev, doc), (file, text));
            }
            (11, _) => self.mend(dev, doc, false),
            (12, _) => self.mend(dev, doc, true),
            (13, _) => self.reopen(dev),
            // iCloud takes a snapshot away for a while.
            (14, _) => {
                let from = self.t.vaults[(dev + 1) % 3].device_id().unwrap();
                let snap = self
                    .t
                    .root(dev)
                    .join(".bible-study/sync")
                    .join(from)
                    .join(format!("{id}.loro"));
                let away = engine::cloud::placeholder_of(&snap).unwrap();
                if snap.exists() {
                    fs::rename(&snap, &away).unwrap();
                    self.evicted.push((away, snap));
                }
            }
            (15, _) => {
                let sub = self.t.root(dev).join("Notes/Sub");
                if !sub.exists() {
                    fs::write(&sub, "in the way").unwrap();
                }
            }
            (16..=18, _) => self.mend(dev, doc, true),
            // A path no Device can use, or one with little room beside it.
            (19, _) => {
                let from = &self.t.vaults[(dev + 1) % 3];
                let snap = std::path::Path::new(".bible-study/sync")
                    .join(from.device_id().unwrap())
                    .join(format!("{id}.loro"));
                if self.t.root(dev).join(snap).exists() {
                    let path = match n % 3 {
                        0 => "Notes/a\u{1}b.md".to_string(),
                        1 => format!("Notes/{}.md", "n".repeat(300)),
                        _ => format!("Notes/{n}{}.md", "n".repeat(240)),
                    };
                    forge_path(&self.t.root(dev), from, &id, &path);
                    self.t.vaults[dev].apply_remote().unwrap();
                    self.reopen(dev);
                }
            }
            _ => {
                let to = (dev + 1 + self.below(2)) % 3;
                self.send(dev, to);
                if self.below(3) > 0 {
                    self.t.vaults[to].apply_remote().unwrap();
                }
            }
        }
    }

    /// One Device's own snapshots reach another, those that changed.
    fn send(&mut self, from: usize, to: usize) {
        let own = std::path::Path::new(".bible-study/sync")
            .join(self.t.vaults[from].device_id().unwrap());
        let dir = self.t.root(to).join(&own);
        fs::create_dir_all(&dir).unwrap();
        for f in fs::read_dir(self.t.root(from).join(&own))
            .unwrap()
            .flatten()
        {
            let there = dir.join(f.file_name());
            let away = engine::cloud::placeholder_of(&there).unwrap();
            let sent = fs::read(f.path()).unwrap();
            let had = fs::read(&there).or_else(|_| fs::read(&away)).ok();
            if had.as_ref() != Some(&sent) {
                let _ = fs::remove_file(away);
                fs::write(there, sent).unwrap();
            }
        }
    }

    fn run(mut self) {
        let in_the_way = [0, 1, 2].map(|dev| self.t.root(dev).join("Notes/Sub"));
        for n in 0..60 {
            self.step(n);
        }
        for (away, snap) in std::mem::take(&mut self.evicted) {
            if away.exists() {
                fs::rename(away, snap).unwrap();
            }
        }
        for sub in in_the_way.iter().filter(|s| s.is_file()) {
            fs::remove_file(sub).unwrap();
        }
        for dev in 0..3 {
            for doc in 0..3 {
                tick();
                self.mend(dev, doc, false);
            }
        }
        for _ in 0..4 {
            // A broken file reached a Device that had deleted the Note.
            for dev in 0..3 {
                let files: Vec<_> = ["Notes", "Notes/Sub"]
                    .iter()
                    .filter_map(|d| fs::read_dir(self.t.root(dev).join(d)).ok())
                    .flat_map(|d| d.map(|f| f.unwrap().path()))
                    .collect();
                for file in files {
                    let text = fs::read_to_string(&file).unwrap_or_default();
                    if text.contains(BROKEN) {
                        tick();
                        fs::write(&file, text.replacen(BROKEN, "", 1)).unwrap();
                        self.watcher(dev, &file);
                    }
                }
            }
            for (from, to) in [(0, 1), (0, 2), (1, 0), (1, 2), (2, 0), (2, 1)] {
                tick();
                self.send(from, to);
                self.t.vaults[to].apply_remote().unwrap();
            }
        }
        for dev in 0..3 {
            self.reopen(dev);
            assert!(
                !self.t.vaults[dev].changes_waiting(),
                "Device {dev} still waits\n{:#?}",
                self.log
            );
        }
        for doc in (0..3).filter(|d| !self.deleted.contains(d)) {
            // What was forged is in one Device's copy of a snapshot only, and
            // its sender never had it.
            let texts = [0, 1, 2].map(|dev| {
                let text = self.t.text(dev, &self.ids[doc]);
                text.replace("Forged.\n", "")
            });
            for (_, line) in self.lines.iter().filter(|(d, _)| *d == doc) {
                for (dev, text) in texts.iter().enumerate() {
                    assert!(
                        text.contains(line),
                        "Device {dev}, Note {doc}: {line} is gone\n{text}\n{:#?}",
                        self.log
                    );
                }
            }
            assert!(
                texts[0] == texts[1] && texts[1] == texts[2],
                "Note {doc} differs: {texts:#?}\n{:#?}",
                self.log
            );
        }
    }
}

impl Three {
    /// The Device quits and starts again: what it held only in memory is gone.
    fn restart(&mut self, i: usize) {
        self.vaults[i] = open(&self.root(i), &self.tmp.path().join(format!("data{i}")));
    }
}

/// A Note made in the Folder `folder` on Device `i`.
fn note_in(t: &mut Three, i: usize, folder: &str, title: &str, body: &str) -> String {
    let v = &mut t.vaults[i];
    if !v
        .folders(DocType::Note)
        .unwrap()
        .iter()
        .any(|f| f == folder)
    {
        v.create_folder(DocType::Note, "", folder).unwrap();
    }
    v.create_in(DocType::Note, Some(folder), title, &Map::new(), body)
        .unwrap()
        .summary
        .id
}

/// A document that cannot be written (its folder cannot be made here, as a
/// full disk would refuse it) is skipped for now: the rest of what arrived
/// with it is written, and it is written itself once it can be.
#[test]
fn a_document_that_cannot_be_written_does_not_stop_the_rest() {
    let mut t = Three::new();
    let fine = t.vaults[1]
        .create(DocType::Note, "Fine", &Map::new(), "Arrives.")
        .unwrap()
        .summary
        .id;
    let stuck = note_in(&mut t, 1, "Stuck", "Waits", "Waits its turn.");
    let blocker = t.root(0).join("Notes/Stuck");
    fs::create_dir_all(blocker.parent().unwrap()).unwrap();
    fs::write(&blocker, "a file where the folder should be").unwrap();
    t.mirror(1, 0);

    t.vaults[0].apply_remote().unwrap();
    assert!(
        t.text(0, &fine).contains("Arrives."),
        "the rest was dropped"
    );
    assert!(t.vaults[0].get(&stuck).unwrap().is_none());

    // The next round, once the disk has room again.
    fs::remove_file(&blocker).unwrap();
    t.vaults[0].apply_remote().unwrap();
    assert!(
        t.text(0, &stuck).contains("Waits its turn."),
        "the document that could not be written was forgotten"
    );
}

/// What the other Devices' folders hold, as files that arrived at Device `to`.
fn arrived(t: &Three, to: usize) -> Vec<engine::sync::Arrived> {
    let sync = t.root(to).join(engine::vault::HIDDEN_DIR).join("sync");
    let mut out = Vec::new();
    for dev in fs::read_dir(sync).unwrap().flatten() {
        let device = dev.file_name().to_string_lossy().to_string();
        if Some(device.as_str()) == t.vaults[to].device_id() || !dev.path().is_dir() {
            continue;
        }
        for f in fs::read_dir(dev.path()).unwrap().flatten() {
            let name = f.file_name().to_string_lossy().to_string();
            if let Some(id) = name.strip_suffix(".loro") {
                out.push(engine::sync::Arrived::new(&device, id));
            }
        }
    }
    out
}

/// A move that cannot be made here waits, and is made after a restart,
/// with each Device's edit once.
#[test]
fn a_held_document_is_finished_after_a_restart() {
    let mut t = Three::new();
    let note = t.note("Shared");
    t.share();
    t.append(0, &note.id, "A line.");
    t.append(1, &note.id, "B line.");
    t.vaults[1]
        .create_folder(DocType::Note, "", "Moved")
        .unwrap();
    t.vaults[1].move_document(&note.id, "Moved").unwrap();
    let blocker = t.root(0).join("Notes/Moved");
    fs::write(&blocker, "a file where the folder should be").unwrap();
    t.mirror(1, 0);

    t.vaults[0].apply_remote().unwrap();
    assert!(t.vaults[0].changes_waiting(), "the move waits");
    fs::remove_file(&blocker).unwrap();
    t.restart(0);

    let here = t.vaults[0].get(&note.id).unwrap().unwrap();
    assert_eq!(here.path, "Notes/Moved/shared.md");
    let text = t.text(0, &note.id);
    assert_eq!(text.matches("A line.").count(), 1, "{text}");
    assert_eq!(text.matches("B line.").count(), 1, "{text}");
    assert!(!t.vaults[0].changes_waiting(), "it still waits");
}

/// Only the files named are merged; the rest wait for their own batch.
#[test]
fn a_batch_merges_only_the_files_that_arrived() {
    let mut t = Three::new();
    let first = t.vaults[1]
        .create(DocType::Note, "First", &Map::new(), "One.")
        .unwrap()
        .summary
        .id;
    let second = t.vaults[1]
        .create(DocType::Note, "Second", &Map::new(), "Two.")
        .unwrap()
        .summary
        .id;
    t.mirror(1, 0);
    let files: Vec<_> = arrived(&t, 0)
        .into_iter()
        .filter(|f| f.id == first)
        .collect();

    let changed = t.vaults[0].merge_arrived(&files).unwrap();
    assert_eq!(changed.len(), 1);
    assert!(t.text(0, &first).contains("One."));
    assert!(t.vaults[0].get(&second).unwrap().is_none());

    let changed = t.vaults[0].apply_remote().unwrap();
    assert_eq!(changed.len(), 1, "the first was merged twice");
    assert!(t.text(0, &second).contains("Two."));
}

/// #295, through a batch: two other Devices' snapshots of one document in
/// one batch give one result with both edits.
#[test]
fn a_batch_writes_one_result_per_document() {
    let mut t = Three::new();
    let id = t.note("Shared").id;
    t.share();
    t.append(1, &id, "B line.");
    t.append(2, &id, "C line.");
    t.mirror(1, 0);
    t.mirror(2, 0);
    let files = arrived(&t, 0);

    let changed = t.vaults[0].merge_arrived(&files).unwrap();
    assert_eq!(changed.len(), 1, "one document changed, reported once");
    let merged = t.text(0, &id);
    assert!(
        merged.contains("B line.") && merged.contains("C line."),
        "{merged}"
    );
    assert!(t.vaults[0].apply_remote().unwrap().is_empty());
}

/// Whatever point a merge is killed at, the next start ends where an
/// uninterrupted merge would have: both Devices' edits, each once, on both.
#[test]
fn an_interrupted_merge_ends_as_an_uninterrupted_one() {
    use engine::sync::Interrupt;
    for stop in [
        None,
        Some(Interrupt::AfterMerging),
        Some(Interrupt::AfterWriting),
    ] {
        let mut t = Three::new();
        let shared = t.note("Shared");
        let other = t.note("Other");
        t.share();
        t.append(0, &shared.id, "A line.");
        t.append(1, &shared.id, "B line.");
        t.append(1, &other.id, "B again.");
        t.mirror(1, 0);
        let files = arrived(&t, 0);
        // `None`: killed after receiving, before any merge.
        if let Some(stop) = stop {
            t.vaults[0].merge_arrived_until(&files, Some(stop)).unwrap();
        }
        t.restart(0);

        for (id, lines) in [
            (&shared.id, &["A line.", "B line."][..]),
            (&other.id, &["B again."][..]),
        ] {
            let text = t.text(0, id);
            for line in lines {
                assert_eq!(text.matches(line).count(), 1, "{stop:?}: {text}");
            }
            let on_disk =
                fs::read_to_string(t.root(0).join(&t.vaults[0].get(id).unwrap().unwrap().path))
                    .unwrap();
            assert_eq!(on_disk, text, "{stop:?}");
        }
        t.mirror(0, 1);
        t.vaults[1].apply_remote().unwrap();
        assert_eq!(t.text(1, &shared.id), t.text(0, &shared.id), "{stop:?}");
        assert!(!t.vaults[0].changes_waiting(), "{stop:?}");
    }
}

/// An older snapshot from a Device, arriving after its newer one was merged,
/// never takes the newer edit back.
#[test]
fn an_older_snapshot_never_replaces_a_newer_one() {
    let mut t = Three::new();
    let id = t.note("Shared").id;
    t.share();
    let snap = t
        .root(1)
        .join(engine::vault::HIDDEN_DIR)
        .join("sync")
        .join(t.vaults[1].device_id().unwrap())
        .join(format!("{id}.loro"));
    t.append(1, &id, "First edit.");
    let older = fs::read(&snap).unwrap();
    t.append(1, &id, "Second edit.");
    t.mirror(1, 0);
    t.vaults[0].merge_arrived(&arrived(&t, 0)).unwrap();
    assert!(t.text(0, &id).contains("Second edit."));

    let late = t
        .root(0)
        .join(engine::vault::HIDDEN_DIR)
        .join("sync")
        .join(t.vaults[1].device_id().unwrap())
        .join(format!("{id}.loro"));
    fs::write(&late, older).unwrap();
    t.vaults[0].merge_arrived(&arrived(&t, 0)).unwrap();
    t.restart(0);
    let text = t.text(0, &id);
    assert!(
        text.contains("First edit.") && text.contains("Second edit."),
        "{text}"
    );
}

/// Three Notes made on the second Device, mirrored to the first: a batch of
/// three documents waiting there.
fn three_arrived(t: &mut Three) -> Vec<String> {
    let ids: Vec<String> = ["One", "Two", "Three"]
        .iter()
        .map(|title| {
            t.vaults[1]
                .create(DocType::Note, title, &Map::new(), &format!("{title} body."))
                .unwrap()
                .summary
                .id
        })
        .collect();
    t.mirror(1, 0);
    ids
}

/// With no time to spare, a step merges one document and gives the Vault
/// back: never none, so a merge always moves on, and never two.
#[test]
fn a_step_with_no_time_merges_one_document() {
    let mut t = Three::new();
    let ids = three_arrived(&mut t);
    let files = arrived(&t, 0);
    let mut batch = t.vaults[0].start_merge(&files).unwrap();
    assert_eq!(batch.len(), 3);

    for left in [2, 1, 0] {
        let changed = t.vaults[0]
            .merge_step(&mut batch, std::time::Duration::ZERO)
            .unwrap();
        assert_eq!(changed.len(), 1, "one document per step");
        assert_eq!(batch.len(), left);
    }
    assert!(batch.is_empty());
    for id in &ids {
        assert!(t.vaults[0].get(id).unwrap().is_some(), "{id} not merged");
    }
    // The batch is recorded as imported once it is done.
    t.restart(0);
    assert!(t.vaults[0].merge_arrived(&files).unwrap().is_empty());
}

/// A step with time to spare merges the whole batch at once.
#[test]
fn a_step_with_time_merges_the_batch() {
    let mut t = Three::new();
    three_arrived(&mut t);
    let files = arrived(&t, 0);
    let mut batch = t.vaults[0].start_merge(&files).unwrap();
    let changed = t.vaults[0]
        .merge_step(&mut batch, std::time::Duration::from_secs(60))
        .unwrap();
    assert_eq!(changed.len(), 3);
    assert!(batch.is_empty());
}

/// Merging in steps gives the Vault back between two steps, and a caller
/// waiting for it (typing, opening, searching) gets it before the next step,
/// even though the merge asks for it again at once: every caller that was
/// waiting, not only the first one woken.
#[test]
fn a_caller_waiting_for_the_vault_gets_it_between_two_steps() {
    use engine::turns::{merge_in_steps, FairLock};
    use std::sync::Mutex;
    let mut t = Three::new();
    let ids = three_arrived(&mut t);
    let files = arrived(&t, 0);
    let batch = t.vaults[0].start_merge(&files).unwrap();
    let lock = FairLock::new(&mut t.vaults[0]);
    let log = Mutex::new(Vec::new());

    std::thread::scope(|s| {
        let mut steps = 0;
        merge_in_steps(
            &lock,
            batch,
            std::time::Duration::ZERO,
            |v| Some(&mut **v),
            |_, changed| {
                steps += 1;
                log.lock().unwrap().push(format!("step {}", changed.len()));
                if steps == 1 {
                    // Three commands ask for the Vault while the step holds it.
                    for n in 1..=3 {
                        let (lock, log, ids) = (&lock, &log, &ids);
                        s.spawn(move || {
                            let v = lock.lock().unwrap();
                            let seen = ids.iter().filter(|id| v.get(id).unwrap().is_some());
                            log.lock()
                                .unwrap()
                                .push(format!("caller sees {}", seen.count()));
                        });
                        while lock.waiting() < n {
                            std::thread::yield_now();
                        }
                    }
                }
            },
        )
        .unwrap();
    });
    assert_eq!(
        log.into_inner().unwrap(),
        [
            "step 1",
            "caller sees 1",
            "caller sees 1",
            "caller sees 1",
            "step 1",
            "step 1"
        ]
    );
}

/// A save made between two merge steps, of a document the batch has not
/// reached yet, is kept: the next step merges it with the arriving edit
/// instead of writing the arriving text over it.
#[test]
fn a_save_between_two_steps_is_merged_with_the_arriving_edit() {
    let mut t = Three::new();
    let shared = t.note("Shared");
    let other = t.note("Other");
    t.share();
    t.append(1, &other.id, "B elsewhere.");
    t.append(1, &shared.id, "B line.");
    t.mirror(1, 0);
    // The shared document comes last in the batch.
    let mut files = arrived(&t, 0);
    files.sort_by_key(|f| f.id == shared.id);
    let mut batch = t.vaults[0].start_merge(&files).unwrap();

    t.vaults[0]
        .merge_step(&mut batch, std::time::Duration::ZERO)
        .unwrap();
    assert!(t.text(0, &other.id).contains("B elsewhere."));
    assert!(
        !t.text(0, &shared.id).contains("B line."),
        "merged too soon"
    );
    t.append(0, &shared.id, "A typed between two steps.");
    while !batch.is_empty() {
        t.vaults[0]
            .merge_step(&mut batch, std::time::Duration::ZERO)
            .unwrap();
    }

    let text = t.text(0, &shared.id);
    for line in ["A typed between two steps.", "B line."] {
        assert_eq!(text.matches(line).count(), 1, "{text}");
    }
    let file = t
        .root(0)
        .join(&t.vaults[0].get(&shared.id).unwrap().unwrap().path);
    assert_eq!(fs::read_to_string(file).unwrap(), text);
    // And the other Device gets the save too.
    t.mirror(0, 1);
    t.vaults[1].apply_remote().unwrap();
    assert_eq!(t.text(1, &shared.id), text);
}

/// #316: the editor started from the text before an arriving edit was merged
/// in; its save is merged with the file, not written over it.
#[test]
fn a_save_made_from_an_older_text_keeps_the_arriving_edit() {
    let mut t = Three::new();
    let shared = t.note("Shared");
    t.share();
    // The editor on Device 0 reads the Note, then its user types.
    let base = t.text(0, &shared.id);
    let typed = base.replacen("Base line.", "Base line, typed here.", 1);
    // Meanwhile Device 1's edit arrives and is merged into the file.
    t.append(1, &shared.id, "B line.");
    t.mirror(1, 0);
    t.vaults[0].apply_remote().unwrap();
    assert!(t.text(0, &shared.id).contains("B line."));

    let saved = t.vaults[0]
        .write_from(&shared.id, &typed, Some(&base))
        .unwrap();

    let text = t.text(0, &shared.id);
    assert_eq!(saved.view.text, text);
    assert!(saved.outside.is_some(), "the save was merged");
    for line in ["Base line, typed here.", "B line."] {
        assert_eq!(text.matches(line).count(), 1, "{text}");
    }
    assert!(!text.contains("Base line.\n"), "{text}");
    // Both edits reach the other Device.
    t.mirror(0, 1);
    t.vaults[1].apply_remote().unwrap();
    assert_eq!(t.text(1, &shared.id), text);
}

/// A merge whose file cannot be written (a full disk) leaves the CRDT where
/// the file is: a save of the file as it is then adds the typing to it and
/// removes nothing, and the merge tried again, in this run or after a
/// restart, writes both.
#[test]
fn a_save_while_a_merge_waits_to_be_written_keeps_both_edits() {
    for restart in [false, true] {
        let mut t = Three::new();
        let shared = t.note("Shared");
        t.share();
        let base = t.text(0, &shared.id);
        t.append(1, &shared.id, "B line.");
        t.mirror(1, 0);
        // A folder where the file is: the merge's write is refused.
        let file = t.root(0).join(&shared.path);
        fs::remove_file(&file).unwrap();
        fs::create_dir_all(file.join("blocker")).unwrap();

        t.vaults[0].apply_remote().unwrap();
        assert!(t.vaults[0].changes_waiting(), "the merge waits");

        // The disk has room again; the file is as it was, and its editor saves.
        fs::remove_dir_all(&file).unwrap();
        fs::write(&file, &base).unwrap();
        let typed = format!("{base}A line.\n");
        let saved = t.vaults[0]
            .write_from(&shared.id, &typed, Some(&base))
            .unwrap();
        assert!(saved.outside.is_none(), "the file had not changed");
        if restart {
            t.restart(0);
        }

        t.vaults[0].apply_remote().unwrap();
        let text = fs::read_to_string(&file).unwrap();
        for line in ["A line.", "B line."] {
            assert_eq!(text.matches(line).count(), 1, "restart {restart}: {text}");
        }
        assert!(
            !t.vaults[0].changes_waiting(),
            "restart {restart}: it still waits"
        );
        // And the other Device gets both.
        t.mirror(0, 1);
        t.vaults[1].apply_remote().unwrap();
        assert_eq!(t.text(1, &shared.id), text);
    }
}

/// A save from the text the file still holds is written as it is.
#[test]
fn a_save_from_the_current_text_is_written_as_it_is() {
    let mut t = Three::new();
    let n = t.note("Plain");
    let base = t.text(0, &n.id);
    let typed = format!("{base}More.\n");
    let saved = t.vaults[0].write_from(&n.id, &typed, Some(&base)).unwrap();
    assert!(saved.outside.is_none());
    assert_eq!(t.text(0, &n.id), typed);
    // With no base, as before.
    let again = format!("{typed}Again.\n");
    t.vaults[0].write_from(&n.id, &again, None).unwrap();
    assert_eq!(t.text(0, &n.id), again);
}

/// A file written with CRLF keeps its line breaks through a merged save.
#[test]
fn a_merged_save_keeps_crlf_line_breaks() {
    let mut t = Three::new();
    let n = t.note("Windows");
    let lf = t.text(0, &n.id);
    let crlf = lf.replace('\n', "\r\n");
    t.vaults[0].write(&n.id, &crlf).unwrap();
    let base = t.text(0, &n.id);
    // An edit lands in the file (another Device, Obsidian).
    let path = t.root(0).join(&n.path);
    fs::write(&path, format!("{base}From elsewhere.\r\n")).unwrap();
    let typed = base.replacen("Base line.", "Base line!", 1);
    t.vaults[0].write_from(&n.id, &typed, Some(&base)).unwrap();
    let text = t.text(0, &n.id);
    assert!(text.contains("Base line!\r\n"), "{text:?}");
    assert!(text.ends_with("From elsewhere.\r\n"), "{text:?}");
    assert!(!text.replace("\r\n", "").contains('\n'), "{text:?}");
}

// ---- missing snapshots (#315) ------------------------------------------------

/// Whether `v`'s own folder in `sync/` holds a snapshot of `id`.
fn published_by(root: &std::path::Path, v: &Vault, id: &str) -> bool {
    root.join(engine::vault::HIDDEN_DIR)
        .join("sync")
        .join(v.device_id().unwrap())
        .join(format!("{id}.loro"))
        .is_file()
}

/// A document another trusted Device already published is not missing: the
/// Device that received it does not publish it again under its own name.
/// Once that Device is removed, the documents only it had published are
/// published by this one.
#[test]
fn a_document_another_device_published_is_not_missing() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let (da, db) = (tmp.path().join("devA"), tmp.path().join("devB"));

    let mut b = open(&root, &db);
    let doc = b
        .create(DocType::Note, "From B", &Map::new(), "B's words.")
        .unwrap();
    let id = doc.summary.id.clone();
    let retired = b.device_id().unwrap().to_string();
    drop(b);

    let mut a = open(&root, &da);
    assert!(a.read(&id).unwrap().text.contains("B's words."));
    assert_eq!(a.publish_missing().unwrap(), 0, "B already published it");
    assert!(!published_by(&root, &a, &id));

    retire(&da, &root, &[&retired]);
    assert_eq!(
        a.publish_missing().unwrap(),
        1,
        "only the removed Device had published it"
    );
    assert!(published_by(&root, &a, &id));
    assert_eq!(a.publish_missing().unwrap(), 0);
}

/// Forgetting a Device (`forget_device`) deletes its folder: what follows
/// it publishes, in steps, the documents only it had published, and tells
/// the peers.
#[test]
fn forgetting_a_device_republishes_what_only_it_had_published() {
    use engine::turns::FairLock;
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let (da, db) = (tmp.path().join("devA"), tmp.path().join("devB"));

    let mut b = open(&root, &db);
    let id = b
        .create(DocType::Note, "From B", &Map::new(), "B's words.")
        .unwrap()
        .summary
        .id;
    let retired = b.device_id().unwrap().to_string();
    drop(b);

    let mut a = open(&root, &da);
    assert_eq!(a.publish_missing().unwrap(), 0, "B already published it");
    assert!(a.forget_device(&retired).unwrap());

    let lock = FairLock::new(a);
    let mut notified = 0;
    let n = engine::api::republish_after_removal(&lock, |v| Some(v), || notified += 1).unwrap();
    assert_eq!(n, 1, "only the forgotten Device had published it");
    assert_eq!(notified, 1, "the peers were not told");
    let a = lock.into_inner().unwrap();
    assert!(published_by(&root, &a, &id));
    assert!(a.read(&id).unwrap().text.contains("B's words."));
}

/// Missing snapshots are published in short steps, the Vault given back
/// between two: a caller waiting for it is served before the next step.
#[test]
fn missing_snapshots_are_published_in_steps() {
    use engine::turns::{publish_in_steps, FairLock};
    use std::time::Duration;
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let mut v = open(&root, &tmp.path().join("data"));
    let ids: Vec<String> = (0..3)
        .map(|i| {
            v.create(DocType::Note, &format!("Note {i}"), &Map::new(), "Words.")
                .unwrap()
                .summary
                .id
        })
        .collect();
    for id in &ids {
        fs::remove_file(
            root.join(engine::vault::HIDDEN_DIR)
                .join("sync")
                .join(v.device_id().unwrap())
                .join(format!("{id}.loro")),
        )
        .unwrap();
    }
    let lock = FairLock::new(v);
    let mut steps = 0;
    let n = publish_in_steps(&lock, Duration::ZERO, |v| Some(v), |_| steps += 1).unwrap();
    assert_eq!(n, 3);
    assert_eq!(steps, 3, "one document per step with no time");
    let v = lock.into_inner().unwrap();
    assert!(ids.iter().all(|id| published_by(&root, &v, id)));
}

/// A Vault opened between two steps gets nothing of the one before it, even
/// where both hold a Note at the same path: the rest is left for the next
/// time its own Vault is opened.
#[test]
fn publishing_in_steps_stops_when_another_vault_is_opened() {
    use engine::turns::{publish_in_steps, FairLock};
    use std::time::Duration;
    let tmp = tempfile::tempdir().unwrap();
    let vault = |name: &str| {
        let root = tmp.path().join(name);
        fs::create_dir_all(&root).unwrap();
        let mut v = open(&root, &tmp.path().join("data"));
        let ids: Vec<String> = ["One", "Two"]
            .iter()
            .map(|title| {
                v.create(DocType::Note, title, &Map::new(), "Words.")
                    .unwrap()
                    .summary
                    .id
            })
            .collect();
        (root, v, ids)
    };
    let (root_a, a, ids_a) = vault("a");
    let (root_b, b, _) = vault("b");
    let mine = root_a
        .join(engine::vault::HIDDEN_DIR)
        .join("sync")
        .join(a.device_id().unwrap());
    fs::remove_dir_all(&mine).unwrap();
    fs::create_dir_all(&mine).unwrap();

    let lock = FairLock::new(a);
    let mut other = Some(b);
    let n = publish_in_steps(
        &lock,
        Duration::ZERO,
        |v| Some(v),
        |v| {
            if let Some(b) = other.take() {
                *v = b;
            }
        },
    )
    .unwrap();
    assert_eq!(n, 1, "only what the first Vault got before the switch");
    let b = lock.into_inner().unwrap();
    for id in &ids_a {
        assert!(
            !published_by(&root_b, &b, id),
            "a document of the first Vault was published in the second"
        );
    }
    // What was left is published once its own Vault is open again.
    let mut a = open(&root_a, &tmp.path().join("data"));
    a.publish_missing().unwrap();
    assert!(ids_a.iter().all(|id| published_by(&root_a, &a, id)));
}

// ---- Scripture pages cited by arriving documents (#315) ----------------------

/// The Book, Chapter and Verse pages "John 3:16" implies.
const JOHN_3_16: [&str; 3] = [
    "Scripture/John/john.md",
    "Scripture/John/John 3/john 3.md",
    "Scripture/John/John 3/john 3.16.md",
];

/// Copy one document's snapshot from `from`'s folder for `device` into
/// `to`'s, as one file of a Pairing round lands, and name it as arrived.
fn deliver(
    from: &std::path::Path,
    to: &std::path::Path,
    device: &str,
    id: &str,
) -> engine::sync::Arrived {
    let rel = std::path::Path::new(engine::vault::HIDDEN_DIR)
        .join("sync")
        .join(device);
    fs::create_dir_all(to.join(&rel)).unwrap();
    let name = format!("{id}.loro");
    fs::copy(from.join(&rel).join(&name), to.join(&rel).join(&name)).unwrap();
    engine::sync::Arrived::new(device, id)
}

/// Two Devices with a Vault folder each; the first holds a Note citing
/// John 3:16, and so its pages. Returns the Note's id and the pages' ids.
fn host_citing_john() -> (tempfile::TempDir, Vault, Vault, String, Vec<String>) {
    let tmp = tempfile::tempdir().unwrap();
    let (ra, rb) = (tmp.path().join("a"), tmp.path().join("b"));
    fs::create_dir_all(&ra).unwrap();
    fs::create_dir_all(&rb).unwrap();
    let mut a = open(&ra, &tmp.path().join("da"));
    let b = open(&rb, &tmp.path().join("db"));
    let note = a
        .create(DocType::Note, "Love", &Map::new(), "See John 3:16.\n")
        .unwrap()
        .summary
        .id;
    let pages = JOHN_3_16
        .iter()
        .map(|p| a.get_by_path(p).unwrap().expect("the host's page").id)
        .collect();
    (tmp, a, b, note, pages)
}

/// The pages of John 3:16 on `v`: each path's id, `None` when absent.
fn john_pages(v: &Vault) -> Vec<Option<String>> {
    JOHN_3_16
        .iter()
        .map(|p| v.get_by_path(p).unwrap().map(|d| d.id))
        .collect()
}

/// A Note citing a Verse arrives before the host's own pages of it: the
/// pages are not created on arrival but when the round ends, by which time
/// the host's pages have arrived, so each exists once with the host's id.
#[test]
fn scripture_pages_cited_by_an_arriving_document_keep_the_hosts_ids() {
    let (tmp, a, mut b, note, pages) = host_citing_john();
    let (ra, rb) = (tmp.path().join("a"), tmp.path().join("b"));
    let dev = a.device_id().unwrap().to_string();

    let arrived = deliver(&ra, &rb, &dev, &note);
    b.merge_arrived(&[arrived]).unwrap();
    assert!(b.read(&note).unwrap().text.contains("John 3:16"));
    assert_eq!(john_pages(&b), [None, None, None], "created on arrival");

    let arrived: Vec<_> = pages.iter().map(|p| deliver(&ra, &rb, &dev, p)).collect();
    b.merge_arrived(&arrived).unwrap();
    assert!(
        b.materialise_pending().unwrap().is_empty(),
        "nothing left to create"
    );
    let want: Vec<_> = pages.iter().cloned().map(Some).collect();
    assert_eq!(john_pages(&b), want, "each page once, with the host's id");
    let scripture = fs::read_dir(rb.join("Scripture/John/John 3"))
        .unwrap()
        .count();
    assert_eq!(scripture, 2, "no second copy of a page");
}

/// Pages whose host copy never arrives are created when the round ends.
#[test]
fn scripture_pages_no_device_sent_are_created_when_the_round_ends() {
    let (tmp, a, mut b, note, _) = host_citing_john();
    let (ra, rb) = (tmp.path().join("a"), tmp.path().join("b"));
    let arrived = deliver(&ra, &rb, a.device_id().unwrap(), &note);
    b.merge_arrived(&[arrived]).unwrap();
    let created = b.materialise_pending().unwrap();
    assert_eq!(created.len(), 3);
    assert!(john_pages(&b).iter().all(Option::is_some));
    assert!(b.materialise_pending().unwrap().is_empty(), "once");
}

/// A round cut short (the app quit) leaves its pages to the next opening.
#[test]
fn scripture_pages_left_by_a_cut_round_are_created_at_the_next_opening() {
    let (tmp, a, mut b, note, _) = host_citing_john();
    let (ra, rb) = (tmp.path().join("a"), tmp.path().join("b"));
    let arrived = deliver(&ra, &rb, a.device_id().unwrap(), &note);
    b.merge_arrived(&[arrived]).unwrap();
    assert_eq!(john_pages(&b), [None, None, None]);
    drop(b);
    let b = open(&rb, &tmp.path().join("db"));
    assert!(john_pages(&b).iter().all(Option::is_some));
}

/// On desktop the folder watcher indexes the file a merge just wrote, after
/// the merge and before the host's pages arrive: that echo must not create
/// the pages either, or the host's own pages are refused when they come
/// (their path is held) and each page keeps an id of this Device's.
#[test]
fn the_watchers_echo_of_a_merged_document_keeps_the_hosts_page_ids() {
    let (tmp, a, mut b, note, pages) = host_citing_john();
    let (ra, rb) = (tmp.path().join("a"), tmp.path().join("b"));
    let dev = a.device_id().unwrap().to_string();

    let arrived = deliver(&ra, &rb, &dev, &note);
    b.merge_arrived(&[arrived]).unwrap();
    let path = b.read(&note).unwrap().summary.path;
    b.file_changed(&path).unwrap();
    assert_eq!(john_pages(&b), [None, None, None], "created by the echo");

    let arrived: Vec<_> = pages.iter().map(|p| deliver(&ra, &rb, &dev, p)).collect();
    b.merge_arrived(&arrived).unwrap();
    assert!(b.materialise_pending().unwrap().is_empty());
    let want: Vec<_> = pages.iter().cloned().map(Some).collect();
    assert_eq!(john_pages(&b), want, "each page once, with the host's id");
}

/// The user edits a Note that just arrived, and cites one more Verse in it,
/// while the host's pages are still on their way: the save must not create
/// the pages either. Those the host does not have come when the round ends.
#[test]
fn a_save_during_a_round_keeps_the_hosts_page_ids() {
    let (tmp, a, mut b, note, pages) = host_citing_john();
    let (ra, rb) = (tmp.path().join("a"), tmp.path().join("b"));
    let dev = a.device_id().unwrap().to_string();

    let arrived = deliver(&ra, &rb, &dev, &note);
    b.merge_arrived(&[arrived]).unwrap();
    let text = b.read(&note).unwrap().text;
    b.write(&note, &format!("{text}And John 3:17.\n")).unwrap();
    assert_eq!(john_pages(&b), [None, None, None], "created by the save");

    let arrived: Vec<_> = pages.iter().map(|p| deliver(&ra, &rb, &dev, p)).collect();
    b.merge_arrived(&arrived).unwrap();
    let created: Vec<_> = b
        .materialise_pending()
        .unwrap()
        .into_iter()
        .map(|d| d.title)
        .collect();
    assert_eq!(created, ["John 3.17"], "only the page the host lacks");
    let want: Vec<_> = pages.iter().cloned().map(Some).collect();
    assert_eq!(john_pages(&b), want, "each page once, with the host's id");

    // The round is over: a save creates the pages it cites at once again.
    let text = b.read(&note).unwrap().text;
    b.write(&note, &format!("{text}And John 3:18.\n")).unwrap();
    assert!(b
        .get_by_path("Scripture/John/John 3/john 3.18.md")
        .unwrap()
        .is_some());
}

/// The app quits after such a save, before the round ends: the page only the
/// save cites is made at the next opening, as the merge's are.
#[test]
fn a_page_cited_by_a_save_during_a_cut_round_is_created_at_the_next_opening() {
    let (tmp, a, mut b, note, _) = host_citing_john();
    let (ra, rb) = (tmp.path().join("a"), tmp.path().join("b"));
    let arrived = deliver(&ra, &rb, a.device_id().unwrap(), &note);
    b.merge_arrived(&[arrived]).unwrap();
    let text = b.read(&note).unwrap().text;
    b.write(&note, &format!("{text}And John 3:17.\n")).unwrap();
    drop(b);
    let b = open(&rb, &tmp.path().join("db"));
    assert!(john_pages(&b).iter().all(Option::is_some));
    assert!(b
        .get_by_path("Scripture/John/John 3/john 3.17.md")
        .unwrap()
        .is_some());
}

/// What arrived so far cites nothing, so no page waits yet: a citation the
/// user adds then must not make the host's pages here either.
#[test]
fn a_first_citation_saved_during_a_round_keeps_the_hosts_page_ids() {
    let (tmp, mut a, mut b, _, pages) = host_citing_john();
    let (ra, rb) = (tmp.path().join("a"), tmp.path().join("b"));
    let dev = a.device_id().unwrap().to_string();
    let plain = a
        .create(DocType::Note, "Plain", &Map::new(), "No Verse here.\n")
        .unwrap()
        .summary
        .id;

    let arrived = deliver(&ra, &rb, &dev, &plain);
    b.merge_arrived(&[arrived]).unwrap();
    let text = b.read(&plain).unwrap().text;
    b.write(&plain, &format!("{text}See John 3:16.\n")).unwrap();
    assert_eq!(john_pages(&b), [None, None, None], "created by the save");

    let arrived: Vec<_> = pages.iter().map(|p| deliver(&ra, &rb, &dev, p)).collect();
    b.merge_arrived(&arrived).unwrap();
    assert!(b.materialise_pending().unwrap().is_empty());
    let want: Vec<_> = pages.iter().cloned().map(Some).collect();
    assert_eq!(john_pages(&b), want, "each page once, with the host's id");
}

/// A page that cannot be made when the round ends (here a file where its
/// folder should go) holds back no other: not the round's, not those of
/// later saves, and not the next opening, which tries it again.
#[test]
fn a_page_that_cannot_be_made_holds_back_nothing_else() {
    let (tmp, a, mut b, note, _) = host_citing_john();
    let (ra, rb) = (tmp.path().join("a"), tmp.path().join("b"));
    let arrived = deliver(&ra, &rb, a.device_id().unwrap(), &note);
    b.merge_arrived(&[arrived]).unwrap();
    fs::create_dir_all(rb.join("Scripture")).unwrap();
    fs::write(rb.join("Scripture/Mark"), "in the way").unwrap();
    let text = b.read(&note).unwrap().text;
    b.write(&note, &format!("{text}And Mark 1:1, Romans 8:1.\n"))
        .unwrap();

    let failed = b.materialise_pending().unwrap_err();
    assert_eq!(failed.changed.len(), 6, "John's and Romans' pages are told");
    assert!(john_pages(&b).iter().all(Option::is_some));
    let has = |v: &Vault, p: &str| v.get_by_path(p).unwrap().is_some();
    assert!(has(&b, "Scripture/Romans/Romans 8/romans 8.1.md"));

    b.create(DocType::Note, "Later", &Map::new(), "See Luke 1:1.\n")
        .unwrap();
    assert!(has(&b, "Scripture/Luke/Luke 1/luke 1.1.md"));

    drop(b);
    let b = open(&rb, &tmp.path().join("db"));
    assert!(!has(&b, "Scripture/Mark/Mark 1/mark 1.1.md"));
    drop(b);
    fs::remove_file(rb.join("Scripture/Mark")).unwrap();
    let b = open(&rb, &tmp.path().join("db"));
    assert!(has(&b, "Scripture/Mark/Mark 1/mark 1.1.md"));
}

/// The iCloud arrival check and the rescan command reindex the folder and
/// leave merging to the merge queue, in its short steps: a scan that merged
/// would hold the Vault for every snapshot that arrived at once.
#[test]
fn a_scan_without_merging_leaves_arrived_snapshots_to_the_merge_queue() {
    let (tmp, a, mut b, note, _) = host_citing_john();
    let (ra, rb) = (tmp.path().join("a"), tmp.path().join("b"));
    deliver(&ra, &rb, a.device_id().unwrap(), &note);

    b.scan_without_merging().unwrap();
    assert!(b.read(&note).is_err(), "merged by the scan");

    b.apply_remote().unwrap();
    assert!(b.read(&note).unwrap().text.contains("John 3:16"));
}

/// Folder sync brings another Device's edit of a document this Device holds:
/// the file first, then its snapshot. A scan that meets the file before the
/// merge must keep it as it arrived, not take it for a stale copy of this
/// Device's older text; the merge then holds both Devices' lines.
#[test]
fn a_scan_keeps_an_arrived_file_whose_snapshot_waits_for_the_merge() {
    let (tmp, mut a, mut b, note, _) = host_citing_john();
    let (ra, rb) = (tmp.path().join("a"), tmp.path().join("b"));
    let dev = a.device_id().unwrap().to_string();
    let arrived = deliver(&ra, &rb, &dev, &note);
    b.merge_arrived(&[arrived]).unwrap();
    let base = b.read(&note).unwrap().text;
    b.write(&note, &format!("{base}B line.\n")).unwrap();
    a.write(&note, &format!("{base}A line.\n")).unwrap();

    let path = a.read(&note).unwrap().summary.path;
    let file = rb.join(&path);
    fs::copy(ra.join(&path), &file).unwrap();
    let earlier = std::time::SystemTime::now() - std::time::Duration::from_secs(60);
    fs::File::options()
        .write(true)
        .open(&file)
        .unwrap()
        .set_modified(earlier)
        .unwrap();
    deliver(&ra, &rb, &dev, &note);

    b.scan_without_merging().unwrap();
    let on_disk = fs::read_to_string(&file).unwrap();
    assert!(
        on_disk.contains("A line."),
        "rewritten by the scan: {on_disk}"
    );
    assert!(b.read(&note).unwrap().text.contains("A line."));

    b.apply_remote().unwrap();
    let merged = b.read(&note).unwrap().text;
    assert!(
        merged.contains("A line.") && merged.contains("B line."),
        "{merged}"
    );
    assert_eq!(fs::read_to_string(&file).unwrap(), merged);
}

/// The folder watcher sees every file a merge or a save wrote, already
/// indexed as it is on disk: those are not indexed again, an outside edit
/// is. Either way the summary comes back, for the watcher to announce: a
/// save emits nothing itself, and the other Panes and Windows refresh only
/// on that announcement.
#[test]
fn the_watcher_passes_over_a_file_the_index_already_holds() {
    let (tmp, a, mut b, note, _) = host_citing_john();
    let (ra, rb) = (tmp.path().join("a"), tmp.path().join("b"));
    let arrived = deliver(&ra, &rb, a.device_id().unwrap(), &note);
    b.merge_arrived(&[arrived]).unwrap();
    let held = b.read(&note).unwrap().summary;
    let path = held.path.clone();
    // A later mtime on the same text: indexing it again would record it.
    let later = std::time::SystemTime::now() + std::time::Duration::from_secs(120);
    fs::File::options()
        .write(true)
        .open(rb.join(&path))
        .unwrap()
        .set_modified(later)
        .unwrap();

    let d = b.file_changed(&path).unwrap().expect("announced");
    assert_eq!(d, held, "the merge's own write, not indexed again");
    assert_eq!(b.read(&note).unwrap().summary.mtime, held.mtime);

    let text = fs::read_to_string(rb.join(&path)).unwrap();
    fs::write(rb.join(&path), text.replace("See", "Read")).unwrap();
    let d = b.file_changed(&path).unwrap().expect("an outside edit");
    assert_eq!(d.id, note);
    assert!(b.read(&note).unwrap().text.contains("Read John 3:16"));
    let indexed = b.read(&note).unwrap().summary;
    assert_eq!(
        b.file_changed(&path).unwrap(),
        Some(indexed),
        "taken in once"
    );
}

/// Each line of `lines` in `text` exactly once.
fn holds_once(text: &str, lines: &[&str]) {
    for line in lines {
        assert_eq!(text.matches(line).count(), 1, "{line:?} in {text}");
    }
}

/// Stamp the snapshot of `id` that `device` sent, in `root`, `skew` seconds
/// from this Device's clock: Pairing keeps the sender's mtime.
fn stamp_snapshot(root: &std::path::Path, device: &str, id: &str, skew: i64) {
    let snap = root
        .join(engine::vault::HIDDEN_DIR)
        .join("sync")
        .join(device)
        .join(format!("{id}.loro"));
    let now = std::time::SystemTime::now();
    let d = std::time::Duration::from_secs(skew.unsigned_abs());
    let at = if skew >= 0 { now + d } else { now - d };
    fs::File::options()
        .write(true)
        .open(snap)
        .unwrap()
        .set_modified(at)
        .unwrap();
}

/// Append `line` to `rel` in `root` as Obsidian would, a moment after what
/// came before, and let the watcher see it.
fn edit_outside(v: &mut Vault, root: &std::path::Path, rel: &str, line: &str) {
    std::thread::sleep(std::time::Duration::from_millis(20));
    let file = root.join(rel);
    let text = fs::read_to_string(&file).unwrap();
    fs::write(&file, format!("{text}{line}\n")).unwrap();
    v.file_changed(rel).unwrap();
}

/// F37: the other Device's edit has arrived and waits for the merge when the
/// user edits the Note in Obsidian. Both edits end on both Devices, once
/// each, whichever way the other Device's clock is off.
fn an_outside_edit_while_an_arrived_edit_waits(skew: Option<i64>) {
    let (tmp, mut a, mut b, note, _) = host_citing_john();
    let (ra, rb) = (tmp.path().join("a"), tmp.path().join("b"));
    let (da, db) = (
        a.device_id().unwrap().to_string(),
        b.device_id().unwrap().to_string(),
    );
    let arrived = deliver(&ra, &rb, &da, &note);
    b.merge_arrived(&[arrived]).unwrap();
    let path = b.read(&note).unwrap().summary.path;

    let base = a.read(&note).unwrap().text;
    a.write(&note, &format!("{base}A line.\n")).unwrap();
    deliver(&ra, &rb, &da, &note);
    if let Some(skew) = skew {
        stamp_snapshot(&rb, &da, &note, skew);
    }
    edit_outside(&mut b, &rb, &path, "Obsidian line.");

    b.apply_remote().unwrap();
    let on_b = fs::read_to_string(rb.join(&path)).unwrap();
    holds_once(&on_b, &["See John 3:16.", "A line.", "Obsidian line."]);

    deliver(&rb, &ra, &db, &note);
    a.apply_remote().unwrap();
    let on_a = a.read(&note).unwrap().text;
    holds_once(&on_a, &["See John 3:16.", "A line.", "Obsidian line."]);
}

#[test]
fn an_outside_edit_while_an_arrived_edit_waits_keeps_both() {
    an_outside_edit_while_an_arrived_edit_waits(None);
}

#[test]
fn an_outside_edit_keeps_both_when_the_sender_clock_runs_ahead() {
    an_outside_edit_while_an_arrived_edit_waits(Some(60 * 60));
}

#[test]
fn an_outside_edit_keeps_both_when_the_sender_clock_runs_behind() {
    an_outside_edit_while_an_arrived_edit_waits(Some(-60 * 60));
}

/// F37: a snapshot that brings nothing new waits for the merge (sent again)
/// when the user edits the Note in Obsidian. The edit is recorded and
/// published, and an edit arriving later does not overwrite it.
#[test]
fn an_outside_edit_while_a_snapshot_with_nothing_new_waits_is_recorded() {
    let (tmp, mut a, mut b, note, _) = host_citing_john();
    let (ra, rb) = (tmp.path().join("a"), tmp.path().join("b"));
    let (da, db) = (
        a.device_id().unwrap().to_string(),
        b.device_id().unwrap().to_string(),
    );
    let arrived = deliver(&ra, &rb, &da, &note);
    b.merge_arrived(&[arrived]).unwrap();
    let path = b.read(&note).unwrap().summary.path;

    std::thread::sleep(std::time::Duration::from_millis(20));
    deliver(&ra, &rb, &da, &note);
    edit_outside(&mut b, &rb, &path, "Obsidian line.");
    b.apply_remote().unwrap();

    deliver(&rb, &ra, &db, &note);
    a.apply_remote().unwrap();
    let on_a = a.read(&note).unwrap().text;
    holds_once(&on_a, &["Obsidian line."]);

    a.write(&note, &format!("{on_a}A later line.\n")).unwrap();
    deliver(&ra, &rb, &da, &note);
    b.apply_remote().unwrap();
    let on_b = fs::read_to_string(rb.join(&path)).unwrap();
    holds_once(
        &on_b,
        &["See John 3:16.", "Obsidian line.", "A later line."],
    );
}

/// F39: a snapshot that never imports (damaged here) must not stop the
/// document's outside edits being recorded.
#[test]
fn a_snapshot_that_never_imports_does_not_stop_outside_edits() {
    let (tmp, a, mut b, note, _) = host_citing_john();
    let (ra, rb) = (tmp.path().join("a"), tmp.path().join("b"));
    let (da, db) = (
        a.device_id().unwrap().to_string(),
        b.device_id().unwrap().to_string(),
    );
    let mut a = a;
    let arrived = deliver(&ra, &rb, &da, &note);
    b.merge_arrived(&[arrived]).unwrap();
    let path = b.read(&note).unwrap().summary.path;

    std::thread::sleep(std::time::Duration::from_millis(20));
    let snap = rb
        .join(engine::vault::HIDDEN_DIR)
        .join("sync")
        .join(&da)
        .join(format!("{note}.loro"));
    fs::write(&snap, b"not a snapshot").unwrap();
    let _ = b.apply_remote();
    edit_outside(&mut b, &rb, &path, "Obsidian line.");
    edit_outside(&mut b, &rb, &path, "Then a later one.");

    deliver(&rb, &ra, &db, &note);
    a.apply_remote().unwrap();
    let on_a = a.read(&note).unwrap().text;
    holds_once(
        &on_a,
        &["See John 3:16.", "Obsidian line.", "Then a later one."],
    );
}
