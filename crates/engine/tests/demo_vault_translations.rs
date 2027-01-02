//! The demo vault's Translations (spec #685, ticket #692): the Masoretic Text,
//! marked as an original-language text, the Septuagint and the Vulgate, each
//! an ordinary page in `Translations/` with its Language and Dates with an
//! era, the later two naming what they were made from (spec #686, ticket
//! #695), and who made them (spec #687, ticket #697): Jerome, a Person, for
//! the Vulgate, and words as typed for the Septuagint. Opened on a copy,
//! never the checked-in folder.

use engine::descent::Descent;
use engine::document::DocType;
use engine::query::{Answer, Query};
use engine::vault::Vault;
use serde_json::Value;
use std::fs;
use std::path::Path;

fn copy(from: &Path, to: &Path) {
    fs::create_dir_all(to).unwrap();
    for e in fs::read_dir(from).unwrap().flatten() {
        let name = e.file_name();
        if name.to_string_lossy().starts_with('.') {
            continue;
        }
        let (src, dst) = (e.path(), to.join(&name));
        if src.is_dir() {
            copy(&src, &dst);
        } else {
            fs::copy(&src, &dst).unwrap();
        }
    }
}

fn demo() -> (tempfile::TempDir, Vault) {
    let demo = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../examples/demo-vault");
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("vault");
    copy(&demo, &root);
    let v = Vault::open(&root, &dir.path().join("data"), engine::scripture::Lang::En).unwrap();
    (dir, v)
}

fn text(v: &Value) -> &str {
    v.as_str().unwrap_or_default()
}

#[test]
fn the_demo_vault_has_three_translations_with_their_language_and_dates() {
    let (_dir, v) = demo();
    let mut titles: Vec<String> = v
        .list(Some(DocType::Translation))
        .unwrap()
        .into_iter()
        .map(|d| {
            assert!(d.path.starts_with("Translations/"), "{}", d.path);
            d.title
        })
        .collect();
    titles.sort();
    assert_eq!(titles, ["Masoretic Text", "Septuagint", "Vulgate"]);

    let page = |title: &str| {
        let d = v.resolve(title).unwrap().unwrap();
        v.read(&d.id).unwrap().frontmatter
    };

    let mt = page("Masoretic Text");
    assert_eq!(text(&mt["language"]), "Hebrew and Aramaic");
    assert_eq!(mt["original_text"], Value::Bool(true));

    let lxx = page("Septuagint");
    assert_eq!(text(&lxx["language"]), "Greek");
    assert_eq!(lxx["original_text"], Value::Bool(false));
    assert_eq!(text(&lxx["start"]), "3rd century BCE");

    let vg = page("Vulgate");
    assert_eq!(text(&vg["language"]), "Latin");
    assert_eq!(vg["original_text"], Value::Bool(false));
    assert_eq!(text(&vg["start"]), "382 CE");
    assert_eq!(text(&vg["end"]), "c. 405 CE");
}

#[test]
fn the_demo_vault_translations_sit_on_the_timeline_when_dated() {
    let (_dir, v) = demo();
    // The Septuagint has a start only, a century: drawn hatched over its years.
    for (title, keys) in [
        ("Septuagint", &["start"][..]),
        ("Vulgate", &["start", "end"][..]),
    ] {
        let d = v.resolve(title).unwrap().unwrap();
        let fm = v.read(&d.id).unwrap().frontmatter;
        for &key in keys {
            let date = text(&fm[key]);
            assert!(
                engine::dates::BibleDate::parse(date).is_some(),
                "{title}: {key} {date:?} is not a Date the Timeline reads"
            );
        }
    }
}

fn descent(v: &Vault, title: &str) -> Descent {
    let id = v.resolve(title).unwrap().unwrap().id;
    match v.query(Query::Descent { id }).unwrap() {
        Answer::Descent(d) => d,
        other => panic!("{other:?}"),
    }
}

fn titles(docs: impl IntoIterator<Item = Option<String>>) -> Vec<String> {
    docs.into_iter()
        .map(|t| t.expect("a link to a page"))
        .collect()
}

#[test]
fn the_demo_vault_translations_name_what_they_were_made_from() {
    let (_dir, v) = demo();
    let made_from = |title: &str| {
        let d = descent(&v, title);
        assert!(d.left_out.is_empty(), "{title}: {:?}", d.left_out);
        titles(d.made_from.into_iter().map(|m| m.doc.map(|d| d.title)))
    };
    let made_from_it = |title: &str| {
        titles(
            descent(&v, title)
                .made_from_it
                .into_iter()
                .map(|d| Some(d.title)),
        )
    };

    assert!(made_from("Masoretic Text").is_empty());
    assert_eq!(made_from("Septuagint"), ["Masoretic Text"]);
    assert_eq!(made_from("Vulgate"), ["Masoretic Text", "Septuagint"]);

    assert_eq!(made_from_it("Masoretic Text"), ["Septuagint", "Vulgate"]);
    assert_eq!(made_from_it("Septuagint"), ["Vulgate"]);
    assert!(made_from_it("Vulgate").is_empty());
}

#[test]
fn the_demo_vault_translations_name_their_translators() {
    let (_dir, v) = demo();
    let translators = |title: &str| {
        let d = v.resolve(title).unwrap().unwrap();
        v.read(&d.id).unwrap().frontmatter["translators"].clone()
    };
    assert_eq!(translators("Vulgate"), serde_json::json!(["[[Jerome]]"]));
    assert_eq!(
        translators("Septuagint"),
        serde_json::json!(["72 translators, by tradition"])
    );

    // Jerome's page lists the Vulgate among his Translations.
    let jerome = v.resolve("Jerome").unwrap().expect("a page for Jerome");
    assert_eq!(jerome.doc_type, DocType::Character);
    let by = match v.query(Query::TranslationsBy { id: jerome.id }).unwrap() {
        Answer::Docs(d) => d.into_iter().map(|d| d.title).collect::<Vec<_>>(),
        other => panic!("{other:?}"),
    };
    assert_eq!(by, ["Vulgate"]);

    // Search finds each by its translators, linked or plain text.
    let found = |q: &str| -> Vec<String> {
        v.search(q, 20)
            .unwrap()
            .into_iter()
            .map(|h| h.doc.title)
            .collect()
    };
    assert!(found("tradition").contains(&"Septuagint".to_string()));
    assert!(found("Jerome").contains(&"Vulgate".to_string()));
}
