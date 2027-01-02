//! A Dashboard's cards file: `<name>.dashboard.json` beside the Dashboard's
//! page `<name>.md` (ADR 0035).
//!
//! The page is ordinary markdown (its title, Tags and introduction); the cards
//! cannot live in it, since nested front matter was rejected (ADR 0010) and
//! custom syntax is forbidden (ADR 0003). So they live here, in JSON of our
//! own:
//!
//! ```json
//! {
//!   "page": "<the page's id>",
//!   "cards": [
//!     { "id": "c1", "kind": "article", "title": "", "x": 0, "y": 0, "w": 1, "h": 1,
//!       "choices": { } }
//!   ]
//! }
//! ```
//!
//! - `page` pairs the file with its page again when an older version of the
//!   app renamed only the page.
//! - Each card has an id of its own, unique in the file: cards merge card by
//!   card, keyed by that id, as a Board's nodes do (ADR 0009), each card's
//!   place (`x`, `y`, `w`, `h`) apart from the rest of it. An id never starts
//!   with `#`: those are the sync's own keys.
//! - Keys the app doesn't know are kept, at the top level and inside each
//!   card, so an older version of the app never destroys a newer card.

use crate::{Error, Result};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

/// What a cards file's name ends with, in place of the page's `.md`.
pub const SUFFIX: &str = ".dashboard.json";

/// One box on a Dashboard: of one kind, with its own title, its place and
/// size in the grid, and the choices its kind reads.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Card {
    pub id: String,
    #[serde(default)]
    pub kind: String,
    #[serde(default)]
    pub title: String,
    /// Column and row of the card's top-left cell.
    #[serde(default)]
    pub x: i64,
    #[serde(default)]
    pub y: i64,
    /// Width and height, in cells.
    #[serde(default = "one")]
    pub w: i64,
    #[serde(default = "one")]
    pub h: i64,
    /// What the user chose for this card; its kind gives the keys a meaning.
    #[serde(default)]
    pub choices: Map<String, Value>,
    /// Keys this version of the app doesn't know, written back as they came.
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

fn one() -> i64 {
    1
}

/// A whole cards file. The serde shape is the on-disk shape, so what crosses
/// to the UI is the JSON the Vault holds, unknown keys included.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Dashboard {
    /// The id of the page this file belongs to.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page: Option<String>,
    #[serde(default)]
    pub cards: Vec<Card>,
    /// Top-level keys this version of the app doesn't know.
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

impl Dashboard {
    /// An empty cards file for the page `page`.
    pub fn for_page(page: &str) -> Dashboard {
        Dashboard {
            page: Some(page.to_string()),
            ..Dashboard::default()
        }
    }

    /// Read a cards file. Anything that is not the shape above is an error,
    /// never an empty Dashboard: a file read as empty would be written over.
    pub fn parse(text: &str) -> Result<Dashboard> {
        let v: Value =
            serde_json::from_str(text).map_err(|e| Error::Invalid(format!("dashboard: {e}")))?;
        if !v.is_object() {
            return Err(Error::Invalid(
                "dashboard: top level is not an object".into(),
            ));
        }
        let d: Dashboard =
            serde_json::from_value(v).map_err(|e| Error::Invalid(format!("dashboard: {e}")))?;
        // The sync keeps its own keys (`#order`, `#extra`, `#place:…`) beside the cards'
        // ids: a card id starting with "#" would be dropped or spill into
        // the file's top level, so the file is unreadable rather than lost.
        if let Some(c) = d.cards.iter().find(|c| c.id.starts_with('#')) {
            return Err(Error::Invalid(format!(
                "dashboard: a card id cannot start with \"#\": {}",
                c.id
            )));
        }
        let mut seen = std::collections::HashSet::new();
        if let Some(c) = d.cards.iter().find(|c| !seen.insert(c.id.as_str())) {
            return Err(Error::Invalid(format!(
                "dashboard: two cards have the id {}",
                c.id
            )));
        }
        Ok(d)
    }

    /// Whether a card, of any kind, is set to the page `id` (spec #634): a
    /// List's Source or Subject, a Document's page, a Place or Character a
    /// later kind chooses. Any choice holding `id`, alone or in a list,
    /// counts, so a kind added later needs nothing here; titles kept beside
    /// an id (`sourceTitle`) and Tags are never ids. A link in the page's
    /// text is not a choice and never counts.
    pub fn is_about(&self, id: &str) -> bool {
        let is_id = |s: &str| s.trim() == id;
        let holds = |v: &Value| match v {
            Value::String(s) => is_id(s),
            Value::Array(items) => items.iter().any(|i| i.as_str().is_some_and(is_id)),
            _ => false,
        };
        !id.is_empty() && self.cards.iter().any(|c| c.choices.values().any(holds))
    }

    /// The file's text: pretty-printed with a trailing newline, as Obsidian
    /// writes its own JSON, so diffs and outside edits stay readable.
    pub fn to_json(&self) -> String {
        let mut s = serde_json::to_string_pretty(self).unwrap_or_else(|_| "{}".into());
        s.push('\n');
        s
    }
}

/// The cards file of the Dashboard page at `page_path`.
pub fn cards_path(page_path: &str) -> String {
    let stem = page_path.strip_suffix(".md").unwrap_or(page_path);
    format!("{stem}{SUFFIX}")
}

/// The page a cards file at `cards_path` belongs to by its name, the inverse
/// of [`cards_path`]; `None` for a file that is not a cards file.
pub fn page_path(cards_path: &str) -> Option<String> {
    cards_path
        .strip_suffix(SUFFIX)
        .map(|stem| format!("{stem}.md"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_cards_file_sits_beside_its_page_under_the_same_name() {
        assert_eq!(
            cards_path("Dashboards/paul's journeys.md"),
            "Dashboards/paul's journeys.dashboard.json"
        );
        assert_eq!(
            page_path("Dashboards/paul's journeys.dashboard.json").as_deref(),
            Some("Dashboards/paul's journeys.md")
        );
        assert_eq!(page_path("Compositions/talk.canvas"), None);
        assert_eq!(page_path("Dashboards/x.json"), None);
    }

    #[test]
    fn a_new_file_holds_its_page_id_and_no_cards() {
        let text = Dashboard::for_page("01ABC").to_json();
        let v: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(v, serde_json::json!({ "page": "01ABC", "cards": [] }));
        assert!(text.ends_with("}\n"));
    }

    #[test]
    fn unknown_keys_are_kept_at_the_top_level_and_inside_each_card() {
        let text = r#"{
            "page": "01ABC",
            "layout": { "columns": 12 },
            "cards": [
                { "id": "c1", "kind": "article", "title": "Rome", "x": 2, "y": 3, "w": 4, "h": 2,
                  "choices": { "source": "01DEF" }, "pinned": true }
            ]
        }"#;
        let d = Dashboard::parse(text).unwrap();
        assert_eq!(d.page.as_deref(), Some("01ABC"));
        let c = &d.cards[0];
        assert_eq!(
            (c.id.as_str(), c.kind.as_str(), c.title.as_str()),
            ("c1", "article", "Rome")
        );
        assert_eq!((c.x, c.y, c.w, c.h), (2, 3, 4, 2));
        assert_eq!(c.choices["source"], "01DEF");
        let back: Value = serde_json::from_str(&d.to_json()).unwrap();
        let want: Value = serde_json::from_str(text).unwrap();
        assert_eq!(back, want);
    }

    #[test]
    fn a_card_with_only_an_id_is_one_cell_at_the_corner() {
        let d = Dashboard::parse(r#"{ "cards": [ { "id": "c1" } ] }"#).unwrap();
        let c = &d.cards[0];
        assert_eq!((c.x, c.y, c.w, c.h), (0, 0, 1, 1));
        assert_eq!(d.page, None);
    }

    #[test]
    fn a_file_that_is_not_a_cards_file_is_an_error_not_an_empty_dashboard() {
        for text in [
            "",
            "not json",
            "[]",
            r#"{ "cards": {} }"#,
            r#"{ "cards": [ 1 ] }"#,
            r#"{ "cards": [ { "kind": "article" } ] }"#,
            r#"{ "page": 3, "cards": [] }"#,
            r#"{ "cards": [ { "id": "c1", "x": "left" } ] }"#,
        ] {
            assert!(Dashboard::parse(text).is_err(), "{text:?} was read");
        }
    }

    #[test]
    fn a_card_id_starting_with_a_hash_is_an_error() {
        // Ids starting with "#" are the sync's own keys (`#order`, `#extra`).
        for id in ["#order", "#extra", "#"] {
            let text = format!(r#"{{ "cards": [ {{ "id": "{id}" }} ] }}"#);
            let err = Dashboard::parse(&text).unwrap_err().to_string();
            assert!(err.contains(id), "{err}");
        }
        assert!(Dashboard::parse(r#"{ "cards": [ { "id": "c#1" } ] }"#).is_ok());
    }

    #[test]
    fn two_cards_with_one_id_are_an_error() {
        // Cards merge keyed by id: two with one id would lose one of them.
        let text = r#"{ "cards": [ { "id": "c1" }, { "id": "c1" } ] }"#;
        let err = Dashboard::parse(text).unwrap_err().to_string();
        assert!(err.contains("c1"), "{err}");
    }
}
