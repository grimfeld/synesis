//! An Artifact (CONTEXT.md, ADR 0038): its page in `Artifacts/`, made, read,
//! renamed and deleted through the Vault's public commands, the built-in types
//! of its Properties, and what it Holds.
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
fn making_an_artifact_writes_an_ordinary_page_with_its_empty_facts() {
    let (tmp, mut v) = vault();
    let root = v.root().to_path_buf();
    let a = v
        .create(DocType::Artifact, "Great Isaiah Scroll", &Map::new(), "")
        .unwrap();
    assert_eq!(a.summary.path, "Artifacts/great isaiah scroll.md");
    assert_eq!(a.summary.doc_type, DocType::Artifact);
    let page = fs::read_to_string(root.join(&a.summary.path)).unwrap();
    assert!(page.contains("\ntype: artifact\n"), "{page}");
    for line in [
        "\nkind: \"\"\n",
        "\nmade: \"\"\n",
        "\nmade_at: \"\"\n",
        "\nfound: \"\"\n",
        "\nfound_at: \"\"\n",
        "\nkept_at: \"\"\n",
        "\nholds: []\n",
        "\nurl: \"\"\n",
        "\naliases: []\n",
    ] {
        assert!(page.contains(line), "{line:?} missing from {page}");
    }

    let read = v.read(&a.summary.id).unwrap();
    assert_eq!(read.summary.title, "Great Isaiah Scroll");
    assert_eq!(read.frontmatter["holds"], Value::Array(vec![]));

    // Read again on a Device that never saw it made.
    drop(v);
    let fresh = open(&root, &tmp.path().join("other-data"));
    assert_eq!(
        fresh
            .get_by_path("Artifacts/great isaiah scroll.md")
            .unwrap()
            .unwrap()
            .doc_type,
        DocType::Artifact
    );
}

#[test]
fn an_artifact_is_a_topical_subject_found_by_search() {
    let (_tmp, mut v) = vault();
    let a = v
        .create(DocType::Artifact, "Tel Dan Stele", &Map::new(), "")
        .unwrap()
        .summary;
    let hits = v.search("Tel Dan", 10).unwrap();
    assert!(hits.iter().any(|h| h.doc.id == a.id), "{hits:?}");
    assert!(DocType::Artifact.is_subject());
    assert!(DocType::Artifact.is_hub());
    assert!(DocType::Artifact.is_linkable_target());
    assert!(DocType::Artifact.is_creatable());
    assert!(!DocType::Artifact.is_writing());
    assert_eq!(DocType::parse("artifact"), Some(DocType::Artifact));
    assert_eq!(DocType::Artifact.as_str(), "artifact");
    assert!(DocType::ALL.contains(&DocType::Artifact));
}

#[test]
fn renaming_an_artifact_keeps_the_links_to_it() {
    let (_tmp, mut v) = vault();
    let a = v
        .create(DocType::Artifact, "Isaiah Scroll", &Map::new(), "")
        .unwrap()
        .summary;
    let n = v
        .create(
            DocType::Note,
            "Qumran",
            &Map::new(),
            "Cave 1 held the [[Isaiah Scroll]].",
        )
        .unwrap()
        .summary;
    let renamed = v.rename(&a.id, "Great Isaiah Scroll").unwrap();
    assert_eq!(renamed.summary.path, "Artifacts/great isaiah scroll.md");
    assert_eq!(renamed.summary.doc_type, DocType::Artifact);
    let note = v.read(&n.id).unwrap();
    assert!(
        note.text.contains("[[Great Isaiah Scroll]]"),
        "{}",
        note.text
    );
    let back = v.backlinks(&a.id).unwrap();
    assert!(back.iter().any(|b| b.doc.id == n.id), "{back:?}");
}

#[test]
fn deleting_an_artifact_removes_its_page() {
    let (_tmp, mut v) = vault();
    let root = v.root().to_path_buf();
    let a = v
        .create(DocType::Artifact, "Pilate Stone", &Map::new(), "")
        .unwrap()
        .summary;
    v.delete(&a.id).unwrap();
    assert!(v.get(&a.id).unwrap().is_none());
    assert!(!root.join(&a.path).exists());
}

#[test]
fn existing_pages_become_artifacts_without_their_files_changing() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(root.join("Artifacts")).unwrap();
    fs::create_dir_all(root.join("Notes")).unwrap();
    // Each has its id already, so the Vault has no reason to write to either.
    let in_folder = "---\nid: MESHA\n---\n# Mesha Stele\nMoab.\n";
    let by_type = "---\nid: SILOAM\ntype: artifact\nkept_at: Istanbul\n---\n# Siloam inscription\n";
    fs::write(root.join("Artifacts/mesha stele.md"), in_folder).unwrap();
    fs::write(root.join("Notes/siloam inscription.md"), by_type).unwrap();
    let v = open(&root, &tmp.path().join("data"));
    for path in ["Artifacts/mesha stele.md", "Notes/siloam inscription.md"] {
        assert_eq!(
            v.get_by_path(path).unwrap().unwrap().doc_type,
            DocType::Artifact,
            "{path}"
        );
    }
    assert_eq!(
        fs::read_to_string(root.join("Artifacts/mesha stele.md")).unwrap(),
        in_folder
    );
    assert_eq!(
        fs::read_to_string(root.join("Notes/siloam inscription.md")).unwrap(),
        by_type
    );
}

#[test]
fn a_vault_is_unchanged_until_a_first_artifact_is_made() {
    let (_tmp, mut v) = vault();
    v.create(DocType::Note, "Seed", &Map::new(), "").unwrap();
    assert!(!v.root().join("Artifacts").exists());
}

#[test]
fn an_artifacts_properties_have_their_built_in_types() {
    let (_tmp, v) = vault();
    let s = v.property_schema();
    assert_eq!(s.type_of("kind"), PropertyType::Text);
    assert_eq!(s.type_of("url"), PropertyType::Text);
    assert_eq!(s.type_of("made"), PropertyType::Date);
    assert_eq!(s.type_of("made_at"), PropertyType::Link);
    assert_eq!(s.type_of("found_at"), PropertyType::Link);
    assert_eq!(s.type_of("found"), PropertyType::Text);
    assert_eq!(s.type_of("kept_at"), PropertyType::Text);
    assert_eq!(s.type_of("holds"), PropertyType::List);
}

#[test]
fn a_type_the_user_set_for_one_of_these_names_is_kept() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(root.join(".bible-study")).unwrap();
    // Set before Artifacts existed, by an older version of the app.
    fs::write(
        root.join(".bible-study/properties.json"),
        r#"{"types":{"made":"text","holds":"text","found":"number"}}"#,
    )
    .unwrap();
    let mut v = open(&root, &tmp.path().join("data"));
    let check = |v: &Vault| {
        let s = v.property_schema();
        assert_eq!(s.type_of("made"), PropertyType::Text);
        assert_eq!(s.type_of("holds"), PropertyType::Text);
        assert_eq!(s.type_of("found"), PropertyType::Number);
        // A name the user never typed is the built-in one.
        assert_eq!(s.type_of("kept_at"), PropertyType::Text);
        assert_eq!(s.type_of("made_at"), PropertyType::Link);
    };
    check(&v);
    // Still kept after another name's type is saved.
    v.set_property_type("anointed", PropertyType::Date).unwrap();
    drop(v);
    check(&open(&root, &tmp.path().join("data")));
}

/// The front matter of an Artifact whose `holds` is `items`, fences included,
/// as the page hands it to the engine.
fn holding(items: &str) -> String {
    format!("---\ntype: artifact\nholds: {items}\n---\n")
}

#[test]
fn holds_is_read_as_passages_and_text_that_is_not_one_is_kept_unread() {
    use engine::api::artifact_facts;
    let facts = artifact_facts(
        &holding(r#"["Isaiah 1–66", "Psalms 2; Ps 110:1", "the Songs of the Sabbath", "Isaiah"]"#),
        Lang::En,
    );
    let held: Vec<_> = facts
        .holds
        .iter()
        .map(|h| {
            (
                h.text.as_str(),
                h.read,
                h.passages
                    .iter()
                    .map(|p| p.display.clone())
                    .collect::<Vec<_>>(),
            )
        })
        .collect();
    assert_eq!(
        held,
        vec![
            ("Isaiah 1–66", true, vec!["Isaiah".to_string()]),
            (
                "Psalms 2; Ps 110:1",
                true,
                vec!["Psalms 2".to_string(), "Psalms 110:1".to_string()]
            ),
            ("the Songs of the Sabbath", false, vec![]),
            // A list item is one thing held, so a Book's name alone is the
            // whole Book, where prose would never read it (PLAN §5).
            ("Isaiah", true, vec!["Isaiah".to_string()]),
        ]
    );
}

#[test]
fn an_item_only_partly_a_passage_is_kept_as_typed_and_unread() {
    let facts = engine::api::artifact_facts(
        &holding(r#"["fragments of Isaiah 5", "Genesis 99"]"#),
        Lang::En,
    );
    assert!(facts.holds.iter().all(|h| !h.read && h.passages.is_empty()));
    assert_eq!(facts.holds[0].text, "fragments of Isaiah 5");
    assert_eq!(facts.holds[1].text, "Genesis 99");
}

#[test]
fn holds_written_as_one_text_is_one_item_and_blank_items_are_dropped() {
    let facts = engine::api::artifact_facts(&holding("Isaiah 40:1-5"), Lang::Fr);
    assert_eq!(facts.holds.len(), 1);
    assert_eq!(facts.holds[0].passages[0].display, "Isaïe 40:1-5");
    let facts = engine::api::artifact_facts(&holding(r#"["", "  "]"#), Lang::En);
    assert!(facts.holds.is_empty());
    let facts = engine::api::artifact_facts("---\ntype: artifact\n---\n", Lang::En);
    assert!(facts.holds.is_empty());
}

#[test]
fn an_artifacts_kind_is_one_of_five_or_none() {
    use engine::artifact::ArtifactKind;
    let kind =
        |k: &str| engine::api::artifact_facts(&format!("---\nkind: {k}\n---\n"), Lang::En).kind;
    assert_eq!(kind("manuscript"), Some(ArtifactKind::Manuscript));
    assert_eq!(kind("Inscription"), Some(ArtifactKind::Inscription));
    assert_eq!(kind("seal"), Some(ArtifactKind::Seal));
    assert_eq!(kind("coin"), Some(ArtifactKind::Coin));
    assert_eq!(kind("object"), Some(ArtifactKind::Object));
    assert_eq!(kind("\"\""), None);
    // Another word stays in the file and is read as no kind.
    assert_eq!(kind("papyrus"), None);
    assert_eq!(ArtifactKind::ALL.len(), 5);
}

#[test]
fn what_an_artifact_holds_is_never_a_mention_nor_counted_in_coverage() {
    let (_tmp, mut v) = vault();
    let before = v.coverage().unwrap();
    let mut fields = Map::new();
    fields.insert(
        "holds".into(),
        Value::Array(vec![Value::String("Isaiah 1–66".into())]),
    );
    let a = v
        .create(DocType::Artifact, "Great Isaiah Scroll", &fields, "")
        .unwrap();
    assert!(a.references.is_empty(), "{:?}", a.references);
    assert_eq!(v.coverage().unwrap().len(), before.len());
    // Written about in its page's text, it is a Mention like anywhere else.
    let n = v
        .create(DocType::Note, "Reading", &Map::new(), "Isaiah 53 matters.")
        .unwrap();
    assert!(!n.references.is_empty());
    let cov = v.coverage().unwrap();
    assert_eq!(cov.len(), before.len() + 1, "{cov:?}");
    assert!(cov
        .iter()
        .all(|c| c.book == 23 && c.chapter == 53 && c.count == 1));
}

/// An Artifact made with these facts and this text.
fn artifact_with(v: &mut Vault, title: &str, facts: &[(&str, Value)], body: &str) -> String {
    let fields: Map<String, Value> = facts
        .iter()
        .map(|(k, x)| (k.to_string(), x.clone()))
        .collect();
    v.create(DocType::Artifact, title, &fields, body)
        .unwrap()
        .summary
        .id
}

#[test]
fn search_finds_an_artifact_by_a_word_of_its_kept_at_and_shows_it() {
    let (_tmp, mut v) = vault();
    let a = artifact_with(
        &mut v,
        "Great Isaiah Scroll",
        &[("kept_at", "Shrine of the Book, Jerusalem".into())],
        "Found in a cave.",
    );
    let hits = v.search("shrine", 10).unwrap();
    assert_eq!(hits.len(), 1, "{hits:?}");
    assert_eq!(hits[0].doc.id, a);
    assert!(
        hits[0].snippet.contains("\u{2}Shrine\u{3} of the Book"),
        "{:?}",
        hits[0].snippet
    );
}

#[test]
fn kept_at_is_searched_apart_from_the_text_and_no_other_fact_is() {
    let (_tmp, mut v) = vault();
    let herod = v
        .create(DocType::Character, "Herod", &Map::new(), "")
        .unwrap()
        .summary
        .id;
    let place = v
        .create(DocType::Place, "Qumran", &Map::new(), "")
        .unwrap()
        .summary
        .id;
    let a = artifact_with(
        &mut v,
        "Bulla of a Steward",
        &[
            ("kept_at", "Herod Hall, Rockefeller Museum".into()),
            ("found_at", "[[Qumran]]".into()),
            ("made_at", "[[Qumran]]".into()),
            ("found", "1947".into()),
            ("made", "c. 700 BCE".into()),
            ("kind", "seal".into()),
            (
                "holds",
                Value::Array(vec!["Deuteronomy 6".into(), "the priestly blessing".into()]),
            ),
        ],
        "A small stone.",
    );
    // Kept at is found, and its words are not the page's text.
    assert!(v
        .search("rockefeller", 10)
        .unwrap()
        .iter()
        .any(|h| h.doc.id == a));
    let page = v.read(&a).unwrap();
    assert_eq!(page.text[page.body_offset..].trim(), "A small stone.");
    // No Unlinked mention comes from Kept at.
    assert!(v.unlinked_mentions(&herod).unwrap().items.is_empty());
    // The other facts are not searched.
    for word in ["Qumran", "1947", "700", "seal", "Deuteronomy", "priestly"] {
        let ids: Vec<_> = v
            .search(word, 10)
            .unwrap()
            .into_iter()
            .map(|h| h.doc.id)
            .filter(|id| id == &a)
            .collect();
        assert!(ids.is_empty(), "{word} found the Artifact");
    }
    assert!(v
        .search("qumran", 10)
        .unwrap()
        .iter()
        .any(|h| h.doc.id == place));
    // Written in its text, a name is an Unlinked mention as anywhere else.
    let n = v
        .create(DocType::Note, "Visit", &Map::new(), "Saw Herod's seal.")
        .unwrap()
        .summary
        .id;
    let u = v.unlinked_mentions(&herod).unwrap();
    assert_eq!(
        u.items.iter().map(|m| m.doc.id.clone()).collect::<Vec<_>>(),
        vec![n]
    );
}

#[test]
fn kept_at_means_nothing_to_search_on_another_type() {
    let (_tmp, mut v) = vault();
    let mut fields = Map::new();
    fields.insert("kept_at".into(), "Bodleian Library".into());
    v.create(DocType::Note, "Reading list", &fields, "Books.")
        .unwrap();
    assert!(v.search("bodleian", 10).unwrap().is_empty());
}
