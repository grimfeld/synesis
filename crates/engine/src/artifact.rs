//! An Artifact's facts that need reading (CONTEXT.md, Artifact and Holds;
//! ADR 0038): where it is kept, as the search reads it, and the Passages it
//! Holds. Its kind is read by the page itself (`src/lib/artifactKinds.ts`).
//!
//! Carries (CONTEXT.md) is stored on the Artifact as the built-in List
//! Property `carries`, links to Translations; a Translation's carrying
//! Artifacts are read from the other side (`carrying`, asked through
//! `Index::artifacts_carrying`) and never written in its file.
//!
//! Holds is read here, for the Artifact's own page, and nowhere else: the
//! index never sees it as Mentions, so Coverage keeps meaning what the user
//! studied. The file is never rewritten; an item that is not a Passage stays
//! as typed and is only marked unread.

use crate::document::{string_list, DocType};
use crate::index::DocSummary;
use crate::scripture::Passage;
use crate::{names, parser, Result};
use serde_json::{Map, Value};

/// One item of an Artifact's Holds: the text as typed, and the Passages it
/// reads as. No Passages means the item is unread.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Held {
    pub text: String,
    pub passages: Vec<Passage>,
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

/// The Property that carries Carries.
pub const CARRIES: &str = "carries";

/// The Artifacts that carry `page`, from `naming`: each Artifact with a
/// `carries` target, oldest first by `made`, undated last, then by title,
/// as the index selects them. `resolve` answers what a target names; a target
/// that names another page is dropped, and an Artifact naming `page` twice is
/// listed once. Only a Translation is carried; any other page answers empty.
pub fn carrying(
    page: &DocSummary,
    naming: Vec<(DocSummary, String)>,
    mut resolve: impl FnMut(&str) -> Result<Option<DocSummary>>,
) -> Result<Vec<DocSummary>> {
    let mut out: Vec<DocSummary> = Vec::new();
    if page.doc_type != DocType::Translation {
        return Ok(out);
    }
    for (artifact, target) in naming {
        if out.iter().any(|d| d.id == artifact.id) {
            continue;
        }
        if resolve(&target)?.is_some_and(|d| d.id == page.id) {
            out.push(artifact);
        }
    }
    Ok(out)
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
