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

/// A file the scan cannot index is left out and tried again: the Vault opens
/// with all the others.
#[test]
fn a_file_that_cannot_be_indexed_never_keeps_the_vault_shut() {
    let tmp = tempfile::tempdir().unwrap();
    let (root, data) = (tmp.path().join("vault"), tmp.path().join("data"));
    fs::create_dir_all(root.join("Notes")).unwrap();
    fs::write(root.join("Notes/a.md"), "---\nid: X1\n---\nWords.\n").unwrap();
    fs::write(root.join("Notes/b.md"), "Other words.\n").unwrap();
    // A folder where the Note's history goes.
    let real = root.canonicalize().unwrap();
    let taken = engine::vault::local_dir_for(&data, &real).join("crdt/X1.loro");
    fs::create_dir_all(&taken).unwrap();

    let mut v = open(&root, &data);
    let paths = |v: &Vault| {
        let mut p: Vec<_> = v
            .list(Some(DocType::Note))
            .unwrap()
            .into_iter()
            .map(|d| d.path)
            .collect();
        p.sort();
        p
    };
    assert_eq!(paths(&v), ["Notes/b.md"]);
    fs::remove_dir(&taken).unwrap();
    v.scan().unwrap();
    assert_eq!(paths(&v), ["Notes/a.md", "Notes/b.md"]);
}
