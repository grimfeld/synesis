//! Merging two Places into one (ADR 0032, CONTEXT "Merge").
//!
//! Started by the user only, and always previewed: [`Vault::merge_preview`]
//! names every file that will change and the Properties both pages set to
//! different values, [`Vault::merge_places`] writes them, and
//! [`Vault::undo_merge`] puts them back, leaving alone any file changed
//! since.
//!
//! Every change is one [`Edit`] of a whole file's text, worked out by
//! [`Vault::plan_merge`] before anything is written. A step that has more
//! files to change (the Properties of Journeys, Events and Characters, a
//! Border) adds its edits there, and the preview, the write and Undo carry
//! them without knowing what they are.

mod followers;

use super::{rewrite_links_named, rewrite_path_links, write_atomic, Vault};
use crate::document::{self, DocType};
use crate::index::{BacklinkKind, DocSummary};
use crate::{Error, Result};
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

/// What Undo put back, and what it left alone because it changed since.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct MergeUndone {
    pub restored: Vec<MergeFile>,
    pub skipped: Vec<MergeFile>,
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
    /// The Border files no region names afterwards, deleted (ADR 0023).
    pub borders: Vec<WrittenFile>,
    /// Set when the Merge cannot be written: `edits` and `borders` are
    /// empty then.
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
    /// that fails puts back what it had written, leaving both pages.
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
        for edit in &plan.edits {
            match self.write(&edit.file.id, &edit.after) {
                Ok(view) => written.push(WrittenFile {
                    file: edit.file.clone(),
                    before: edit.before.clone(),
                    after: view.text,
                }),
                Err(e) => {
                    self.put_back(&written);
                    return Err(e);
                }
            }
        }
        if let Err(e) = self.drop_kept_border(&plan.borders, &plan.other.path, &plan.other_fm) {
            self.put_back(&written);
            return Err(e);
        }
        // Last, so a refusal (a Border still downloading) leaves both pages.
        // Told apart from an ordinary deletion in what syncs (#492).
        if let Err(e) = self.delete_merged(&plan.other.id) {
            // The deletion can fail after the page's file and its Border are
            // gone (the Board, the sync record, the index): both come back,
            // and the error names any file that could not.
            let lost = self.bring_back_other(&plan);
            self.put_back(&written);
            return Err(if lost.is_empty() {
                e
            } else {
                Error::Invalid(format!("{e}. Not brought back: {}", lost.join("; ")))
            });
        }
        let kept = self
            .index
            .get(&plan.keep.id)?
            .ok_or_else(|| Error::NotFound(plan.keep.id.clone()))?;
        Ok(MergeDone {
            kept,
            undo: MergeUndo {
                removed: WrittenFile {
                    file: removed_file(&plan.other),
                    before: plan.other_text,
                    after: String::new(),
                },
                written,
                borders: plan.borders,
            },
        })
    }

    /// Put back what a Merge wrote and the page it removed. A file that has
    /// changed since the Merge is left alone and named in `skipped`, as is
    /// the removed page when its path holds a file again.
    pub fn undo_merge(&mut self, undo: &MergeUndo) -> Result<MergeUndone> {
        let mut out = MergeUndone::default();
        let removed = &undo.removed;
        if self.index.get(&removed.file.id)?.is_none() && self.bring_back_page(removed)? {
            self.index_file_as(&removed.file.path, true)?;
            out.restored.push(removed.file.clone());
        } else {
            out.skipped.push(removed.file.clone());
        }
        for w in &undo.written {
            let now = self.read(&w.file.id).ok();
            if now.is_some_and(|now| same_text(&now.text, &w.after)) {
                self.write(&w.file.id, &w.before)?;
                out.restored.push(w.file.clone());
            } else {
                out.skipped.push(w.file.clone());
            }
        }
        self.undo_borders(&undo.borders, &mut out)?;
        self.refresh_borders()?;
        Ok(out)
    }

    /// The other page and the Border files the Merge let go written back
    /// where a failed deletion already removed them, as Undo does. What could
    /// not be, each with why.
    fn bring_back_other(&mut self, plan: &MergePlan) -> Vec<String> {
        let page = WrittenFile {
            file: removed_file(&plan.other),
            before: plan.other_text.clone(),
            after: String::new(),
        };
        let mut lost = Vec::new();
        match self.bring_back_page(&page) {
            // On disk again; a scan indexes it if this cannot.
            Ok(true) => {
                let _ = self.index_file_as(&page.file.path, true);
            }
            Ok(false) => {}
            Err(e) => lost.push(format!("{} ({e})", page.file.path)),
        }
        for b in &plan.borders {
            if let Err(e) = self.bring_back_border(b) {
                lost.push(format!("{} ({e})", b.file.path));
            }
        }
        lost
    }

    /// The removed page written back with its id, so it is the same document
    /// again, with its history (and, synced, no longer deleted), once indexed
    /// with it. `false`, and nothing written, when its path holds a file.
    fn bring_back_page(&mut self, page: &WrittenFile) -> Result<bool> {
        let abs = self.abs(&page.file.path)?;
        if crate::cloud::occupied(&abs) {
            return Ok(false);
        }
        write_atomic(&abs, &page.before)?;
        Ok(true)
    }

    /// Back to the text each file had, after a Merge failed part way.
    fn put_back(&mut self, written: &[WrittenFile]) {
        for w in written.iter().rev() {
            let _ = self.write(&w.file.id, &w.before);
        }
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
        let old_title = gone.summary.title.clone();
        // The words a link by path shows stay the ones it showed: its own,
        // else the other page's title.
        let words = |w: Option<&str>| Some(w.map_or_else(|| old_title.clone(), str::to_string));
        // Obsidian links a page whose title is not its file name by the file
        // name too (`[[troas 2]]`): those links lose their page, so they
        // follow the kept one as well, unless the name opens another page.
        // A file name that is also a title or Alias of the page opens the
        // kept page through its new Aliases.
        let stem = file_stem(&gone.summary.path);
        let by_name = !document::string_list(gone.frontmatter.get("aliases"))
            .into_iter()
            .chain(document::string_list(gone.frontmatter.get("alias")))
            .chain(std::iter::once(gone.summary.title.clone()))
            .any(|n| n.trim().to_lowercase() == stem.to_lowercase())
            && self.index.resolve(&stem)?.is_some_and(|d| d.id == other);
        let follow = |text: &str| -> String {
            let text = rewrite_path_links(text, &gone.summary.path, &kept.summary.path, words);
            if by_name {
                rewrite_links_named(&text, &stem, &kept.summary.path, words).into_owned()
            } else {
                text.into_owned()
            }
        };
        let combined = follow(&combined);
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
            let after = follow(&view.text);
            if after != view.text {
                edits.push(Edit {
                    file: file_of(&d, MergeChange::Links),
                    after,
                    before: view.text,
                });
            }
        }
        Ok(MergePlan {
            keep: kept.summary,
            other: gone.summary,
            other_fm: gone.frontmatter,
            other_text: gone.text,
            conflicts,
            edits,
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
    "id", "type", "title", "created", "aliases", "alias", "tags", "tag", "lat", "lon",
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

/// Whether a file still holds what was written, whatever its line breaks.
fn same_text(a: &str, b: &str) -> bool {
    a.replace("\r\n", "\n") == b.replace("\r\n", "\n")
}

/// Properties a Merge never copies: what the page is, and when it was made.
/// The names (`aliases`, `tags`) are combined on their own.
const OWN: &[&str] = &[
    "id", "type", "title", "created", "aliases", "alias", "tags", "tag", "lat", "lon",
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

    let mut have = names(&kept.frontmatter, &["aliases", "alias"]);
    have.push(kept.summary.title.clone());
    let wanted = std::iter::once(other.summary.title.clone())
        .chain(names(&other.frontmatter, &["aliases", "alias"]));
    match add_to_list(&text, "aliases", &new_names(&have, wanted)) {
        Some(t) => text = t,
        None => refused = Some(refuse(kept, "aliases")),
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
            if let Some(lines) = document::frontmatter_lines(&other.text, k) {
                after = document::set_frontmatter_lines(&after, k, Some(&lines));
                let v = other.frontmatter.get(*k).cloned().unwrap_or(Value::Null);
                want.insert(k.to_string(), v);
            }
        }
        if frontmatter(&after) == want {
            (*text, expected) = (after, want);
            Ok(())
        } else {
            Err(refuse(other, name))
        }
    };
    let mut decide = |text: &mut String, name: &str, keys: &[&str]| {
        let get = |fm: &Map<String, Value>| -> Vec<Value> {
            keys.iter()
                .map(|k| fm.get(*k).cloned().unwrap_or(Value::Null))
                .collect()
        };
        let (mine, theirs) = (get(&kept.frontmatter), get(&other.frontmatter));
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
    for key in other.frontmatter.keys() {
        if !OWN.contains(&key.as_str()) {
            if let Err(r) = decide(&mut text, key, &[key.as_str()]) {
                refused.get_or_insert(r);
            }
        }
    }
    if let Err(r) = decide(&mut text, "location", &["lat", "lon"]) {
        refused.get_or_insert(r);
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
    let flow = format!("{key}: [{}]", flow_items(&all));
    Some(document::set_frontmatter_lines(text, key, Some(&flow))).filter(|t| reads(t))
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
    values.iter().map(one).collect::<Vec<_>>().join(", ")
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
    fn a_kept_page_that_no_longer_reads_once_its_links_follow_refuses_the_merge() {
        // The link to the other page takes its title as its words, and the
        // title's quote mark ends the quoted value.
        let (dir, mut v) = vault();
        let keep = written(
            &dir,
            &mut v,
            "troas",
            "---\ntype: place\nnear: \"[[Places/nea]]\"\nlat: 39.7\nlon: 26.2\n---\nA port.\n",
        );
        let other = written(
            &dir,
            &mut v,
            "nea",
            "---\ntype: place\ntitle: 'Troas \"Nea\"'\n---\nThe other.\n",
        );
        assert_eq!(other.title, "Troas \"Nea\"");
        assert_refused(&dir, &mut v, &keep, &other, "Troas", "near");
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
            .unwrap_err()
            .to_string();
        assert!(!err.contains("Not brought back"), "{err}");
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
    fn only_two_distinct_places_merge() {
        let mut t = troas();
        assert!(t.v.merge_preview(&t.keep.id, &t.keep.id).is_err());
        assert!(t.v.merge_preview(&t.keep.id, &t.plain.id).is_err());
        assert!(t
            .v
            .merge_places(&t.keep.id, &t.plain.id, &MergeChoices::new())
            .is_err());
    }
}
