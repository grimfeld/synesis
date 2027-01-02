//! What a List card on a Dashboard shows (spec #616): the Notes, Clippings
//! or other pages that match its choices.
//!
//! A List card is a card of kind `"list"` in the cards file
//! (`crate::dashboard`). Its choices, all optional, are kept in the card's
//! `choices`:
//!
//! ```json
//! { "source": "<a Source's id>", "tags": ["grace", "prayer"],
//!   "subject": "<a Subject's id>", "kinds": ["note", "clipping"] }
//! ```
//!
//! - `source`: what cites the Source or any part of it, as its reading trail
//!   (`Index::source_trail`) gathers it.
//! - `tags`: what carries any one of them.
//! - `subject`: what links to it or carries it as a Tag, as its backlinks do.
//! - `kinds`: the types of page (`DocType::as_str`); none means every kind.
//!
//! Different kinds of choice must all match. Other keys in `choices` are
//! the UI's own (the title a Source had when chosen, say) and are ignored
//! here; the cards file keeps them. The cards file is never indexed, so what
//! a card shows is not a Mention.

use crate::index::{natural_cmp, DocSummary};
use serde::{Deserialize, Serialize};
use std::cmp::Ordering;

/// A List card's kind in the cards file.
pub const KIND: &str = "list";

/// What a List card was set up to show. Every field is optional; an empty
/// string or list counts as not chosen.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListChoices {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tags: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subject: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub kinds: Vec<String>,
}

impl ListChoices {
    /// The Source chosen, if any.
    pub fn source(&self) -> Option<&str> {
        self.source
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
    }

    /// The Subject chosen, if any.
    pub fn subject(&self) -> Option<&str> {
        self.subject
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
    }

    /// The Tags chosen, without empty ones or a leading `#`.
    pub fn tags(&self) -> Vec<&str> {
        self.tags
            .iter()
            .map(|t| t.trim().trim_start_matches('#'))
            .filter(|t| !t.is_empty())
            .collect()
    }

    /// The kinds of page chosen, as written.
    pub fn kinds(&self) -> Vec<&str> {
        self.kinds
            .iter()
            .map(|k| k.trim())
            .filter(|k| !k.is_empty())
            .collect()
    }

    /// Nothing chosen: the card is not set up and shows nothing.
    pub fn is_empty(&self) -> bool {
        self.source().is_none()
            && self.subject().is_none()
            && self.tags().is_empty()
            && self.kinds().is_empty()
    }
}

/// One page a List card shows.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ListItem {
    pub doc: DocSummary,
    /// Where in the Source it cites, as written (`locator`); only set when
    /// the card has a Source.
    pub locator: Option<String>,
    /// The page's `created` Property as written; what orders the list.
    pub created: Option<String>,
}

/// What a List card shows, and what it filters by that no longer exists.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListCard {
    pub items: Vec<ListItem>,
    /// The chosen Source is not in the Vault any more (deleted, or no longer
    /// a Source); nothing matches while it is missing.
    pub missing_source: bool,
    /// The chosen Subject is not in the Vault any more.
    pub missing_subject: bool,
}

/// Put a List card's pages in order.
///
/// With `by_locator` (the card has a Source), grouped by Locator in natural
/// order (page 2 before page 10), those without one last. Otherwise, and
/// within one Locator, oldest created first: by `created`, so an edit never
/// moves a page; those without it after, by title.
pub fn order(items: &mut [ListItem], by_locator: bool) {
    items.sort_by(|a, b| {
        let by_place = if by_locator {
            match (a.locator.as_deref(), b.locator.as_deref()) {
                (Some(x), Some(y)) => natural_cmp(x, y),
                (Some(_), None) => Ordering::Less,
                (None, Some(_)) => Ordering::Greater,
                (None, None) => Ordering::Equal,
            }
        } else {
            Ordering::Equal
        };
        by_place.then_with(|| by_created(a, b))
    });
}

/// Oldest created first, those without a `created` after them by title,
/// then by id so the order never depends on how the rows came.
fn by_created(a: &ListItem, b: &ListItem) -> Ordering {
    match (a.created.as_deref(), b.created.as_deref()) {
        (Some(x), Some(y)) => x.cmp(y),
        (Some(_), None) => Ordering::Less,
        (None, Some(_)) => Ordering::Greater,
        (None, None) => Ordering::Equal,
    }
    .then_with(|| natural_cmp(&a.doc.title, &b.doc.title))
    .then_with(|| a.doc.id.cmp(&b.doc.id))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::document::DocType;

    fn item(title: &str, locator: Option<&str>, created: Option<&str>) -> ListItem {
        ListItem {
            doc: DocSummary {
                id: title.to_string(),
                path: format!("Notes/{title}.md"),
                title: title.to_string(),
                label: title.to_string(),
                doc_type: DocType::Note,
                mtime: 0,
                book: None,
                chapter: None,
                verse: None,
                lat: None,
                lon: None,
                first_verse: None,
                start: None,
                end: None,
                artifact_kind: None,
            },
            locator: locator.map(str::to_string),
            created: created.map(str::to_string),
        }
    }

    fn titles(items: &[ListItem]) -> Vec<&str> {
        items.iter().map(|i| i.doc.title.as_str()).collect()
    }

    #[test]
    fn with_a_source_pages_group_by_locator_in_order_and_those_without_one_come_last() {
        let mut items = vec![
            item("no locator, old", None, Some("2024-01-01T09:00:00")),
            item("p. 10", Some("p. 10"), Some("2024-01-02T09:00:00")),
            item("p. 2 late", Some("p. 2"), Some("2024-03-01T09:00:00")),
            item("p. 2 early", Some("p. 2"), Some("2024-02-01T09:00:00")),
            item("ch. 1", Some("ch. 1"), Some("2025-01-01T09:00:00")),
        ];
        order(&mut items, true);
        assert_eq!(
            titles(&items),
            [
                "ch. 1",
                "p. 2 early",
                "p. 2 late",
                "p. 10",
                "no locator, old"
            ]
        );
    }

    #[test]
    fn otherwise_oldest_created_first_and_those_without_a_date_after_by_title() {
        let mut items = vec![
            item("b undated", Some("p. 1"), None),
            item("new", Some("p. 9"), Some("2025-06-01T10:00:00")),
            item("a undated", None, None),
            item("old", None, Some("2023-12-31T23:59:00")),
        ];
        // Without a Source the Locator plays no part.
        order(&mut items, false);
        assert_eq!(titles(&items), ["old", "new", "a undated", "b undated"]);
    }

    #[test]
    fn choices_read_from_a_cards_file_ignore_blank_values_and_unknown_keys() {
        let c: ListChoices = serde_json::from_value(serde_json::json!({
            "source": " ", "tags": ["#grace", ""], "kinds": ["note"], "sourceTitle": "Gone"
        }))
        .unwrap();
        assert_eq!(c.source(), None);
        assert_eq!(c.tags(), ["grace"]);
        assert_eq!(c.kinds(), ["note"]);
        assert!(!c.is_empty());
        assert!(ListChoices::default().is_empty());
    }
}
