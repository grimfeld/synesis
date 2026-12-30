//! What follows a Merge besides the links: the Border files no region
//! names once the pages are one (ADR 0023).

use super::super::{DocumentView, Vault};
use super::{MergeChange, MergeFile, MergeUndone, WrittenFile};
use crate::border;
use crate::document;
use crate::Result;
use serde_json::{Map, Value};

impl Vault {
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
            if self.bring_back_border(b)? {
                out.restored.push(b.file.clone());
            } else {
                out.skipped.push(b.file.clone());
            }
        }
        Ok(())
    }

    /// A deleted Border file written back, its tombstone dropped. `false`,
    /// and nothing written, when its path holds a file again.
    pub(super) fn bring_back_border(&mut self, b: &WrittenFile) -> Result<bool> {
        if crate::cloud::occupied(&self.abs(&b.file.path)?) {
            return Ok(false);
        }
        self.restore_border(b)?;
        Ok(true)
    }
}

fn frontmatter(text: &str) -> Map<String, Value> {
    document::split_frontmatter(text)
        .0
        .map(document::parse_frontmatter)
        .unwrap_or_default()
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
    fn every_stop_stays_in_order_when_two_in_a_row_are_at_the_kept_page() {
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
        let before_flow = text(&dir, &flow.path);
        let preview = v.merge_preview(&keep.id, &other.id).unwrap();
        assert!(
            !preview.files.iter().any(|f| f.path == flow.path),
            "links by title are not written, and no Stop goes"
        );
        assert!(preview
            .files
            .iter()
            .any(|f| f.path == block.path && f.change == MergeChange::Links));
        let before = files(&dir);
        let done = v
            .merge_places(&keep.id, &other.id, &MergeChoices::new())
            .unwrap();
        assert_eq!(text(&dir, &flow.path), before_flow);
        assert_eq!(
            stops(&v, &flow),
            [
                Some("Philippi".into()),
                Some("Troas".into()),
                Some("Troas".into()),
                Some("Philippi".into()),
                Some("Troas".into())
            ]
        );
        assert_eq!(
            written(&dir, &block.path),
            "---\ntype: journey\nplaces:\n  - \"[[Places/troas|Alexandria Troas]]\"\n  - \"[[Troas]]\"\n  - \"[[Philippi]]\"\n---\n"
        );
        assert_eq!(
            stops(&v, &block),
            [
                Some("Troas".into()),
                Some("Troas".into()),
                Some("Philippi".into())
            ]
        );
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
