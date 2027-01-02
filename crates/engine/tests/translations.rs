//! A Translation (CONTEXT.md, ADR 0037): its page in `Translations/`, read,
//! renamed and deleted through the Vault's public commands, and the built-in
//! types of its Properties.
use engine::document::DocType;
use engine::properties::PropertyType;
use engine::scripture::Lang;
use engine::Vault;
use serde_json::{Map, Value};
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

#[test]
fn making_a_translation_writes_an_ordinary_page_in_its_folder() {
    let (tmp, mut v) = vault();
    let root = v.root().to_path_buf();
    let t = v
        .create(DocType::Translation, "Vulgate", &Map::new(), "")
        .unwrap();
    assert_eq!(t.summary.path, "Translations/vulgate.md");
    assert_eq!(t.summary.doc_type, DocType::Translation);
    let page = fs::read_to_string(root.join(&t.summary.path)).unwrap();
    assert!(page.contains("\ntype: translation\n"), "{page}");
    // A new Translation: no dates, no Language, not marked original-language.
    for line in [
        "\nstart: \"\"\n",
        "\nend: \"\"\n",
        "\nlanguage: \"\"\n",
        "\noriginal_text: false\n",
        "\naliases: []\n",
    ] {
        assert!(page.contains(line), "{line:?} missing from {page}");
    }

    let read = v.read(&t.summary.id).unwrap();
    assert_eq!(read.summary.title, "Vulgate");
    assert_eq!(read.frontmatter["original_text"], Value::Bool(false));

    // Read again on a Device that never saw it made.
    drop(v);
    let fresh = open(&root, &tmp.path().join("other-data"));
    assert_eq!(
        fresh
            .get_by_path("Translations/vulgate.md")
            .unwrap()
            .unwrap()
            .doc_type,
        DocType::Translation
    );
}

#[test]
fn a_translation_is_a_topical_subject_found_by_search() {
    let (_tmp, mut v) = vault();
    let t = v
        .create(DocType::Translation, "Septuagint", &Map::new(), "")
        .unwrap()
        .summary;
    let hits = v.search("Septuagint", 10).unwrap();
    assert!(hits.iter().any(|h| h.doc.id == t.id), "{hits:?}");
    assert!(DocType::Translation.is_subject());
    assert!(DocType::Translation.is_hub());
    assert!(DocType::Translation.is_linkable_target());
    assert!(DocType::Translation.is_creatable());
    assert!(!DocType::Translation.is_writing());
}

#[test]
fn renaming_a_translation_keeps_the_links_to_it() {
    let (_tmp, mut v) = vault();
    let t = v
        .create(DocType::Translation, "Vulgata", &Map::new(), "")
        .unwrap()
        .summary;
    let n = v
        .create(
            DocType::Note,
            "Jerome",
            &Map::new(),
            "He made the [[Vulgata]].",
        )
        .unwrap()
        .summary;
    let renamed = v.rename(&t.id, "Vulgate").unwrap();
    assert_eq!(renamed.summary.path, "Translations/vulgate.md");
    assert_eq!(renamed.summary.doc_type, DocType::Translation);
    let note = v.read(&n.id).unwrap();
    assert!(note.text.contains("[[Vulgate]]"), "{}", note.text);
    let back = v.backlinks(&t.id).unwrap();
    assert!(back.iter().any(|b| b.doc.id == n.id), "{back:?}");
}

#[test]
fn deleting_a_translation_removes_its_page() {
    let (_tmp, mut v) = vault();
    let root = v.root().to_path_buf();
    let t = v
        .create(DocType::Translation, "Geneva Bible", &Map::new(), "")
        .unwrap()
        .summary;
    v.delete(&t.id).unwrap();
    assert!(v.get(&t.id).unwrap().is_none());
    assert!(!root.join(&t.path).exists());
}

#[test]
fn existing_pages_become_translations_without_their_files_changing() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(root.join("Translations")).unwrap();
    fs::create_dir_all(root.join("Notes")).unwrap();
    // Each has its id already, so the Vault has no reason to write to either.
    let in_folder = "---\nid: PESHITTA\n---\n# Peshitta\nSyriac.\n";
    let by_type = "---\nid: OLDLATIN\ntype: translation\nlanguage: Latin\n---\n# Old Latin\n";
    fs::write(root.join("Translations/peshitta.md"), in_folder).unwrap();
    fs::write(root.join("Notes/old latin.md"), by_type).unwrap();
    let v = open(&root, &tmp.path().join("data"));
    for path in ["Translations/peshitta.md", "Notes/old latin.md"] {
        assert_eq!(
            v.get_by_path(path).unwrap().unwrap().doc_type,
            DocType::Translation,
            "{path}"
        );
    }
    assert_eq!(
        fs::read_to_string(root.join("Translations/peshitta.md")).unwrap(),
        in_folder
    );
    assert_eq!(
        fs::read_to_string(root.join("Notes/old latin.md")).unwrap(),
        by_type
    );
}

#[test]
fn a_vault_is_unchanged_until_a_first_translation_is_made() {
    let (_tmp, mut v) = vault();
    v.create(DocType::Note, "Seed", &Map::new(), "").unwrap();
    assert!(!v.root().join("Translations").exists());
}

#[test]
fn a_translations_properties_have_their_built_in_types() {
    let (_tmp, v) = vault();
    let s = v.property_schema();
    assert_eq!(s.type_of("start"), PropertyType::Date);
    assert_eq!(s.type_of("end"), PropertyType::Date);
    assert_eq!(s.type_of("language"), PropertyType::Text);
    assert_eq!(s.type_of("original_text"), PropertyType::Checkbox);
}

#[test]
fn a_type_the_user_set_for_one_of_these_names_is_kept() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(root.join(".bible-study")).unwrap();
    // Set before Translations existed, by an older version of the app.
    fs::write(
        root.join(".bible-study/properties.json"),
        r#"{"types":{"language":"list","original_text":"text"}}"#,
    )
    .unwrap();
    let mut v = open(&root, &tmp.path().join("data"));
    assert_eq!(v.property_schema().type_of("language"), PropertyType::List);
    assert_eq!(
        v.property_schema().type_of("original_text"),
        PropertyType::Text
    );
    // Still kept after another name's type is saved.
    v.set_property_type("anointed", PropertyType::Date).unwrap();
    drop(v);
    let v = open(&root, &tmp.path().join("data"));
    assert_eq!(v.property_schema().type_of("language"), PropertyType::List);
    assert_eq!(
        v.property_schema().type_of("original_text"),
        PropertyType::Text
    );
}
