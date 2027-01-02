//! Descent (CONTEXT.md): how Translations come from one another. A
//! Translation names those it was made from under the built-in List Property
//! `made_from`, stored only on the later one; the Translations made from it
//! are read from the other side and never written (as Kinship is, ADR 0024).
//!
//! This module only reads: each page's answer is its own links as written
//! and the pages naming it, one step each way, so a loop across several
//! pages is never walked and cannot hang. What cannot be a Made from link (a
//! page naming itself, a page that is not a Translation) is left out with its
//! reason for the page to show; the file is never corrected.
use crate::document::DocType;
use crate::index::DocSummary;
use crate::Result;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

/// The Property that carries Descent.
pub const MADE_FROM: &str = "made_from";

/// One Made from link as written. `doc` is the page it names, or `None` when
/// no page has that name yet (a deleted parent, a page not yet written): the
/// UI shows it as it shows such links elsewhere.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MadeFrom {
    pub target: String,
    pub doc: Option<DocSummary>,
}

/// A Made from link left out of the answer, and why. The file keeps it.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum LeftOut {
    /// The Translation names itself: it cannot be made from itself.
    SelfLink { target: String },
    /// `doc` is a page, but not a Translation.
    NotATranslation {
        target: String,
        doc: Box<DocSummary>,
    },
}

/// One Translation's Descent: what it was made from, in the order written,
/// the Translations made from it, by title, and the links left out.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Descent {
    pub made_from: Vec<MadeFrom>,
    pub made_from_it: Vec<DocSummary>,
    pub left_out: Vec<LeftOut>,
}

/// Read `page`'s Descent from its own `made_from` targets, in the order
/// written, and from `naming`: every other Translation with one of the
/// targets its `made_from` holds. `resolve` answers what a target names.
/// Only a Translation has Descent; any other page answers empty.
pub fn read(
    page: &DocSummary,
    own: Vec<String>,
    naming: Vec<(DocSummary, String)>,
    mut resolve: impl FnMut(&str) -> Result<Option<DocSummary>>,
) -> Result<Descent> {
    let mut out = Descent::default();
    if page.doc_type != DocType::Translation {
        return Ok(out);
    }
    let mut seen = HashSet::new();
    for target in own {
        match resolve(&target)? {
            None => {
                if seen.insert(format!("?{}", target.to_lowercase())) {
                    out.made_from.push(MadeFrom { target, doc: None });
                }
            }
            Some(d) if d.id == page.id => out.left_out.push(LeftOut::SelfLink { target }),
            Some(d) if d.doc_type != DocType::Translation => {
                out.left_out.push(LeftOut::NotATranslation {
                    target,
                    doc: Box::new(d),
                });
            }
            Some(d) => {
                if seen.insert(d.id.clone()) {
                    out.made_from.push(MadeFrom {
                        target,
                        doc: Some(d),
                    });
                }
            }
        }
    }
    let mut seen = HashSet::new();
    for (from, target) in naming {
        if from.id == page.id || from.doc_type != DocType::Translation {
            continue;
        }
        if resolve(&target)?.is_some_and(|d| d.id == page.id) && seen.insert(from.id.clone()) {
            out.made_from_it.push(from);
        }
    }
    out.made_from_it.sort_by(|a, b| {
        a.title
            .to_lowercase()
            .cmp(&b.title.to_lowercase())
            .then(a.id.cmp(&b.id))
    });
    Ok(out)
}
