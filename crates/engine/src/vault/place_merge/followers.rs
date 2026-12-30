//! What follows a Merge besides the links: the Stops of a Journey that
//! now name the kept page twice in a row, and the Border files no region
//! names once the pages are one (ADR 0023).

use super::super::{DocumentView, Vault};
use super::{MergeChange, MergeFile, MergeUndone, WrittenFile};
use crate::border;
use crate::document;
use crate::Result;
use serde_json::{Map, Value};

impl Vault {
    /// A Journey's text with each run of Stops in a row that, once the pages
    /// are one, are all at the kept page, made one Stop: the first entry that
    /// named the kept page, else the run's first. A run with no entry naming
    /// `other` is the user's and stays; so does a later return to the place,
    /// a Stop of its own (ADR 0010).
    pub(super) fn collapse_stops(&self, text: &str, keep: &str, other: &str) -> Result<String> {
        let Some(list) = List::read(text, "places") else {
            return Ok(text.to_string());
        };
        // `Some(true)` for an entry naming the other page, `Some(false)` the
        // kept one, `None` anything else.
        let mut names = Vec::new();
        for item in &list.items {
            let at = match link_target(item) {
                Some(t) => self.index.resolve(&t)?.map(|d| d.id),
                None => None,
            };
            names.push(match at.as_deref() {
                Some(id) if id == other => Some(true),
                Some(id) if id == keep => Some(false),
                _ => None,
            });
        }
        let mut drop = vec![false; names.len()];
        let mut i = 0;
        while i < names.len() {
            let mut end = i;
            while end < names.len() && names[end].is_some() {
                end += 1;
            }
            let run = &names[i..end];
            if run.len() > 1 && run.contains(&Some(true)) {
                let kept = run.iter().position(|n| *n == Some(false)).unwrap_or(0);
                for (j, d) in drop[i..end].iter_mut().enumerate() {
                    *d = j != kept;
                }
            }
            i = end.max(i + 1);
        }
        if !drop.contains(&true) {
            return Ok(text.to_string());
        }
        Ok(list.without(text, &drop))
    }

    /// The kept page's `border`, when it took the other's, naming the same
    /// file from the kept page's folder: a bare name is read beside its
    /// Place (ADR 0023).
    pub(super) fn border_from_kept(
        &self,
        text: String,
        kept: &DocumentView,
        other: &DocumentView,
    ) -> String {
        let theirs = other.frontmatter.get(border::PROPERTY);
        let now = frontmatter(&text);
        let Some(value) = now.get(border::PROPERTY).filter(|v| Some(*v) == theirs) else {
            return text;
        };
        if kept.frontmatter.get(border::PROPERTY) == Some(value) {
            return text;
        }
        let (Some(file), at_kept) = (
            Self::border_path(&other.summary.path, value),
            Self::border_path(&kept.summary.path, value),
        ) else {
            return text;
        };
        if at_kept.as_deref() == Some(file.as_str()) {
            return text;
        }
        let link = border::link_to(&kept.summary.path, &file);
        document::set_frontmatter_field(&text, border::PROPERTY, Some(&link))
    }

    /// The Border files the Merge deletes, with their text for Undo: a
    /// region's, the kept page's or the other's, once no region names it
    /// (ADR 0023), the kept page with its text `combined` counted.
    pub(super) fn borders_let_go(
        &self,
        combined: &str,
        kept: &DocumentView,
        other: &DocumentView,
    ) -> Result<Vec<WrittenFile>> {
        let region_border = |path: &str, fm: &Map<String, Value>| {
            fm.get(border::PROPERTY)
                .filter(|_| border::is_region(fm.get("kind")))
                .and_then(|v| Self::border_path(path, v))
        };
        let after = region_border(&kept.summary.path, &frontmatter(combined));
        let mut out: Vec<WrittenFile> = Vec::new();
        for page in [kept, other] {
            let Some(rel) = region_border(&page.summary.path, &page.frontmatter) else {
                continue;
            };
            if after.as_deref() == Some(rel.as_str()) || out.iter().any(|w| w.file.path == rel) {
                continue;
            }
            let named_elsewhere = self
                .places_naming_border(&rel)?
                .iter()
                .any(|id| id != &kept.summary.id && id != &other.summary.id);
            let abs = self.abs(&rel)?;
            if named_elsewhere || !crate::cloud::occupied(&abs) {
                continue;
            }
            out.push(WrittenFile {
                file: MergeFile {
                    // Not a document: the file's path stands for its id.
                    id: rel.clone(),
                    title: rel.rsplit('/').next().unwrap_or(&rel).to_string(),
                    path: rel.clone(),
                    change: MergeChange::Removed,
                },
                before: std::fs::read_to_string(&abs).unwrap_or_default(),
                after: String::new(),
            });
        }
        Ok(out)
    }

    /// Delete the Border files the kept page let go. The other page's goes
    /// with it, in [`Vault::delete`]. Returns those deleted, for a failed
    /// Merge to put back.
    pub(super) fn drop_kept_border(
        &mut self,
        borders: &[WrittenFile],
        other_path: &str,
        other_fm: &Map<String, Value>,
    ) -> Result<Vec<WrittenFile>> {
        let others = other_fm
            .get(border::PROPERTY)
            .and_then(|v| Self::border_path(other_path, v));
        let mut dropped = Vec::new();
        for b in borders {
            if others.as_deref() == Some(b.file.path.as_str()) {
                continue;
            }
            if let Err(e) = border::remove(&self.root, &self.local_dir, &b.file.path) {
                self.restore_border_files(&dropped);
                return Err(e);
            }
            dropped.push(b.clone());
        }
        Ok(dropped)
    }

    /// Write deleted Border files back, their tombstones dropped.
    pub(super) fn restore_border_files(&mut self, borders: &[WrittenFile]) {
        for b in borders {
            let _ = self.restore_border(b);
        }
    }

    fn restore_border(&mut self, b: &WrittenFile) -> Result<()> {
        let abs = self.abs(&b.file.path)?;
        if let Some(parent) = abs.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::write(&abs, &b.before)?;
        border::revive(&self.local_dir, &b.file.path)
    }

    /// Undo for the Border files: each comes back unless its path holds a
    /// file again.
    pub(super) fn undo_borders(
        &mut self,
        borders: &[WrittenFile],
        out: &mut MergeUndone,
    ) -> Result<()> {
        for b in borders {
            if crate::cloud::occupied(&self.abs(&b.file.path)?) {
                out.skipped.push(b.file.clone());
            } else {
                self.restore_border(b)?;
                out.restored.push(b.file.clone());
            }
        }
        Ok(())
    }
}

fn frontmatter(text: &str) -> Map<String, Value> {
    document::split_frontmatter(text)
        .0
        .map(document::parse_frontmatter)
        .unwrap_or_default()
}

/// The page a list entry links to: `"[[Places/troas#Port|Troas]]"` →
/// `Places/troas`.
fn link_target(item: &str) -> Option<String> {
    let start = item.find("[[")? + 2;
    let end = start + item[start..].find("]]")?;
    let inner = &item[start..end];
    let target = inner.split(['|', '#']).next()?.trim();
    (!target.is_empty()).then(|| target.to_string())
}

/// A list Property's entries as written, a flow list on one line or a block
/// list of one line per entry. Anything else (a flow list over several
/// lines, an entry over several lines) is not read, and so never changed.
struct List {
    key: String,
    items: Vec<String>,
    /// The flow list's separator, `None` for a block list whose `lines` are
    /// kept whole.
    sep: Option<String>,
    head: String,
    lines: Vec<String>,
}

impl List {
    fn read(text: &str, key: &str) -> Option<List> {
        let raw = document::frontmatter_lines(text, key)?;
        let mut lines = raw.lines();
        let head = lines.next()?.to_string();
        let rest: Vec<String> = lines.map(str::to_string).collect();
        let value = head.split_once(':')?.1.trim();
        if rest.is_empty() {
            let inner = value.strip_prefix('[')?.strip_suffix(']')?;
            let items = split_flow(inner)?;
            let sep = if inner.contains(", ") { ", " } else { "," };
            return Some(List {
                key: key.to_string(),
                items,
                sep: Some(sep.to_string()),
                head,
                lines: rest,
            });
        }
        if !value.is_empty() {
            return None;
        }
        let mut items = Vec::new();
        for l in &rest {
            let item = l.trim_start().strip_prefix("- ")?;
            items.push(item.trim().to_string());
        }
        Some(List {
            key: key.to_string(),
            items,
            sep: None,
            head,
            lines: rest,
        })
    }

    /// `text` with the entries marked in `drop` taken out.
    fn without(&self, text: &str, drop: &[bool]) -> String {
        let rendered = match &self.sep {
            Some(sep) => {
                let kept: Vec<&str> = self
                    .items
                    .iter()
                    .zip(drop)
                    .filter(|(_, d)| !**d)
                    .map(|(i, _)| i.as_str())
                    .collect();
                format!("{}: [{}]", self.key, kept.join(sep))
            }
            None => std::iter::once(self.head.as_str())
                .chain(
                    self.lines
                        .iter()
                        .zip(drop)
                        .filter(|(_, d)| !**d)
                        .map(|(l, _)| l.as_str()),
                )
                .collect::<Vec<_>>()
                .join("\n"),
        };
        document::set_frontmatter_lines(text, &self.key, Some(&rendered))
    }
}

/// A flow list's entries, split at the commas outside quotes and brackets.
/// `None` when the quotes or brackets do not close.
fn split_flow(inner: &str) -> Option<Vec<String>> {
    let mut items = Vec::new();
    let (mut quote, mut depth, mut from) = (None, 0i32, 0);
    for (i, c) in inner.char_indices() {
        match (quote, c) {
            (Some(q), c) if c == q => quote = None,
            (Some(_), _) => {}
            (None, '"' | '\'') => quote = Some(c),
            (None, '[' | '{') => depth += 1,
            (None, ']' | '}') => depth -= 1,
            (None, ',') if depth == 0 => {
                items.push(inner[from..i].trim().to_string());
                from = i + 1;
            }
            _ => {}
        }
    }
    if quote.is_some() || depth != 0 {
        return None;
    }
    let last = inner[from..].trim();
    if !last.is_empty() || !items.is_empty() {
        items.push(last.to_string());
    }
    Some(items)
}

#[cfg(test)]
mod tests {
    use super::super::*;
    use crate::scripture::Lang;
    use std::fs;

    fn vault() -> (tempfile::TempDir, Vault) {
        let dir = tempfile::tempdir().unwrap();
        let data = dir.path().join(".data");
        let v = Vault::open(dir.path().join("."), &data, Lang::En).unwrap();
        (dir, v)
    }

    /// A hand-written file, indexed.
    fn put(dir: &tempfile::TempDir, v: &mut Vault, rel: &str, text: &str) -> DocSummary {
        let p = dir.path().join(rel);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(&p, text).unwrap();
        v.index_file(rel).unwrap().unwrap()
    }

    fn text(dir: &tempfile::TempDir, rel: &str) -> String {
        fs::read_to_string(dir.path().join(rel)).unwrap()
    }

    /// A file's text without the `id` line indexing gave it.
    fn written(dir: &tempfile::TempDir, rel: &str) -> String {
        text(dir, rel)
            .lines()
            .filter(|l| !l.starts_with("id: "))
            .map(|l| format!("{l}\n"))
            .collect()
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

    fn stops(v: &Vault, journey: &DocSummary) -> Vec<Option<String>> {
        v.index
            .journeys()
            .unwrap()
            .into_iter()
            .find(|j| j.doc.id == journey.id)
            .unwrap()
            .stops
            .into_iter()
            .map(|s| s.doc.map(|d| d.title))
            .collect()
    }

    const SQUARE: &str = r#"{"type":"FeatureCollection","features":[{"type":"Feature","properties":{},"geometry":{"type":"Polygon","coordinates":[[[35,31],[36,31],[36,32],[35,32],[35,31]]]}}]}"#;

    struct Pages {
        dir: tempfile::TempDir,
        v: Vault,
        keep: DocSummary,
        other: DocSummary,
    }

    fn troas() -> Pages {
        let (dir, mut v) = vault();
        let keep = put(
            &dir,
            &mut v,
            "Places/troas.md",
            "---\ntype: place\nlat: 39.75\nlon: 26.16\n---\nA port.\n",
        );
        put(
            &dir,
            &mut v,
            "Places/philippi.md",
            "---\ntype: place\nlat: 41.01\nlon: 24.28\n---\n",
        );
        let other = put(
            &dir,
            &mut v,
            "Places/alexandria troas.md",
            "---\ntype: place\ntitle: Alexandria Troas\n---\nPaul sailed from here.\n",
        );
        Pages {
            dir,
            v,
            keep,
            other,
        }
    }

    #[test]
    fn properties_naming_the_other_page_name_the_kept_one_and_stops_keep_their_order() {
        let Pages {
            dir,
            mut v,
            keep,
            other,
        } = troas();
        let journey = put(
            &dir,
            &mut v,
            "Journeys/second.md",
            "---\ntype: journey\nplaces: [\"[[Places/alexandria troas]]\", \"[[Philippi]]\", \"[[Alexandria Troas]]\"]\n---\n",
        );
        let event = put(
            &dir,
            &mut v,
            "Events/vision.md",
            "---\ntype: event\nplace: \"[[Places/alexandria troas|Troas]]\"\n---\n",
        );
        let character = put(
            &dir,
            &mut v,
            "Characters/carpus.md",
            "---\ntype: character\nborn_place: \"[[Places/alexandria troas]]\"\ndied_place: \"[[Alexandria Troas]]\"\nplaces:\n  - \"[[Philippi]]\"\n  - \"[[Places/alexandria troas]]\"\n---\n",
        );
        let preview = v.merge_preview(&keep.id, &other.id).unwrap();
        let mut changed: Vec<&str> = preview.files.iter().map(|f| f.path.as_str()).collect();
        changed.sort();
        assert_eq!(
            changed,
            [
                "Characters/carpus.md",
                "Events/vision.md",
                "Journeys/second.md",
                "Places/alexandria troas.md",
                "Places/troas.md",
            ]
        );
        v.merge_places(&keep.id, &other.id, &MergeChoices::new())
            .unwrap();
        // By path: rewritten in place, the words kept. By title: unwritten,
        // and the Alias takes them to the kept page.
        assert_eq!(
            written(&dir, &journey.path),
            "---\ntype: journey\nplaces: [\"[[Places/troas|Alexandria Troas]]\", \"[[Philippi]]\", \"[[Alexandria Troas]]\"]\n---\n"
        );
        assert_eq!(
            stops(&v, &journey),
            [
                Some("Troas".into()),
                Some("Philippi".into()),
                Some("Troas".into())
            ]
        );
        assert_eq!(
            written(&dir, &event.path),
            "---\ntype: event\nplace: \"[[Places/troas|Troas]]\"\n---\n"
        );
        assert_eq!(
            written(&dir, &character.path),
            "---\ntype: character\nborn_place: \"[[Places/troas|Alexandria Troas]]\"\ndied_place: \"[[Alexandria Troas]]\"\nplaces:\n  - \"[[Philippi]]\"\n  - \"[[Places/troas|Alexandria Troas]]\"\n---\n"
        );
        assert_eq!(v.resolve("Alexandria Troas").unwrap().unwrap().id, keep.id);
    }

    #[test]
    fn two_stops_in_a_row_at_the_kept_page_become_one() {
        let Pages {
            dir,
            mut v,
            keep,
            other,
        } = troas();
        let flow = put(
            &dir,
            &mut v,
            "Journeys/second.md",
            "---\ntype: journey\nplaces: [\"[[Philippi]]\", \"[[Troas]]\", \"[[Alexandria Troas]]\", \"[[Philippi]]\", \"[[Alexandria Troas]]\"]\n---\nBy sea.\n",
        );
        let block = put(
            &dir,
            &mut v,
            "Journeys/third.md",
            "---\ntype: journey\nplaces:\n  - \"[[Places/alexandria troas]]\"\n  - \"[[Troas]]\"\n  - \"[[Philippi]]\"\n---\n",
        );
        // A Character's Places are ties, not a route: left as they are.
        let character = put(
            &dir,
            &mut v,
            "Characters/carpus.md",
            "---\ntype: character\nplaces: [\"[[Troas]]\", \"[[Alexandria Troas]]\"]\n---\n",
        );
        let before_character = text(&dir, &character.path);
        let preview = v.merge_preview(&keep.id, &other.id).unwrap();
        assert!(preview
            .files
            .iter()
            .any(|f| f.path == flow.path && f.change == MergeChange::Links));
        assert!(!preview.files.iter().any(|f| f.path == character.path));
        let before = files(&dir);
        let done = v
            .merge_places(&keep.id, &other.id, &MergeChoices::new())
            .unwrap();
        assert_eq!(
            written(&dir, &flow.path),
            "---\ntype: journey\nplaces: [\"[[Philippi]]\", \"[[Troas]]\", \"[[Philippi]]\", \"[[Alexandria Troas]]\"]\n---\nBy sea.\n",
            "a later return to the place is a Stop of its own"
        );
        assert_eq!(
            stops(&v, &flow),
            [
                Some("Philippi".into()),
                Some("Troas".into()),
                Some("Philippi".into()),
                Some("Troas".into())
            ]
        );
        assert_eq!(
            written(&dir, &block.path),
            "---\ntype: journey\nplaces:\n  - \"[[Troas]]\"\n  - \"[[Philippi]]\"\n---\n"
        );
        assert_eq!(text(&dir, &character.path), before_character);
        v.undo_merge(&done.undo).unwrap();
        assert_eq!(files(&dir), before);
    }

    fn regions(keep_border: Option<&str>, other_border: Option<&str>) -> Pages {
        let (dir, mut v) = vault();
        let page = |border: Option<&str>| match border {
            Some(b) => format!("---\ntype: place\nkind: region\nborder: \"[[{b}]]\"\n---\n"),
            None => "---\ntype: place\nkind: region\n---\n".to_string(),
        };
        for b in [keep_border, other_border].into_iter().flatten() {
            fs::create_dir_all(dir.path().join("Places")).unwrap();
            fs::write(dir.path().join("Places").join(b), SQUARE).unwrap();
        }
        let keep = put(&dir, &mut v, "Places/judea.md", &page(keep_border));
        let other = put(&dir, &mut v, "Places/judaea.md", &page(other_border));
        Pages {
            dir,
            v,
            keep,
            other,
        }
    }

    fn removed(preview: &MergePreview) -> Vec<&str> {
        preview
            .files
            .iter()
            .filter(|f| f.change == MergeChange::Removed)
            .map(|f| f.path.as_str())
            .collect()
    }

    #[test]
    fn the_kept_region_keeps_its_border_and_the_others_goes_and_comes_back_with_undo() {
        let Pages {
            dir,
            mut v,
            keep,
            other,
        } = regions(Some("judea.geojson"), Some("judaea.geojson"));
        let before = files(&dir);
        let preview = v.merge_preview(&keep.id, &other.id).unwrap();
        assert_eq!(
            removed(&preview),
            ["Places/judaea.md", "Places/judaea.geojson"]
        );
        let done = v
            .merge_places(&keep.id, &other.id, &MergeChoices::new())
            .unwrap();
        assert!(dir.path().join("Places/judea.geojson").exists());
        assert!(!dir.path().join("Places/judaea.geojson").exists());
        assert_eq!(
            v.read(&keep.id).unwrap().frontmatter["border"],
            "[[judea.geojson]]"
        );
        let undone = v.undo_merge(&done.undo).unwrap();
        assert!(undone.skipped.is_empty());
        assert!(undone
            .restored
            .iter()
            .any(|f| f.path == "Places/judaea.geojson"));
        assert_eq!(files(&dir), before);
        assert_eq!(
            v.places_naming_border("Places/judaea.geojson").unwrap(),
            [other.id]
        );
    }

    #[test]
    fn a_border_another_region_names_stays() {
        let Pages {
            dir,
            mut v,
            keep,
            other,
        } = regions(Some("judea.geojson"), Some("judaea.geojson"));
        put(
            &dir,
            &mut v,
            "Places/province.md",
            "---\ntype: place\nkind: region\nborder: \"[[judaea.geojson]]\"\n---\n",
        );
        let preview = v.merge_preview(&keep.id, &other.id).unwrap();
        assert_eq!(removed(&preview), ["Places/judaea.md"]);
        v.merge_places(&keep.id, &other.id, &MergeChoices::new())
            .unwrap();
        assert!(dir.path().join("Places/judaea.geojson").exists());
    }

    #[test]
    fn a_kept_region_without_a_border_takes_the_others() {
        let Pages {
            dir,
            mut v,
            keep,
            other,
        } = regions(None, Some("judaea.geojson"));
        let preview = v.merge_preview(&keep.id, &other.id).unwrap();
        assert_eq!(removed(&preview), ["Places/judaea.md"]);
        v.merge_places(&keep.id, &other.id, &MergeChoices::new())
            .unwrap();
        assert!(dir.path().join("Places/judaea.geojson").exists());
        assert_eq!(
            v.places_naming_border("Places/judaea.geojson").unwrap(),
            [keep.id]
        );
    }

    #[test]
    fn choosing_the_others_border_lets_the_kept_pages_go() {
        let Pages {
            dir,
            mut v,
            keep,
            other,
        } = regions(Some("judea.geojson"), Some("judaea.geojson"));
        let before = files(&dir);
        let choices = MergeChoices::from([("border".to_string(), MergeSide::Other)]);
        let preview = v.merge_preview_with(&keep.id, &other.id, &choices).unwrap();
        assert_eq!(
            removed(&preview),
            ["Places/judaea.md", "Places/judea.geojson"]
        );
        let done = v.merge_places(&keep.id, &other.id, &choices).unwrap();
        assert!(!dir.path().join("Places/judea.geojson").exists());
        assert!(dir.path().join("Places/judaea.geojson").exists());
        assert_eq!(
            v.places_naming_border("Places/judaea.geojson").unwrap(),
            [keep.id]
        );
        v.undo_merge(&done.undo).unwrap();
        assert_eq!(files(&dir), before);
    }

    #[test]
    fn a_border_taken_from_another_folder_still_names_its_file() {
        let (dir, mut v) = vault();
        fs::create_dir_all(dir.path().join("Old")).unwrap();
        fs::write(dir.path().join("Old/judaea.geojson"), SQUARE).unwrap();
        let keep = put(
            &dir,
            &mut v,
            "Places/judea.md",
            "---\ntype: place\nkind: region\n---\n",
        );
        let other = put(
            &dir,
            &mut v,
            "Old/judaea.md",
            "---\ntype: place\nkind: region\nborder: \"[[judaea.geojson]]\"\n---\n",
        );
        v.merge_places(&keep.id, &other.id, &MergeChoices::new())
            .unwrap();
        assert!(dir.path().join("Old/judaea.geojson").exists());
        assert_eq!(
            v.places_naming_border("Old/judaea.geojson").unwrap(),
            [keep.id]
        );
    }

    #[test]
    fn undo_leaves_alone_a_border_file_written_again_since() {
        let Pages {
            dir,
            mut v,
            keep,
            other,
        } = regions(Some("judea.geojson"), Some("judaea.geojson"));
        let done = v
            .merge_places(&keep.id, &other.id, &MergeChoices::new())
            .unwrap();
        fs::write(dir.path().join("Places/judaea.geojson"), "{}").unwrap();
        let undone = v.undo_merge(&done.undo).unwrap();
        assert!(undone
            .skipped
            .iter()
            .any(|f| f.path == "Places/judaea.geojson"));
        assert_eq!(text(&dir, "Places/judaea.geojson"), "{}");
    }
}
