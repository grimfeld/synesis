//! A Dashboard's cards inside its page's Loro document (ADR 0035), kept as
//! a Board's nodes are (ADR 0009), in a keyed map ([`super::keyed`]): each
//! card's JSON under its id. Two Devices changing two different cards touch
//! two different keys and both win; two changing the same card fall to
//! Loro's per-key last-writer-wins, the whole card at once.
//!
//! The page id is not kept: it is always the document's own id.

use super::keyed::keyed_in;
use super::Sync;
use crate::dashboard::{Card, Dashboard};
use crate::Result;
use loro::LoroDoc;

const CARDS: &str = "dashboard";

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
        let items = cards
            .cards
            .iter()
            .map(|c| Ok((c.id.clone(), serde_json::to_string(c)?)))
            .collect::<Result<Vec<_>>>()?;
        let order: Vec<&str> = cards.cards.iter().map(|c| c.id.as_str()).collect();
        // Empty into empty stays empty: a Dashboard with no cards yet holds
        // nothing, and `dashboard_of` says so.
        let empty = cards.cards.is_empty() && cards.extra.is_empty();
        self.record_keyed(id, CARDS, &items, &order, &cards.extra, |held| {
            empty && !held.order
        })
    }
}

/// Read a Dashboard's cards out of a Loro document. Cards the order key
/// doesn't name (added on another Device) come after, so none is dropped.
fn cards_in(doc: &LoroDoc) -> Option<Dashboard> {
    let (items, extra) = keyed_in(doc, CARDS)?;
    let cards = items
        .into_iter()
        .filter_map(|(key, raw)| {
            let mut c: Card = serde_json::from_str(&raw).ok()?;
            c.id = key;
            Some(c)
        })
        .collect();
    Some(Dashboard {
        page: None,
        cards,
        extra,
    })
}
