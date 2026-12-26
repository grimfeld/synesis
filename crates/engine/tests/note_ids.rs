//! A Note's `id` is written by hand, by another tool or on another Device, and
//! names the files that hold its history. One that cannot is not used.
use engine::document::DocType;
use engine::scripture::Lang;
use engine::Vault;
use std::fs;
use std::path::{Path, PathBuf};

fn open(root: &Path, data: &Path) -> Vault {
    Vault::open(root, data, Lang::En).unwrap()
}

/// Every file below `dir` whose name ends in `.loro`.
fn snapshots(dir: &Path) -> Vec<PathBuf> {
    fs::read_dir(dir)
        .unwrap()
        .flatten()
        .flat_map(|e| match e.path() {
            p if p.is_dir() => snapshots(&p),
            p if p.to_string_lossy().ends_with(".loro") => vec![p],
            _ => vec![],
        })
        .collect()
}

/// Neither a path nor a name no disk takes: the Vault opens, nothing is written
/// outside it, the file stays as it was, and an edit is kept.
#[test]
fn an_id_that_cannot_name_a_file_is_not_used() {
    let long = "x".repeat(300);
    let tmp = tempfile::tempdir().unwrap();
    let absolute = tmp.path().join("escaped").to_string_lossy().to_string();
    for (n, id) in [
        absolute.as_str(),
        "../../../../../escaped",
        "..\\\\..\\\\escaped",
        "C:escaped",
        "a\\0b",
        "a\\nb",
        &long,
    ]
    .into_iter()
    .enumerate()
    {
        let (root, data) = (
            tmp.path().join(format!("a/b/vault{n}")),
            tmp.path().join(format!("a/b/data{n}")),
        );
        let file = root.join("Notes/odd.md");
        fs::create_dir_all(root.join("Notes")).unwrap();
        let text = format!("---\nid: \"{id}\"\n---\nWords.\n");
        fs::write(&file, &text).unwrap();
        fs::write(root.join("Notes/other.md"), "Other words.\n").unwrap();

        for _ in 0..2 {
            let v = open(&root, &data);
            assert_eq!(v.list(Some(DocType::Note)).unwrap().len(), 2, "{id:?}");
        }
        assert_eq!(fs::read_to_string(&file).unwrap(), text, "{id:?}");

        let mut v = open(&root, &data);
        let docs = v.list(Some(DocType::Note)).unwrap();
        let odd = docs.iter().find(|d| d.path == "Notes/odd.md").unwrap();
        let view = v.write(&odd.id, &format!("{text}More.\n")).unwrap();
        assert!(view.text.ends_with("Words.\nMore.\n"), "{}", view.text);

        let stray: Vec<_> = snapshots(tmp.path())
            .into_iter()
            .filter(|p| !p.starts_with(tmp.path().join("a/b")))
            .collect();
        assert!(stray.is_empty(), "{id:?}: {stray:?}");
        for p in snapshots(&root).iter().chain(&snapshots(&data)) {
            let name = p.file_name().unwrap().to_string_lossy().to_string();
            assert!(!name.contains("escaped"), "{id:?}: {p:?}");
        }
    }
}

/// Ids other tools write stay as they are: the Note keeps its history.
#[test]
fn an_id_from_another_tool_is_kept() {
    for id in [
        "2024-01-01T10:00",
        "What is love?",
        "Éphésiens 2",
        "..",
        "202401011000",
    ] {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("vault");
        fs::create_dir_all(root.join("Notes")).unwrap();
        let text = format!("---\nid: \"{id}\"\n---\nWords.\n");
        fs::write(root.join("Notes/a.md"), text).unwrap();
        let mut v = open(&root, &tmp.path().join("data"));
        assert_eq!(v.get(id).unwrap().unwrap().path, "Notes/a.md");
        assert!(!v.history(id).unwrap().is_empty(), "{id}");
    }
}

/// The same id sent by another Device, inside the Note's text.
#[test]
fn an_id_sent_by_another_device_cannot_leave_the_vault() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let mut a = open(&root, &tmp.path().join("devA"));
    let mut b = open(&root, &tmp.path().join("devB"));
    let doc = b
        .create(DocType::Note, "Sent", &serde_json::Map::new(), "Words.")
        .unwrap()
        .summary;
    fs::remove_file(root.join(&doc.path)).unwrap();
    let snap = root
        .join(engine::vault::HIDDEN_DIR)
        .join("sync")
        .join(b.device_id().unwrap())
        .join(format!("{}.loro", doc.id));
    let loro = loro::LoroDoc::new();
    loro.import(&fs::read(&snap).unwrap()).unwrap();
    let escaped = tmp.path().join("escaped");
    let forged = format!("---\nid: {}\n---\nForged.\n", escaped.display());
    loro.get_text("body")
        .update(&forged, Default::default())
        .unwrap();
    loro.commit();
    fs::write(&snap, loro.export(loro::ExportMode::Snapshot).unwrap()).unwrap();
    // A name so long that nothing can be saved beside it.
    fs::copy(
        &snap,
        snap.with_file_name(format!("{}.loro", "x".repeat(245))),
    )
    .unwrap();

    a.apply_remote().unwrap();
    drop(a);
    let a = open(&root, &tmp.path().join("devA"));
    assert!(!tmp.path().join("escaped.loro").exists());
    assert_eq!(a.list(Some(DocType::Note)).unwrap().len(), 1);
}

fn write(root: &Path, rel: &str, text: &str) {
    let p = root.join(rel);
    fs::create_dir_all(p.parent().unwrap()).unwrap();
    fs::write(p, text).unwrap();
}

fn paths(v: &Vault, t: DocType) -> Vec<String> {
    let mut p: Vec<_> = v
        .list(Some(t))
        .unwrap()
        .into_iter()
        .map(|d| d.path)
        .collect();
    p.sort();
    p
}

/// Where this Device keeps the history of the document `id`.
fn history_file(root: &Path, data: &Path, id: &str) -> PathBuf {
    engine::vault::local_dir_for(data, &root.canonicalize().unwrap())
        .join("crdt")
        .join(format!("{id}.loro"))
}

fn published(root: &Path, v: &Vault, id: &str) -> PathBuf {
    root.join(engine::vault::HIDDEN_DIR)
        .join("sync")
        .join(v.device_id().unwrap())
        .join(format!("{id}.loro"))
}

/// A Note whose history cannot be saved (an `id` Windows takes for no file
/// name, a full disk) is listed and edited all the same, and its history is
/// saved by the first scan that can, after a restart too.
#[test]
fn a_note_whose_history_cannot_be_saved_is_still_there() {
    for restart in [false, true] {
        let tmp = tempfile::tempdir().unwrap();
        let (root, data) = (tmp.path().join("vault"), tmp.path().join("data"));
        write(&root, "Notes/a.md", "---\nid: X1\n---\nWords.\n");
        write(&root, "Notes/b.md", "Other words.\n");
        // A folder where the history goes.
        let file = history_file(&root, &data, "X1");
        fs::create_dir_all(&file).unwrap();

        let mut v = open(&root, &data);
        assert_eq!(paths(&v, DocType::Note), ["Notes/a.md", "Notes/b.md"]);
        let edited = "---\nid: X1\n---\nWords.\nMore.\n";
        v.write("X1", edited).unwrap();
        assert_eq!(fs::read_to_string(root.join("Notes/a.md")).unwrap(), edited);

        if restart {
            drop(v);
            v = open(&root, &data);
            assert_eq!(paths(&v, DocType::Note), ["Notes/a.md", "Notes/b.md"]);
        }
        fs::remove_dir(&file).unwrap();
        v.scan().unwrap();
        assert!(file.is_file(), "restart {restart}: not saved");
        assert!(published(&root, &v, "X1").is_file(), "not published");
        drop(v);
        let mut v = open(&root, &data);
        assert!(!v.history("X1").unwrap().is_empty(), "restart {restart}");
        assert!(v.scan().unwrap().is_empty(), "read again for nothing");
    }
}

/// Put a folder where `file` goes, so nothing can be written there. Returns
/// what was in it.
fn block(file: &Path) -> Option<Vec<u8>> {
    let old = fs::read(file).ok();
    let _ = fs::remove_file(file);
    fs::create_dir_all(file).unwrap();
    old
}

fn unblock(file: &Path, old: Option<Vec<u8>>) {
    fs::remove_dir(file).unwrap();
    if let Some(bytes) = old {
        fs::write(file, bytes).unwrap();
    }
}

fn snapshot(file: &Path) -> loro::LoroDoc {
    let doc = loro::LoroDoc::new();
    doc.import(&fs::read(file).unwrap()).unwrap();
    doc
}

fn is_deleted(file: &Path) -> bool {
    matches!(
        snapshot(file).get_map("meta").get("deleted"),
        Some(loro::ValueOrContainer::Value(loro::LoroValue::Bool(true)))
    )
}

/// The same when only the copy for the other Devices could not be written,
/// whether there was an older one or none, and after a restart too.
#[test]
fn an_edit_that_could_not_be_published_is_published_later() {
    for (restart, first) in [(false, false), (false, true), (true, false), (true, true)] {
        let case = format!("restart {restart}, first {first}");
        let tmp = tempfile::tempdir().unwrap();
        let (root, data) = (tmp.path().join("vault"), tmp.path().join("data"));
        fs::create_dir_all(&root).unwrap();
        let mut v = open(&root, &data);
        let file = published(&root, &v, "X1");
        write(&root, "Notes/a.md", "---\nid: X1\n---\nWords.\n");
        if !first {
            v.scan().unwrap();
        }
        let old = block(&file);
        v.scan().unwrap();
        v.write("X1", "---\nid: X1\n---\nWords.\nMore.\n").unwrap();
        assert_eq!(paths(&v, DocType::Note), ["Notes/a.md"]);
        if restart {
            drop(v);
            v = open(&root, &data);
        }
        unblock(&file, old);
        v.scan().unwrap();
        let body = snapshot(&file).get_text("body").to_string();
        assert!(body.contains("More."), "{case}: {body}");
    }
}

/// The retry sends only what it can read: a history that cannot be read now is
/// neither overwritten nor published as an empty one.
#[test]
fn a_history_that_cannot_be_read_is_never_published_empty() {
    let tmp = tempfile::tempdir().unwrap();
    let (root, data) = (tmp.path().join("vault"), tmp.path().join("data"));
    write(&root, "Notes/a.md", "---\nid: X1\n---\nWords.\n");
    let mut v = open(&root, &data);
    let (local, file) = (history_file(&root, &data, "X1"), published(&root, &v, "X1"));
    let old = block(&file);
    v.write("X1", "---\nid: X1\n---\nWords.\nMore.\n").unwrap();
    // Only the history is left to retry: no file leads a scan to the Note.
    v.delete("X1").unwrap();
    drop(v);
    let good = fs::read(&local).unwrap();
    fs::write(&local, b"not a history").unwrap();
    unblock(&file, old.clone());

    let mut v = open(&root, &data);
    v.scan().unwrap();
    assert_eq!(fs::read(&local).unwrap(), b"not a history");
    assert_eq!(fs::read(&file).ok(), old);

    // Readable again: the next scan reads it, without a restart.
    fs::write(&local, good).unwrap();
    v.scan().unwrap();
    assert!(is_deleted(&file));
}

/// Where this Device notes that `id`'s history is still to be written.
fn marker(root: &Path, data: &Path, id: &str) -> PathBuf {
    let history = history_file(root, data, id);
    history
        .with_file_name("unsaved")
        .join(format!("{id}.unsaved"))
}

/// Pairing sends what could not be sent before, without waiting for a scan.
#[test]
fn pairing_starts_with_what_could_not_be_published() {
    let tmp = tempfile::tempdir().unwrap();
    let (root, data) = (tmp.path().join("vault"), tmp.path().join("data"));
    write(&root, "Notes/a.md", "---\nid: X1\n---\nWords.\n");
    let mut v = open(&root, &data);
    let file = published(&root, &v, "X1");
    let old = block(&file);
    v.write("X1", "---\nid: X1\n---\nWords.\nMore.\n").unwrap();
    unblock(&file, old);
    v.publish_missing().unwrap();
    let body = snapshot(&file).get_text("body").to_string();
    assert!(body.contains("More."), "{body}");
}

/// The disk may refuse the marker of a failed save along with the save. The
/// marker is then written at a later try, so a restart forgets nothing.
#[test]
fn a_marker_that_could_not_be_written_is_written_later() {
    let tmp = tempfile::tempdir().unwrap();
    let (root, data) = (tmp.path().join("vault"), tmp.path().join("data"));
    write(&root, "Notes/a.md", "---\nid: X1\n---\nWords.\n");
    let mut v = open(&root, &data);
    let file = published(&root, &v, "X1");
    let markers = marker(&root, &data, "X1").parent().unwrap().to_path_buf();
    let _ = fs::remove_dir(&markers);
    fs::write(&markers, b"in the way").unwrap();
    let old = block(&file);
    v.write("X1", "---\nid: X1\n---\nWords.\nMore.\n").unwrap();
    fs::remove_file(&markers).unwrap();
    v.scan().unwrap();
    drop(v);

    unblock(&file, old);
    drop(open(&root, &data));
    let body = snapshot(&file).get_text("body").to_string();
    assert!(body.contains("More."), "{body}");
}

/// A Note removed before any of its history was written leaves nothing to try.
#[test]
fn a_marker_with_nothing_behind_it_is_dropped() {
    let tmp = tempfile::tempdir().unwrap();
    let (root, data) = (tmp.path().join("vault"), tmp.path().join("data"));
    write(&root, "Notes/a.md", "---\nid: X1\n---\nWords.\n");
    let (local, marker) = (history_file(&root, &data, "X1"), marker(&root, &data, "X1"));
    block(&local);
    drop(open(&root, &data));
    assert!(marker.exists());
    fs::remove_file(root.join("Notes/a.md")).unwrap();
    unblock(&local, None);
    let v = open(&root, &data);
    assert!(!marker.exists());
    assert!(!published(&root, &v, "X1").exists());
}

/// Another Device's change to the same Note, arriving in between, does not
/// make the edit pass for published.
#[test]
fn a_change_arriving_before_the_retry_does_not_cancel_it() {
    let tmp = tempfile::tempdir().unwrap();
    let (root, data) = (tmp.path().join("vault"), tmp.path().join("data"));
    write(&root, "Notes/a.md", "---\nid: X1\n---\nWords.\n");
    let mut v = open(&root, &data);
    let file = published(&root, &v, "X1");
    let theirs = snapshot(&file);
    let old = block(&file);
    v.write("X1", "---\nid: X1\n---\nOurs.\nWords.\n").unwrap();
    unblock(&file, old);

    let body = theirs.get_text("body");
    body.insert(body.len_unicode(), "Theirs.\n").unwrap();
    theirs.commit();
    let from = file
        .parent()
        .unwrap()
        .with_file_name("01JZZZZZZZZZZZZZZZZZZZZZZZ");
    fs::create_dir_all(&from).unwrap();
    let bytes = theirs.export(loro::ExportMode::Snapshot).unwrap();
    fs::write(from.join("X1.loro"), bytes).unwrap();

    v.scan().unwrap();
    let merged = fs::read_to_string(root.join("Notes/a.md")).unwrap();
    assert!(
        merged.contains("Ours.") && merged.contains("Theirs."),
        "{merged}"
    );
    let body = snapshot(&file).get_text("body").to_string();
    assert!(body.contains("Ours."), "not published: {body}");
}

/// Deleting such a Note deletes it, and the other Devices are told once the
/// history can be written.
#[test]
fn a_note_whose_history_cannot_be_saved_is_deleted() {
    for (local, restart) in [(true, false), (false, false), (false, true)] {
        let case = format!("local {local}, restart {restart}");
        let tmp = tempfile::tempdir().unwrap();
        let (root, data) = (tmp.path().join("vault"), tmp.path().join("data"));
        write(&root, "Notes/a.md", "---\nid: X1\n---\nWords.\n");
        let mut v = open(&root, &data);
        let file = published(&root, &v, "X1");
        let blocked = if local {
            history_file(&root, &data, "X1")
        } else {
            file.clone()
        };
        let old = block(&blocked);
        v.delete("X1").unwrap();
        assert!(!root.join("Notes/a.md").exists());
        assert!(paths(&v, DocType::Note).is_empty(), "{case}: still listed");
        if restart {
            drop(v);
            v = open(&root, &data);
        }
        unblock(&blocked, old);
        v.scan().unwrap();
        assert!(is_deleted(&file), "{case}: the others are not told");
        assert!(paths(&v, DocType::Note).is_empty(), "{case}: came back");
    }
}

/// A save that fails again and again leaves nothing behind.
#[test]
fn a_failed_save_leaves_no_temporary_file() {
    let tmp = tempfile::tempdir().unwrap();
    let (root, data) = (tmp.path().join("vault"), tmp.path().join("data"));
    write(&root, "Notes/a.md", "---\nid: X1\n---\nRomans 8:28.\n");
    // Where the history goes, and where a Scripture page goes.
    block(&history_file(&root, &data, "X1"));
    let mut v = open(&root, &data);
    let page = v.list(Some(DocType::Verse)).unwrap()[0].path.clone();
    fs::remove_file(root.join(&page)).unwrap();
    v.scan().unwrap();
    block(&root.join(&page));
    for _ in 0..3 {
        v.scan().unwrap();
    }
    let left: Vec<_> = walkdir::WalkDir::new(tmp.path())
        .into_iter()
        .flatten()
        .filter(|e| e.file_name().to_string_lossy().contains("tmp-"))
        .map(|e| e.path().to_path_buf())
        .collect();
    assert!(left.is_empty(), "{left:?}");
}

/// Such a document's Board does not stop the Vault from opening, nor does it
/// keep the other documents from being published for Pairing.
#[test]
fn a_history_that_cannot_be_saved_stops_nothing_else() {
    let tmp = tempfile::tempdir().unwrap();
    let (root, data) = (tmp.path().join("vault"), tmp.path().join("data"));
    write(&root, "Compositions/talk.md", "---\nid: X1\n---\nTalk.\n");
    write(
        &root,
        "Compositions/talk.canvas",
        r#"{"nodes":[{"id":"n","type":"text","text":"Hi","x":0,"y":0,"width":9,"height":9}],"edges":[]}"#,
    );
    for n in ["X0", "X2"] {
        write(
            &root,
            &format!("Notes/{n}.md"),
            &format!("---\nid: {n}\n---\nWords.\n"),
        );
    }
    let file = history_file(&root, &data, "X1");
    fs::create_dir_all(&file).unwrap();
    let mut v = open(&root, &data);
    assert_eq!(paths(&v, DocType::Composition), ["Compositions/talk.md"]);

    for n in ["X0", "X2"] {
        fs::remove_file(published(&root, &v, n)).unwrap();
    }
    v.publish_missing().unwrap();
    for n in ["X0", "X2"] {
        assert!(published(&root, &v, n).is_file(), "{n}");
    }
    // Its Board is opened and saved too.
    let mut board = v.read_board("X1").unwrap().unwrap();
    board.nodes[0].x = 7.into();
    v.write_board("X1", &board).unwrap();
    // The app's own save is not taken for a change made elsewhere.
    let rel = "Compositions/talk.canvas";
    assert!(v.fold_board_file(rel).unwrap().is_none());
    board.nodes[0].y = 8;
    fs::write(root.join(rel), board.to_json()).unwrap();
    assert!(v.fold_board_file(rel).unwrap().is_some());
    let text = fs::read_to_string(root.join("Compositions/talk.canvas")).unwrap();
    assert!(
        text.contains("\"x\":7") || text.contains("\"x\": 7"),
        "{text}"
    );
    fs::remove_dir(&file).unwrap();
    v.scan().unwrap();
    drop(v);
    let mut v = open(&root, &data);
    let now = v.history("X1").unwrap()[0].frontier.clone();
    let board = v.board_at("X1", &now).unwrap().unwrap();
    assert_eq!(board.nodes.len(), 1);
}

/// A Note whose Scripture pages could not be written gets them later.
#[test]
fn scripture_pages_that_could_not_be_written_are_written_later() {
    let tmp = tempfile::tempdir().unwrap();
    let (root, data) = (tmp.path().join("vault"), tmp.path().join("data"));
    write(&root, "Notes/a.md", "---\nid: X1\n---\nRomans 8:28.\n");
    write(&root, "Scripture", "a file where the folder goes");
    drop(open(&root, &data));
    let v = open(&root, &data);
    assert_eq!(paths(&v, DocType::Note), ["Notes/a.md"]);
    drop(v);
    fs::remove_file(root.join("Scripture")).unwrap();
    let v = open(&root, &data);
    assert!(root.join("Scripture").is_dir(), "the pages are missing");
    assert_eq!(paths(&v, DocType::Note), ["Notes/a.md"]);
}

/// A path in Folders so deep that the disk takes it, and no longer one: no
/// temporary file fits beside it.
fn deepest_path(root: &Path) -> String {
    let root = root.canonicalize().unwrap();
    let name = |n: usize| "x".repeat(n);
    let fits = |rel: &str| match fs::symlink_metadata(root.join(rel)) {
        Ok(_) => true,
        Err(e) => e.kind() == std::io::ErrorKind::NotFound,
    };
    let mut folder = "Notes".to_string();
    while fits(&format!("{folder}/{}/{}.md", name(40), name(40))) {
        folder = format!("{folder}/{}", name(40));
        fs::create_dir_all(root.join(&folder)).unwrap();
    }
    let paths = (1..=40).rev().map(|n| format!("{folder}/{}.md", name(n)));
    paths.into_iter().find(|rel| fits(rel)).unwrap()
}

/// A file the scan cannot index is left out and tried again: the Vault opens
/// with all the others. Here a file with no `id`, whose path leaves no room
/// for the temporary file that would give it one.
#[test]
fn a_file_that_cannot_be_indexed_never_keeps_the_vault_shut() {
    let tmp = tempfile::tempdir().unwrap();
    let (root, data) = (tmp.path().join("vault"), tmp.path().join("data"));
    fs::create_dir_all(&root).unwrap();
    let long = deepest_path(&root);
    write(&root, &long, "Words.\n");
    write(&root, "Notes/b.md", "Other words.\n");
    let mut v = open(&root, &data);
    assert_eq!(paths(&v, DocType::Note), ["Notes/b.md"]);
    fs::rename(root.join(&long), root.join("Notes/a.md")).unwrap();
    v.scan().unwrap();
    assert_eq!(paths(&v, DocType::Note), ["Notes/a.md", "Notes/b.md"]);
}
