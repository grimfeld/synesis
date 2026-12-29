//! Paths inside a Vault.
//!
//! Every vault-relative path the engine is handed comes from somewhere it does
//! not control: the UI, a file's frontmatter, another Device's snapshot. A
//! [`VaultPath`] is one that has been checked to name something under the
//! Vault's folder, and [`VaultPath::under`] is the one way to turn it into a
//! filesystem path, so a path that leaves the Vault cannot be expressed:
//!
//! - by its shape: no absolute path, no `..` or `.`, no empty segment, no
//!   backslash, no drive or stream `:`, no control character;
//! - by what is on disk: a symbolic link is followed only when what it points
//!   at is inside the Vault's folder too (#86). A Vault shared through git or a
//!   cloud folder could otherwise carry a link to a private file elsewhere, and
//!   the app would read it into a Note and sync it to every Device.

use crate::{Error, Result};
use std::fmt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

/// A checked vault-relative path, `/`-separated.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct VaultPath(String);

impl VaultPath {
    /// Check `rel`'s shape. Hidden folders such as `.bible-study` are allowed:
    /// whether a path names a document is [`crate::vault::is_document_path`]'s
    /// question, not this one's.
    pub fn parse(rel: &str) -> Result<VaultPath> {
        let ok = !rel.is_empty()
            && !rel.contains('\\')
            && !rel.contains(':')
            && !rel.chars().any(char::is_control)
            && rel
                .split('/')
                .all(|seg| !seg.is_empty() && seg != "." && seg != "..");
        if ok {
            Ok(VaultPath(rel.to_string()))
        } else {
            Err(Error::Invalid(format!(
                "not a path inside the Vault: {rel}"
            )))
        }
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }

    /// The filesystem path under `root`. Refused when a symbolic link on the
    /// way leads out of `root`.
    pub fn under(&self, root: &Path) -> Result<PathBuf> {
        let abs = self
            .0
            .split('/')
            .fold(root.to_path_buf(), |p, seg| p.join(seg));
        if confined(root, &abs) {
            Ok(abs)
        } else {
            Err(Error::Invalid(format!(
                "{} leads outside the Vault",
                self.0
            )))
        }
    }
}

impl fmt::Display for VaultPath {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

/// Whether `abs`, a path under `root`, stays inside `root` once symbolic links
/// are followed. A path that does not exist yet is judged by the nearest folder
/// above it that does, since that is where a write would land.
#[cfg(not(target_os = "wasi"))]
pub fn confined(root: &Path, abs: &Path) -> bool {
    let Ok(root) = root.canonicalize() else {
        return false;
    };
    let mut at = abs;
    loop {
        // `symlink_metadata` sees a dangling link, which `canonicalize` cannot
        // resolve: such a link would be written through, so it is refused.
        if at.symlink_metadata().is_ok() {
            return at.canonicalize().is_ok_and(|real| real.starts_with(&root));
        }
        match at.parent() {
            Some(parent) => at = parent,
            None => return false,
        }
    }
}

/// WASI is the web test build, whose in-memory filesystem
/// (`src/lib/webengine.ts`) has no links and answers `readlink` with "not
/// supported", so `canonicalize` always fails there and would refuse the whole
/// Vault (#129). The choice is made at compile time, so no other target can
/// fall back to this.
#[cfg(target_os = "wasi")]
pub fn confined(root: &Path, abs: &Path) -> bool {
    confined_without_links(root, abs)
}

/// [`confined`] where links cannot be resolved: `abs` must be under `root` by
/// its names, and nothing on the way may be a link, even one that stays inside.
#[cfg(any(test, target_os = "wasi"))]
fn confined_without_links(root: &Path, abs: &Path) -> bool {
    let Ok(rel) = abs.strip_prefix(root) else {
        return false;
    };
    let mut at = root.to_path_buf();
    rel.components().all(|part| {
        at.push(part);
        matches!(part, std::path::Component::Normal(_)) && !is_link(&at)
    })
}

/// Whether the file at `abs` is itself a symbolic link. The Vault's walk does
/// not follow links (a linked Note would be the same file twice), so neither
/// does anything that looks at one file.
pub fn is_link(abs: &Path) -> bool {
    abs.symlink_metadata()
        .is_ok_and(|m| m.file_type().is_symlink())
}

/// What became of a file a peer delivered (a snapshot, a settings file, a
/// Border or its deletion).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Landing {
    /// New bytes are on disk (or the deleted file is gone).
    Landed,
    /// Nothing new: the same bytes were there, it is not newer, or the file
    /// is refused.
    Kept,
    /// An older version of the snapshot that is there, which stays.
    Older,
    /// It could not be written: it is still to fetch.
    Failed,
}

/// The name a file is written under before it is renamed into place over
/// `name` (#303): one of its own per write, so two writers of the same file
/// at once (two Devices delivering it) never share a temporary file. It ends
/// in `.part`, which no snapshot, settings file, Border or picture list takes
/// for a file of theirs, and the file watcher skips.
pub(crate) fn temp_name(name: &str) -> String {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let n = NEXT.fetch_add(1, Ordering::Relaxed);
    format!("{name}.{}-{n}.part", std::process::id())
}

/// The name of the file `file` was written for, when `file` has exactly the
/// shape `temp_name` gives: `<name>.<pid>-<n>.part`.
pub(crate) fn temp_of(file: &str) -> Option<&str> {
    let (name, tag) = file.strip_suffix(".part")?.rsplit_once('.')?;
    let (pid, n) = tag.split_once('-')?;
    let number = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    (!name.is_empty() && number(pid) && number(n)).then_some(name)
}

/// Delete the half-written files a crash left in `dir`: the files whose name
/// has the shape `temp_name` gives, written for a file named so that
/// `written_for` holds. Every other file stays, other `.part` files too.
pub(crate) fn clear_temps(dir: &Path, written_for: impl Fn(&str) -> bool) {
    let Ok(files) = std::fs::read_dir(dir) else {
        return;
    };
    for f in files.flatten() {
        let file = f.file_name().to_string_lossy().to_string();
        let leftover = temp_of(&file).is_some_and(&written_for);
        if leftover && f.file_type().is_ok_and(|t| t.is_file()) {
            let _ = std::fs::remove_file(f.path());
        }
    }
}

/// Write `bytes` to `path` whole: under a temporary name of its own beside
/// it (`temp_name`), then renamed into place. On failure the temporary file
/// is removed and `path` is left as it was.
pub(crate) fn write_whole(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_default();
    let tmp = path.with_file_name(temp_name(&name));
    let written = std::fs::write(&tmp, bytes).and_then(|_| std::fs::rename(&tmp, path));
    if written.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    written
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_shape_temp_name_gives_is_a_leftover() {
        let tmp = temp_name("appearance.json");
        assert_eq!(temp_of(&tmp), Some("appearance.json"));
        assert_eq!(temp_of("a.json.12-0.part"), Some("a.json"));
        for other in [
            "a.json",
            "a.json.part",
            "a.part",
            ".12-3.part",
            "a.json.12.part",
            "a.json.-3.part",
            "a.json.12-.part",
            "a.json.1x-3.part",
            "a.json.12-3.part.bak",
            "a.json.12-3-4.part",
        ] {
            assert_eq!(temp_of(other), None, "{other}");
        }
    }

    #[test]
    fn clearing_leftovers_keeps_every_other_file() {
        let dir = tempfile::tempdir().unwrap();
        let d = dir.path();
        for f in [
            "a.json",
            "a.json.12-3.part",
            "b.json.12-4.part",
            "a.json.part",
            "notes.part",
        ] {
            std::fs::write(d.join(f), "x").unwrap();
        }
        std::fs::create_dir(d.join("a.json.12-5.part")).unwrap();
        clear_temps(d, |name| name == "a.json");
        let mut left: Vec<String> = std::fs::read_dir(d)
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().to_string())
            .collect();
        left.sort();
        assert_eq!(
            left,
            [
                "a.json",
                "a.json.12-5.part",
                "a.json.part",
                "b.json.12-4.part",
                "notes.part"
            ]
        );
    }

    #[test]
    fn a_path_that_leaves_the_vault_cannot_be_parsed() {
        for bad in [
            "",
            "/etc/passwd",
            "../x.md",
            "Notes/../../x.md",
            "Notes/./a.md",
            "Notes//a.md",
            "Notes/",
            "C:/Windows/a.md",
            "Notes\\a.md",
            "a.md:stream",
            "a\0.md",
        ] {
            assert!(VaultPath::parse(bad).is_err(), "{bad:?} parsed");
        }
        for good in [
            "a.md",
            "Notes/a b.md",
            ".bible-study/x.json",
            "Notes/..a.md",
        ] {
            assert!(VaultPath::parse(good).is_ok(), "{good:?} refused");
        }
    }

    #[test]
    fn a_root_that_cannot_be_resolved_confines_nothing() {
        // Off WASI a failed `canonicalize` is a refusal, never the fallback.
        let dir = tempfile::tempdir().unwrap();
        let gone = dir.path().join("gone");
        assert!(!confined(&gone, &gone.join("Notes/a.md")));
    }

    #[test]
    fn without_link_resolution_a_path_is_judged_by_its_names() {
        let vault = tempfile::tempdir().unwrap();
        let root = vault.path();
        std::fs::create_dir_all(root.join("Notes")).unwrap();
        std::fs::write(root.join("Notes/real.md"), "x").unwrap();

        assert!(confined_without_links(root, root));
        assert!(confined_without_links(root, &root.join("Notes/real.md")));
        assert!(confined_without_links(root, &root.join("Notes/new.md")));
        assert!(confined_without_links(root, &root.join("New/new.md")));

        assert!(!confined_without_links(root, Path::new("/etc/passwd")));
        assert!(!confined_without_links(root, root.parent().unwrap()));
        assert!(!confined_without_links(root, &root.join("../x.md")));
        assert!(!confined_without_links(root, &root.join("Notes/../../x")));
    }

    #[cfg(unix)]
    #[test]
    fn without_link_resolution_every_link_is_refused() {
        let vault = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let root = vault.path();
        std::fs::create_dir_all(root.join("Notes")).unwrap();
        std::fs::write(root.join("Notes/real.md"), "x").unwrap();
        let link = |to: &Path, at: &str| std::os::unix::fs::symlink(to, root.join(at)).unwrap();
        link(outside.path(), "Elsewhere");
        link(&outside.path().join("gone"), "Notes/dangling.md");
        // Even one that stays inside: nothing here can tell where it leads.
        link(&root.join("Notes/real.md"), "Notes/alias.md");

        for rel in ["Elsewhere/new.md", "Notes/dangling.md", "Notes/alias.md"] {
            assert!(!confined_without_links(root, &root.join(rel)), "{rel}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_link_is_followed_only_inside_the_vault() {
        let vault = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let root = vault.path();
        std::fs::create_dir_all(root.join("Notes")).unwrap();
        std::fs::write(root.join("Notes/real.md"), "x").unwrap();
        std::fs::write(outside.path().join("id_rsa"), "secret").unwrap();
        std::os::unix::fs::symlink(outside.path().join("id_rsa"), root.join("Notes/key.md"))
            .unwrap();
        std::os::unix::fs::symlink(outside.path(), root.join("Elsewhere")).unwrap();
        std::os::unix::fs::symlink(root.join("Notes/real.md"), root.join("Notes/alias.md"))
            .unwrap();
        std::os::unix::fs::symlink(root.join("Notes"), root.join("Linked")).unwrap();
        std::os::unix::fs::symlink(outside.path().join("gone"), root.join("Notes/dangling.md"))
            .unwrap();

        let under = |rel: &str| VaultPath::parse(rel).unwrap().under(root);
        assert!(under("Notes/key.md").is_err());
        assert!(
            under("Elsewhere/new.md").is_err(),
            "a write through a linked folder"
        );
        assert!(under("Notes/dangling.md").is_err());
        assert!(under("Notes/alias.md").is_ok());
        assert!(under("Linked/real.md").is_ok());
        assert!(under("Notes/new.md").is_ok());
        assert!(under("New folder/new.md").is_ok());
        assert!(is_link(&root.join("Notes/alias.md")));
        assert!(!is_link(&root.join("Notes/real.md")));
    }
}
