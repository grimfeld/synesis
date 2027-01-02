//! A Dashboard's cards inside its page's Loro document (ADR 0035), in a
//! keyed map ([`super::keyed`]). Each card has two keys: its content (kind,
//! title, choices, and the keys this version of the app doesn't know) under
//! its id, and its place (`x`, `y`, `w`, `h`) under `#place:<id>`. Moving a
//! card pushes others aside, so a place changes far more often than what it
//! belongs to: kept apart, neither ever overwrites another Device's change to
//! the other. Two Devices changing the same card's content, or the same
//! card's place, fall to Loro's per-key last-writer-wins, that half at once.
//!
//! A card is there while its content is. Removing one deletes the content
//! and leaves the place: on its own it shows nothing, so a card removed here
//! and moved elsewhere stays removed, and a card that comes back (Undo, or a
//! title another Device gave it) comes back where it was.
//!
//! The page id is not kept: it is always the document's own id.

use super::keyed::{keyed_in, place_key};
use super::Sync;
use crate::dashboard::{Card, Dashboard};
use crate::Result;
use loro::{LoroDoc, LoroValue};
use serde::{Deserialize, Serialize};
use serde_json::Value;

const CARDS: &str = "dashboard";

/// Where a card sits in the grid and its size, as its place key holds them.
/// The fields are [`Card`]'s own of the same names.
#[derive(Serialize, Deserialize)]
struct Place {
    x: i64,
    y: i64,
    w: i64,
    h: i64,
}

/// A card's JSON without its place, its keys in the order the file has them.
fn content_of(card: &Card) -> Result<String> {
    let mut content = serde_json::to_value(card)?;
    if let Value::Object(keys) = &mut content {
        keys.retain(|k, _| !matches!(k.as_str(), "x" | "y" | "w" | "h"));
    }
    Ok(content.to_string())
}

fn place_of(card: &Card) -> Result<String> {
    let &Card { x, y, w, h, .. } = card;
    Ok(serde_json::to_string(&Place { x, y, w, h })?)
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

    /// Fold the cards of the Dashboard `id` into the CRDT, content and place
    /// apart: what didn't change records nothing, so another Device's change
    /// to it survives, and a card no longer there is deleted. Returns whether
    /// anything changed.
    pub fn record_dashboard(&mut self, id: &str, cards: &Dashboard) -> Result<bool> {
        let mut items = Vec::with_capacity(cards.cards.len() * 2);
        for c in &cards.cards {
            items.push((c.id.clone(), content_of(c)?));
            items.push((place_key(&c.id), place_of(c)?));
        }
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
    let map = doc.get_map(CARDS);
    let place_at = |id: &str| -> Option<Place> {
        match map.get(&place_key(id))?.get_deep_value() {
            LoroValue::String(s) => serde_json::from_str(&s).ok(),
            _ => None,
        }
    };
    let cards = items
        .into_iter()
        .filter_map(|(key, raw)| {
            let mut c: Card = serde_json::from_str(&raw).ok()?;
            if let Some(p) = place_at(&key) {
                (c.x, c.y, c.w, c.h) = (p.x, p.y, p.w, p.h);
            }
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
