//! A keyed map inside a document's Loro document: each item's JSON under a
//! key of its own, beside the map's own keys. A Board's nodes and edges
//! (ADR 0009) and a Dashboard's cards (ADR 0035) are both kept this way, so
//! two Devices changing two different items touch two different keys and
//! both win, and two changing the same item fall to Loro's per-key
//! last-writer-wins, the whole item at once. A card's place has a key beside
//! its item's ([`place_key`]), so the two merge apart.

use super::Sync;
use crate::Result;
use loro::{LoroDoc, LoroValue};
use serde_json::{Map, Value};

/// The order the items were read in (a Board's z-index), so a file written
/// back keeps it. One key, because reordering is a whole-file act.
const ORDER: &str = "#order";
/// The file's top-level keys this version of the app doesn't know.
const EXTRA: &str = "#extra";
/// What a place's key starts with (a card's place, kept beside its item).
const PLACE: &str = "#place:";

/// The key an item's place is kept under. Never an item by itself: it is not
/// listed, and it stays when its item is deleted, for the item to find if it
/// comes back.
pub(super) fn place_key(item: &str) -> String {
    format!("{PLACE}{item}")
}

fn bookkeeping(key: &str) -> bool {
    key == ORDER || key == EXTRA || key.starts_with(PLACE)
}

/// What the map held before a record, for the caller's empty rule.
pub(super) struct Held {
    /// The map held nothing at all.
    pub empty: bool,
    /// The map held an order key.
    pub order: bool,
}

/// What a keyed map holds: each item's key and JSON, then the file's
/// unknown top-level keys.
pub(super) type Items = (Vec<(String, String)>, Map<String, Value>);

impl Sync {
    /// Fold `items` (key and JSON, an item's place among them) into the keyed map `name` of the document
    /// `id`. Only genuine differences are written, so an untouched item
    /// records no operation and another Device's change to it survives; a
    /// key the items no longer carry is deleted, which is what lets the
    /// deletion reach the others. The order key is written unless
    /// `skip_order` says so, and the extra key unless there are no extra
    /// keys and it was never written. Returns whether anything changed.
    pub(super) fn record_keyed(
        &mut self,
        id: &str,
        name: &str,
        items: &[(String, String)],
        order: &[&str],
        extra: &Map<String, Value>,
        skip_order: impl FnOnce(Held) -> bool,
    ) -> Result<bool> {
        let doc = self.doc(id);
        let map = doc.get_map(name);
        let current = match map.get_value() {
            LoroValue::Map(m) => m,
            _ => Default::default(),
        };
        let at = |key: &str| match current.get(key) {
            Some(LoroValue::String(s)) => Some(s.to_string()),
            _ => None,
        };
        let invalid = |e: loro::LoroError| crate::Error::Invalid(e.to_string());
        let mut changed = false;
        for (key, json) in items {
            if at(key).as_deref() != Some(json.as_str()) {
                map.insert(key, json.as_str()).map_err(invalid)?;
                changed = true;
            }
        }
        for key in current.keys() {
            if !bookkeeping(key) && !items.iter().any(|(k, _)| k == key) {
                map.delete(key).map_err(invalid)?;
                changed = true;
            }
        }
        let order = serde_json::to_string(order)?;
        let held = Held {
            empty: current.is_empty(),
            order: at(ORDER).is_some(),
        };
        if !skip_order(held) && at(ORDER).as_deref() != Some(order.as_str()) {
            map.insert(ORDER, order).map_err(invalid)?;
            changed = true;
        }
        let extra_json = serde_json::to_string(extra)?;
        if !(extra.is_empty() && at(EXTRA).is_none())
            && at(EXTRA).as_deref() != Some(extra_json.as_str())
        {
            map.insert(EXTRA, extra_json).map_err(invalid)?;
            changed = true;
        }
        if changed || self.to_retry(id) {
            self.persist(id, true)?;
        }
        Ok(changed)
    }
}

/// What the keyed map `name` of `doc` holds: its items in the order key's
/// order, then the ones it doesn't name (added on another Device) so none is
/// dropped, and the extra keys. `None` when the map is missing or empty.
///
/// Free-standing so it reads a fork as easily as the live document, which is
/// what makes a Board recoverable at a Version's frontier.
pub(super) fn keyed_in(doc: &LoroDoc, name: &str) -> Option<Items> {
    let m = match doc.get_map(name).get_value() {
        LoroValue::Map(m) => m,
        _ => return None,
    };
    if m.is_empty() {
        return None;
    }
    let str_at = |key: &str| match m.get(key) {
        Some(LoroValue::String(s)) => Some(s.to_string()),
        _ => None,
    };
    let order: Vec<String> = str_at(ORDER)
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    let rest = m.keys().filter(|k| !bookkeeping(k) && !order.contains(k));
    let items = order
        .iter()
        .chain(rest)
        .filter_map(|key| Some((key.clone(), str_at(key)?)))
        .collect();
    let extra = str_at(EXTRA)
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    Some((items, extra))
}
