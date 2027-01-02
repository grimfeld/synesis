//! Carries (CONTEXT.md; spec #688, ticket #698): an Artifact names the
//! Translations whose text is on it under `carries`, a list of links stored
//! only on the Artifact, and a Translation's carrying Artifacts are read from
//! the other side, oldest first by their `made` Date, never written. Asked
//! through `Query::ArtifactsCarrying`, as the UI asks.
use engine::properties::PropertyType;
use engine::query::{Answer, Query};
use engine::scripture::Lang;
use engine::Vault;
use std::fs;
use std::path::Path;

fn open(root: &Path, data: &Path) -> Vault {
    Vault::open(root, data, Lang::En).unwrap()
}

/// One page of a Vault: an Artifact `(title, made, carries)` or a Translation.
enum Page<'a> {
    Artifact(&'a str, &'a str, &'a [&'a str]),
    Translation(&'a str),
}

fn id(title: &str) -> String {
    title.to_uppercase().replace([' ', '-'], "_")
}

fn path(page: &Page) -> String {
    match page {
        Page::Artifact(t, ..) => format!("Artifacts/{}.md", t.to_lowercase()),
        Page::Translation(t) => format!("Translations/{}.md", t.to_lowercase()),
    }
}

fn text(page: &Page) -> String {
    match page {
        Page::Artifact(title, made, carries) => {
            let list: String = carries
                .iter()
                .map(|c| format!("\n  - \"[[{c}]]\""))
                .collect();
            let carries = if carries.is_empty() {
                " []".to_string()
            } else {
                list
            };
            format!(
                "---\nid: {}\ntype: artifact\ntitle: \"{title}\"\nmade: \"{made}\"\ncarries:{carries}\n---\n",
                id(title)
            )
        }
        Page::Translation(title) => {
            format!(
                "---\nid: {}\ntype: translation\ntitle: \"{title}\"\n---\n",
                id(title)
            )
        }
    }
}

/// A Vault of these pages, each with its id, so nothing is written on open.
fn vault_at(root: &Path, data: &Path, pages: &[Page]) -> Vault {
    fs::create_dir_all(root.join("Artifacts")).unwrap();
    fs::create_dir_all(root.join("Translations")).unwrap();
    for p in pages {
        fs::write(root.join(path(p)), text(p)).unwrap();
    }
    open(root, data)
}

fn vault(pages: &[Page]) -> (tempfile::TempDir, Vault) {
    let tmp = tempfile::tempdir().unwrap();
    let v = vault_at(&tmp.path().join("vault"), &tmp.path().join("data"), pages);
    (tmp, v)
}

/// The titles of the Artifacts that carry `title`, as the engine lists them.
fn carrying(v: &Vault, title: &str) -> Vec<String> {
    let id = v.resolve(title).unwrap().unwrap().id;
    match v.query(Query::ArtifactsCarrying { id }).unwrap() {
        Answer::Docs(d) => d.into_iter().map(|d| d.title).collect(),
        other => panic!("{other:?}"),
    }
}

use Page::{Artifact, Translation};

#[test]
fn the_artifacts_that_carry_a_translation_are_listed_oldest_first() {
    let (tmp, v) = vault(&[
        Translation("Septuagint"),
        Translation("Vulgate"),
        Artifact("Codex Alexandrinus", "c. 400 CE", &["Septuagint"]),
        Artifact("Codex Sinaiticus", "330–360 CE", &["Septuagint"]),
        Artifact("Codex Amiatinus", "c. 700 CE", &["Vulgate"]),
        Artifact("Rylands 458", "150 BCE", &["Septuagint"]),
        Artifact("A fragment", "", &["Septuagint"]),
    ]);
    // Oldest first by `made`, a range at its first year; undated last.
    assert_eq!(
        carrying(&v, "Septuagint"),
        [
            "Rylands 458",
            "Codex Sinaiticus",
            "Codex Alexandrinus",
            "A fragment"
        ]
    );
    assert_eq!(carrying(&v, "Vulgate"), ["Codex Amiatinus"]);
    // Worked out, never written in the Translation's file.
    let on_disk = fs::read_to_string(tmp.path().join("vault/Translations/septuagint.md")).unwrap();
    assert_eq!(on_disk, text(&Translation("Septuagint")));
}

#[test]
fn an_artifact_carrying_two_translations_is_listed_on_each_and_once() {
    let (_tmp, v) = vault(&[
        Translation("Greek New Testament"),
        Translation("Old Latin"),
        Artifact(
            "Codex Bezae",
            "c. 400 CE",
            &["Greek New Testament", "Old Latin", "Old Latin"],
        ),
    ]);
    assert_eq!(carrying(&v, "Greek New Testament"), ["Codex Bezae"]);
    assert_eq!(carrying(&v, "Old Latin"), ["Codex Bezae"]);
}

#[test]
fn artifacts_as_old_are_listed_by_title_whatever_its_case() {
    let (_tmp, v) = vault(&[
        Translation("Septuagint"),
        Artifact("Éphrem rescrit", "c. 450 CE", &["Septuagint"]),
        Artifact("codex Marchalianus", "c. 450 CE", &["Septuagint"]),
        Artifact("Zed", "", &["Septuagint"]),
        Artifact("alpha", "", &["Septuagint"]),
    ]);
    assert_eq!(
        carrying(&v, "Septuagint"),
        ["codex Marchalianus", "Éphrem rescrit", "alpha", "Zed"]
    );
}

#[test]
fn only_an_artifact_carries_and_only_a_translation_is_carried() {
    let (tmp, mut v) = vault(&[
        Translation("Septuagint"),
        Artifact("Codex Vaticanus", "c. 325 CE", &["Septuagint", "Origen"]),
    ]);
    let root = tmp.path().join("vault");
    fs::write(
        root.join("reading.md"),
        "---\nid: READING\ntype: note\ntitle: \"Reading\"\ncarries:\n  - \"[[Septuagint]]\"\n---\n",
    )
    .unwrap();
    fs::create_dir_all(root.join("Characters")).unwrap();
    fs::write(
        root.join("Characters/origen.md"),
        "---\nid: ORIGEN\ntype: character\ntitle: \"Origen\"\n---\n",
    )
    .unwrap();
    v.scan().unwrap();
    assert_eq!(carrying(&v, "Septuagint"), ["Codex Vaticanus"]);
    assert!(carrying(&v, "Origen").is_empty());
}

#[test]
fn renaming_the_translation_keeps_the_artifacts_that_carry_it() {
    let (tmp, mut v) = vault(&[
        Translation("LXX"),
        Artifact("Codex Sinaiticus", "330–360 CE", &["LXX"]),
    ]);
    let id = v.resolve("LXX").unwrap().unwrap().id;
    v.rename(&id, "Septuagint").unwrap();
    assert_eq!(carrying(&v, "Septuagint"), ["Codex Sinaiticus"]);
    // The link in the Artifact's file was rewritten, still a link.
    let text = fs::read_to_string(tmp.path().join("vault/Artifacts/codex sinaiticus.md")).unwrap();
    assert!(text.contains("[[Septuagint]]"), "{text}");
}

#[test]
fn renaming_the_artifact_keeps_what_it_carries() {
    let (_tmp, mut v) = vault(&[
        Translation("Septuagint"),
        Artifact("Sinaiticus", "330–360 CE", &["Septuagint"]),
    ]);
    let id = v.resolve("Sinaiticus").unwrap().unwrap().id;
    v.rename(&id, "Codex Sinaiticus").unwrap();
    assert_eq!(carrying(&v, "Septuagint"), ["Codex Sinaiticus"]);
}

#[test]
fn carries_is_a_built_in_list_and_a_type_the_user_set_is_kept() {
    let (_tmp, v) = vault(&[]);
    assert_eq!(v.property_schema().type_of("carries"), PropertyType::List);

    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(root.join(".bible-study")).unwrap();
    fs::write(
        root.join(".bible-study/properties.json"),
        r#"{"types":{"carries":"text"}}"#,
    )
    .unwrap();
    let v = vault_at(
        &root,
        &tmp.path().join("data"),
        &[
            Translation("Septuagint"),
            Artifact("Codex Sinaiticus", "330–360 CE", &["Septuagint"]),
        ],
    );
    assert_eq!(v.property_schema().type_of("carries"), PropertyType::Text);
    // Its links are still read, whatever the type.
    assert_eq!(carrying(&v, "Septuagint"), ["Codex Sinaiticus"]);
}
