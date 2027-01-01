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
//! The file holds its page's id, so when an older version of the app renamed
//! only the page, the two are paired again: at a scan, and before the file is
//! read or written.

use super::{move_file, write_atomic, Vault};
use crate::cloud;
use crate::dashboard::{self, Dashboard};
use crate::document::DocType;
use crate::index::DocSummary;
use crate::{Error, Result};
use std::fs;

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
            return Ok(Dashboard::for_page(id));
        }
        let text = fs::read_to_string(&abs)
            .map_err(|e| Error::Invalid(format!("dashboard: {rel} cannot be read: {e}")))?;
        Dashboard::parse(&text)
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
        if abs.exists() || self.pair_dashboard(&page)? {
            let readable = fs::read_to_string(&abs)
                .ok()
                .is_some_and(|t| Dashboard::parse(&t).is_ok());
            if !readable {
                return Err(Error::Invalid(format!(
                    "dashboard: {rel} cannot be read, so it is not written over"
                )));
            }
        }
        let mut cards = cards.clone();
        cards.page = Some(id.to_string());
        // What is written must read back: two cards with one id would not.
        let text = cards.to_json();
        Dashboard::parse(&text)?;
        write_atomic(&abs, &text)
    }

    /// Pair every Dashboard whose cards file is missing with the file that
    /// names it, left under the page's old name by an older version of the
    /// app that renamed only the page.
    pub(super) fn pair_dashboards(&mut self) -> Result<()> {
        for page in self.index.list(Some(DocType::Dashboard))? {
            let Ok(abs) = self.abs(&dashboard::cards_path(&page.path)) else {
                continue;
            };
            if !cloud::occupied(&abs) {
                // One Dashboard that cannot be paired never stops the scan.
                let _ = self.pair_dashboard(&page);
            }
        }
        Ok(())
    }

    /// Move beside `page` the cards file in its folder whose `page` is its
    /// id. Returns whether one moved. Only the page's folder is looked in: a rename
    /// leaves the file where it was.
    fn pair_dashboard(&mut self, page: &DocSummary) -> Result<bool> {
        let to = self.abs(&dashboard::cards_path(&page.path))?;
        let folder = page.path.rsplit_once('/').map(|(f, _)| f).unwrap_or("");
        let Some(dir) = to.parent() else {
            return Ok(false);
        };
        let Ok(entries) = fs::read_dir(dir) else {
            return Ok(false);
        };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let rel = match folder {
                "" => name.clone(),
                f => format!("{f}/{name}"),
            };
            if dashboard::page_path(&rel).is_none() {
                continue;
            }
            if !entry.file_type().is_ok_and(|t| t.is_file()) {
                continue;
            }
            let Ok(text) = fs::read_to_string(entry.path()) else {
                continue;
            };
            let Ok(found) = Dashboard::parse(&text) else {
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
