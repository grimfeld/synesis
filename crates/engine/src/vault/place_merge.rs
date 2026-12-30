//! Merging two Places into one (ADR 0032, CONTEXT "Merge").
//!
//! Started by the user only, and always previewed: [`Vault::merge_preview`]
//! names every file that will change and the Properties both pages set to
//! different values, [`Vault::merge_places`] writes them, and
//! [`Vault::undo_merge`] puts them back, leaving alone any file changed
//! since.
//!
//! Everything is worked out by [`Vault::plan_merge`] before anything is
//! written. A document's change is one [`Edit`] of its whole text: the kept
//! page's, then those whose links follow it, Journeys, Events and Characters
//! among them. Two kinds of file are not documents and are carried on their
//! own by the preview, the write, the putting back and Undo
//! (`place_merge/followers.rs`): Boards with a card for the removed page, and
//! Border files deleted.

mod followers;
mod links;

use super::{write_atomic, Vault};
use crate::document::{self, DocType};
use crate::index::{norm, BacklinkKind, DocSummary};
use crate::{sites, Error, Result};
use links::Follow;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::BTreeMap;

/// Which page's value a Property takes when both pages set it differently.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MergeSide {
    Kept,
    Other,
}

/// The user's choice for each conflicting value, by [`MergeConflict::name`].
/// A conflict with no choice keeps the kept page's value.
pub type MergeChoices = BTreeMap<String, MergeSide>;

/// What a Merge does to one file.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MergeChange {
    /// The kept page: the other's text, names, Tags and Properties added.
    Kept,
    /// The other page, deleted.
    Removed,
    /// A document whose links by path now point at the kept page.
    Links,
}

/// One file a Merge changes, as the preview and Undo name it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MergeFile {
    pub id: String,
    pub path: String,
    pub title: String,
    pub change: MergeChange,
}

/// A Property both pages set to different values. `name` is the Property's,
/// or `location` for `lat` and `lon`, which go together.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MergeConflict {
    pub name: String,
    /// The values as the user reads them.
    pub kept: String,
    pub other: String,
}

/// What a Merge would do, before anything is written.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MergePreview {
    pub keep: DocSummary,
    pub other: DocSummary,
    pub conflicts: Vec<MergeConflict>,
    /// Every file that changes: the kept page first, then the removed one,
    /// then the rest by title. Empty when the Merge is refused.
    pub files: Vec<MergeFile>,
    /// Why the Merge cannot be done as the pages are written: nothing is
    /// merged until the user corrects that Property by hand.
    pub refused: Option<MergeRefusal>,
}

/// A Property a Merge cannot write so that it reads back as it should (a
/// list written in a way it cannot add to, a value naming an anchor): the
/// Merge writes nothing, and the dialog names the page and the Property to
/// correct by hand. `property` is the Property's name, or `location`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MergeRefusal {
    /// The page whose Property is to be corrected.
    pub id: String,
    pub title: String,
    pub property: String,
}

impl MergeRefusal {
    fn of(page: &DocSummary, property: &str) -> Self {
        MergeRefusal {
            id: page.id.clone(),
            title: page.title.clone(),
            property: property.to_string(),
        }
    }
}

impl std::fmt::Display for MergeRefusal {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "the Property {} of {} cannot be merged as it is written; correct it by hand",
            self.property, self.title
        )
    }
}

/// A file a Merge wrote, with the text it had before and the one it got.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WrittenFile {
    pub file: MergeFile,
    pub before: String,
    pub after: String,
}

/// Everything Undo needs, held by the message that offers it. Undo lasts as
/// long as the message, as "Link all"'s does (ADR 0011).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MergeUndo {
    /// The page removed, with its whole text.
    pub removed: WrittenFile,
    /// Every other file written, the kept page first.
    pub written: Vec<WrittenFile>,
    /// The Boards whose cards followed the kept page.
    #[serde(default)]
    pub boards: Vec<WrittenFile>,
    /// The Border files deleted, with their text.
    #[serde(default)]
    pub borders: Vec<WrittenFile>,
}

/// A Merge written.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MergeDone {
    pub kept: DocSummary,
    pub undo: MergeUndo,
}

/// What came of a Merge, for the page that asked for it.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum MergeOutcome {
    Merged(Box<MergeDone>),
    /// It failed, and the files in `left` could not be put back as they were.
    /// Any other failure is an error: nothing was merged.
    Partly {
        error: String,
        left: Vec<MergeFile>,
    },
}

/// What Undo put back, what it left alone because it changed since, and what
/// it could not write.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct MergeUndone {
    pub restored: Vec<MergeFile>,
    pub skipped: Vec<MergeFile>,
    pub failed: Vec<MergeFile>,
}

/// One file's text before and after a Merge.
#[derive(Debug, Clone)]
pub(crate) struct Edit {
    pub file: MergeFile,
    pub before: String,
    pub after: String,
}

/// A Merge worked out, nothing written yet.
#[derive(Debug, Clone)]
pub(crate) struct MergePlan {
    pub keep: DocSummary,
    pub other: DocSummary,
    pub other_text: String,
    pub other_fm: Map<String, Value>,
    pub conflicts: Vec<MergeConflict>,
    /// Every file written, the kept page first; the removed page is not one.
    pub edits: Vec<Edit>,
    /// The Boards with a card for the removed page (ADR 0009).
    pub boards: Vec<MergeFile>,
    /// The Border files no region names afterwards, deleted (ADR 0023).
    pub borders: Vec<WrittenFile>,
    /// Set when the Merge cannot be written: `edits`, `boards` and `borders`
    /// are empty then.
    pub refused: Option<MergeRefusal>,
}

impl Vault {
    /// What merging `other` into `keep` would change. Reads only.
    pub fn merge_preview(&self, keep: &str, other: &str) -> Result<MergePreview> {
        self.merge_preview_with(keep, other, &MergeChoices::new())
    }

    /// The preview with the user's `choices` so far: which Border file goes
    /// depends on the one the kept page takes.
    pub fn merge_preview_with(
        &self,
        keep: &str,
        other: &str,
        choices: &MergeChoices,
    ) -> Result<MergePreview> {
        let plan = self.plan_merge(keep, other, choices)?;
        let mut files: Vec<MergeFile> = plan.edits.iter().map(|e| e.file.clone()).collect();
        if plan.refused.is_none() {
            files.insert(1, removed_file(&plan.other));
            for (i, b) in plan.borders.iter().enumerate() {
                files.insert(2 + i, b.file.clone());
            }
            files.extend(plan.boards.iter().cloned());
        }
        Ok(MergePreview {
            keep: plan.keep,
            other: plan.other,
            conflicts: plan.conflicts,
            files,
            refused: plan.refused,
        })
    }

    /// Merge the Place `other` into `keep`: `keep` takes the other's text
    /// after its own, its title and Aliases as Aliases, its Tags, and the
    /// Properties it lacks (or the other's value where `choices` says so);
    /// links by path to `other` point at `keep`; `other` is deleted. A Merge
    /// that fails puts back what it had written, leaving both pages; when a
    /// file could not be, the error is [`Error::NotPutBack`], naming it.
    pub fn merge_places(
        &mut self,
        keep: &str,
        other: &str,
        choices: &MergeChoices,
    ) -> Result<MergeDone> {
        // Worked out again from the files as they are now: the preview may
        // be minutes old.
        let plan = self.plan_merge(keep, other, choices)?;
        if let Some(r) = &plan.refused {
            return Err(Error::Invalid(r.to_string()));
        }
        let mut written: Vec<WrittenFile> = Vec::new();
        let mut boards: Vec<WrittenFile> = Vec::new();
        match self.write_merge(&plan, &mut written, &mut boards) {
            Ok(kept) => Ok(MergeDone {
                kept,
                undo: MergeUndo {
                    removed: removed_page(&plan),
                    written,
                    boards,
                    borders: plan.borders,
                },
            }),
            Err(e) => {
                let left = self.put_back(&plan, written.len(), &boards);
                Err(if left.is_empty() {
                    e
                } else {
                    Error::NotPutBack {
                        error: e.to_string(),
                        left,
                    }
                })
            }
        }
    }

    /// [`Vault::merge_places`], the files it could not put back as data
    /// rather than an error's words.
    pub fn merge_places_outcome(
        &mut self,
        keep: &str,
        other: &str,
        choices: &MergeChoices,
    ) -> Result<MergeOutcome> {
        match self.merge_places(keep, other, choices) {
            Ok(done) => Ok(MergeOutcome::Merged(Box::new(done))),
            Err(Error::NotPutBack { error, left }) => Ok(MergeOutcome::Partly { error, left }),
            Err(e) => Err(e),
        }
    }

    /// Write what was planned, in order; `written` gets each document
    /// written, `boards` each Board about to be.
    fn write_merge(
        &mut self,
        plan: &MergePlan,
        written: &mut Vec<WrittenFile>,
        boards: &mut Vec<WrittenFile>,
    ) -> Result<DocSummary> {
        for edit in &plan.edits {
            let view = self.write(&edit.file.id, &edit.after)?;
            written.push(WrittenFile {
                file: edit.file.clone(),
                before: edit.before.clone(),
                after: view.text,
            });
        }
        for board in &plan.boards {
            self.follow_board(board, &plan.other.path, &plan.keep.path, boards)?;
        }
        self.drop_kept_border(&plan.borders, &plan.other.path, &plan.other_fm)?;
        // Last, so a refusal leaves both pages. Told apart from an ordinary
        // deletion in what syncs (#492).
        self.delete_merged(&plan.other.id)?;
        self.index
            .get(&plan.keep.id)?
            .ok_or_else(|| Error::NotFound(plan.keep.id.clone()))
    }

    /// Put back what a Merge wrote and the page it removed. A file that has
    /// changed since the Merge is left alone and named in `skipped`, as is
    /// the removed page when its path holds a file again; one that cannot be
    /// written is named in `failed`, and the rest still come back. While the
    /// removed page is not there again, the kept one is the only place its
    /// text is: then nothing else is put back either.
    pub fn undo_merge(&mut self, undo: &MergeUndo) -> Result<MergeUndone> {
        let mut out = MergeUndone::default();
        let removed = &undo.removed;
        // Synced back meanwhile: there, with another Device's edit.
        let there = self.index.get(&removed.file.id)?.is_some();
        let back = match there {
            true => Ok(false),
            false => self.bring_back_page(removed),
        };
        let files = undo.written.iter().chain(&undo.boards);
        let files = files.chain(&undo.borders).map(|w| &w.file);
        match back {
            Ok(true) => out.restored.push(removed.file.clone()),
            Ok(false) => out.skipped.push(removed.file.clone()),
            Err(_) => out.failed.push(removed.file.clone()),
        }
        if !there && out.restored.is_empty() {
            let rest = if out.failed.is_empty() {
                &mut out.skipped
            } else {
                &mut out.failed
            };
            rest.extend(files.cloned());
            return Ok(out);
        }
        for w in &undo.written {
            let now = self.read(&w.file.id).ok();
            let list = if !now.is_some_and(|now| same_text(&now.text, &w.after)) {
                &mut out.skipped
            } else if self.write_back(&w.file, &w.before) {
                &mut out.restored
            } else {
                &mut out.failed
            };
            list.push(w.file.clone());
        }
        for b in &undo.boards {
            let list = if !self.holds(&b.file, &b.after) {
                &mut out.skipped
            } else if self.bring_back_board(b) {
                &mut out.restored
            } else {
                &mut out.failed
            };
            list.push(b.file.clone());
        }
        for b in &undo.borders {
            let list = match self.bring_back_border(b) {
                Ok(true) => &mut out.restored,
                Ok(false) => &mut out.skipped,
                Err(_) => &mut out.failed,
            };
            list.push(b.file.clone());
        }
        // The files are as they will be: the next scan reads again what this
        // cannot, and what became of them is still told.
        if let Err(e) = self.refresh_borders() {
            eprintln!("could not read the Borders again after an Undo: {e}");
        }
        Ok(out)
    }

    /// Everything a Merge that failed after `written` edits changed, as it
    /// was: every file is tried, and those that could not be put back are
    /// returned. When the other page is one, the kept page and the links to
    /// it stay as merged: its text is nowhere else.
    fn put_back(
        &mut self,
        plan: &MergePlan,
        mut written: usize,
        boards: &[WrittenFile],
    ) -> Vec<MergeFile> {
        let mut left = Vec::new();
        // Before the page that names them, which is indexed with its Border.
        for b in &plan.borders {
            if self.bring_back_border(b).is_err() {
                left.push(b.file.clone());
            }
        }
        let page = removed_page(plan);
        let page_back = self.bring_back_page(&page).is_ok();
        if !page_back {
            left.push(page.file);
        }
        for b in boards.iter().rev() {
            let back = match page_back {
                true => self.bring_back_board(b),
                false => self.holds(&b.file, &b.before),
            };
            if !back {
                left.push(b.file.clone());
            }
        }
        // The edit after the last one written failed. A write is of the whole
        // file or none, but a step after it (the index) can fail: then it is
        // on disk all the same.
        if let Some(failed) = plan.edits.get(written).map(|e| &e.file) {
            let abs = self.abs(&failed.path);
            let there = abs.is_ok_and(|p| std::fs::read_to_string(p).is_ok());
            written += usize::from(there);
        }
        for edit in plan.edits[..written].iter().rev() {
            let back = self.holds(&edit.file, &edit.before)
                || (page_back && self.write_back(&edit.file, &edit.before));
            if !back {
                left.push(edit.file.clone());
            }
        }
        left
    }

    /// Whether the file holds `text` now, whatever its line breaks.
    fn holds(&self, file: &MergeFile, text: &str) -> bool {
        self.abs(&file.path)
            .ok()
            .and_then(|p| std::fs::read_to_string(p).ok())
            .is_some_and(|now| same_text(&now, text))
    }

    /// Write `text` back to a document, and whether its file holds it now: a
    /// step after that (the index) can fail, and a scan makes up for it.
    fn write_back(&mut self, file: &MergeFile, text: &str) -> bool {
        self.write(&file.id, text).is_ok() || self.holds(file, text)
    }

    /// The removed page written back with its id and indexed with it, so it
    /// is the same document again, with its history (and, synced, no longer
    /// deleted). `false`, and nothing written, when its path holds a file.
    fn bring_back_page(&mut self, page: &WrittenFile) -> Result<bool> {
        let abs = self.abs(&page.file.path)?;
        if crate::cloud::occupied(&abs) {
            return Ok(false);
        }
        write_atomic(&abs, &page.before)?;
        // On disk again; a scan indexes it if this cannot.
        if let Err(e) = self.index_file_as(&page.file.path, true) {
            eprintln!("could not index {} again: {e}", page.file.path);
        }
        Ok(true)
    }

    /// Every file a Merge of `other` into `keep` changes and what it
    /// becomes, read from the files as they are. Nothing is written.
    pub(crate) fn plan_merge(
        &self,
        keep: &str,
        other: &str,
        choices: &MergeChoices,
    ) -> Result<MergePlan> {
        if keep == other {
            return Err(Error::Invalid(
                "A Place cannot be merged with itself".into(),
            ));
        }
        let kept = self.read(keep)?;
        let gone = self.read(other)?;
        for d in [&kept.summary, &gone.summary] {
            if d.doc_type != DocType::Place {
                return Err(Error::Invalid(format!("{} is not a Place", d.title)));
            }
        }
        let (combined, conflicts, refusal) = combine(&kept, &gone, choices);
        let refused = |refusal: MergeRefusal| MergePlan {
            keep: kept.summary.clone(),
            other: gone.summary.clone(),
            other_fm: gone.frontmatter.clone(),
            other_text: gone.text.clone(),
            conflicts: conflicts.clone(),
            edits: Vec::new(),
            boards: Vec::new(),
            borders: Vec::new(),
            refused: Some(refusal),
        };
        if let Some(r) = refusal {
            return Ok(refused(r));
        }
        let expected = frontmatter(&combined);
        let unfollowed = combined.clone();
        let combined = self.border_from_kept(combined, &kept, &gone);
        let borders = self.borders_let_go(&combined, &kept, &gone)?;
        // Obsidian links a page whose title is not its file name by the file
        // name too (`[[troas 2]]`): those links lose their page, so they
        // follow the kept one as well, unless the name opens another page.
        // A file name that is also a title or Alias of the page opens the
        // kept page through its new Aliases.
        let stem = file_stem(&gone.summary.path);
        let names: Vec<String> = document::string_list(gone.frontmatter.get("aliases"))
            .into_iter()
            .chain(document::string_list(gone.frontmatter.get("alias")))
            .chain(std::iter::once(gone.summary.title.clone()))
            .collect();
        let by_name = !names
            .iter()
            .any(|n| n.trim().to_lowercase() == stem.to_lowercase())
            && self.index.resolve(&stem)?.is_some_and(|d| d.id == other);
        // A plain link opens the kept page through its new Aliases, unless
        // another page has the name too (a Character called Dan): then only
        // its path still says which.
        let mut shared = Vec::new();
        for n in &names {
            if self.index.resolve(n)?.is_some_and(|d| d.id == other)
                && self.index.opens_elsewhere(n, keep, other)?
            {
                shared.push(norm(n));
            }
        }
        let follow = Follow {
            old_path: &gone.summary.path,
            stem: by_name.then_some(stem.as_str()),
            names: shared,
            new_path: &kept.summary.path,
            title: &gone.summary.title,
        };
        let combined = match follow.follow(&combined) {
            Ok(text) => text,
            Err(property) => return Ok(refused(MergeRefusal::of(&kept.summary, &property))),
        };
        // The page as it will be written, read again before any file is.
        if let Err(r) = still_reads(&combined, &unfollowed, &expected, &kept, &gone) {
            return Ok(refused(r));
        }
        let mut edits = vec![Edit {
            file: file_of(&kept.summary, MergeChange::Kept),
            before: kept.text.clone(),
            after: combined,
        }];
        let mut linking: Vec<DocSummary> = Vec::new();
        for bl in self.index.backlinks(other, self.lang)? {
            if matches!(bl.kind, BacklinkKind::Mention | BacklinkKind::Tag)
                || bl.doc.id == keep
                || linking.iter().any(|d| d.id == bl.doc.id)
            {
                continue;
            }
            linking.push(bl.doc);
        }
        linking.sort_by_key(|d| d.title.to_lowercase());
        for d in linking {
            let view = self.read(&d.id)?;
            let after = match follow.follow(&view.text) {
                Ok(text) => text,
                Err(property) => return Ok(refused(MergeRefusal::of(&d, &property))),
            };
            if after != view.text {
                edits.push(Edit {
                    file: file_of(&d, MergeChange::Links),
                    after,
                    before: view.text,
                });
            }
        }
        let boards = self.boards_to_follow(&gone.summary)?;
        Ok(MergePlan {
            keep: kept.summary,
            other: gone.summary,
            other_fm: gone.frontmatter,
            other_text: gone.text,
            conflicts,
            edits,
            boards,
            borders,
            refused: None,
        })
    }
}

/// The Properties a text's frontmatter reads as.
fn frontmatter(text: &str) -> Map<String, Value> {
    document::split_frontmatter(text)
        .0
        .map(document::parse_frontmatter)
        .unwrap_or_default()
}

/// Properties whose value no link rewrite touches: they read back exactly.
const EXACT: &[&str] = &[
    "id",
    "type",
    "title",
    "created",
    "aliases",
    "alias",
    "tags",
    "tag",
    "lat",
    "lon",
    "site_certainty",
];

/// The kept page's merged text, its Border and links followed, still a Place
/// with every Property `expected`: the same keys (a value with a link may name
/// the kept page now) and the same type, position, names and Tags. Else the
/// Property that does not, on the page it came from: the first whose lines
/// changed since `before`, the text that read as `expected`, when one did.
fn still_reads(
    text: &str,
    before: &str,
    expected: &Map<String, Value>,
    kept: &super::DocumentView,
    other: &super::DocumentView,
) -> std::result::Result<(), MergeRefusal> {
    let now = frontmatter(text);
    let blame = |key: &str| {
        let key = expected
            .keys()
            .find(|k| {
                document::frontmatter_lines(before, k) != document::frontmatter_lines(text, k)
            })
            .map_or(key, String::as_str);
        let name = if matches!(key, "lat" | "lon") {
            "location"
        } else {
            key
        };
        let taken = kept.frontmatter.get(key) != expected.get(key)
            && other.frontmatter.get(key) == expected.get(key);
        let page = if taken { &other.summary } else { &kept.summary };
        MergeRefusal::of(page, name)
    };
    if document::parse(&kept.summary.path, text).doc_type != DocType::Place {
        return Err(blame("type"));
    }
    for key in expected.keys().chain(now.keys()) {
        let (want, got) = (expected.get(key), now.get(key));
        let same = if EXACT.contains(&key.as_str()) {
            want == got
        } else {
            want.is_some() == got.is_some()
        };
        if !same {
            return Err(blame(key));
        }
    }
    Ok(())
}

fn file_of(d: &DocSummary, change: MergeChange) -> MergeFile {
    MergeFile {
        id: d.id.clone(),
        path: d.path.clone(),
        title: d.title.clone(),
        change,
    }
}

/// A document's file name without its folder and `.md`.
fn file_stem(path: &str) -> String {
    let name = path.rsplit('/').next().unwrap_or(path);
    name.strip_suffix(".md").unwrap_or(name).to_string()
}

fn removed_file(d: &DocSummary) -> MergeFile {
    file_of(d, MergeChange::Removed)
}

fn removed_page(plan: &MergePlan) -> WrittenFile {
    WrittenFile {
        file: removed_file(&plan.other),
        before: plan.other_text.clone(),
        after: String::new(),
    }
}

/// Whether a file still holds what was written, whatever its line breaks.
fn same_text(a: &str, b: &str) -> bool {
    a.replace("\r\n", "\n") == b.replace("\r\n", "\n")
}

/// Properties a Merge does not take one by one: what the page is, when it was
/// made, and those combined or chosen together below.
const OWN: &[&str] = &[
    "id",
    "type",
    "title",
    "created",
    "aliases",
    "alias",
    "tags",
    "tag",
    "lat",
    "lon",
    "site_certainty",
];

/// The kept page's text with the other's added: its names as Aliases, its
/// Tags, the Properties the kept page lacks, then its body after the kept
/// one's. With the Properties both set differently, as conflicts. Each
/// step is read back: the first Property that does not read as it should is
/// the refusal, and nothing is merged; the conflicts are still all found, so
/// the user can change a choice that caused it.
fn combine(
    kept: &super::DocumentView,
    other: &super::DocumentView,
    choices: &MergeChoices,
) -> (String, Vec<MergeConflict>, Option<MergeRefusal>) {
    let refuse =
        |page: &super::DocumentView, property: &str| MergeRefusal::of(&page.summary, property);
    let mut refused: Option<MergeRefusal> = None;
    let mut text = kept.text.clone();
    let mut conflicts = Vec::new();
    let names = |fm: &Map<String, Value>, keys: &[&str]| -> Vec<String> {
        keys.iter()
            .flat_map(|k| document::string_list(fm.get(*k)))
            .map(|s| s.trim_start_matches('#').trim().to_string())
            .filter(|s| !s.is_empty())
            .collect()
    };

    // A name or a Property the app cannot read would be lost with the page.
    if let Some(key) = unread_property(&other.text) {
        refused.get_or_insert(refuse(other, &key));
    }
    for key in ["aliases", "alias", "tags", "tag"] {
        if !is_names(other.frontmatter.get(key)) {
            refused.get_or_insert(refuse(other, key));
        }
    }

    let mut have = names(&kept.frontmatter, &["aliases", "alias"]);
    have.push(kept.summary.title.clone());
    let wanted = std::iter::once(other.summary.title.clone())
        .chain(names(&other.frontmatter, &["aliases", "alias"]));
    match add_to_list(&text, "aliases", &new_names(&have, wanted)) {
        Some(t) => text = t,
        None => {
            refused.get_or_insert(refuse(kept, "aliases"));
        }
    }

    let have = names(&kept.frontmatter, &["tags", "tag"]);
    let wanted = names(&other.frontmatter, &["tags", "tag"]).into_iter();
    match add_to_list(&text, "tags", &new_names(&have, wanted)) {
        Some(t) => text = t,
        None => {
            refused.get_or_insert(refuse(kept, "tags"));
        }
    }

    // Every other Property reads as before; one taken reads as on the other
    // page.
    let mut expected = frontmatter(&text);
    // A Property that does not read back is not taken, and refuses the
    // Merge.
    let mut take = |text: &mut String, name: &str, keys: &[&str]| {
        let (mut after, mut want) = (text.clone(), expected.clone());
        for k in keys {
            // Without it when the other has none, or the two would mix.
            let lines = document::frontmatter_lines(&other.text, k);
            after = document::set_frontmatter_lines(&after, k, lines.as_deref());
            match other.frontmatter.get(*k) {
                Some(v) => want.insert(k.to_string(), v.clone()),
                None => want.remove(*k),
            };
        }
        if frontmatter(&after) == want {
            (*text, expected) = (after, want);
            Ok(())
        } else {
            Err(refuse(other, name))
        }
    };
    let get = |page: &super::DocumentView, keys: &[&str]| -> Vec<Value> {
        keys.iter()
            .map(|k| page.frontmatter.get(*k).cloned().unwrap_or(Value::Null))
            .collect()
    };
    let mut decide = |text: &mut String, name: &str, keys: &[&str]| {
        let (mine, theirs) = (get(kept, keys), get(other, keys));
        if theirs.iter().all(is_empty) || mine == theirs {
            return Ok(());
        }
        if mine.iter().all(is_empty) {
            return take(text, name, keys);
        }
        conflicts.push(MergeConflict {
            name: name.to_string(),
            kept: shown(&mine),
            other: shown(&theirs),
        });
        if choices.get(name) == Some(&MergeSide::Other) {
            return take(text, name, keys);
        }
        Ok(())
    };
    // The user's own sites are combined, but for a page that has none.
    let has_sites = !is_empty(&get(kept, &["possible_sites"])[0]);
    for key in other.frontmatter.keys() {
        if !OWN.contains(&key.as_str()) && !(has_sites && key == "possible_sites") {
            if let Err(r) = decide(&mut text, key, &[key.as_str()]) {
                refused.get_or_insert(r);
            }
        }
    }
    // The user's word on how sure a site is was said of its position (ADR
    // 0033): where the two differ, it goes with the one chosen. Any other
    // text there is a Property like the rest.
    let at = ["lat", "lon"];
    let (mine, theirs) = (get(kept, &at), get(other, &at));
    let two_positions =
        !mine.iter().all(is_empty) && !theirs.iter().all(is_empty) && mine != theirs;
    let together = two_positions
        && sites::certainty_reads(&kept.frontmatter)
        && sites::certainty_reads(&other.frontmatter);
    let location: &[&str] = if together {
        &["lat", "lon", "site_certainty"]
    } else {
        &at
    };
    if let Err(r) = decide(&mut text, "location", location) {
        refused.get_or_insert(r);
    }
    if !together {
        if let Err(r) = decide(&mut text, "site_certainty", &["site_certainty"]) {
            refused.get_or_insert(r);
        }
    }
    // The other's own sites, then the position not chosen, which would be
    // written nowhere else.
    let mut own = Vec::new();
    if has_sites {
        own = sites::own_sites_lacking(&kept.frontmatter, &other.frontmatter);
    }
    if two_positions {
        let lost = match choices.get("location") {
            Some(MergeSide::Other) => kept,
            _ => other,
        };
        let title = &lost.summary.title;
        own.extend(sites::as_own_site(
            &frontmatter(&text),
            &lost.frontmatter,
            title,
        ));
    }
    match add_to_list(&text, "possible_sites", &own) {
        Some(t) => text = t,
        None => {
            refused.get_or_insert(refuse(kept, "possible_sites"));
        }
    }

    let body = other.text[other.body_offset..].trim_start_matches(['\r', '\n']);
    if !body.trim().is_empty() {
        let nl = if text.contains("\r\n") { "\r\n" } else { "\n" };
        let offset = document::split_frontmatter(&text).1;
        let own = text[offset..].trim_end_matches(['\r', '\n']);
        text = if own.trim().is_empty() {
            format!("{}{body}", &text[..offset])
        } else {
            format!("{}{own}{nl}{nl}{body}", &text[..offset])
        };
    }
    (text, conflicts, refused)
}

/// The names in `wanted` that `have` does not hold yet, compared without
/// case, each once.
fn new_names(have: &[String], wanted: impl Iterator<Item = String>) -> Vec<String> {
    let mut seen: Vec<String> = have.iter().map(|h| h.to_lowercase()).collect();
    let mut out = Vec::new();
    for w in wanted {
        if !seen.contains(&w.to_lowercase()) {
            seen.push(w.to_lowercase());
            out.push(w);
        }
    }
    out
}

/// How a list Property is written, decided in one place: a key with no value
/// followed only by `- ` lines is a block list, a bracket list on the key's
/// own line is a flow list, and anything else (a bracket list over several
/// lines, a single value, an entry over several lines) is read for its
/// values and written back as one flow list.
enum ListShape {
    Missing,
    /// The key's lines and the prefix of its last entry (`  - `).
    Block(String, String),
    /// What is between the brackets.
    Flow(String),
    Other,
}

fn list_shape(text: &str, key: &str) -> ListShape {
    let Some(raw) = document::frontmatter_lines(text, key) else {
        return ListShape::Missing;
    };
    let mut lines = raw.lines();
    let head = lines.next().unwrap_or_default();
    let value = head.split_once(':').map_or("", |(_, v)| v).trim();
    let rest: Vec<&str> = lines.collect();
    if rest.is_empty() {
        return match value.strip_prefix('[').and_then(|v| v.strip_suffix(']')) {
            Some(inner) => ListShape::Flow(inner.trim().to_string()),
            None => ListShape::Other,
        };
    }
    if value.is_empty() && rest.iter().all(|l| l.trim_start().starts_with("- ")) {
        let last = rest[rest.len() - 1];
        let i = last.find("- ").unwrap_or(0);
        return ListShape::Block(raw.clone(), last[..i + 2].to_string());
    }
    ListShape::Other
}

/// `text` with `items` added to the list Property `key`, written the way the
/// list already is (see [`ListShape`]); a missing key becomes a flow list.
/// Properties that read before still read after, the same but for the
/// added names: else the list is written again as one flow list, and if even
/// that does not read, `None`: the Merge is refused.
fn add_to_list(text: &str, key: &str, items: &[String]) -> Option<String> {
    if items.is_empty() {
        return Some(text.to_string());
    }
    let fm = frontmatter;
    let before = fm(text);
    let mut all = document::string_list(before.get(key));
    all.retain(|s| !s.is_empty());
    all.extend(items.iter().cloned());
    let reads = |t: &str| {
        let mut after = fm(t);
        let list = after.remove(key);
        let mut rest = before.clone();
        rest.remove(key);
        after == rest && document::string_list(list.as_ref()) == all
    };
    if let Some(as_written) = edit_list(text, key, items).filter(|t| reads(t)) {
        return Some(as_written);
    }
    // Written again, a comment or an entry not read as a name would go.
    let lines = document::frontmatter_lines(text, key).unwrap_or_default();
    if !is_names(before.get(key)) || has_comment(&lines) {
        return None;
    }
    let flow = format!("{key}: [{}]", flow_items(&all));
    Some(document::set_frontmatter_lines(text, key, Some(&flow))).filter(|t| reads(t))
}

/// Whether every entry of a list Property reads as a name
/// ([`document::string_list`] leaves out any other), a missing one included.
/// A decimal does not: written again, `1.10` would be `1.1`.
fn is_names(v: Option<&Value>) -> bool {
    match v {
        None | Some(Value::Null | Value::String(_)) => true,
        Some(Value::Array(a)) => a.iter().all(|x| match x {
            Value::Number(n) => n.is_i64(),
            x => matches!(x, Value::Null | Value::String(_)),
        }),
        Some(_) => false,
    }
}

/// Whether a Property's lines may hold a YAML comment. A `#` inside quotes
/// after a space counts too: that only refuses more.
fn has_comment(lines: &str) -> bool {
    lines
        .lines()
        .any(|l| l.starts_with('#') || l.contains(" #") || l.contains("\t#"))
}

/// The first Property of a page whose frontmatter does not read as YAML at
/// all: none of its Properties would come with the Merge.
fn unread_property(text: &str) -> Option<String> {
    let yaml = document::split_frontmatter(text).0?;
    if !document::parse_frontmatter(yaml).is_empty() {
        return None;
    }
    if yaml
        .lines()
        .all(|l| l.trim().is_empty() || l.starts_with('#'))
    {
        return None;
    }
    // No key at all: what the page lacks to be one.
    let mut last = None;
    let mut upto = String::new();
    for line in yaml.split_inclusive('\n') {
        let at_margin = !line.starts_with([' ', '\t', '-', '#']) && !line.trim().is_empty();
        if at_margin && last.is_some() && document::parse_frontmatter(&upto).is_empty() {
            break;
        }
        if let Some((key, _)) = line.split_once(':').filter(|_| at_margin) {
            last = Some(key.trim().to_string());
        }
        upto.push_str(line);
    }
    Some(last.unwrap_or_else(|| "type".to_string()))
}

/// Names as the inside of a flow list.
fn flow_items(items: &[String]) -> String {
    items
        .iter()
        .map(|i| document::yaml_str(i))
        .collect::<Vec<_>>()
        .join(", ")
}

/// [`add_to_list`]'s edit keeping the shape the list has, `None` for a list
/// written again as one flow list ([`ListShape::Other`]).
fn edit_list(text: &str, key: &str, items: &[String]) -> Option<String> {
    let rendered = match list_shape(text, key) {
        ListShape::Missing => format!("{key}: [{}]", flow_items(items)),
        ListShape::Block(lines, prefix) => {
            let mut out = lines;
            for i in items {
                out.push_str(&format!("\n{prefix}{}", document::yaml_str(i)));
            }
            out
        }
        ListShape::Flow(inner) => {
            let sep = if inner.is_empty() { "" } else { ", " };
            format!("{key}: [{inner}{sep}{}]", flow_items(items))
        }
        ListShape::Other => return None,
    };
    Some(document::set_frontmatter_lines(text, key, Some(&rendered)))
}

fn is_empty(v: &Value) -> bool {
    match v {
        Value::Null => true,
        Value::String(s) => s.trim().is_empty(),
        Value::Array(a) => a.iter().all(is_empty),
        Value::Object(m) => m.is_empty(),
        _ => false,
    }
}

/// Values as the user reads them in the dialog.
fn shown(values: &[Value]) -> String {
    fn one(v: &Value) -> String {
        match v {
            Value::Null => String::new(),
            Value::String(s) => s.clone(),
            Value::Array(a) => a.iter().map(one).collect::<Vec<_>>().join(", "),
            other => other.to_string(),
        }
    }
    let texts = values.iter().filter(|v| !is_empty(v)).map(one);
    texts.collect::<Vec<_>>().join(", ")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scripture::Lang;
    use std::fs;

    fn vault() -> (tempfile::TempDir, Vault) {
        let dir = tempfile::tempdir().unwrap();
        let data = dir.path().join(".data");
        let v = Vault::open(dir.path().join("."), &data, Lang::En).unwrap();
        (dir, v)
    }

    fn place(v: &mut Vault, title: &str, fields: Value, body: &str) -> DocSummary {
        let Value::Object(fields) = fields else {
            panic!("fields are an object")
        };
        v.create(DocType::Place, title, &fields, body)
            .unwrap()
            .summary
    }

    fn note(v: &mut Vault, title: &str, body: &str) -> DocSummary {
        v.create(DocType::Note, title, &Map::new(), body)
            .unwrap()
            .summary
    }

    fn text(dir: &tempfile::TempDir, d: &DocSummary) -> String {
        fs::read_to_string(dir.path().join(&d.path)).unwrap()
    }

    /// Every file of the Vault and its text, to compare before and after.
    fn files(dir: &tempfile::TempDir) -> BTreeMap<String, String> {
        walkdir::WalkDir::new(dir.path())
            .into_iter()
            .filter_map(|e| e.ok())
            .filter(|e| e.file_type().is_file())
            .filter(|e| !e.path().starts_with(dir.path().join(".data")))
            .filter(|e| !e.path().starts_with(dir.path().join(".bible-study")))
            .map(|e| {
                let rel = e.path().strip_prefix(dir.path()).unwrap();
                (
                    rel.to_string_lossy().to_string(),
                    fs::read_to_string(e.path()).unwrap_or_default(),
                )
            })
            .collect()
    }

    struct Troas {
        dir: tempfile::TempDir,
        v: Vault,
        keep: DocSummary,
        other: DocSummary,
        by_path: DocSummary,
        plain: DocSummary,
    }

    fn troas() -> Troas {
        let (dir, mut v) = vault();
        let keep = place(&mut v, "Troas", serde_json::json!({}), "A port.\n");
        let other = place(
            &mut v,
            "Alexandria Troas",
            serde_json::json!({"aliases": ["Troad"]}),
            "Paul sailed from here (Ac 16:11).\n",
        );
        let by_path = note(
            &mut v,
            "Voyage",
            "From [[Places/alexandria troas]] to [[Places/alexandria troas#Harbour|the harbour]], \
             as [[Alexandria Troas]] says.",
        );
        let plain = note(&mut v, "Plain", "Only [[Alexandria Troas]].");
        Troas {
            dir,
            v,
            keep,
            other,
            by_path,
            plain,
        }
    }

    #[test]
    fn the_preview_names_every_file_that_changes_and_writes_nothing() {
        let t = troas();
        let before = files(&t.dir);
        let preview = t.v.merge_preview(&t.keep.id, &t.other.id).unwrap();
        assert_eq!(
            preview
                .files
                .iter()
                .map(|f| (f.path.as_str(), f.change))
                .collect::<Vec<_>>(),
            vec![
                ("Places/troas.md", MergeChange::Kept),
                ("Places/alexandria troas.md", MergeChange::Removed),
                ("Notes/voyage.md", MergeChange::Links),
            ],
            "the note with plain links only does not change"
        );
        assert!(preview.conflicts.is_empty());
        assert_eq!(files(&t.dir), before);
        let _ = t.plain;
    }

    #[test]
    fn the_kept_page_takes_the_text_and_names_and_path_links_follow_it() {
        let mut t = troas();
        let done =
            t.v.merge_places(&t.keep.id, &t.other.id, &MergeChoices::new())
                .unwrap();
        assert_eq!(done.kept.id, t.keep.id);
        let kept = text(&t.dir, &t.keep);
        assert!(
            kept.ends_with("A port.\n\nPaul sailed from here (Ac 16:11).\n"),
            "got {kept}"
        );
        assert!(
            kept.contains("aliases: [Alexandria Troas, Troad]"),
            "got {kept}"
        );
        assert!(!t.dir.path().join(&t.other.path).exists());
        assert!(t.v.get(&t.other.id).unwrap().is_none());
        // The words shown stay the same; the plain link opens the kept page
        // through its new Alias, unwritten.
        assert!(text(&t.dir, &t.by_path).contains(
            "From [[Places/troas|Alexandria Troas]] to [[Places/troas#Harbour|the harbour]], \
             as [[Alexandria Troas]] says."
        ));
        assert!(text(&t.dir, &t.plain).contains("Only [[Alexandria Troas]]."));
        assert_eq!(
            t.v.resolve("Alexandria Troas").unwrap().unwrap().id,
            t.keep.id
        );
        assert_eq!(t.v.resolve("Troad").unwrap().unwrap().id, t.keep.id);
        assert_eq!(
            done.undo
                .written
                .iter()
                .map(|w| w.file.path.as_str())
                .collect::<Vec<_>>(),
            vec!["Places/troas.md", "Notes/voyage.md"]
        );
    }

    #[test]
    fn tags_combine_empty_properties_fill_and_a_conflict_takes_the_choice() {
        let (dir, mut v) = vault();
        let keep = place(
            &mut v,
            "Troas",
            serde_json::json!({"tags": ["port"], "kind": "settlement", "lat": 39.75, "lon": 26.16}),
            "A port. #coast\n",
        );
        let other = place(
            &mut v,
            "Alexandria Troas",
            serde_json::json!({
                "tags": ["harbour", "Port"],
                "kind": "city",
                "modern_name": "Dalyan",
                "lat": 39.7,
                "lon": 26.2
            }),
            "Paul sailed from here. #voyage\n",
        );
        let preview = v.merge_preview(&keep.id, &other.id).unwrap();
        assert_eq!(
            preview.conflicts,
            vec![
                MergeConflict {
                    name: "kind".into(),
                    kept: "settlement".into(),
                    other: "city".into(),
                },
                MergeConflict {
                    name: "location".into(),
                    kept: "39.75, 26.16".into(),
                    other: "39.7, 26.2".into(),
                },
            ]
        );
        let choices = MergeChoices::from([("kind".to_string(), MergeSide::Other)]);
        v.merge_places(&keep.id, &other.id, &choices).unwrap();
        let view = v.read(&keep.id).unwrap();
        let fm = &view.frontmatter;
        assert_eq!(fm["kind"], "city");
        assert_eq!(fm["modern_name"], "Dalyan");
        assert_eq!(fm["lat"], 39.75);
        assert_eq!(fm["lon"], 26.16);
        assert!(
            view.text.contains("tags: [port, harbour]"),
            "got {}",
            view.text
        );
        let mut tags: Vec<_> = view.tags.iter().map(|t| t.name.clone()).collect();
        tags.sort();
        assert_eq!(tags, ["coast", "harbour", "port", "voyage"]);
        let _ = dir;
    }

    #[test]
    fn a_block_list_of_aliases_grows_as_a_block_list() {
        let (dir, mut v) = vault();
        fs::create_dir_all(dir.path().join("Places")).unwrap();
        fs::write(
            dir.path().join("Places/troas.md"),
            "---\ntype: place\naliases:\n  - Troy's port\n---\nA port.\n",
        )
        .unwrap();
        let keep = v.index_file("Places/troas.md").unwrap().unwrap();
        let other = place(&mut v, "Alexandria Troas", serde_json::json!({}), "");
        v.merge_places(&keep.id, &other.id, &MergeChoices::new())
            .unwrap();
        let kept = text(&dir, &keep);
        assert!(
            kept.contains("aliases:\n  - Troy's port\n  - Alexandria Troas\n---\nA port.\n"),
            "got {kept}"
        );
    }

    #[test]
    fn a_bracket_list_of_aliases_over_several_lines_becomes_one_flow_list() {
        // The closing bracket indented, at the start of its own line, and a
        // quoted name holding a bracket.
        for (aliases, names) in [
            ("[Troy,\n  Troad]", vec!["Troy", "Troad"]),
            ("[Troy,\n  Troad\n]", vec!["Troy", "Troad"]),
            ("[\"Troy]\",\n  Troad\n]", vec!["Troy]", "Troad"]),
            ("[\n  Troy,\n  'Troad ]'\n  ]", vec!["Troy", "Troad ]"]),
        ] {
            let (dir, mut v) = vault();
            fs::create_dir_all(dir.path().join("Places")).unwrap();
            let page = format!("---\ntype: place\naliases: {aliases}\nkind: city\n---\nA port.\n");
            fs::write(dir.path().join("Places/troas.md"), &page).unwrap();
            let keep = v.index_file("Places/troas.md").unwrap().unwrap();
            let before = v.read(&keep.id).unwrap().frontmatter;
            assert_eq!(before["kind"], "city", "{page}");
            let other = place(&mut v, "Alexandria Troas", serde_json::json!({}), "");
            v.merge_places(&keep.id, &other.id, &MergeChoices::new())
                .unwrap();
            let kept = text(&dir, &keep);
            assert!(kept.contains("\nkind: city\n---\nA port.\n"), "got {kept}");
            let fm = v.read(&keep.id).unwrap().frontmatter;
            assert_eq!(fm["kind"], "city", "got {kept}");
            let mut want = names.clone();
            want.push("Alexandria Troas");
            assert_eq!(fm["aliases"], serde_json::json!(want), "got {kept}");
        }
    }

    #[test]
    fn a_merge_never_writes_properties_that_no_longer_read() {
        // `[Troy,]` reads as one name; adding to it as written would give
        // `[Troy,, …]`, which does not.
        let (dir, mut v) = vault();
        fs::create_dir_all(dir.path().join("Places")).unwrap();
        fs::write(
            dir.path().join("Places/troas.md"),
            "---\ntype: place\naliases: [Troy,]\nkind: city\n---\nA port.\n",
        )
        .unwrap();
        let keep = v.index_file("Places/troas.md").unwrap().unwrap();
        assert_eq!(
            v.read(&keep.id).unwrap().frontmatter["aliases"],
            serde_json::json!(["Troy"])
        );
        let other = place(&mut v, "Alexandria Troas", serde_json::json!({}), "");
        v.merge_places(&keep.id, &other.id, &MergeChoices::new())
            .unwrap();
        let kept = text(&dir, &keep);
        let fm = v.read(&keep.id).unwrap().frontmatter;
        assert_eq!(fm["kind"], "city", "got {kept}");
        assert_eq!(
            fm["aliases"],
            serde_json::json!(["Troy", "Alexandria Troas"]),
            "got {kept}"
        );
    }

    /// A Place written by hand at `Places/<name>.md`, indexed.
    fn written(dir: &tempfile::TempDir, v: &mut Vault, name: &str, page: &str) -> DocSummary {
        fs::create_dir_all(dir.path().join("Places")).unwrap();
        let rel = format!("Places/{name}.md");
        fs::write(dir.path().join(&rel), page).unwrap();
        v.index_file(&rel).unwrap().unwrap()
    }

    #[test]
    fn a_list_opening_after_its_key_an_anchor_or_over_several_lines_still_merges() {
        for (aliases, names) in [
            ("\n  [Troy,\n  Troad]", vec!["Troy", "Troad"]),
            ("\n  [Troy,\n   Troad\n  ]", vec!["Troy", "Troad"]),
            ("\n  [Troy, \"a ]\"]", vec!["Troy", "a ]"]),
            (" &a [Troy,\n  Troad]", vec!["Troy", "Troad"]),
            (" &a [Troy,\n  'Troad ]'\n  ]", vec!["Troy", "Troad ]"]),
            (" !!seq [Troy, Troad]", vec!["Troy", "Troad"]),
            (" [Jacob's Well,\n  Sychar]", vec!["Jacob's Well", "Sychar"]),
            (
                " [\"Jacob's Well\",\n  'It''s', \"c]d\"\n]",
                vec!["Jacob's Well", "It's", "c]d"],
            ),
        ] {
            let (dir, mut v) = vault();
            let page = format!(
                "---\ntype: place\naliases:{aliases}\ntags: [Terre d'Israel]\nkind: city\nlat: 39.7\nlon: 26.2\n---\nA port.\n"
            );
            let keep = written(&dir, &mut v, "troas", &page);
            let before = v.read(&keep.id).unwrap().frontmatter;
            assert_eq!(before["kind"], "city", "{page}");
            assert_eq!(before["aliases"], serde_json::json!(names), "{page}");
            let other = place(&mut v, "Alexandria Troas", serde_json::json!({}), "");
            v.merge_places(&keep.id, &other.id, &MergeChoices::new())
                .unwrap();
            let kept = text(&dir, &keep);
            assert!(
                kept.contains(
                    "\ntags: [Terre d'Israel]\nkind: city\nlat: 39.7\nlon: 26.2\n---\nA port.\n"
                ),
                "got {kept}"
            );
            let fm = v.read(&keep.id).unwrap().frontmatter;
            let mut want = names.clone();
            want.push("Alexandria Troas");
            assert_eq!(fm["aliases"], serde_json::json!(want), "got {kept}");
        }
    }

    /// The Merge of `other` into `keep` refused, naming `property` on the
    /// page `title`: no file written, the other page still there.
    fn assert_refused(
        dir: &tempfile::TempDir,
        v: &mut Vault,
        keep: &DocSummary,
        other: &DocSummary,
        title: &str,
        property: &str,
    ) {
        let before = files(dir);
        let preview = v.merge_preview(&keep.id, &other.id).unwrap();
        let refused = preview.refused.expect("refused");
        assert_eq!(
            (refused.title.as_str(), refused.property.as_str()),
            (title, property)
        );
        let err = v
            .merge_places(&keep.id, &other.id, &MergeChoices::new())
            .unwrap_err()
            .to_string();
        assert!(err.contains(property), "{err}");
        assert_eq!(files(dir), before);
        assert_eq!(v.read(&other.id).unwrap().summary.path, other.path);
    }

    #[test]
    fn aliases_or_tags_that_cannot_be_written_back_refuse_the_merge() {
        // Written again as one list, the anchor goes and `former` no longer
        // reads.
        let (dir, mut v) = vault();
        let keep = written(
            &dir,
            &mut v,
            "troas",
            "---\ntype: place\naliases: &n [Troy]\nformer: *n\n---\nA port.\n",
        );
        assert_eq!(
            v.read(&keep.id).unwrap().frontmatter["former"],
            serde_json::json!(["Troy"])
        );
        let other = place(&mut v, "Alexandria Troas", serde_json::json!({}), "");
        assert_refused(&dir, &mut v, &keep, &other, "Troas", "aliases");

        let (dir, mut v) = vault();
        let keep = written(
            &dir,
            &mut v,
            "troas",
            "---\ntype: place\ntags: &t [port]\nkinds: *t\n---\nA port.\n",
        );
        let other = place(
            &mut v,
            "Alexandria Troas",
            serde_json::json!({"tags": ["harbour"]}),
            "",
        );
        assert_refused(&dir, &mut v, &keep, &other, "Troas", "tags");
    }

    #[test]
    fn a_property_taken_from_the_other_page_that_no_longer_reads_refuses_the_merge() {
        // `b` names an anchor of the other page the kept page does not take.
        let (dir, mut v) = vault();
        let keep = written(
            &dir,
            &mut v,
            "troas",
            "---\ntype: place\na: 2\n---\nA port.\n",
        );
        let other = written(
            &dir,
            &mut v,
            "alexandria troas",
            "---\ntype: place\na: &x 1\nb: *x\n---\nThe other.\n",
        );
        assert_eq!(v.read(&other.id).unwrap().frontmatter["b"], 1);
        assert_refused(&dir, &mut v, &keep, &other, &other.title, "b");
    }

    #[test]
    fn a_choice_that_cannot_be_written_refuses_and_still_offers_every_choice() {
        let (dir, mut v) = vault();
        let keep = written(
            &dir,
            &mut v,
            "troas",
            "---\ntype: place\na: 2\nc: 5\n---\nA port.\n",
        );
        let other = written(
            &dir,
            &mut v,
            "alexandria troas",
            "---\ntype: place\na: &x 1\nc: *x\n---\nThe other.\n",
        );
        let before = files(&dir);
        let choices = MergeChoices::from([("c".to_string(), MergeSide::Other)]);
        let preview = v.merge_preview_with(&keep.id, &other.id, &choices).unwrap();
        assert_eq!(preview.refused, Some(MergeRefusal::of(&other, "c")));
        assert!(preview.files.is_empty());
        assert_eq!(
            preview
                .conflicts
                .iter()
                .map(|c| c.name.as_str())
                .collect::<Vec<_>>(),
            ["a", "c"]
        );
        assert!(v.merge_places(&keep.id, &other.id, &choices).is_err());
        assert_eq!(files(&dir), before);
        // Keeping the kept page's value merges.
        assert!(v
            .merge_preview(&keep.id, &other.id)
            .unwrap()
            .refused
            .is_none());
        v.merge_places(&keep.id, &other.id, &MergeChoices::new())
            .unwrap();
        assert_eq!(v.read(&keep.id).unwrap().frontmatter["c"], 5);
    }

    #[test]
    fn a_property_whose_links_cannot_follow_refuses_the_merge() {
        // Written bare, a link is a list to YAML, and the comma in the kept
        // page's path would part it in two.
        let page = "---\ntype: place\nnear: [[Places/nea]]\nlat: 39.7\n---\nA port.\n";
        let (dir, mut v) = vault();
        let keep = written(&dir, &mut v, "troas, old", page);
        let other = written(&dir, &mut v, "nea", "---\ntype: place\n---\nThe other.\n");
        assert_refused(&dir, &mut v, &keep, &other, &keep.title, "near");

        let (dir, mut v) = vault();
        let keep = written(&dir, &mut v, "troas, old", "---\ntype: place\n---\n");
        let other = written(&dir, &mut v, "nea", "---\ntype: place\n---\nThe other.\n");
        written(&dir, &mut v, "assos", page);
        assert_refused(&dir, &mut v, &keep, &other, "Assos", "near");
    }

    #[test]
    fn undo_brings_back_both_pages_and_every_file() {
        let mut t = troas();
        let before = files(&t.dir);
        let done =
            t.v.merge_places(&t.keep.id, &t.other.id, &MergeChoices::new())
                .unwrap();
        let undone = t.v.undo_merge(&done.undo).unwrap();
        assert!(undone.skipped.is_empty());
        assert_eq!(undone.restored.len(), 3);
        assert_eq!(files(&t.dir), before);
        assert_eq!(
            t.v.resolve("Alexandria Troas").unwrap().unwrap().id,
            t.other.id
        );
        assert_eq!(t.v.read(&t.other.id).unwrap().summary.path, t.other.path);
    }

    #[test]
    fn undo_leaves_alone_and_names_a_file_changed_since() {
        let mut t = troas();
        let before = files(&t.dir);
        let done =
            t.v.merge_places(&t.keep.id, &t.other.id, &MergeChoices::new())
                .unwrap();
        let edited = format!("{}Written after.\n", text(&t.dir, &t.by_path));
        t.v.write(&t.by_path.id, &edited).unwrap();
        let undone = t.v.undo_merge(&done.undo).unwrap();
        assert_eq!(
            undone
                .skipped
                .iter()
                .map(|f| f.title.as_str())
                .collect::<Vec<_>>(),
            ["Voyage"]
        );
        assert_eq!(text(&t.dir, &t.by_path), edited);
        let now = files(&t.dir);
        for (path, was) in &before {
            if path != &t.by_path.path {
                assert_eq!(now.get(path), Some(was), "{path}");
            }
        }
    }

    #[test]
    fn a_failed_merge_leaves_both_pages() {
        let (dir, mut v) = vault();
        let keep = place(
            &mut v,
            "Troas",
            serde_json::json!({"kind": "region", "border": "[[troas.geojson]]"}),
            "A port.\n",
        );
        let other = place(
            &mut v,
            "Alexandria Troas",
            serde_json::json!({"kind": "region", "border": "[[far.geojson]]"}),
            "Paul sailed from here.\n",
        );
        note(&mut v, "Voyage", "From [[Places/alexandria troas]].");
        // The other's Border is still in iCloud: deleting the page, the last
        // step, is refused.
        fs::write(dir.path().join("Places/.far.geojson.icloud"), "").unwrap();
        let before = files(&dir);
        assert!(v
            .merge_places(&keep.id, &other.id, &MergeChoices::new())
            .is_err());
        assert_eq!(files(&dir), before);
        assert_eq!(v.resolve("Alexandria Troas").unwrap().unwrap().id, other.id);
        assert!(v.aliases_of(&keep.id).unwrap().is_empty());
    }

    #[test]
    fn a_merge_failing_after_the_other_page_is_deleted_brings_it_back() {
        let (dir, mut v) = vault();
        fs::create_dir_all(dir.path().join("Places")).unwrap();
        for b in ["troas", "far"] {
            fs::write(
                dir.path().join(format!("Places/{b}.geojson")),
                r#"{"type":"FeatureCollection","features":[]}"#,
            )
            .unwrap();
        }
        let keep = place(
            &mut v,
            "Troas",
            serde_json::json!({"kind": "region", "border": "[[troas.geojson]]"}),
            "A port.\n",
        );
        let other = place(
            &mut v,
            "Alexandria Troas",
            serde_json::json!({"kind": "region", "border": "[[far.geojson]]"}),
            "Paul sailed from here.\n",
        );
        note(&mut v, "Voyage", "From [[Places/alexandria troas]].");
        let before = files(&dir);
        // The index refuses to forget the other page: a step after its file
        // and its Border are deleted fails.
        let db = rusqlite::Connection::open(v.local_dir().join("index.sqlite")).unwrap();
        db.execute_batch(&format!(
            "CREATE TRIGGER keep_other BEFORE DELETE ON documents WHEN OLD.id = '{}'
             BEGIN SELECT RAISE(ABORT, 'full'); END",
            other.id
        ))
        .unwrap();
        let err = v
            .merge_places(&keep.id, &other.id, &MergeChoices::new())
            .unwrap_err();
        assert!(!matches!(err, Error::NotPutBack { .. }), "{err}");
        assert_eq!(files(&dir), before);
        assert_eq!(v.read(&other.id).unwrap().summary.path, other.path);
        assert_eq!(v.resolve("Alexandria Troas").unwrap().unwrap().id, other.id);
        assert_eq!(
            v.places_naming_border("Places/far.geojson").unwrap(),
            [other.id]
        );
    }

    #[test]
    fn links_by_the_removed_pages_file_name_follow_the_kept_page() {
        let (dir, mut v) = vault();
        let keep = place(&mut v, "Troas", serde_json::json!({}), "A port.\n");
        let other = place(&mut v, "Troas", serde_json::json!({}), "The other.\n");
        assert_eq!(other.path, "Places/troas 2.md");
        let voyage = note(
            &mut v,
            "Voyage",
            "To [[troas 2]], [[Troas 2.md#Harbour|the harbour]] and [[Troas]].",
        );
        let preview = v.merge_preview(&keep.id, &other.id).unwrap();
        assert!(preview
            .files
            .iter()
            .any(|f| f.path == voyage.path && f.change == MergeChange::Links));
        v.merge_places(&keep.id, &other.id, &MergeChoices::new())
            .unwrap();
        assert!(
            text(&dir, &voyage).contains(
                "To [[Places/troas|Troas]], [[Places/troas.md#Harbour|the harbour]] and [[Troas]]."
            ),
            "got {}",
            text(&dir, &voyage)
        );
        assert!(v.resolve("troas 2").unwrap().is_none());
    }

    #[test]
    fn plain_links_keep_opening_the_kept_page_when_another_page_has_the_name() {
        let (dir, mut v) = vault();
        let keep = place(&mut v, "Tel Dan", serde_json::json!({}), "A mound.\n");
        let other = place(
            &mut v,
            "Dan",
            serde_json::json!({"aliases": ["Laish", "Jacob's Well", "Leshem"]}),
            "The city.\n",
        );
        v.create(DocType::Character, "Dan", &Map::new(), "A son of Jacob.\n")
            .unwrap();
        for (title, alias) in [("Lion", "Laish"), ("Well", "Jacob's Well")] {
            let Value::Object(fields) = serde_json::json!({"aliases": [alias]}) else {
                unreachable!()
            };
            v.create(DocType::Concept, title, &fields, "").unwrap();
        }
        assert_eq!(v.resolve("Dan").unwrap().unwrap().id, other.id);
        let laish_was_here = v.resolve("Laish").unwrap().unwrap().id == other.id;
        let voyage = note(
            &mut v,
            "Voyage",
            "To [[Dan]], [[dan#Gate|the gate]], [[Leshem]] and [[Daniel]].\n\n| a |\n| --- |\n| [[Dan]] |\n",
        );
        let Value::Object(fields) =
            serde_json::json!({"places": ["[[Dan]]", "[[Jacob's Well]]", "[[Laish]]"]})
        else {
            unreachable!()
        };
        let event = v
            .create(DocType::Event, "Raid", &fields, "")
            .unwrap()
            .summary;
        let before = files(&dir);

        let preview = v.merge_preview(&keep.id, &other.id).unwrap();
        for d in [&voyage, &event] {
            assert!(preview.files.iter().any(|f| f.path == d.path), "{}", d.path);
        }
        let done = v
            .merge_places(&keep.id, &other.id, &MergeChoices::new())
            .unwrap();
        let now = text(&dir, &voyage);
        assert!(
            now.contains(
                "To [[Places/tel dan|Dan]], [[Places/tel dan#Gate|the gate]], [[Leshem]] and [[Daniel]]."
            ) && now.contains("| [[Places/tel dan]] |"),
            "got {now}"
        );
        assert_eq!(v.resolve("Leshem").unwrap().unwrap().id, keep.id);
        let places = document::string_list(v.read(&event.id).unwrap().frontmatter.get("places"));
        assert_eq!(places[0], "[[Places/tel dan|Dan]]");
        if laish_was_here {
            assert_eq!(places[2], "[[Places/tel dan|Laish]]");
        }
        for p in &places[..1] {
            let target = p.trim_matches(['[', ']']).split('|').next().unwrap();
            assert_eq!(v.resolve(target).unwrap().unwrap().id, keep.id);
        }

        assert!(v.undo_merge(&done.undo).unwrap().skipped.is_empty());
        assert_eq!(files(&dir), before);
    }

    #[test]
    fn a_plain_link_that_opened_another_page_already_is_left_alone() {
        let (dir, mut v) = vault();
        let keep = place(&mut v, "Tel Dan", serde_json::json!({}), "A mound.\n");
        let other = place(
            &mut v,
            "Dan by the Hermon",
            serde_json::json!({"aliases": ["Dan"]}),
            "The city.\n",
        );
        v.create(DocType::Character, "Dan", &Map::new(), "")
            .unwrap();
        let voyage = note(
            &mut v,
            "Voyage",
            "Of [[Dan]], at [[Places/dan by the hermon]].",
        );
        v.merge_places(&keep.id, &other.id, &MergeChoices::new())
            .unwrap();
        assert!(
            text(&dir, &voyage).contains("Of [[Dan]], at [[Places/tel dan|Dan by the Hermon]].")
        );
    }

    #[test]
    fn a_canvas_beside_the_removed_place_is_the_users_own() {
        let (dir, mut v) = vault();
        let keep = place(&mut v, "Troas", serde_json::json!({}), "");
        let other = place(&mut v, "Alexandria Troas", serde_json::json!({}), "");
        fs::write(dir.path().join("Places/alexandria troas.canvas"), "{}").unwrap();
        let before = files(&dir);
        let done = v
            .merge_places(&keep.id, &other.id, &MergeChoices::new())
            .unwrap();
        assert!(dir.path().join("Places/alexandria troas.canvas").exists());
        v.undo_merge(&done.undo).unwrap();
        assert_eq!(files(&dir), before);
    }

    #[test]
    fn deleting_a_page_leaves_the_canvas_beside_it() {
        let (dir, mut v) = vault();
        let page = place(&mut v, "Troas", serde_json::json!({}), "");
        fs::write(dir.path().join("Places/troas.canvas"), "{}").unwrap();
        v.delete(&page.id).unwrap();
        assert!(!dir.path().join(&page.path).exists());
        assert!(dir.path().join("Places/troas.canvas").exists());
    }

    /// A Composition whose Board, written by hand, has a card for `d`.
    fn board_with(dir: &tempfile::TempDir, v: &mut Vault, d: &DocSummary) -> DocSummary {
        let talk = v
            .create(DocType::Composition, "Talk", &Map::new(), "")
            .unwrap()
            .summary;
        let board = format!(
            "{{\n\t\"nodes\":[\n\t\t{{\"id\":\"n1\",\"type\":\"file\",\"file\":\"{}\",\"x\":0,\"y\":0,\"width\":200,\"height\":100}}\n\t],\n\t\"edges\":[]\n}}",
            d.path
        );
        fs::write(dir.path().join("Compositions/talk.canvas"), board).unwrap();
        v.read_board(&talk.id).unwrap().unwrap();
        talk
    }

    #[test]
    fn a_boards_card_follows_the_kept_page_and_undo_brings_it_back() {
        let mut t = troas();
        let talk = board_with(&t.dir, &mut t.v, &t.other);
        let before = files(&t.dir);
        let preview = t.v.merge_preview(&t.keep.id, &t.other.id).unwrap();
        assert!(preview
            .files
            .iter()
            .any(|f| f.path == "Compositions/talk.canvas" && f.change == MergeChange::Links));
        assert_eq!(files(&t.dir), before);
        let done =
            t.v.merge_places(&t.keep.id, &t.other.id, &MergeChoices::new())
                .unwrap();
        let card = |v: &mut Vault| {
            let board = v.read_board(&talk.id).unwrap().unwrap();
            board.node("n1").unwrap().file.clone().unwrap()
        };
        assert_eq!(card(&mut t.v), t.keep.path);
        let undone = t.v.undo_merge(&done.undo).unwrap();
        assert!(undone.skipped.is_empty() && undone.failed.is_empty());
        assert_eq!(files(&t.dir), before);
        assert_eq!(card(&mut t.v), t.other.path);
        assert_eq!(files(&t.dir), before);
    }

    #[test]
    fn undo_leaves_alone_a_board_changed_since() {
        let mut t = troas();
        let talk = board_with(&t.dir, &mut t.v, &t.other);
        let done =
            t.v.merge_places(&t.keep.id, &t.other.id, &MergeChoices::new())
                .unwrap();
        let mut board = t.v.read_board(&talk.id).unwrap().unwrap();
        board.nodes[0].x = 500;
        t.v.write_board(&talk.id, &board).unwrap();
        let undone = t.v.undo_merge(&done.undo).unwrap();
        assert_eq!(undone.skipped.len(), 1);
        assert_eq!(undone.skipped[0].path, "Compositions/talk.canvas");
        assert_eq!(t.v.read_board(&talk.id).unwrap().unwrap(), board);
    }

    #[test]
    fn a_merge_failing_at_a_board_puts_everything_back() {
        let mut t = troas();
        board_with(&t.dir, &mut t.v, &t.other);
        let before = files(&t.dir);
        let mut first = true;
        let refusing = super::super::refused_writes::when(move |p| {
            p.extension().is_some_and(|e| e == "canvas") && std::mem::take(&mut first)
        });
        let err =
            t.v.merge_places(&t.keep.id, &t.other.id, &MergeChoices::new())
                .unwrap_err();
        drop(refusing);
        assert!(!matches!(err, Error::NotPutBack { .. }), "{err}");
        assert_eq!(files(&t.dir), before);
        t.v.read_board(&t.v.resolve("Talk").unwrap().unwrap().id)
            .unwrap();
        assert_eq!(files(&t.dir), before);
    }

    #[test]
    fn only_two_distinct_places_merge() {
        let mut t = troas();
        assert!(t.v.merge_preview(&t.keep.id, &t.keep.id).is_err());
        assert!(t.v.merge_preview(&t.keep.id, &t.plain.id).is_err());
        assert!(t
            .v
            .merge_places(&t.keep.id, &t.plain.id, &MergeChoices::new())
            .is_err());
    }

    #[test]
    fn an_edit_written_but_not_indexed_is_put_back_too() {
        let mut t = troas();
        let before = files(&t.dir);
        // The index refuses the Note's new text: its file is written by then.
        let db = rusqlite::Connection::open(t.v.local_dir().join("index.sqlite")).unwrap();
        for on in ["DELETE", "INSERT", "UPDATE"] {
            let row = if on == "INSERT" { "NEW" } else { "OLD" };
            db.execute_batch(&format!(
                "CREATE TRIGGER no_{on} BEFORE {on} ON documents WHEN {row}.id = '{}'
                 BEGIN SELECT RAISE(ABORT, 'full'); END",
                t.by_path.id
            ))
            .unwrap();
        }
        let err =
            t.v.merge_places(&t.keep.id, &t.other.id, &MergeChoices::new())
                .unwrap_err();
        assert_eq!(files(&t.dir), before);
        assert!(!err.to_string().contains("Not put back"), "{err}");
    }

    #[test]
    fn a_merge_that_cannot_put_a_file_back_puts_back_the_others_and_names_it() {
        let mut t = troas();
        note(&mut t.v, "Later", "By [[Places/alexandria troas]].");
        let before = files(&t.dir);
        // Kept page, Later, then Voyage, which the disk refuses; put back,
        // the kept page is refused too.
        let mut kept = 0;
        let _full = crate::vault::refused_writes::when(move |p| {
            kept += usize::from(p.ends_with("troas.md"));
            p.ends_with("voyage.md") || (p.ends_with("troas.md") && kept > 1)
        });
        let err =
            t.v.merge_places(&t.keep.id, &t.other.id, &MergeChoices::new())
                .unwrap_err();
        let Error::NotPutBack { error, left } = &err else {
            panic!("got {err}")
        };
        assert!(error.contains("the disk is full"), "{error}");
        assert_eq!(left, &[file_of(&t.keep, MergeChange::Kept)]);
        assert!(err.to_string().contains("Places/troas.md"), "{err}");
        let now = files(&t.dir);
        for (path, was) in before.iter().filter(|(p, _)| **p != t.keep.path) {
            assert_eq!(now.get(path), Some(was), "{path}");
        }
        assert_eq!(now.len(), before.len());
    }

    #[test]
    fn undo_goes_on_past_a_file_it_cannot_write_and_names_it() {
        let mut t = troas();
        let before = files(&t.dir);
        let done =
            t.v.merge_places(&t.keep.id, &t.other.id, &MergeChoices::new())
                .unwrap();
        let _full = crate::vault::refused_writes::when(|p| p.ends_with("Places/troas.md"));
        let undone = t.v.undo_merge(&done.undo).unwrap();
        let names = |l: &[MergeFile]| l.iter().map(|f| f.path.clone()).collect::<Vec<_>>();
        assert_eq!(names(&undone.failed), [t.keep.path.clone()]);
        assert_eq!(
            names(&undone.restored),
            [t.other.path.clone(), t.by_path.path.clone()]
        );
        assert!(undone.skipped.is_empty());
        let now = files(&t.dir);
        for path in [&t.other.path, &t.by_path.path] {
            assert_eq!(now.get(path), before.get(path), "{path}");
        }
    }

    #[test]
    fn a_merge_whose_other_page_cannot_come_back_keeps_its_text_on_the_kept_page() {
        let mut t = troas();
        let db = rusqlite::Connection::open(t.v.local_dir().join("index.sqlite")).unwrap();
        db.execute_batch(&format!(
            "CREATE TRIGGER keep_other BEFORE DELETE ON documents WHEN OLD.id = '{}'
             BEGIN SELECT RAISE(ABORT, 'full'); END",
            t.other.id
        ))
        .unwrap();
        let _full = crate::vault::refused_writes::when(|p| p.ends_with("alexandria troas.md"));
        assert!(t
            .v
            .merge_places(&t.keep.id, &t.other.id, &MergeChoices::new())
            .is_err());
        assert!(!t.dir.path().join(&t.other.path).exists());
        assert!(text(&t.dir, &t.keep).contains("Paul sailed from here (Ac 16:11)."));
    }

    #[test]
    fn undo_that_cannot_bring_the_page_back_keeps_its_text_on_the_kept_page() {
        let mut t = troas();
        let done =
            t.v.merge_places(&t.keep.id, &t.other.id, &MergeChoices::new())
                .unwrap();
        // Its path was taken since, by a file of the user's own.
        fs::write(t.dir.path().join(&t.other.path), "Something else.\n").unwrap();
        let undone = t.v.undo_merge(&done.undo).unwrap();
        assert!(undone.restored.is_empty(), "{undone:?}");
        assert_eq!(text(&t.dir, &t.other), "Something else.\n");
        assert!(text(&t.dir, &t.keep).contains("Paul sailed from here (Ac 16:11)."));
    }

    #[test]
    fn a_title_with_a_quote_mark_never_breaks_the_properties_linking_by_path() {
        // The words added to a link are the title's: inside a quoted value its
        // quote marks are written as YAML needs them.
        let (dir, mut v) = vault();
        let keep = written(&dir, &mut v, "troas", "---\ntype: place\n---\nA port.\n");
        let other = written(
            &dir,
            &mut v,
            "well",
            "---\ntype: place\ntitle: \"Jacob's \\\"Well\\\"\"\n---\nThe other.\n",
        );
        assert_eq!(other.title, "Jacob's \"Well\"");
        fs::create_dir_all(dir.path().join("Journeys")).unwrap();
        fs::write(
            dir.path().join("Journeys/voyage.md"),
            "---\ntype: journey\nnear: '[[Places/well]]'\nstops:\n  - \"[[Places/well]]\"\n  - [[Places/well]]\nkind: trip\n---\n",
        )
        .unwrap();
        let voyage = v.index_file("Journeys/voyage.md").unwrap().unwrap();
        v.merge_places(&keep.id, &other.id, &MergeChoices::new())
            .unwrap();
        let fm = v.read(&voyage.id).unwrap().frontmatter;
        let link = "[[Places/troas|Jacob's \"Well\"]]";
        assert_eq!(fm["near"], link, "{}", text(&dir, &voyage));
        assert_eq!(fm["stops"][0], link);
        assert_eq!(fm["kind"], "trip");
        assert!(text(&dir, &voyage).contains(&format!("  - {link}\n")));
    }

    #[test]
    fn a_link_in_a_table_takes_no_words_that_would_split_its_cell() {
        let mut t = troas();
        let table = note(
            &mut t.v,
            "Table",
            "| Place | Day |\n| --- | --- |\n| [[Places/alexandria troas]] | 1 |\n\nAt [[Places/alexandria troas]].\n",
        );
        t.v.merge_places(&t.keep.id, &t.other.id, &MergeChoices::new())
            .unwrap();
        let after = text(&t.dir, &table);
        assert!(after.contains("| [[Places/troas]] | 1 |"), "got {after}");
        assert!(
            after.contains("At [[Places/troas|Alexandria Troas]]."),
            "got {after}"
        );
    }

    #[test]
    fn a_list_with_a_comment_or_an_entry_the_app_cannot_read_is_never_rewritten() {
        for aliases in [
            "aliases: [Troy, # the old name\n  Troad]",
            "aliases: # names\n  - Troy",
            "aliases: Troy # the old name",
            "aliases: 1948",
            "aliases:\n  [Troy, {a: b}]",
            "aliases:\n  [Troy, 1.10]",
        ] {
            let (dir, mut v) = vault();
            let keep = written(
                &dir,
                &mut v,
                "troas",
                &format!("---\ntype: place\n{aliases}\nkind: city\n---\nA port.\n"),
            );
            assert_eq!(v.read(&keep.id).unwrap().frontmatter["kind"], "city");
            let other = place(&mut v, "Alexandria Troas", serde_json::json!({}), "");
            assert_refused(&dir, &mut v, &keep, &other, "Troas", "aliases");
        }
    }

    #[test]
    fn a_name_or_property_of_the_other_page_that_cannot_be_read_refuses_the_merge() {
        for (lines, property) in [
            ("aliases: [Troy, {a: b}]", "aliases"),
            ("tags: 1948", "tags"),
            ("\"kind\": city", "kind"),
            // Not YAML at all: every Property of the page would be lost.
            ("kind: city\nnote: \"open", "note"),
        ] {
            let (dir, mut v) = vault();
            let keep = written(&dir, &mut v, "troas", "---\ntype: place\n---\nA port.\n");
            let other = written(
                &dir,
                &mut v,
                "other",
                &format!("---\ntype: place\n{lines}\n---\nThe other.\n"),
            );
            assert_refused(&dir, &mut v, &keep, &other, "Other", property);
        }
    }

    #[test]
    fn the_other_position_taken_is_never_mixed_with_the_kept_one() {
        let (dir, mut v) = vault();
        let keep = written(
            &dir,
            &mut v,
            "troas",
            "---\ntype: place\nlat: 39.7\nlon: 26.2\n---\n",
        );
        let other = written(&dir, &mut v, "other", "---\ntype: place\nlat: 10\n---\n");
        let choices = MergeChoices::from([("location".to_string(), MergeSide::Other)]);
        v.merge_places(&keep.id, &other.id, &choices).unwrap();
        let fm = v.read(&keep.id).unwrap().frontmatter;
        assert_eq!(fm["lat"], 10);
        assert!(!fm.contains_key("lon"), "got {}", text(&dir, &keep));
    }

    /// Two Places at different positions with sites of the user's own.
    fn sites() -> (tempfile::TempDir, Vault, DocSummary, DocSummary) {
        let (dir, mut v) = vault();
        let keep = written(
            &dir,
            &mut v,
            "emmaus",
            "---\ntype: place\nlat: 31.7929\nlon: 35.1642\nsite_certainty: likely\npossible_sites:\n  - Latrun (31.838, 34.98)\n---\n",
        );
        let other = written(
            &dir,
            &mut v,
            "emmaus nicopolis",
            "---\ntype: place\nlat: 31.8393\nlon: 34.9895\nmodern_name: Imwas\nsite_certainty: uncertain\npossible_sites: [\"Latrun (31.838, 34.98)\", \"Abu Ghosh (31.809, 35.1038)\", see Dalman]\n---\n",
        );
        (dir, v, keep, other)
    }

    #[test]
    fn possible_sites_combine_and_the_position_not_chosen_stays_as_one() {
        let (dir, mut v, keep, other) = sites();
        let preview = v.merge_preview(&keep.id, &other.id).unwrap();
        assert_eq!(
            preview.conflicts,
            [MergeConflict {
                name: "location".into(),
                kept: "31.7929, 35.1642, likely".into(),
                other: "31.8393, 34.9895, uncertain".into(),
            }]
        );
        v.merge_places(&keep.id, &other.id, &MergeChoices::new())
            .unwrap();
        let after = text(&dir, &keep);
        assert!(
            after.contains(
                "possible_sites:\n  - Latrun (31.838, 34.98)\n  - \"Abu Ghosh (31.809, 35.1038)\"\n  - see Dalman\n  - \"Imwas (31.8393, 34.9895)\"\n"
            ),
            "got {after}"
        );
        let fm = v.read(&keep.id).unwrap().frontmatter;
        assert_eq!(
            (&fm["lat"], &fm["site_certainty"]),
            (&31.7929.into(), &"likely".into())
        );
    }

    #[test]
    fn the_word_on_how_sure_a_site_is_goes_with_the_position_chosen() {
        let (dir, mut v, keep, other) = sites();
        let choices = MergeChoices::from([("location".to_string(), MergeSide::Other)]);
        v.merge_places(&keep.id, &other.id, &choices).unwrap();
        let fm = v.read(&keep.id).unwrap().frontmatter;
        assert_eq!(
            (&fm["lat"], &fm["site_certainty"]),
            (&31.8393.into(), &"uncertain".into())
        );
        assert!(
            text(&dir, &keep).contains("\"Emmaus (31.7929, 35.1642)\""),
            "got {}",
            text(&dir, &keep)
        );
    }
}
