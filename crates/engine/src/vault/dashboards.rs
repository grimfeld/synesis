//! A Dashboard's cards file, as the Vault keeps it (ADR 0035).
//!
//! The file is `<name>.dashboard.json` beside the page `<name>.md`
//! ([`crate::dashboard`]). It goes wherever the page goes: made with it
//! ([`Vault::create_in`]), moved with it (`move_files`, the one place every
//! change of path passes), deleted with it (`remove`, and a delete landing
//! from another Device). It is read and written here, and never written over
//! when it cannot be read: a file this version of the app doesn't understand
//! may hold a newer version's cards.
//!
//! The cards also live in the page's Loro document, card by card and each
//! card's place apart from its content (`Sync::record_dashboard`), so two
//! Devices changing two different cards, or one moving the card the other
//! retitles, both keep their change: every read, write, scan and outside edit is
//! recorded there, and a merge writes the merged cards back to the file.
//!
//! The file holds its page's id, so when an older version of the app renamed
//! only the page, the two are paired again: at a scan, and before the file is
//! read or written.

use super::{move_file, mtime_of, or_unsaved, write_atomic, Vault};
use crate::cloud;
use crate::dashboard::{self, Dashboard};
use crate::document::DocType;
use crate::index::DocSummary;
use crate::{Error, Result};
use std::fs;
use std::path::Path;

impl Vault {
    /// The cards of the Dashboard `id`: its file's, or none yet when it has
    /// no file. A file that cannot be read is an error, left as it is.
    pub fn read_dashboard(&mut self, id: &str) -> Result<Dashboard> {
        let page = self.dashboard_page(id)?;
        let rel = dashboard::cards_path(&page.path);
        let abs = self.abs(&rel)?;
        if cloud::is_evicted(&abs) {
            return Err(cloud::downloading(&abs));
        }
        if !abs.exists() && !self.pair_dashboard(&page)? {
            // No file: the CRDT may hold cards another Device made, not yet
            // written here.
            let held = self.sync.as_mut().and_then(|s| s.dashboard_of(id));
            return Ok(held.unwrap_or_else(|| Dashboard::for_page(id)));
        }
        let text = fs::read_to_string(&abs)
            .map_err(|e| Error::Invalid(format!("dashboard: {rel} cannot be read: {e}")))?;
        let parsed = Dashboard::parse(&text)?;
        Ok(self.fold_cards(id, &rel, &parsed)?.1)
    }

    /// Replace the cards of the Dashboard `id`, writing its file. The
    /// `page` written is always `id`, and every key the caller passes
    /// through, known or not, is written as it came. Refused, writing
    /// nothing, when the file already there cannot be read.
    pub fn write_dashboard(&mut self, id: &str, cards: &Dashboard) -> Result<()> {
        let page = self.dashboard_page(id)?;
        let rel = dashboard::cards_path(&page.path);
        let abs = self.abs(&rel)?;
        if cloud::is_evicted(&abs) {
            return Err(cloud::downloading(&abs));
        }
        if (abs.exists() || self.pair_dashboard(&page)?) && read_cards(&abs).is_none() {
            return Err(Error::Invalid(format!(
                "dashboard: {rel} cannot be read, so it is not written over"
            )));
        }
        let mut cards = cards.clone();
        cards.page = Some(id.to_string());
        // What is written must read back: two cards with one id would not.
        let text = cards.to_json();
        Dashboard::parse(&text)?;
        if let Some(sync) = self.sync.as_mut() {
            or_unsaved(&rel, sync.record_dashboard(id, &cards))?;
        }
        write_atomic(&abs, &text)
    }

    /// The Dashboards with a card set to the page `id` ([`Dashboard::is_about`]),
    /// by title. Read from each cards file on every ask: the files are never
    /// indexed, and cards hold ids, so a rename of the page or of a
    /// Dashboard changes nothing, and a deleted one is simply not there. A
    /// file that cannot be read, or that iCloud has evicted, leaves its
    /// Dashboard out rather than failing the page that asks.
    pub fn dashboards_about(&self, id: &str) -> Result<Vec<DocSummary>> {
        if self.index.get(id)?.is_none() {
            return Ok(vec![]);
        }
        let mut out = Vec::new();
        for page in self.index.list(Some(DocType::Dashboard))? {
            let Ok(abs) = self.abs(&dashboard::cards_path(&page.path)) else {
                continue;
            };
            if cloud::is_evicted(&abs) {
                continue;
            }
            if read_cards(&abs).is_some_and(|d| d.is_about(id)) {
                out.push(page);
            }
        }
        out.sort_by(|a, b| crate::index::natural_cmp(&a.title, &b.title));
        Ok(out)
    }

    /// Fold an outside edit of a cards file into its Dashboard (the
    /// watcher's half of `read_dashboard`), card by card. Returns the page
    /// when its cards changed; `None` for a file that pairs with no
    /// Dashboard, one that cannot be read (left as it is), or the echo of
    /// this app's own write.
    pub fn fold_dashboard_file(&mut self, rel: &str) -> Result<Option<DocSummary>> {
        let Some(md) = dashboard::page_path(rel) else {
            return Ok(None);
        };
        let Some(page) = self.index.get_by_path(&md)? else {
            return Ok(None);
        };
        if page.doc_type != DocType::Dashboard {
            return Ok(None);
        }
        let Ok(abs) = self.abs(rel) else {
            return Ok(None);
        };
        if crate::vault_path::is_link(&abs) || cloud::is_evicted(&abs) {
            return Ok(None);
        }
        let Some(parsed) = read_cards(&abs) else {
            return Ok(None);
        };
        let (changed, _) = self.fold_cards(&page.id, rel, &parsed)?;
        Ok(changed.then_some(page))
    }

    /// Write the merged cards of the Dashboard `id` to its file once another
    /// Device's snapshots are in, so the file follows the page to this
    /// Device. A file that cannot be read, or that iCloud has evicted, is
    /// never written over: the cards wait in the CRDT. Returns the page when
    /// its file was written.
    pub(super) fn land_cards(&mut self, id: &str) -> Result<Option<DocSummary>> {
        let Some(page) = self.index.get(id)? else {
            return Ok(None);
        };
        if page.doc_type != DocType::Dashboard {
            return Ok(None);
        }
        let Some(merged) = self.sync.as_mut().and_then(|s| s.dashboard_of(id)) else {
            return Ok(None);
        };
        let rel = dashboard::cards_path(&page.path);
        let abs = self.abs(&rel)?;
        if cloud::is_evicted(&abs) {
            return Ok(None);
        }
        if abs.exists() || self.pair_dashboard(&page)? {
            match read_cards(&abs) {
                Some(on_disk) if !same_cards(&on_disk, &merged) => {}
                _ => return Ok(None),
            }
        }
        write_atomic(&abs, &merged.to_json())?;
        Ok(Some(page))
    }

    /// Fold `parsed`, the cards file of the Dashboard `id` at `rel`, into the
    /// CRDT, and write the merge back when it holds more. Returns whether the
    /// CRDT changed, and the merged cards.
    fn fold_cards(&mut self, id: &str, rel: &str, parsed: &Dashboard) -> Result<(bool, Dashboard)> {
        let abs = self.abs(rel)?;
        let Some(sync) = self.sync.as_mut() else {
            return Ok((true, parsed.clone()));
        };
        let before = sync.dashboard_of(id);
        // A file older than another Device's snapshot, holding other cards,
        // is a stale copy the cloud has not replaced yet (iCloud bringing
        // back what it evicted): the merge replaces it, as a document's
        // text does (`index_file`).
        let stale =
            !sync.awaits_import(id) && sync.remote_mtime(id).is_some_and(|m| m > mtime_of(&abs));
        if let Some(merged) = before.as_ref().filter(|b| stale && !same_cards(b, parsed)) {
            write_atomic(&abs, &merged.to_json())?;
            return Ok((false, merged.clone()));
        }
        let changed = or_unsaved(rel, sync.record_dashboard(id, parsed))?
            .unwrap_or_else(|| !before.is_some_and(|b| same_cards(&b, parsed)));
        let Some(merged) = sync.dashboard_of(id) else {
            return Ok((changed, parsed.clone()));
        };
        if !same_cards(&merged, parsed) {
            write_atomic(&abs, &merged.to_json())?;
        }
        Ok((changed, merged))
    }

    /// Pair every Dashboard whose cards file is missing with the file that
    /// names it, left under the page's old name by an older version of the
    /// app that renamed only the page, and record each readable file.
    pub(super) fn pair_dashboards(&mut self) -> Result<()> {
        for page in self.index.list(Some(DocType::Dashboard))? {
            let rel = dashboard::cards_path(&page.path);
            let Ok(abs) = self.abs(&rel) else {
                continue;
            };
            if !cloud::occupied(&abs) {
                // One Dashboard that cannot be paired never stops the scan.
                let _ = self.pair_dashboard(&page);
            }
            // An edit made while the app was closed is folded in, card by
            // card, and an older copy iCloud brought back is replaced, as
            // the watcher and `read_dashboard` do; a file that cannot be
            // read is left to say so when opened.
            if cloud::is_evicted(&abs) {
                continue;
            }
            // A file that cannot be written back never stops the scan.
            if let Some(parsed) = read_cards(&abs) {
                match self.fold_cards(&page.id, &rel, &parsed) {
                    Err(Error::Io(e)) => eprintln!("could not write {rel}: {e}"),
                    done => {
                        done?;
                    }
                }
            }
        }
        Ok(())
    }

    /// Move beside `page` the cards file in its folder whose `page` is its
    /// id. Returns whether one moved. Only the page's folder is looked in: a
    /// rename leaves the file where it was.
    fn pair_dashboard(&mut self, page: &DocSummary) -> Result<bool> {
        let to = self.abs(&dashboard::cards_path(&page.path))?;
        let Some(dir) = to.parent() else {
            return Ok(false);
        };
        let Ok(entries) = fs::read_dir(dir) else {
            return Ok(false);
        };
        for entry in entries.flatten() {
            if !entry
                .file_name()
                .to_string_lossy()
                .ends_with(dashboard::SUFFIX)
            {
                continue;
            }
            if !entry.file_type().is_ok_and(|t| t.is_file()) {
                continue;
            }
            let Some(found) = read_cards(&entry.path()) else {
                continue;
            };
            if found.page.as_deref() == Some(page.id.as_str()) {
                move_file(&entry.path(), &to)?;
                return Ok(true);
            }
        }
        Ok(false)
    }

    /// The page of the Dashboard `id`; an error for any other document.
    fn dashboard_page(&self, id: &str) -> Result<DocSummary> {
        let page = self
            .index
            .get(id)?
            .ok_or_else(|| Error::NotFound(id.into()))?;
        if page.doc_type != DocType::Dashboard {
            return Err(Error::Invalid(format!("{} is not a Dashboard", page.path)));
        }
        Ok(page)
    }
}

/// The cards file at `abs`, or `None` when it is missing or cannot be read.
fn read_cards(abs: &Path) -> Option<Dashboard> {
    Dashboard::parse(&fs::read_to_string(abs).ok()?).ok()
}

/// Whether two cards files hold the same cards and keys; the page id is the
/// page's own whatever a file says.
fn same_cards(a: &Dashboard, b: &Dashboard) -> bool {
    a.cards == b.cards && a.extra == b.extra
}
