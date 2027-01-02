//! The demo vault's Translations (spec #685, ticket #692): the Masoretic Text,
//! marked as an original-language text, the Septuagint and the Vulgate, each
//! an ordinary page in `Translations/` with its Language and Dates with an
//! era. Opened on a copy, never the checked-in folder.

use engine::document::DocType;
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
