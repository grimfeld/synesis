//! An Artifact's facts that need reading (CONTEXT.md, Artifact and Holds;
//! ADR 0038): its kind, and the Passages it Holds.
//!
//! Holds is read here, for the Artifact's own page, and nowhere else: the
//! index never sees it as Mentions, so Coverage keeps meaning what the user
//! studied. The file is never rewritten; an item that is not a Passage stays
//! as typed and is only marked unread.

use crate::document::string_list;
use crate::scripture::Passage;
use crate::{names, parser};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

/// What sort of thing an Artifact is. All five have the same fields.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ArtifactKind {
    Manuscript,
    Inscription,
    Seal,
    Coin,
    Object,
}

impl ArtifactKind {
    pub const ALL: [ArtifactKind; 5] = [
        ArtifactKind::Manuscript,
        ArtifactKind::Inscription,
        ArtifactKind::Seal,
        ArtifactKind::Coin,
        ArtifactKind::Object,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            ArtifactKind::Manuscript => "manuscript",
            ArtifactKind::Inscription => "inscription",
            ArtifactKind::Seal => "seal",
            ArtifactKind::Coin => "coin",
            ArtifactKind::Object => "object",
        }
    }

    /// The kind a `kind:` text names, in any case. Any other word, or none,
    /// is no kind: the text stays in the file as the user wrote it.
    pub fn parse(s: &str) -> Option<ArtifactKind> {
        let s = s.trim();
        ArtifactKind::ALL
            .into_iter()
            .find(|k| k.as_str().eq_ignore_ascii_case(s))
    }
}

/// One item of an Artifact's Holds: the text as typed, and the Passages it
/// reads as. No Passages means the item is unread.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Held {
    pub text: String,
    pub passages: Vec<Passage>,
}

/// The kind in these front-matter fields.
pub fn kind(fm: &Map<String, Value>) -> Option<ArtifactKind> {
    fm.get("kind")
        .and_then(Value::as_str)
        .and_then(ArtifactKind::parse)
}

/// Where the thing is kept, as the search reads it: the `kept_at` text, or
/// the texts of a list joined by commas.
pub fn kept_at(fm: &Map<String, Value>) -> String {
    string_list(fm.get("kept_at"))
        .into_iter()
        .filter(|t| !t.is_empty())
        .collect::<Vec<_>>()
        .join(", ")
}

/// What the `holds` list of these front-matter fields holds, in its order,
/// blank items left out. A single text is one item.
pub fn holds(fm: &Map<String, Value>) -> Vec<Held> {
    string_list(fm.get("holds"))
        .into_iter()
        .filter(|t| !t.is_empty())
        .map(|text| Held {
            passages: passages_of(&text),
            text,
        })
        .collect()
}

/// The Passages one item is, or none when any of its words is not part of
/// one. A list item is one thing held, so a Book's name alone is the whole
/// Book, which prose never reads it as (PLAN §5).
fn passages_of(item: &str) -> Vec<Passage> {
    let starts_like_a_name = item
        .chars()
        .next()
        .is_some_and(|c| c.is_uppercase() || c.is_ascii_digit());
    if starts_like_a_name {
        if let Some(book) = names::lookup(item.trim_end_matches('.')) {
            return vec![Passage::whole_book(book)];
        }
    }
    let found = parser::detect(item);
    let mut rest = item.to_string();
    // Blank out what was read, from the end so offsets hold.
    for d in found.iter().rev() {
        rest.replace_range(d.start..d.end, &" ".repeat(d.end - d.start));
    }
    let only_separators = rest.chars().all(|c| c.is_whitespace() || ",;".contains(c));
    let passages: Vec<Passage> = found.into_iter().flat_map(|d| d.passages).collect();
    if only_separators {
        passages
    } else {
        vec![]
    }
}
