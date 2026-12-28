//! How far the sync has got (spec #299): the changes this Device's Rounds
//! carry, counted from the lists each side already sends, and how many of
//! them are done. Pure bookkeeping; the node feeds it (`p2p::Node`) and the
//! Pairing status reports its [`SyncProgress`].
//!
//! A change is one file to sync: one Device's version of a document, a
//! settings file, a picture or a Border. Each is counted once per Device
//! (the peer it travels with), and the totals are summed over all Devices.
//! A fetched change is done once it is merged here (a document: once the
//! merge queue has taken it in), or once the other Device has answered for
//! it. What a Round expected but did not carry is dropped when the Round
//! ends, and the sync is over, its counts gone, once every change counted
//! is done: every document that arrived is merged.

use std::collections::{HashMap, HashSet};

use serde::Serialize;

use crate::p2p::NodeId;

/// One change, by the version its list names.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub(crate) enum Change {
    /// A snapshot: Device folder, file name, modification time, size.
    Doc(String, String, i64, u64),
    /// A settings file: name and stamp.
    Config(String, i64),
    /// A Border: name, stamp and whether it is a deletion.
    Border(String, i64, bool),
    /// A picture, by its content hash.
    Picture([u8; 32]),
}

impl Change {
    /// Whether this is the snapshot of document `id` in Device folder `device`.
    fn is_doc(&self, device: &str, id: &str) -> bool {
        matches!(self, Change::Doc(d, name, ..) if d == device && name.strip_suffix(".loro") == Some(id))
    }
}

/// The counts the Pairing status reports while something is to sync.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
pub struct SyncProgress {
    /// Changes done, and changes in all.
    pub done: u64,
    pub total: u64,
    /// Bytes of pictures done, and in all.
    pub bytes_done: u64,
    pub bytes_total: u64,
}

/// What this Device counted with one Device.
#[derive(Debug, Default)]
struct Tally {
    /// Every change counted with it, with its bytes (pictures; else 0).
    expected: HashMap<Change, u64>,
    done: HashSet<Change>,
    /// Snapshots that landed and wait for the merge queue.
    merging: HashSet<Change>,
}

/// The sync's counts, per Device.
#[derive(Debug, Default)]
pub(crate) struct Progress {
    peers: HashMap<NodeId, Tally>,
}

impl Progress {
    /// The Round with `peer` is to carry `change` (`bytes` for a picture).
    /// A change already counted with it is not counted again.
    pub fn expect(&mut self, peer: &NodeId, change: Change, bytes: u64) {
        self.peers
            .entry(*peer)
            .or_default()
            .expected
            .entry(change)
            .or_insert(bytes);
    }

    /// `change` is done with `peer`: on disk here, or answered for by it.
    pub fn done(&mut self, peer: &NodeId, change: Change, bytes: u64) {
        let t = self.peers.entry(*peer).or_default();
        t.merging.remove(&change);
        t.expected.entry(change.clone()).or_insert(bytes);
        t.done.insert(change);
        self.tidy();
    }

    /// The snapshot `change` from `peer` landed: done once it is merged.
    pub fn landed(&mut self, peer: &NodeId, change: Change) {
        let t = self.peers.entry(*peer).or_default();
        t.expected.entry(change.clone()).or_insert(0);
        if !t.done.contains(&change) {
            t.merging.insert(change);
        }
    }

    /// The merge queue took in these documents (Device folder, id); with
    /// `everything`, a full comparison took in every file that arrived.
    pub fn merged<'a>(
        &mut self,
        docs: impl IntoIterator<Item = (&'a str, &'a str)>,
        everything: bool,
    ) {
        let docs: Vec<_> = docs.into_iter().collect();
        for t in self.peers.values_mut() {
            let merged: Vec<Change> = t
                .merging
                .iter()
                .filter(|c| everything || docs.iter().any(|(d, id)| c.is_doc(d, id)))
                .cloned()
                .collect();
            for c in merged {
                t.merging.remove(&c);
                t.done.insert(c);
            }
        }
        self.tidy();
    }

    /// The Round with `peer` ended, whether it carried everything or not:
    /// what it expected and did not carry is dropped.
    pub fn end(&mut self, peer: &NodeId) {
        if let Some(t) = self.peers.get_mut(peer) {
            let Tally {
                expected,
                done,
                merging,
            } = t;
            expected.retain(|c, _| done.contains(c) || merging.contains(c));
        }
        self.tidy();
    }

    /// Whether `peer` still owes this Device changes its Round was to
    /// carry: counted with it, neither done nor landed here. A Device that
    /// goes offline owing some leaves the sync paused (#313).
    pub fn owes(&self, peer: &NodeId) -> bool {
        self.peers.get(peer).is_some_and(|t| {
            t.expected
                .keys()
                .any(|c| !t.done.contains(c) && !t.merging.contains(c))
        })
    }

    /// The counts, summed over every Device, or `None` while there is
    /// nothing to sync.
    pub fn summary(&self) -> Option<SyncProgress> {
        let mut p = SyncProgress::default();
        for t in self.peers.values() {
            p.total += t.expected.len() as u64;
            p.done += t.done.len() as u64;
            p.bytes_total += t.expected.values().sum::<u64>();
            p.bytes_done += t.done.iter().map(|c| t.expected[c]).sum::<u64>();
        }
        (p.total > 0).then_some(p)
    }

    /// Once every change counted is done, the sync is over: its counts go,
    /// and the next change starts a sync of its own. A Round's changes are
    /// all counted from its lists before the first is done, so this is
    /// never before the Round has carried them.
    fn tidy(&mut self) {
        if self
            .peers
            .values()
            .all(|t| t.done.len() == t.expected.len())
        {
            self.peers.clear();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const A: NodeId = [1; 32];
    const B: NodeId = [2; 32];

    fn doc(name: &str) -> Change {
        Change::Doc("01DEV".into(), format!("{name}.loro"), 5, 10)
    }

    fn counts(p: &Progress) -> Option<(u64, u64, u64, u64)> {
        p.summary()
            .map(|s| (s.done, s.total, s.bytes_done, s.bytes_total))
    }

    #[test]
    fn a_round_with_nothing_to_carry_shows_nothing() {
        let mut p = Progress::default();
        p.end(&A);
        assert_eq!(counts(&p), None);
    }

    #[test]
    fn a_fetched_document_is_done_once_merged_not_once_it_lands() {
        let mut p = Progress::default();
        p.expect(&A, doc("D1"), 0);
        p.expect(&A, doc("D2"), 0);
        assert_eq!(counts(&p), Some((0, 2, 0, 0)));
        p.landed(&A, doc("D1"));
        assert_eq!(counts(&p), Some((0, 2, 0, 0)), "landed is not merged");
        p.merged([("01DEV", "D1")], false);
        assert_eq!(counts(&p), Some((1, 2, 0, 0)));
        // The other Device sent the second itself, in its own Round.
        p.done(&A, doc("D2"), 0);
        assert_eq!(counts(&p), None, "the sync is over");
    }

    #[test]
    fn pictures_count_their_bytes() {
        let mut p = Progress::default();
        p.expect(&A, Change::Picture([7; 32]), 3_000_000);
        p.expect(&A, Change::Picture([8; 32]), 1_000_000);
        p.expect(&A, Change::Config("skin.json".into(), 4), 0);
        assert_eq!(counts(&p), Some((0, 3, 0, 4_000_000)));
        p.done(&A, Change::Picture([7; 32]), 3_000_000);
        assert_eq!(counts(&p), Some((1, 3, 3_000_000, 4_000_000)));
        p.done(&A, Change::Picture([8; 32]), 1_000_000);
        assert_eq!(counts(&p), Some((2, 3, 4_000_000, 4_000_000)));
    }

    #[test]
    fn each_change_is_counted_once_per_device_and_summed_over_devices() {
        let mut p = Progress::default();
        p.expect(&A, doc("D1"), 0);
        p.expect(&A, doc("D1"), 0);
        // The same version through another Device is another change.
        p.expect(&B, doc("D1"), 0);
        assert_eq!(counts(&p), Some((0, 2, 0, 0)));
    }

    #[test]
    fn what_a_round_did_not_carry_is_settled_when_it_ends() {
        let mut p = Progress::default();
        p.expect(&A, doc("D1"), 0);
        p.expect(&A, doc("D2"), 0);
        p.expect(&B, doc("D3"), 0);
        p.done(&A, doc("D1"), 0);
        // D2 never came (the other Device no longer had it).
        assert_eq!(counts(&p), Some((1, 3, 0, 0)));
        p.end(&A);
        assert_eq!(counts(&p), Some((1, 2, 0, 0)), "B's Round still runs");
        p.done(&B, doc("D3"), 0);
        assert_eq!(counts(&p), None);
    }

    #[test]
    fn the_sync_lasts_until_what_arrived_is_merged() {
        let mut p = Progress::default();
        p.expect(&A, doc("D1"), 0);
        p.landed(&A, doc("D1"));
        p.end(&A);
        assert_eq!(counts(&p), Some((0, 1, 0, 0)));
        p.merged([], true);
        assert_eq!(counts(&p), None);
    }

    #[test]
    fn a_device_whose_documents_wait_to_merge_keeps_the_sync_open_for_another() {
        let mut p = Progress::default();
        p.expect(&A, doc("D1"), 0);
        p.landed(&A, doc("D1"));
        p.end(&A);
        // B's lists arrive late: the total grows, nothing goes back.
        p.expect(&B, doc("D2"), 0);
        assert_eq!(counts(&p), Some((0, 2, 0, 0)));
        p.merged([("01DEV", "D1")], false);
        assert_eq!(counts(&p), Some((1, 2, 0, 0)));
        p.done(&B, doc("D2"), 0);
        assert_eq!(counts(&p), None);
        // The next change is a sync of its own.
        p.expect(&A, doc("D3"), 0);
        assert_eq!(counts(&p), Some((0, 1, 0, 0)));
    }

    #[test]
    fn a_device_owes_what_it_was_to_carry_and_has_neither_done_nor_landed() {
        let mut p = Progress::default();
        assert!(!p.owes(&A), "nothing counted, nothing owed");
        p.expect(&A, doc("D1"), 0);
        p.expect(&A, doc("D2"), 0);
        p.expect(&B, doc("D3"), 0);
        assert!(p.owes(&A));
        p.done(&A, doc("D1"), 0);
        p.landed(&A, doc("D2"));
        // D2 is here, waiting for the merge queue: A owes nothing more.
        assert!(!p.owes(&A));
        assert!(p.owes(&B));
    }

    #[test]
    fn a_change_that_lands_unannounced_is_counted_as_well() {
        let mut p = Progress::default();
        p.expect(&A, doc("D1"), 0);
        p.done(&A, Change::Border("Places/x.geojson".into(), 3, false), 0);
        assert_eq!(counts(&p), Some((1, 2, 0, 0)));
    }
}
