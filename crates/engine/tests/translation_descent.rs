//! Descent (CONTEXT.md; spec #686, ticket #693): a Translation names the
//! Translations it was made from under `made_from`, a list of links stored
//! only on the later one, and the Translations made from it are read from the
//! other side, never written. Asked through `Query::Descent`, as the UI asks.
use engine::descent::{Descent, LeftOut};
use engine::properties::PropertyType;
use engine::query::{Answer, Query};
use engine::scripture::Lang;
use engine::Vault;
use std::fs;
use std::path::Path;

fn open(root: &Path, data: &Path) -> Vault {
    Vault::open(root, data, Lang::En).unwrap()
}

/// A Vault holding one Translation per `(title, made_from)`, in a file named
/// by the title in lower case; each has its id, so nothing is written on open.
fn vault(pages: &[(&str, &[&str])]) -> (tempfile::TempDir, Vault) {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(root.join("Translations")).unwrap();
    for (title, parents) in pages {
        fs::write(root.join(file(title)), page(title, parents)).unwrap();
    }
    let v = open(&root, &tmp.path().join("data"));
    (tmp, v)
}

fn file(title: &str) -> String {
    format!("Translations/{}.md", title.to_lowercase())
}

fn page(title: &str, parents: &[&str]) -> String {
    let id = title.to_uppercase().replace(' ', "_");
    let list: String = parents
        .iter()
        .map(|p| format!("\n  - \"[[{p}]]\""))
        .collect();
    let made_from = if parents.is_empty() {
        " []".to_string()
    } else {
        list
    };
    format!("---\nid: {id}\ntype: translation\ntitle: \"{title}\"\nmade_from:{made_from}\n---\n")
}

fn descent(v: &Vault, title: &str) -> Descent {
    let id = v.resolve(title).unwrap().unwrap().id;
    match v.query(Query::Descent { id }).unwrap() {
        Answer::Descent(d) => d,
        other => panic!("{other:?}"),
    }
}

/// Made from, as `(target as written, title of the page or None)`.
fn made_from(d: &Descent) -> Vec<(&str, Option<&str>)> {
    d.made_from
        .iter()
        .map(|l| (l.target.as_str(), l.doc.as_ref().map(|d| d.title.as_str())))
        .collect()
}

fn made_from_it(d: &Descent) -> Vec<&str> {
    d.made_from_it.iter().map(|d| d.title.as_str()).collect()
}

#[test]
fn made_from_is_read_as_written_and_its_reverse_from_the_other_side() {
    let (_tmp, v) = vault(&[
        ("Masoretic Text", &[]),
        ("Septuagint", &[]),
        ("Vulgate", &["Masoretic Text", "Septuagint"]),
        ("Old Latin", &["Septuagint"]),
    ]);
    let vg = descent(&v, "Vulgate");
    assert_eq!(
        made_from(&vg),
        [
            ("Masoretic Text", Some("Masoretic Text")),
            ("Septuagint", Some("Septuagint"))
        ]
    );
    assert!(made_from_it(&vg).is_empty());
    assert!(vg.left_out.is_empty());

    let lxx = descent(&v, "Septuagint");
    assert!(made_from(&lxx).is_empty());
    assert_eq!(made_from_it(&lxx), ["Old Latin", "Vulgate"]);
}

#[test]
fn made_from_it_sorts_by_title_whatever_its_case_in_any_script() {
    // An accented capital sorts as its small letter, not after every one.
    let (_tmp, v) = vault(&[
        ("Septuagint", &[]),
        ("Éthiopienne", &["Septuagint"]),
        ("écossaise", &["Septuagint"]),
    ]);
    assert_eq!(
        made_from_it(&descent(&v, "Septuagint")),
        ["écossaise", "Éthiopienne"]
    );
}

#[test]
fn a_link_to_itself_is_left_out_with_its_reason_and_the_file_kept() {
    let (tmp, v) = vault(&[("Septuagint", &[]), ("Vulgate", &["Vulgate", "Septuagint"])]);
    let vg = descent(&v, "Vulgate");
    assert_eq!(made_from(&vg), [("Septuagint", Some("Septuagint"))]);
    assert!(made_from_it(&vg).is_empty(), "never made from itself");
    assert!(
        matches!(&vg.left_out[..], [LeftOut::SelfLink { target }] if target == "Vulgate"),
        "{:?}",
        vg.left_out
    );
    // The reason crosses to the UI tagged, as Kinship's warnings do.
    let json = serde_json::to_value(&vg.left_out[0]).unwrap();
    assert_eq!(json["kind"], "self_link");
    assert_eq!(json["target"], "Vulgate");
    let on_disk = fs::read_to_string(tmp.path().join("vault").join(file("Vulgate"))).unwrap();
    assert_eq!(on_disk, page("Vulgate", &["Vulgate", "Septuagint"]));
}

#[test]
fn a_link_to_a_page_that_is_not_a_translation_is_left_out_with_its_reason() {
    let (tmp, mut v) = vault(&[("Vulgate", &["Jerome"])]);
    let root = tmp.path().join("vault");
    fs::create_dir_all(root.join("Characters")).unwrap();
    fs::write(
        root.join("Characters/jerome.md"),
        "---\nid: JEROME\ntype: character\ntitle: \"Jerome\"\n---\n",
    )
    .unwrap();
    v.scan().unwrap();
    let vg = descent(&v, "Vulgate");
    assert!(made_from(&vg).is_empty());
    assert!(
        matches!(&vg.left_out[..], [LeftOut::NotATranslation { target, doc }]
            if target == "Jerome" && doc.title == "Jerome"),
        "{:?}",
        vg.left_out
    );
    // And the Character is not made into anything.
    assert!(made_from_it(&descent(&v, "Jerome")).is_empty());
}

#[test]
fn a_loop_of_three_pages_ends_and_each_page_reads_its_own_links() {
    let (_tmp, v) = vault(&[("A", &["B"]), ("B", &["C"]), ("C", &["A"])]);
    for (page, from, into) in [("A", "B", "C"), ("B", "C", "A"), ("C", "A", "B")] {
        let d = descent(&v, page);
        assert_eq!(made_from(&d), [(from, Some(from))], "{page}");
        assert_eq!(made_from_it(&d), [into], "{page}");
        assert!(d.left_out.is_empty(), "{page}: {:?}", d.left_out);
    }
}

#[test]
fn renaming_a_translation_keeps_its_descent_from_both_sides() {
    let (tmp, mut v) = vault(&[
        ("Septuagint", &[]),
        ("Vulgata", &["Septuagint"]),
        ("Douay", &["Vulgata"]),
    ]);
    let id = v.resolve("Vulgata").unwrap().unwrap().id;
    v.rename(&id, "Vulgate").unwrap();
    let vg = descent(&v, "Vulgate");
    assert_eq!(made_from(&vg), [("Septuagint", Some("Septuagint"))]);
    assert_eq!(made_from_it(&vg), ["Douay"]);
    let douay = descent(&v, "Douay");
    assert_eq!(made_from(&douay), [("Vulgate", Some("Vulgate"))]);
    // The link in the later Translation's file was rewritten, still a link.
    let text = fs::read_to_string(tmp.path().join("vault").join(file("Douay"))).unwrap();
    assert!(text.contains("[[Vulgate]]"), "{text}");
    // Renaming the later one keeps what it was made from.
    let douay_id = v.resolve("Douay").unwrap().unwrap().id;
    v.rename(&douay_id, "Douay-Rheims").unwrap();
    assert_eq!(made_from_it(&descent(&v, "Vulgate")), ["Douay-Rheims"]);
}

#[test]
fn a_deleted_parent_is_kept_as_a_missing_page() {
    let (_tmp, mut v) = vault(&[("Septuagint", &[]), ("Old Latin", &["Septuagint"])]);
    let id = v.resolve("Septuagint").unwrap().unwrap().id;
    v.delete(&id).unwrap();
    let ol = descent(&v, "Old Latin");
    assert_eq!(made_from(&ol), [("Septuagint", None)]);
    assert!(ol.left_out.is_empty());
}

#[test]
fn made_from_is_a_built_in_list_and_a_type_the_user_set_is_kept() {
    let (_tmp, v) = vault(&[]);
    assert_eq!(v.property_schema().type_of("made_from"), PropertyType::List);

    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(root.join(".bible-study")).unwrap();
    fs::write(
        root.join(".bible-study/properties.json"),
        r#"{"types":{"made_from":"text"}}"#,
    )
    .unwrap();
    fs::create_dir_all(root.join("Translations")).unwrap();
    for (title, parents) in [("Septuagint", &[][..]), ("Vulgate", &["Septuagint"][..])] {
        fs::write(root.join(file(title)), page(title, parents)).unwrap();
    }
    let v = open(&root, &tmp.path().join("data"));
    assert_eq!(v.property_schema().type_of("made_from"), PropertyType::Text);
    // Its links are still read, whatever the type.
    assert_eq!(made_from_it(&descent(&v, "Septuagint")), ["Vulgate"]);
}

#[test]
fn a_parent_written_twice_is_listed_once_and_so_is_a_missing_name_in_either_case() {
    let (_tmp, v) = vault(&[
        ("Septuagint", &[]),
        (
            "Vulgate",
            &["Septuagint", "Septuagint", "Hexapla", "hexapla"],
        ),
    ]);
    let vg = descent(&v, "Vulgate");
    assert_eq!(
        made_from(&vg),
        [("Septuagint", Some("Septuagint")), ("Hexapla", None)]
    );
    assert!(vg.left_out.is_empty(), "{:?}", vg.left_out);
    assert_eq!(made_from_it(&descent(&v, "Septuagint")), ["Vulgate"]);
}

#[test]
fn a_page_that_is_not_a_translation_is_never_made_from_one() {
    let (tmp, mut v) = vault(&[("Vulgate", &[])]);
    let root = tmp.path().join("vault");
    fs::write(
        root.join("reading.md"),
        "---\nid: READING\ntype: note\ntitle: \"Reading\"\nmade_from:\n  - \"[[Vulgate]]\"\n---\n",
    )
    .unwrap();
    v.scan().unwrap();
    assert!(made_from_it(&descent(&v, "Vulgate")).is_empty());
}
