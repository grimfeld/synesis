//! Bible place names the user hid from **Bible places** (PLAN §51), in
//! `.bible-study/hidden-places.json`.
//!
//! One synced config file for the whole Vault, so Pairing carries it to every
//! Device and the newest write wins (ADR 0016). A hidden name is hidden
//! wherever it is written, in every document, until shown again. Names are
//! kept as the gazetteer spells them and compared folded, as the matcher that
//! finds them in the text compares them.

use crate::config;
use crate::unlinked::fold;
use crate::vault::HIDDEN_DIR;
use crate::Result;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::Path;

pub const FILE: &str = "hidden-places.json";

#[derive(Debug, Default, Serialize, Deserialize)]
struct File {
    #[serde(default)]
    names: Vec<String>,
}

/// The hidden names, in the order they were hidden. A missing, unreadable or
/// deleted file hides nothing.
pub fn list(root: &Path) -> Vec<String> {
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
        .map(|f| f.names)
        .unwrap_or_default()
        .into_iter()
        .filter(|n| !n.trim().is_empty())
        .collect()
}

/// The hidden names folded, for matching against the gazetteer's spelling.
pub fn folded(root: &Path) -> std::collections::HashSet<String> {
    list(root).iter().map(|n| fold(n.trim())).collect()
}

/// Hide `name` for the whole Vault. Hiding one already hidden, under any
/// casing, changes nothing.
pub fn hide(root: &Path, name: &str) -> Result<()> {
    let name = name.trim();
    if name.is_empty() {
        return Ok(());
    }
    let mut names = list(root);
    let key = fold(name);
    if names.iter().any(|n| fold(n.trim()) == key) {
        return Ok(());
    }
    names.push(name.to_string());
    save(root, names)
}

/// Show `name` again. Showing one that is not hidden changes nothing.
pub fn show(root: &Path, name: &str) -> Result<()> {
    let key = fold(name.trim());
    let names = list(root);
    let kept: Vec<String> = names
        .iter()
        .filter(|n| fold(n.trim()) != key)
        .cloned()
        .collect();
    if kept.len() == names.len() {
        return Ok(());
    }
    save(root, kept)
}

fn save(root: &Path, names: Vec<String>) -> Result<()> {
    config::write(
        &root.join(HIDDEN_DIR),
        FILE,
        serde_json::to_value(File { names })?,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hidden_names_round_trip_once_each_and_sync_as_config() {
        let d = tempfile::tempdir().unwrap();
        assert!(list(d.path()).is_empty(), "no file hides nothing");
        hide(d.path(), "Philippes").unwrap();
        hide(d.path(), " Éphèse ").unwrap();
        hide(d.path(), "PHILIPPES").unwrap();
        hide(d.path(), "  ").unwrap();
        assert_eq!(list(d.path()), ["Philippes", "Éphèse"]);
        assert!(folded(d.path()).contains("éphèse"));
        show(d.path(), "philippes").unwrap();
        assert_eq!(list(d.path()), ["Éphèse"]);
        show(d.path(), "Corinthe").unwrap();
        assert_eq!(list(d.path()), ["Éphèse"]);
        assert!(config::is_synced(FILE), "Pairing must carry hidden names");
        let manifest = config::manifest(&d.path().join(HIDDEN_DIR));
        assert!(manifest.iter().any(|e| e.name == FILE));
    }

    #[test]
    fn a_tombstone_or_garbage_hides_nothing() {
        let d = tempfile::tempdir().unwrap();
        hide(d.path(), "Philippes").unwrap();
        config::delete(&d.path().join(HIDDEN_DIR), FILE).unwrap();
        assert!(list(d.path()).is_empty());
        hide(d.path(), "Éphèse").unwrap();
        assert_eq!(list(d.path()), ["Éphèse"], "a tombstone is rewritten");
        fs::write(d.path().join(HIDDEN_DIR).join(FILE), "not json").unwrap();
        assert!(list(d.path()).is_empty());
        fs::write(d.path().join(HIDDEN_DIR).join(FILE), r#"{"names": 3}"#).unwrap();
        assert!(list(d.path()).is_empty());
    }
}
