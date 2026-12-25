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

/// The same when only the copy for the other Devices could not be written.
#[test]
fn a_snapshot_that_could_not_be_published_is_published_later() {
    let tmp = tempfile::tempdir().unwrap();
    let (root, data) = (tmp.path().join("vault"), tmp.path().join("data"));
    fs::create_dir_all(&root).unwrap();
    let mut v = open(&root, &data);
    write(&root, "Notes/a.md", "---\nid: X1\n---\nWords.\n");
    let file = published(&root, &v, "X1");
    fs::create_dir_all(&file).unwrap();
    v.scan().unwrap();
    assert_eq!(paths(&v, DocType::Note), ["Notes/a.md"]);
    fs::remove_dir(&file).unwrap();
    v.scan().unwrap();
    assert!(file.is_file());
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

/// A file the scan cannot index is left out and tried again: the Vault opens
/// with all the others. Here a file with no `id`, whose name leaves no room
/// for the temporary file that would give it one.
#[test]
fn a_file_that_cannot_be_indexed_never_keeps_the_vault_shut() {
    let tmp = tempfile::tempdir().unwrap();
    let (root, data) = (tmp.path().join("vault"), tmp.path().join("data"));
    let long = format!("Notes/{}.md", "x".repeat(250));
    write(&root, &long, "Words.\n");
    write(&root, "Notes/b.md", "Other words.\n");
    let mut v = open(&root, &data);
    assert_eq!(paths(&v, DocType::Note), ["Notes/b.md"]);
    fs::rename(root.join(&long), root.join("Notes/a.md")).unwrap();
    v.scan().unwrap();
    assert_eq!(paths(&v, DocType::Note), ["Notes/a.md", "Notes/b.md"]);
}
