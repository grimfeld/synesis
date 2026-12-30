//! Places that look like the same one (spec #486, part of #394): pairs of the
//! Vault's Places tied to one Bible places list entry, by the same
//! `bible_place` ID (ADR 0029) or by names and position (PLAN §43), for the
//! sidebar to offer **Merge** or **Not the same**. The app never decides that
//! two pages are one place: it lists them, the user acts.
//!
//! The pairs marked **Not the same** are one config file in `.bible-study/`
//! (ADR 0016), so Pairing carries them whole and every Device leaves them out.

use crate::config;
use crate::index::DocSummary;
use crate::vault::{Vault, HIDDEN_DIR};
use crate::Result;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

pub const FILE: &str = "not-same-places.json";

/// Two Places that look like one: the same entry of the Bible places list.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PlacePair {
    /// The two pages, by title then path.
    pub a: DocSummary,
    pub b: DocSummary,
    /// The ID of the Bible place both are.
    pub bible_place: String,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct File {
    /// Each pair as two document IDs, the lower first.
    #[serde(default)]
    pairs: Vec<(String, String)>,
}

fn ordered(a: &str, b: &str) -> (String, String) {
    if a <= b {
        (a.to_string(), b.to_string())
    } else {
        (b.to_string(), a.to_string())
    }
}

/// The pairs marked Not the same. A missing, unreadable or deleted file is
/// none, not an error.
pub fn not_same(root: &Path) -> Vec<(String, String)> {
    let Ok(text) = fs::read_to_string(root.join(HIDDEN_DIR).join(FILE)) else {
        return vec![];
    };
    let Ok(value) = serde_json::from_str::<Value>(&text) else {
        return vec![];
    };
    if config::is_tombstone(&value) {
        return vec![];
    }
    serde_json::from_value::<File>(value)
        .map(|f| f.pairs.iter().map(|(a, b)| ordered(a, b)).collect())
        .unwrap_or_default()
}

/// Mark the Places `a` and `b` as Not the same, kept with those marked before.
pub fn mark_not_same(root: &Path, a: &str, b: &str) -> Result<()> {
    let mut pairs = not_same(root);
    let pair = ordered(a, b);
    if !pairs.contains(&pair) {
        pairs.push(pair);
    }
    config::write(
        &root.join(HIDDEN_DIR),
        FILE,
        serde_json::to_value(File { pairs })?,
    )
}

impl Vault {
    /// Every pair of Places tied to one Bible place, those marked Not the
    /// same left out; three Places of one place are three pairs. Read-only.
    pub fn place_duplicates(&self) -> Result<Vec<PlacePair>> {
        let hidden = not_same(self.root());
        let mut by_entry: BTreeMap<String, Vec<DocSummary>> = BTreeMap::new();
        for p in self.vault_places()? {
            let Some(entry) = crate::gazetteer::same_entry(&p) else {
                continue;
            };
            if let Some(doc) = self.get(&p.doc)? {
                by_entry.entry(entry).or_default().push(doc);
            }
        }
        let key = |d: &DocSummary| (crate::names::normalize(&d.title), d.path.clone());
        let mut out = Vec::new();
        for (entry, mut docs) in by_entry {
            docs.sort_by_key(key);
            for (i, a) in docs.iter().enumerate() {
                for b in &docs[i + 1..] {
                    if hidden.contains(&ordered(&a.id, &b.id)) {
                        continue;
                    }
                    out.push(PlacePair {
                        a: a.clone(),
                        b: b.clone(),
                        bible_place: entry.clone(),
                    });
                }
            }
        }
        out.sort_by(|x, y| {
            key(&x.a)
                .cmp(&key(&y.a))
                .then_with(|| key(&x.b).cmp(&key(&y.b)))
        });
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Lang;

    fn place(dir: &Path, name: &str, text: &str) {
        fs::create_dir_all(dir.join("Places")).unwrap();
        fs::write(dir.join("Places").join(name), text).unwrap();
    }

    fn open(dir: &Path) -> Vault {
        Vault::open(dir.join("."), &dir.join(".data"), Lang::En).unwrap()
    }

    fn pairs(v: &Vault) -> Vec<(String, String)> {
        v.place_duplicates()
            .unwrap()
            .into_iter()
            .map(|p| (p.a.path, p.b.path))
            .collect()
    }

    fn pair(a: &str, b: &str) -> (String, String) {
        (format!("Places/{a}"), format!("Places/{b}"))
    }

    #[test]
    fn places_with_the_same_id_are_a_pair() {
        let dir = tempfile::tempdir().unwrap();
        let d = dir.path();
        place(
            d,
            "antioch.md",
            "---\ntype: place\ntitle: Antioch\nbible_place: ae41ab4\n---\n",
        );
        // Another title and no position: the ID says it is the same.
        place(
            d,
            "antakya.md",
            "---\ntype: place\ntitle: Antakya\nbible_place: ae41ab4\n---\n",
        );
        // Another place.
        place(
            d,
            "babylon.md",
            "---\ntype: place\ntitle: Babylon\nbible_place: a217d18\n---\n",
        );
        let v = open(d);
        let got = v.place_duplicates().unwrap();
        assert_eq!(pairs(&v), [pair("antakya.md", "antioch.md")]);
        assert_eq!(got[0].bible_place, "ae41ab4");
    }

    #[test]
    fn names_and_position_that_match_one_entry_are_a_pair() {
        let dir = tempfile::tempdir().unwrap();
        let d = dir.path();
        place(
            d,
            "antioch.md",
            "---\ntype: place\ntitle: Antioch\nbible_place: ae41ab4\n---\n",
        );
        // Its name and its position say it is Antioch of Syria.
        place(
            d,
            "antioch 2.md",
            "---\ntype: place\ntitle: Antioch\nlat: 36.20\nlon: 36.16\n---\n",
        );
        // The same name, but put at Antioch in Pisidia: another place.
        place(
            d,
            "pisidia.md",
            "---\ntype: place\ntitle: Antioch\nlat: 38.30\nlon: 31.19\n---\n",
        );
        // The same name and no position: it may be either, so not listed.
        place(d, "somewhere.md", "---\ntype: place\ntitle: Antioch\n---\n");
        let v = open(d);
        assert_eq!(pairs(&v), [pair("antioch 2.md", "antioch.md")]);
    }

    #[test]
    fn an_id_the_list_does_not_have_is_the_place_it_names() {
        let dir = tempfile::tempdir().unwrap();
        let d = dir.path();
        place(
            d,
            "antioch.md",
            "---\ntype: place\ntitle: Antioch\nbible_place: ae41ab4\n---\n",
        );
        // Named and put like Antioch of Syria, but its own ID names another
        // place the list does not have: not Antioch's duplicate.
        place(
            d,
            "other.md",
            "---\ntype: place\ntitle: Antioch\nlat: 36.20\nlon: 36.16\nbible_place: zz00001\n---\n",
        );
        // Another page with that same unknown ID is its pair.
        place(
            d,
            "other 2.md",
            "---\ntype: place\ntitle: Somewhere\nbible_place: zz00001\n---\n",
        );
        let v = open(d);
        assert_eq!(pairs(&v), [pair("other.md", "other 2.md")]);
    }

    #[test]
    fn a_pair_marked_not_the_same_is_left_out_and_syncs_as_config() {
        let dir = tempfile::tempdir().unwrap();
        let d = dir.path();
        place(
            d,
            "a.md",
            "---\nid: A1\ntype: place\ntitle: Antioch\nbible_place: ae41ab4\n---\n",
        );
        place(
            d,
            "b.md",
            "---\nid: B1\ntype: place\ntitle: Antioch\nbible_place: ae41ab4\n---\n",
        );
        place(
            d,
            "c.md",
            "---\nid: C1\ntype: place\ntitle: Antioch\nbible_place: ae41ab4\n---\n",
        );
        let v = open(d);
        assert_eq!(
            pairs(&v).len(),
            3,
            "three Places of one place are three pairs"
        );
        // Either order names the same pair.
        mark_not_same(v.root(), "B1", "A1").unwrap();
        mark_not_same(v.root(), "A1", "B1").unwrap();
        assert_eq!(not_same(v.root()), [("A1".to_string(), "B1".to_string())]);
        assert_eq!(pairs(&v), [pair("a.md", "c.md"), pair("b.md", "c.md")]);
        assert!(config::is_synced(FILE), "Pairing must carry the pairs");
        let manifest = config::manifest(&v.root().join(HIDDEN_DIR));
        assert!(manifest.iter().any(|e| e.name == FILE));
        // A tombstone or garbage is no pairs marked.
        config::delete(&v.root().join(HIDDEN_DIR), FILE).unwrap();
        assert!(not_same(v.root()).is_empty());
        fs::write(v.root().join(HIDDEN_DIR).join(FILE), "not json").unwrap();
        assert_eq!(pairs(&v).len(), 3);
    }

    #[test]
    fn no_duplicates_is_an_empty_list() {
        let dir = tempfile::tempdir().unwrap();
        let d = dir.path();
        place(
            d,
            "antioch.md",
            "---\ntype: place\ntitle: Antioch\nbible_place: ae41ab4\n---\n",
        );
        place(d, "babylon.md", "---\ntype: place\ntitle: Babylon\n---\n");
        assert!(open(d).place_duplicates().unwrap().is_empty());
    }
}
