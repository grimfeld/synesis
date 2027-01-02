//! Which Dashboards are about a page (spec #634): those with a card, of any
//! kind, set to it. Asked through `Vault::query` as a Source's or a Subject's
//! page asks it.
use engine::document::DocType;
use engine::query::{Answer, Query};
use engine::scripture::Lang;
use engine::Vault;
use serde_json::{json, Map, Value};
use std::fs;

fn vault() -> (tempfile::TempDir, Vault) {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("vault");
    fs::create_dir_all(&root).unwrap();
    let v = Vault::open(&root, &tmp.path().join("data"), Lang::En).unwrap();
    (tmp, v)
}

fn page(v: &mut Vault, doc_type: DocType, title: &str, body: &str) -> String {
    v.create(doc_type, title, &Map::new(), body)
        .unwrap()
        .summary
        .id
}

/// A Dashboard titled `title` holding one card of `kind` with `choices`.
fn dashboard(v: &mut Vault, title: &str, kind: &str, choices: Value) -> String {
    let id = page(v, DocType::Dashboard, title, "");
    let mut d = v.read_dashboard(&id).unwrap();
    d.cards.push(
        serde_json::from_value(json!({ "id": "c1", "kind": kind, "choices": choices })).unwrap(),
    );
    v.write_dashboard(&id, &d).unwrap();
    id
}

fn about(v: &Vault, id: &str) -> Vec<String> {
    match v.query(Query::DashboardsAbout { id: id.into() }).unwrap() {
        Answer::Docs(docs) => docs.into_iter().map(|d| d.title).collect(),
        other => panic!("not a list of pages: {other:?}"),
    }
}

#[test]
fn a_dashboard_with_a_card_of_any_kind_set_to_the_page_is_about_it() {
    let (_tmp, mut v) = vault();
    let source = page(&mut v, DocType::Source, "Jesus the Way", "");
    let subject = page(&mut v, DocType::Concept, "Grace", "");
    dashboard(&mut v, "Reading", "list", json!({ "source": source }));
    dashboard(&mut v, "Themes", "list", json!({ "subject": subject }));
    dashboard(&mut v, "Open book", "document", json!({ "page": source }));
    dashboard(&mut v, "Elsewhere", "list", json!({ "tags": ["grace"] }));
    // A kind this version doesn't know yet, choosing a Character or Place.
    dashboard(&mut v, "Map", "map", json!({ "places": [subject] }));
    assert_eq!(about(&v, &source), ["Open book", "Reading"]);
    assert_eq!(about(&v, &subject), ["Map", "Themes"]);
}

#[test]
fn a_plain_link_to_the_page_or_its_title_in_a_choice_does_not_count() {
    let (_tmp, mut v) = vault();
    let source = page(&mut v, DocType::Source, "Jesus the Way", "");
    page(
        &mut v,
        DocType::Dashboard,
        "Linked",
        "See [[Jesus the Way]].",
    );
    dashboard(
        &mut v,
        "Titled",
        "list",
        json!({ "sourceTitle": "Jesus the Way", "tags": ["Jesus the Way"] }),
    );
    assert!(about(&v, &source).is_empty());
}

#[test]
fn the_list_stays_right_after_the_page_or_the_dashboard_is_renamed() {
    let (_tmp, mut v) = vault();
    let source = page(&mut v, DocType::Source, "Jesus the Way", "");
    let dash = dashboard(&mut v, "Reading", "list", json!({ "source": source }));
    v.rename(&source, "The Way").unwrap();
    assert_eq!(about(&v, &source), ["Reading"]);
    v.rename(&dash, "Study").unwrap();
    assert_eq!(about(&v, &source), ["Study"]);
}

#[test]
fn the_list_stays_right_after_the_page_or_the_dashboard_is_deleted() {
    let (_tmp, mut v) = vault();
    let source = page(&mut v, DocType::Source, "Jesus the Way", "");
    let other = page(&mut v, DocType::Source, "Elsewhere", "");
    let gone = dashboard(&mut v, "Reading", "list", json!({ "source": source }));
    dashboard(&mut v, "Kept", "document", json!({ "page": source }));
    dashboard(&mut v, "Other", "list", json!({ "source": other }));
    v.delete(&gone).unwrap();
    assert_eq!(about(&v, &source), ["Kept"]);
    v.delete(&source).unwrap();
    assert!(about(&v, &source).is_empty());
    assert_eq!(about(&v, &other), ["Other"]);
}

#[test]
fn a_dashboard_whose_cards_file_cannot_be_read_is_left_out_not_an_error() {
    let (_tmp, mut v) = vault();
    let source = page(&mut v, DocType::Source, "Jesus the Way", "");
    dashboard(&mut v, "Reading", "list", json!({ "source": source }));
    let broken = dashboard(&mut v, "Broken", "list", json!({ "source": source }));
    let path = v.get(&broken).unwrap().unwrap().path;
    let cards = engine::dashboard::cards_path(&path);
    fs::write(v.root().join(cards), "not json").unwrap();
    assert_eq!(about(&v, &source), ["Reading"]);
}
