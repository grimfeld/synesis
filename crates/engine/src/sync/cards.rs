//! A Dashboard's cards inside its page's Loro document (ADR 0035), kept as
//! a Board's nodes are (ADR 0009): a map keyed by card id, each value the
//! card's JSON. Two Devices changing two different cards touch two
//! different keys and both win; two changing the same card fall to Loro's
//! per-key last-writer-wins, the whole card at once, as a Board's node does.
//!
//! The page id is not kept: it is always the document's own id.

use super::Sync;
use crate::dashboard::{Card, Dashboard};
use crate::Result;
use loro::{LoroDoc, LoroValue};

const CARDS: &str = "dashboard";
/// The order cards were read in, so a file written back keeps it. One key,
/// as a Board's z-order is: reordering is a whole-Dashboard act.
const ORDER: &str = "#order";
/// Top-level keys of the cards file this version of the app doesn't know.
const EXTRA: &str = "#extra";

fn bookkeeping(key: &str) -> bool {
    key == ORDER || key == EXTRA
}

impl Sync {
    /// The cards this Device's CRDT holds for the Dashboard `id`, or `None`
    /// when it holds none.
    pub fn dashboard_of(&mut self, id: &str) -> Option<Dashboard> {
        if !self.known(id) {
            return None;
        }
        let mut d = cards_in(self.doc(id))?;
        d.page = Some(id.to_string());
        Some(d)
    }

    /// Fold the cards of the Dashboard `id` into the CRDT, card by card: an
    /// untouched card records nothing, so another Device's change to it
    /// survives, and a card no longer there is deleted. Returns whether
    /// anything changed.
    pub fn record_dashboard(&mut self, id: &str, cards: &Dashboard) -> Result<bool> {
        let doc = self.doc(id);
        let map = doc.get_map(CARDS);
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
        for c in &cards.cards {
            let json = serde_json::to_string(c)?;
            if at(&c.id).as_deref() != Some(json.as_str()) {
                map.insert(&c.id, json).map_err(invalid)?;
                changed = true;
            }
        }
        for key in current.keys() {
            if !bookkeeping(key) && !cards.cards.iter().any(|c| c.id == *key) {
                map.delete(key).map_err(invalid)?;
                changed = true;
            }
        }
        // Empty into empty stays empty: a Dashboard with no cards yet holds
        // nothing, and `dashboard_of` says so.
        let empty = cards.cards.is_empty() && cards.extra.is_empty();
        let order: Vec<&str> = cards.cards.iter().map(|c| c.id.as_str()).collect();
        let order = serde_json::to_string(&order)?;
        if !(empty && at(ORDER).is_none()) && at(ORDER).as_deref() != Some(order.as_str()) {
            map.insert(ORDER, order).map_err(invalid)?;
            changed = true;
        }
        let extra = serde_json::to_string(&cards.extra)?;
        if !(cards.extra.is_empty() && at(EXTRA).is_none())
            && at(EXTRA).as_deref() != Some(extra.as_str())
        {
            map.insert(EXTRA, extra).map_err(invalid)?;
            changed = true;
        }
        if changed || self.to_retry(id) {
            self.persist(id, true)?;
        }
        Ok(changed)
    }
}

/// Read a Dashboard's cards out of a Loro document. Cards the order key
/// doesn't name (added on another Device) come after, so none is dropped.
fn cards_in(doc: &LoroDoc) -> Option<Dashboard> {
    let m = match doc.get_map(CARDS).get_value() {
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
    let cards: Vec<Card> = order
        .iter()
        .chain(rest)
        .filter_map(|key| {
            let mut c: Card = serde_json::from_str(&str_at(key)?).ok()?;
            c.id = key.clone();
            Some(c)
        })
        .collect();
    let extra = str_at(EXTRA)
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    Some(Dashboard {
        page: None,
        cards,
        extra,
    })
}
