//! What a Dashboard's List card shows (spec #616), asked through
//! `Vault::query` as the UI asks it.
use engine::document::DocType;
use engine::list_card::{ListCard, ListChoices};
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

fn fields(v: Value) -> Map<String, Value> {
    v.as_object().cloned().unwrap()
}

/// A page of `doc_type` titled `title`, with `props` in front matter and
/// `body`; its id.
fn page(v: &mut Vault, doc_type: DocType, title: &str, props: Value, body: &str) -> String {
    v.create(doc_type, title, &fields(props), body)
        .unwrap()
        .summary
        .id
}

fn note(v: &mut Vault, title: &str, created: &str, props: Value, body: &str) -> String {
    let mut props = fields(props);
    props.insert("created".into(), json!(created));
    page(v, DocType::Note, title, Value::Object(props), body)
}

fn ask(v: &Vault, choices: Value) -> ListCard {
    let choices: ListChoices = serde_json::from_value(choices).unwrap();
    match v.query(Query::ListCard { choices }).unwrap() {
        Answer::ListCard(c) => c,
        other => panic!("not a List card: {other:?}"),
    }
}

fn titles(c: &ListCard) -> Vec<&str> {
    c.items.iter().map(|i| i.doc.title.as_str()).collect()
}

#[test]
fn a_source_includes_what_cites_its_parts_grouped_by_locator_those_without_one_last() {
    let (_tmp, mut v) = vault();
    let book = page(&mut v, DocType::Source, "Jesus the Way", json!({}), "");
    page(
        &mut v,
        DocType::Source,
        "Chapter 3",
        json!({ "parent": "[[Jesus the Way]]" }),
        "",
    );
    page(&mut v, DocType::Source, "Elsewhere", json!({}), "");
    note(
        &mut v,
        "Page ten",
        "2024-01-01T09:00:00",
        json!({ "source": "[[Jesus the Way]]", "locator": "p. 10" }),
        "",
    );
    note(
        &mut v,
        "No locator",
        "2023-01-01T09:00:00",
        json!({ "source": "[[Jesus the Way]]" }),
        "",
    );
    note(
        &mut v,
        "Page two, from its chapter",
        "2025-01-01T09:00:00",
        json!({ "source": "[[Chapter 3]]", "locator": "p. 2" }),
        "",
    );
    note(
        &mut v,
        "Linked in the text",
        "2022-01-01T09:00:00",
        json!({}),
        "As [[Jesus the Way]] puts it.",
    );
    note(
        &mut v,
        "Another Source",
        "2020-01-01T09:00:00",
        json!({ "source": "[[Elsewhere]]", "locator": "p. 1" }),
        "",
    );

    let c = ask(&v, json!({ "source": book }));
    assert_eq!(
        titles(&c),
        [
            "Page two, from its chapter",
            "Page ten",
            "Linked in the text",
            "No locator"
        ]
    );
    assert_eq!(c.items[0].locator.as_deref(), Some("p. 2"));
    assert!(!c.missing_source);
}

#[test]
fn several_tags_match_any_of_them_and_different_kinds_of_choice_all_must_match() {
    let (_tmp, mut v) = vault();
    let source = page(&mut v, DocType::Source, "Insight", json!({}), "");
    note(
        &mut v,
        "Grace, in front matter",
        "2024-01-01T09:00:00",
        json!({ "tags": ["grace"] }),
        "",
    );
    note(
        &mut v,
        "Prayer, inline",
        "2024-01-02T09:00:00",
        json!({}),
        "About #prayer here.",
    );
    note(&mut v, "Untagged", "2024-01-03T09:00:00", json!({}), "");
    note(
        &mut v,
        "Grace from Insight",
        "2024-01-04T09:00:00",
        json!({ "tags": ["grace"], "source": "[[Insight]]" }),
        "",
    );
    page(
        &mut v,
        DocType::Clipping,
        "",
        json!({ "tags": ["grace"], "source": "[[Insight]]", "created": "2024-01-05T09:00:00" }),
        "Kept words.",
    );

    let any = ask(&v, json!({ "tags": ["grace", "#prayer"] }));
    assert_eq!(any.items.len(), 4, "{:?}", titles(&any));
    assert_eq!(
        titles(&any)[..3],
        [
            "Grace, in front matter",
            "Prayer, inline",
            "Grace from Insight"
        ]
    );

    let both = ask(&v, json!({ "tags": ["grace"], "source": source }));
    assert_eq!(both.items.len(), 2, "{:?}", titles(&both));

    let notes_only = ask(
        &v,
        json!({ "tags": ["grace"], "source": source, "kinds": ["note"] }),
    );
    assert_eq!(titles(&notes_only), ["Grace from Insight"]);

    let clippings = ask(&v, json!({ "kinds": ["clipping"] }));
    assert_eq!(clippings.items.len(), 1);
    assert_eq!(clippings.items[0].doc.doc_type, DocType::Clipping);
}

#[test]
fn a_tag_nothing_carries_matches_nothing_and_no_choice_at_all_shows_nothing() {
    let (_tmp, mut v) = vault();
    note(
        &mut v,
        "Tagged",
        "2024-01-01T09:00:00",
        json!({ "tags": ["grace"] }),
        "",
    );
    let c = ask(&v, json!({ "tags": ["gone"] }));
    assert!(c.items.is_empty());
    assert!(!c.missing_source && !c.missing_subject);
    assert!(ask(&v, json!({})).items.is_empty());
}

#[test]
fn a_subject_includes_what_links_to_it_or_carries_it_as_a_tag_as_its_backlinks_do() {
    let (_tmp, mut v) = vault();
    let grace = page(&mut v, DocType::Concept, "Grace", json!({}), "");
    let peter = page(&mut v, DocType::Character, "Peter", json!({}), "");
    note(
        &mut v,
        "Linked",
        "2024-01-01T09:00:00",
        json!({}),
        "On [[Grace]].",
    );
    note(
        &mut v,
        "Tagged",
        "2024-01-02T09:00:00",
        json!({ "tags": ["grace"] }),
        "",
    );
    note(&mut v, "Unrelated", "2024-01-03T09:00:00", json!({}), "");
    let event = page(
        &mut v,
        DocType::Event,
        "Denial",
        json!({ "characters": ["[[Peter]]"], "created": "2024-01-04T09:00:00" }),
        "",
    );

    let c = ask(&v, json!({ "subject": grace }));
    assert_eq!(titles(&c), ["Linked", "Tagged"]);
    assert!(!c.missing_subject);

    let back: Vec<String> = v
        .backlinks(&peter)
        .unwrap()
        .into_iter()
        .map(|b| b.doc.id)
        .collect();
    let c = ask(&v, json!({ "subject": peter }));
    assert_eq!(
        c.items.iter().map(|i| &i.doc.id).collect::<Vec<_>>(),
        [&event]
    );
    assert_eq!(back, [event]);
}

/// The ids `Vault::backlinks` lists for `id`, sorted and deduplicated.
fn backlink_ids(v: &Vault, id: &str) -> Vec<String> {
    let mut ids: Vec<String> = v
        .backlinks(id)
        .unwrap()
        .into_iter()
        .map(|b| b.doc.id)
        .collect();
    ids.sort();
    ids.dedup();
    ids
}

fn item_ids(c: &ListCard) -> Vec<String> {
    let mut ids: Vec<String> = c.items.iter().map(|i| i.doc.id.clone()).collect();
    ids.sort();
    ids
}

#[test]
fn a_subject_lists_the_same_pages_as_its_backlinks_for_every_way_of_pointing_at_it() {
    let (_tmp, mut v) = vault();
    let grace = page(
        &mut v,
        DocType::Concept,
        "Grace",
        json!({ "aliases": ["Favour"] }),
        "Grace links to [[Grace]] itself.",
    );
    note(
        &mut v,
        "Linked",
        "2024-01-01T09:00:00",
        json!({}),
        "On [[Grace]] twice: [[Grace]].",
    );
    note(
        &mut v,
        "By alias",
        "2024-01-02T09:00:00",
        json!({}),
        "On [[Favour]].",
    );
    note(
        &mut v,
        "Embedded",
        "2024-01-03T09:00:00",
        json!({}),
        "![[Grace]]",
    );
    note(
        &mut v,
        "Tagged",
        "2024-01-04T09:00:00",
        json!({ "tags": ["grace"] }),
        "",
    );
    note(
        &mut v,
        "Inline tag",
        "2024-01-05T09:00:00",
        json!({}),
        "About #grace here.",
    );
    page(
        &mut v,
        DocType::Event,
        "Pentecost",
        json!({ "concepts": ["[[Grace]]"], "created": "2024-01-06T09:00:00" }),
        "",
    );
    note(
        &mut v,
        "Unrelated",
        "2024-01-07T09:00:00",
        json!({}),
        "Nothing.",
    );
    note(
        &mut v,
        "On Romans",
        "2024-01-08T09:00:00",
        json!({}),
        "Romans 8:28 and [[Grace]].",
    );

    let c = ask(&v, json!({ "subject": grace }));
    assert_eq!(item_ids(&c), backlink_ids(&v, &grace));
    assert_eq!(c.items.len(), 7, "{:?}", titles(&c));

    // A Scripture page: what mentions it, as its backlinks hold.
    let verse = v.list(Some(DocType::Verse)).unwrap()[0].id.clone();
    let c = ask(&v, json!({ "subject": verse }));
    assert_eq!(item_ids(&c), backlink_ids(&v, &verse));
    assert_eq!(titles(&c), ["On Romans"]);
}

#[test]
fn a_dashboard_or_a_scripture_page_carrying_the_tag_is_never_listed() {
    let (_tmp, mut v) = vault();
    note(
        &mut v,
        "Tagged",
        "2024-01-01T09:00:00",
        json!({ "tags": ["grace"] }),
        "Romans 8:28.",
    );
    page(
        &mut v,
        DocType::Dashboard,
        "Study",
        json!({ "tags": ["grace"] }),
        "",
    );
    for ty in [DocType::Book, DocType::Chapter, DocType::Verse] {
        let scripture = v.list(Some(ty)).unwrap();
        assert!(!scripture.is_empty(), "no {ty:?} page");
        let id = scripture[0].id.clone();
        let text = v.read(&id).unwrap().text;
        let tagged = match text.strip_prefix("---\n") {
            Some(rest) => format!("---\ntags: [grace]\n{rest}"),
            None => format!("---\ntags: [grace]\n---\n{text}"),
        };
        v.write(&id, &tagged).unwrap();
    }
    // Each of them does carry the Tag.
    let tagged: Vec<DocType> = v
        .list(None)
        .unwrap()
        .into_iter()
        .filter(|d| {
            v.read(&d.id)
                .map(|r| r.text.contains("tags: [grace]") || r.text.contains("- grace"))
                .unwrap_or(false)
        })
        .map(|d| d.doc_type)
        .collect();
    for ty in [
        DocType::Dashboard,
        DocType::Book,
        DocType::Chapter,
        DocType::Verse,
    ] {
        assert!(tagged.contains(&ty), "{ty:?} not tagged: {tagged:?}");
    }

    assert_eq!(titles(&ask(&v, json!({ "tags": ["grace"] }))), ["Tagged"]);
}

#[test]
fn a_deleted_source_or_subject_is_reported_missing_and_a_renamed_one_still_matches() {
    let (_tmp, mut v) = vault();
    let source = page(&mut v, DocType::Source, "Insight", json!({}), "");
    let subject = page(&mut v, DocType::Place, "Ephesus", json!({}), "");
    note(
        &mut v,
        "Cites and links",
        "2024-01-01T09:00:00",
        json!({ "source": "[[Insight]]" }),
        "In [[Ephesus]].",
    );

    // A rename rewrites the links to it, and the card names it by id.
    v.rename(&source, "Insight on the Scriptures").unwrap();
    v.rename(&subject, "Ephesus (city)").unwrap();
    let c = ask(&v, json!({ "source": source, "subject": subject }));
    assert_eq!(titles(&c), ["Cites and links"]);
    assert!(!c.missing_source && !c.missing_subject);

    v.delete(&source).unwrap();
    let c = ask(&v, json!({ "source": source, "subject": subject }));
    assert!(c.missing_source && !c.missing_subject);
    assert!(c.items.is_empty());

    v.delete(&subject).unwrap();
    let c = ask(&v, json!({ "subject": subject }));
    assert!(c.missing_subject && !c.missing_source);
    assert!(c.items.is_empty());
}

#[test]
fn pages_come_oldest_created_first_and_an_edit_does_not_move_one() {
    let (_tmp, mut v) = vault();
    let old = note(
        &mut v,
        "Older",
        "2024-01-01T09:00:00",
        json!({ "tags": ["grace"] }),
        "",
    );
    note(
        &mut v,
        "Newer",
        "2024-05-01T09:00:00",
        json!({ "tags": ["grace"] }),
        "",
    );
    assert_eq!(
        titles(&ask(&v, json!({ "tags": ["grace"] }))),
        ["Older", "Newer"]
    );

    let text = v.read(&old).unwrap().text;
    v.write(&old, &format!("{text}\nEdited later.\n")).unwrap();
    assert_eq!(
        titles(&ask(&v, json!({ "tags": ["grace"] }))),
        ["Older", "Newer"]
    );
}

#[test]
fn a_list_card_on_a_dashboard_is_not_a_mention_of_what_it_filters_by() {
    let (_tmp, mut v) = vault();
    let subject = page(&mut v, DocType::Concept, "Grace", json!({}), "");
    let dash = page(&mut v, DocType::Dashboard, "Study", json!({}), "");
    let mut d = v.read_dashboard(&dash).unwrap();
    d.cards.push(
        serde_json::from_value(json!({
            "id": "c1", "kind": engine::list_card::KIND,
            "choices": { "subject": subject, "subjectTitle": "Grace", "tags": ["grace"] }
        }))
        .unwrap(),
    );
    v.write_dashboard(&dash, &d).unwrap();
    assert!(v.backlinks(&subject).unwrap().is_empty());
    assert!(ask(&v, json!({ "subject": subject })).items.is_empty());
}
