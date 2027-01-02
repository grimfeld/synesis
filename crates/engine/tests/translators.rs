//! A Translation's translators (CONTEXT.md, Translation; spec #687, ticket
//! #696): the built-in List Property `translators`, whose items are links to
//! People or plain text. A Person's Translations are read from the other
//! side, search finds a Translation by a translator's name, and a rename of a
//! Person keeps the links while plain text stays as typed.
use engine::document::DocType;
use engine::properties::PropertyType;
use engine::query::{Answer, Query};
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

fn person(v: &mut Vault, title: &str) -> String {
    v.create(DocType::Character, title, &Map::new(), "")
        .unwrap()
        .summary
        .id
}

/// A Translation with these translators, each item as written.
fn translation(v: &mut Vault, title: &str, translators: &[&str]) -> String {
    let mut fields = Map::new();
    fields.insert(
        "translators".into(),
        Value::Array(translators.iter().map(|t| (*t).into()).collect()),
    );
    v.create(DocType::Translation, title, &fields, "")
        .unwrap()
        .summary
        .id
}

/// The titles of the Translations naming `id` among their translators.
fn translations_by(v: &Vault, id: &str) -> Vec<String> {
    match v.query(Query::TranslationsBy { id: id.into() }).unwrap() {
        Answer::Docs(d) => d.into_iter().map(|d| d.title).collect(),
        other => panic!("{other:?}"),
    }
}

fn found(v: &Vault, q: &str) -> Vec<String> {
    v.search(q, 10)
        .unwrap()
        .into_iter()
        .map(|h| h.doc.id)
        .collect()
}

#[test]
fn translators_is_a_built_in_list() {
    let (_tmp, v) = vault();
    assert_eq!(
        v.property_schema().type_of("translators"),
        PropertyType::List
    );
}

#[test]
fn a_type_the_user_set_for_translators_is_kept() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(root.join(".bible-study")).unwrap();
    fs::write(
        root.join(".bible-study/properties.json"),
        r#"{"types":{"translators":"text"}}"#,
    )
    .unwrap();
    let v = open(&root, &tmp.path().join("data"));
    assert_eq!(
        v.property_schema().type_of("translators"),
        PropertyType::Text
    );
}

#[test]
fn a_new_translation_offers_an_empty_translators_list() {
    let (_tmp, mut v) = vault();
    let t = v
        .create(DocType::Translation, "Vulgate", &Map::new(), "")
        .unwrap();
    let page = fs::read_to_string(v.root().join(&t.summary.path)).unwrap();
    assert!(page.contains("\ntranslators: []\n"), "{page}");
}

#[test]
fn a_persons_translations_are_those_naming_them_by_title() {
    let (_tmp, mut v) = vault();
    let jerome = person(&mut v, "Jerome");
    let tyndale = person(&mut v, "William Tyndale");
    person(&mut v, "Moses");
    translation(&mut v, "Vulgate", &["[[Jerome]]"]);
    translation(&mut v, "Tyndale Bible", &["[[William Tyndale]]"]);
    translation(
        &mut v,
        "Gallican Psalter",
        &["[[Jerome|St Jerome]]", "a scribe"],
    );
    translation(&mut v, "Septuagint", &["72 translators, by tradition"]);
    // A Note naming Jerome in a `translators` of its own is not a Translation.
    let mut fields = Map::new();
    fields.insert(
        "translators".into(),
        Value::Array(vec!["[[Jerome]]".into()]),
    );
    v.create(DocType::Note, "Reading", &fields, "").unwrap();
    // Nor is a Translation that only mentions him in its text.
    v.create(
        DocType::Translation,
        "Old Latin",
        &Map::new(),
        "Before [[Jerome]].",
    )
    .unwrap();

    assert_eq!(
        translations_by(&v, &jerome),
        ["Gallican Psalter", "Vulgate"]
    );
    assert_eq!(translations_by(&v, &tyndale), ["Tyndale Bible"]);
    let moses = v.resolve("Moses").unwrap().unwrap().id;
    assert!(translations_by(&v, &moses).is_empty());
    assert!(translations_by(&v, "no such page").is_empty());
}

#[test]
fn search_finds_a_translation_by_a_linked_or_plain_translator() {
    let (_tmp, mut v) = vault();
    person(&mut v, "Jerome");
    let vulgate = translation(&mut v, "Vulgate", &["[[Jerome]]"]);
    let lxx = translation(&mut v, "Septuagint", &["72 translators, by tradition"]);
    let psalter = translation(&mut v, "Gallican Psalter", &["[[Jerome|Hieronymus]]"]);

    assert!(found(&v, "jerome").contains(&vulgate));
    assert!(found(&v, "tradition").contains(&lxx));
    assert!(found(&v, "hieronymus").contains(&psalter));
    let hit = v
        .search("tradition", 10)
        .unwrap()
        .into_iter()
        .find(|h| h.doc.id == lxx)
        .unwrap();
    assert_eq!(hit.field, engine::index::SearchField::Translators);
    assert!(
        hit.snippet.contains("\u{2}tradition\u{3}"),
        "{:?}",
        hit.snippet
    );
    // The link's brackets are not what the result shows.
    let hit = v
        .search("jerome", 10)
        .unwrap()
        .into_iter()
        .find(|h| h.doc.id == vulgate)
        .unwrap();
    assert_eq!(hit.snippet, "\u{2}Jerome\u{3}");
}

#[test]
fn no_other_fact_of_a_translation_is_searched_and_translators_means_nothing_elsewhere() {
    let (_tmp, mut v) = vault();
    let mut fields = Map::new();
    fields.insert("language".into(), "Latin".into());
    fields.insert("start".into(), "382 CE".into());
    fields.insert("made_from".into(), Value::Array(vec!["[[Hexapla]]".into()]));
    let t = v
        .create(DocType::Translation, "Vulgate", &fields, "")
        .unwrap()
        .summary
        .id;
    for word in ["Latin", "382", "Hexapla"] {
        assert!(
            !found(&v, word).contains(&t),
            "{word} found the Translation"
        );
    }
    let mut fields = Map::new();
    fields.insert("translators".into(), Value::Array(vec!["Wycliffe".into()]));
    v.create(DocType::Note, "Reading list", &fields, "Books.")
        .unwrap();
    assert!(found(&v, "wycliffe").is_empty());
}

#[test]
fn renaming_a_person_keeps_the_links_and_plain_text_stays_as_typed() {
    let (_tmp, mut v) = vault();
    let jerome = person(&mut v, "Jerome");
    let t = translation(&mut v, "Vulgate", &["[[Jerome]]", "Jerome's helpers"]);
    v.rename(&jerome, "Saint Jerome").unwrap();

    let page = v.read(&t).unwrap();
    assert_eq!(
        page.frontmatter["translators"],
        Value::Array(vec!["[[Saint Jerome]]".into(), "Jerome's helpers".into()]),
        "{}",
        page.text
    );
    assert_eq!(translations_by(&v, &jerome), ["Vulgate"]);
    assert!(found(&v, "saint").contains(&t));
}
