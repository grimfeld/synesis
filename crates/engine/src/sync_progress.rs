//! How far the sync has got (spec #299): the changes this Device's Rounds
//! carry, and the other Devices' Rounds with it (#311), both ways, counted
//! from the lists each side already sends, and how many of them are done.
//! Pure bookkeeping; the node feeds it (`p2p::Node`) and the Pairing status
//! reports its [`SyncProgress`].
//!
//! A change is one file to sync: one Device's version of a document, a
//! settings file, a picture or a Border. Each is counted once per Device
//! (the peer it travels with), and the totals are summed over all Devices.
//! A fetched change is done once it is merged here (a document: once the
//! merge queue has taken it in), or once the other Device has answered for
//! it; a sent change, once the other Device has answered for it. What a
//! Round expected but did not carry is dropped when the Round ends (the
//! other Device's Round: when its next Round's lists come, or it goes),
//! and the sync is over, its counts gone, once every change counted is
//! done: every document that arrived is merged.
//!
//! The counts follow what the node delivers (#298). One version of a
//! document travels at a time, and one that waits is still to do. A newer
//! save goes in its place, so a version listed and never sent leaves the
//! count once a newer one crossed. A version refused as older than the one
//! here leaves it too, and the newer one, now owed to the Device that sent
//! it, takes its place.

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
    /// Whether this is a version of the file `other` is a version of, saved
    /// no later.
    fn replaced_by(&self, other: &Change) -> bool {
        match (self, other) {
            (Change::Doc(d, n, t, _), Change::Doc(d2, n2, t2, _)) => {
                self != other && d == d2 && n == n2 && t <= t2
            }
            _ => false,
        }
    }

    /// The document this snapshot is of (Device folder, id), if it is one.
    fn doc(&self) -> Option<(&str, &str)> {
        match self {
            Change::Doc(d, name, ..) => Some((d.as_str(), name.strip_suffix(".loro")?)),
            _ => None,
        }
    }
}

/// The snapshots that had landed when the merge queue took a batch
/// ([`Progress::landed_so_far`]).
#[derive(Debug, Default)]
pub struct Landed(Vec<(NodeId, Change)>);

/// The counts the Pairing status reports while something is to sync.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
pub struct SyncProgress {
    /// Which sync these counts are of: another number, another sync. One
    /// may follow the last with nothing read between them.
    pub sync: u64,
    /// Changes done, and changes in all.
    pub done: u64,
    pub total: u64,
    /// Bytes of pictures done, and in all.
    pub bytes_done: u64,
    pub bytes_total: u64,
}

/// The lists a Round sends, the documents' first.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum List {
    Docs,
    Configs,
    Pictures,
    Borders,
}

/// What this Device counted with one Device.
#[derive(Debug, Default)]
struct Tally {
    /// Every change counted with it, with its bytes (pictures; else 0).
    expected: HashMap<Change, u64>,
    done: HashSet<Change>,
    /// Snapshots that landed and wait for the merge queue.
    merging: HashSet<Change>,
    /// What this Device's Round with it is to carry, while it runs.
    ours: HashSet<Change>,
    /// What its Round with this Device is to carry, as worked out from the
    /// lists it sent (#311), until its next Round's lists come.
    theirs: HashSet<Change>,
    /// What it is owed because this Device refused an older version from it,
    /// until this Device's next Round, which sends it.
    owed: HashSet<Change>,
    /// The versions counted of each snapshot file, by Device folder and
    /// name.
    versions: HashMap<(String, String), Vec<Change>>,
    /// The lists its Round has still to send: a Device on v0.0.29 sends
    /// them one after another, each just before its files, so its Round
    /// may still add changes once everything counted so far is done.
    lists_due: Vec<List>,
}

impl Tally {
    /// Count `change`, once.
    fn count(&mut self, change: &Change, bytes: u64) {
        if self.expected.contains_key(change) {
            return;
        }
        self.expected.insert(change.clone(), bytes);
        if let Change::Doc(device, name, ..) = change {
            let file = (device.clone(), name.clone());
            self.versions.entry(file).or_default().push(change.clone());
        }
    }

    /// Stop counting `change`: it is not to cross any more. One that did
    /// still counts.
    fn drop_undone(&mut self, change: &Change) {
        if self.done.contains(change) || self.merging.contains(change) {
            return;
        }
        self.expected.remove(change);
        self.ours.remove(change);
        self.theirs.remove(change);
        self.owed.remove(change);
    }

    /// `change` crossed: the versions it replaced, which waited for their
    /// turn or were listed before it was saved, are not to cross any more.
    fn crossed(&mut self, change: &Change) {
        self.owed.remove(change);
        let Change::Doc(device, name, ..) = change else {
            return;
        };
        let file = (device.clone(), name.clone());
        let versions = self.versions.get(&file).cloned().unwrap_or_default();
        for older in versions.iter().filter(|v| v.replaced_by(change)) {
            self.drop_undone(older);
        }
        if let Some(v) = self.versions.get_mut(&file) {
            v.retain(|c| self.expected.contains_key(c));
        }
    }

    /// Drop what is expected and neither done, merging, nor still to come
    /// in a Round that runs.
    fn settle(&mut self) {
        let Tally {
            expected,
            done,
            merging,
            ours,
            theirs,
            owed,
            ..
        } = self;
        expected.retain(|c, _| {
            done.contains(c)
                || merging.contains(c)
                || ours.contains(c)
                || theirs.contains(c)
                || owed.contains(c)
        });
        self.versions.retain(|_, versions| {
            versions.retain(|c| self.expected.contains_key(c));
            !versions.is_empty()
        });
    }
}

/// The sync's counts, per Device.
#[derive(Debug, Default)]
pub(crate) struct Progress {
    peers: HashMap<NodeId, Tally>,
    /// Counted up each time a sync is over ([`SyncProgress::sync`]).
    sync: u64,
}

impl Progress {
    /// The Round with `peer` is to carry `change` (`bytes` for a picture).
    /// A change already counted with it is not counted again.
    pub fn expect(&mut self, peer: &NodeId, change: Change, bytes: u64) {
        let t = self.peers.entry(*peer).or_default();
        t.count(&change, bytes);
        t.ours.insert(change);
    }

    /// `peer`'s own Round is to carry `change`, to or from this Device, as
    /// its lists show (#311). The same change counted by this Device's
    /// Round is still one change.
    pub fn expect_theirs(&mut self, peer: &NodeId, change: Change, bytes: u64) {
        let t = self.peers.entry(*peer).or_default();
        t.count(&change, bytes);
        t.theirs.insert(change);
    }

    /// `peer`'s Round sent its list of `list`, which shows these changes
    /// to carry with this Device. The documents' list is the first of
    /// every Round: the last one is over, but what this one names again
    /// is not dropped with it, so the sync goes on rather than starting
    /// again from nothing.
    pub fn their_list(
        &mut self,
        peer: &NodeId,
        list: List,
        changes: impl IntoIterator<Item = (Change, u64)>,
    ) {
        let changes: Vec<(Change, u64)> = changes.into_iter().collect();
        if list == List::Docs {
            if let Some(t) = self.peers.get_mut(peer) {
                t.theirs = changes
                    .iter()
                    .filter(|(c, _)| t.expected.contains_key(c))
                    .map(|(c, _)| c.clone())
                    .collect();
                t.lists_due.clear();
                t.settle();
            }
            self.tidy();
        }
        for (c, bytes) in changes {
            self.expect_theirs(peer, c, bytes);
        }
        let t = self.peers.entry(*peer).or_default();
        if list == List::Docs {
            t.lists_due = vec![List::Configs, List::Pictures, List::Borders];
        } else {
            t.lists_due.retain(|l| *l != list);
        }
        self.tidy();
    }

    /// `peer`'s Round is over: its next Round's lists came, or its
    /// connection closed. What it was to carry and did not is dropped.
    pub fn their_round(&mut self, peer: &NodeId) {
        if let Some(t) = self.peers.get_mut(peer) {
            t.theirs.clear();
            t.lists_due.clear();
            t.settle();
        }
        self.tidy();
    }

    /// `change` is done with `peer`: on disk here, or answered for by it.
    pub fn done(&mut self, peer: &NodeId, change: Change, bytes: u64) {
        let t = self.peers.entry(*peer).or_default();
        t.merging.remove(&change);
        t.count(&change, bytes);
        t.crossed(&change);
        t.done.insert(change);
        self.tidy();
    }

    /// The snapshot `change` from `peer` landed: done once it is merged.
    pub fn landed(&mut self, peer: &NodeId, change: Change) {
        let t = self.peers.entry(*peer).or_default();
        t.count(&change, 0);
        t.crossed(&change);
        if !t.done.contains(&change) {
            t.merging.insert(change);
        }
    }

    /// The snapshot `change` from `peer` was refused, being older than the
    /// one here: it is not to come any more. `newer`, the one here, is to go
    /// to `peer`, again if it had: what `peer` holds is the older one.
    pub fn refused(&mut self, peer: &NodeId, change: Change, newer: Option<Change>) {
        let t = self.peers.entry(*peer).or_default();
        t.drop_undone(&change);
        if let Some(newer) = newer {
            t.count(&newer, 0);
            t.done.remove(&newer);
            // Nor does merging it here send it there.
            t.merging.remove(&newer);
            t.owed.insert(newer);
        }
        self.tidy();
    }

    /// This Device's Round with `peer` starts: it carries what `peer` is
    /// owed. What is refused from now on waits for the next one.
    pub fn start(&mut self, peer: &NodeId) {
        if let Some(t) = self.peers.get_mut(peer) {
            let owed = std::mem::take(&mut t.owed);
            t.ours.extend(owed);
        }
    }

    /// `peer` went offline or was removed: what was refused from it is
    /// forgotten.
    pub fn forget_owed(&mut self, peer: &NodeId) {
        if let Some(t) = self.peers.get_mut(peer) {
            t.owed.clear();
            t.settle();
        }
        self.tidy();
    }

    /// `peer` was removed: nothing more is to sync with it, and nothing it
    /// counted is waited for.
    pub fn forget(&mut self, peer: &NodeId) {
        self.peers.remove(peer);
        self.tidy();
    }

    /// The snapshots that landed and wait for the merge queue. One that
    /// lands later may miss the batch that is about to be merged.
    pub fn landed_so_far(&self) -> Landed {
        let waiting = |(n, t): (&NodeId, &Tally)| {
            t.merging
                .iter()
                .map(|c| (*n, c.clone()))
                .collect::<Vec<_>>()
        };
        Landed(self.peers.iter().flat_map(waiting).collect())
    }

    /// The merge queue took in these documents (Device folder, id); with
    /// `everything`, a full comparison took in every file that arrived.
    /// `landed` is what had landed when it took the batch: a file that
    /// landed since, a newer version of a document in it too, is merged by
    /// the next one.
    pub fn merged<'a>(
        &mut self,
        landed: &Landed,
        docs: impl IntoIterator<Item = (&'a str, &'a str)>,
        everything: bool,
    ) {
        let docs: HashSet<(&str, &str)> = docs.into_iter().collect();
        for (peer, c) in &landed.0 {
            if !everything && !c.doc().is_some_and(|d| docs.contains(&d)) {
                continue;
            }
            if let Some(t) = self.peers.get_mut(peer) {
                if t.merging.remove(c) {
                    t.done.insert(c.clone());
                }
            }
        }
        self.tidy();
    }

    /// This Device's Round with `peer` ended, whether it carried
    /// everything or not: what it expected and did not carry is dropped,
    /// unless `peer`'s own Round may still carry it.
    pub fn end(&mut self, peer: &NodeId) {
        if let Some(t) = self.peers.get_mut(peer) {
            t.ours.clear();
            t.settle();
        }
        self.tidy();
    }

    /// Whether changes with `peer` are still to cross, either Device's
    /// Round's: counted with it, neither done nor landed here. A Device
    /// that goes offline with some leaves the sync paused (#313).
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
        // Sizes come from other Devices' lists: added up saturating, so
        // huge ones cannot overflow.
        let sum = |a: u64, b: u64| a.saturating_add(b);
        let mut p = SyncProgress {
            sync: self.sync,
            ..Default::default()
        };
        for t in self.peers.values() {
            p.total += t.expected.len() as u64;
            p.done += t.done.len() as u64;
            p.bytes_total = sum(p.bytes_total, t.expected.values().copied().fold(0, sum));
            let done = t.done.iter().map(|c| t.expected[c]).fold(0, sum);
            p.bytes_done = sum(p.bytes_done, done);
        }
        (p.total > 0).then_some(p)
    }

    /// Once every change counted is done, the sync is over: its counts go,
    /// and the next change starts a sync of its own. A Round's changes are
    /// all counted from its lists before the first is done, so this is
    /// never before the Round has carried them; nor while another Device's
    /// Round has lists still to send (it ends when its next Round's first
    /// list comes, or its connection closes).
    fn tidy(&mut self) {
        if self
            .peers
            .values()
            .all(|t| t.lists_due.is_empty() && t.done.len() == t.expected.len())
        {
            self.peers.clear();
            self.sync += 1;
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

    /// A batch of the merge queue that takes in what has landed by now.
    fn merge<'a>(
        p: &mut Progress,
        docs: impl IntoIterator<Item = (&'a str, &'a str)>,
        everything: bool,
    ) {
        let landed = p.landed_so_far();
        p.merged(&landed, docs, everything);
    }

    #[test]
    fn a_batch_counts_only_what_had_landed_when_it_was_taken() {
        let mut p = Progress::default();
        let saved_at = |t| Change::Doc("01DEV".into(), "D1.loro".into(), t, 10);
        p.expect(&A, saved_at(5), 0);
        p.expect(&A, doc("D2"), 0);
        p.landed(&A, saved_at(5));
        let batch = p.landed_so_far();
        // While it is merged, a newer version of its document lands, and
        // another document: both wait for the next batch.
        p.expect(&A, saved_at(6), 0);
        p.landed(&A, saved_at(6));
        p.landed(&A, doc("D2"));
        p.merged(&batch, [("01DEV", "D1")], false);
        assert_eq!(counts(&p), Some((1, 3, 0, 0)), "one version was in it");
        // The same for a full comparison.
        p.merged(&batch, [], true);
        assert_eq!(counts(&p), Some((1, 3, 0, 0)), "it was before them");
        merge(&mut p, [], true);
        assert_eq!(counts(&p), None);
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
        merge(&mut p, [("01DEV", "D1")], false);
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
    fn sizes_too_big_to_add_up_do_not_overflow_the_counts() {
        let mut p = Progress::default();
        p.expect(&A, Change::Picture([7; 32]), u64::MAX);
        p.expect(&B, Change::Picture([8; 32]), u64::MAX);
        p.done(&A, Change::Picture([7; 32]), u64::MAX);
        assert_eq!(counts(&p), Some((1, 2, u64::MAX, u64::MAX)));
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
        merge(&mut p, [], true);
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
        merge(&mut p, [("01DEV", "D1")], false);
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
    fn what_the_other_device_sends_outlives_this_devices_round() {
        let mut p = Progress::default();
        // The other Device's Round is to send D1 and D2 here, and fetch D3.
        p.expect_theirs(&A, doc("D1"), 0);
        p.expect_theirs(&A, doc("D2"), 0);
        p.expect_theirs(&A, doc("D3"), 0);
        // This Device's own Round also fetches D1: the same change, once.
        p.expect(&A, doc("D1"), 0);
        assert_eq!(counts(&p), Some((0, 3, 0, 0)));
        p.done(&A, doc("D3"), 0);
        // This Device's Round ends first: theirs still carries D1 and D2.
        p.end(&A);
        assert_eq!(counts(&p), Some((1, 3, 0, 0)));
        p.landed(&A, doc("D1"));
        // Their next Round's lists come: D2 never came, it is settled.
        p.their_round(&A);
        assert_eq!(counts(&p), Some((1, 2, 0, 0)));
        merge(&mut p, [("01DEV", "D1")], false);
        assert_eq!(counts(&p), None, "the sync is over");
    }

    #[test]
    fn what_this_devices_round_expects_outlives_the_others_round() {
        let mut p = Progress::default();
        p.expect(&A, doc("D1"), 0);
        p.expect_theirs(&A, doc("D2"), 0);
        p.their_round(&A);
        assert_eq!(counts(&p), Some((0, 1, 0, 0)), "this Round still runs");
        p.end(&A);
        assert_eq!(counts(&p), None);
    }

    /// F4: a Device on v0.0.29 sends its lists one after another, each just
    /// before its files. Once the first list's documents are done, its
    /// Round may still send lists: the sync goes on, it does not end and
    /// start again with the next list.
    #[test]
    fn a_device_whose_lists_come_one_after_another_is_one_sync() {
        let mut p = Progress::default();
        p.their_list(&A, List::Docs, [(doc("D1"), 0), (doc("D2"), 0)]);
        p.done(&A, doc("D1"), 0);
        assert_eq!(counts(&p), Some((1, 2, 0, 0)));
        p.done(&A, doc("D2"), 0);
        assert_eq!(counts(&p), Some((2, 2, 0, 0)), "its next list may come");
        let skin = Change::Config("skin.json".into(), 4);
        p.their_list(&A, List::Configs, [(skin.clone(), 0)]);
        assert_eq!(counts(&p), Some((2, 3, 0, 0)));
        p.done(&A, skin, 0);
        assert_eq!(counts(&p), Some((3, 3, 0, 0)), "two lists still to come");
        p.their_list(&A, List::Pictures, []);
        assert_eq!(counts(&p), Some((3, 3, 0, 0)), "one list still to come");
        p.their_list(&A, List::Borders, []);
        assert_eq!(counts(&p), None, "every list came, everything done");
    }

    #[test]
    fn a_device_whose_round_stops_before_its_last_list_ends_the_sync_when_it_goes() {
        let mut p = Progress::default();
        p.their_list(&A, List::Docs, [(doc("D1"), 0)]);
        p.done(&A, doc("D1"), 0);
        assert_eq!(counts(&p), Some((1, 1, 0, 0)));
        // Its connection closes.
        p.their_round(&A);
        assert_eq!(counts(&p), None);
    }

    #[test]
    fn a_devices_next_round_ends_its_last_one_and_starts_a_sync_of_its_own() {
        let mut p = Progress::default();
        p.their_list(&A, List::Docs, [(doc("D1"), 0)]);
        p.done(&A, doc("D1"), 0);
        assert_eq!(counts(&p), Some((1, 1, 0, 0)));
        let first = p.summary().unwrap().sync;
        p.their_list(&A, List::Docs, [(doc("D2"), 0)]);
        assert_eq!(counts(&p), Some((0, 1, 0, 0)));
        // Nothing showed between them, so the number tells them apart; it
        // stays while the sync goes on.
        let second = p.summary().unwrap().sync;
        assert_ne!(second, first, "the next sync looks like the last one");
        p.expect(&B, doc("D3"), 0);
        p.done(&A, doc("D2"), 0);
        assert_eq!(p.summary().unwrap().sync, second);
    }

    /// A Device's next Round may start before its last one carried
    /// everything: what both Rounds name is still the same sync, so what
    /// is done stays done, and nothing is counted again from nothing.
    #[test]
    fn a_devices_next_round_that_names_what_is_still_due_goes_on_with_the_sync() {
        let mut p = Progress::default();
        p.their_list(
            &A,
            List::Docs,
            [(doc("D1"), 0), (doc("D2"), 0), (doc("D3"), 0)],
        );
        p.done(&A, doc("D1"), 0);
        assert_eq!(counts(&p), Some((1, 3, 0, 0)));
        // Its next Round still names D2; D3 it no longer carries.
        p.their_list(&A, List::Docs, [(doc("D2"), 0)]);
        assert_eq!(counts(&p), Some((1, 2, 0, 0)), "the bar does not go back");
        p.done(&A, doc("D2"), 0);
        assert_eq!(counts(&p), Some((2, 2, 0, 0)), "its next lists may come");
    }

    #[test]
    fn a_device_whose_lists_are_open_holds_the_sync_for_another() {
        let mut p = Progress::default();
        p.their_list(&A, List::Docs, []);
        p.expect(&B, doc("D1"), 0);
        p.done(&B, doc("D1"), 0);
        assert_eq!(
            counts(&p),
            Some((1, 1, 0, 0)),
            "A's Round may still send lists"
        );
        p.their_list(&A, List::Configs, []);
        p.their_list(&A, List::Pictures, []);
        p.their_list(&A, List::Borders, []);
        assert_eq!(counts(&p), None);
    }

    #[test]
    fn a_change_that_lands_unannounced_is_counted_as_well() {
        let mut p = Progress::default();
        p.expect(&A, doc("D1"), 0);
        p.done(&A, Change::Border("Places/x.geojson".into(), 3, false), 0);
        assert_eq!(counts(&p), Some((1, 2, 0, 0)));
    }

    /// A version of one document saved at `at`.
    fn saved_at(at: i64) -> Change {
        Change::Doc("01DEV".into(), "D1.loro".into(), at, 10)
    }

    /// #298: a version waits while an earlier one is on its way. It is still
    /// to do, and the save that goes in its place takes it off the count.
    #[test]
    fn a_version_a_newer_save_replaced_is_not_waited_for() {
        let mut p = Progress::default();
        // Listed by either Device's Round.
        p.expect(&A, saved_at(1), 0);
        p.expect_theirs(&A, saved_at(1), 0);
        p.expect(&A, doc("D2"), 0);
        assert_eq!(counts(&p), Some((0, 2, 0, 0)), "waiting is not done");
        p.done(&A, saved_at(3), 0);
        assert_eq!(counts(&p), Some((1, 2, 0, 0)), "one document, once");
        p.done(&A, doc("D2"), 0);
        assert_eq!(counts(&p), None, "stuck on the version replaced");
        // The same for one that lands here.
        p.expect(&A, saved_at(1), 0);
        p.landed(&A, saved_at(3));
        assert_eq!(counts(&p), Some((0, 1, 0, 0)));
        merge(&mut p, [("01DEV", "D1")], false);
        assert_eq!(counts(&p), None);
    }

    /// An earlier version that crossed does not settle a later one, nor the
    /// same document's version of another Device, nor with another Device.
    #[test]
    fn a_newer_save_still_to_go_keeps_the_sync_open() {
        let mut p = Progress::default();
        p.expect(&A, saved_at(1), 0);
        p.expect(&A, saved_at(3), 0);
        p.expect(&B, saved_at(1), 0);
        let other = Change::Doc("02DEV".into(), "D1.loro".into(), 1, 10);
        p.expect(&A, other.clone(), 0);
        p.done(&A, saved_at(1), 0);
        assert_eq!(counts(&p), Some((1, 4, 0, 0)), "over too early");
        p.done(&A, saved_at(3), 0);
        p.done(&A, other, 0);
        assert_eq!(counts(&p), Some((3, 4, 0, 0)));
        p.done(&B, saved_at(1), 0);
        assert_eq!(counts(&p), None);
    }

    /// #298: a version refused as older is not to come any more, and the
    /// newer one is to go back: the sync lasts until it did, again if it had
    /// gone before.
    #[test]
    fn a_refused_version_gives_way_to_the_newer_one_owed() {
        let mut p = Progress::default();
        let (older, newer) = (saved_at(9), saved_at(3));
        p.expect(&A, older.clone(), 0);
        p.expect(&A, doc("D2"), 0);
        p.done(&A, newer.clone(), 0);
        assert_eq!(counts(&p), Some((1, 3, 0, 0)));
        p.refused(&A, older.clone(), Some(newer.clone()));
        assert_eq!(counts(&p), Some((0, 2, 0, 0)), "done too early");
        p.done(&A, doc("D2"), 0);
        // Refused after this Device's Round listed its files: the next one
        // carries it, so this one's end does not drop it.
        p.end(&A);
        assert_eq!(counts(&p), Some((1, 2, 0, 0)));
        assert!(p.owes(&A));
        p.start(&A);
        p.done(&A, newer.clone(), 0);
        assert_eq!(counts(&p), None);
        // The newer one came from that Device too and is still to merge:
        // merging it here does not send it back.
        p.landed(&A, newer.clone());
        p.refused(&A, older.clone(), Some(newer.clone()));
        assert!(p.owes(&A));
        merge(&mut p, [("01DEV", "D1")], false);
        assert_eq!(counts(&p), Some((0, 1, 0, 0)), "over before it went");
        p.done(&A, newer.clone(), 0);
        assert_eq!(counts(&p), None);
        // In that Device's own folder nothing is owed back.
        p.expect(&A, older.clone(), 0);
        p.refused(&A, older.clone(), None);
        assert_eq!(counts(&p), None, "stuck on the version refused");
        // One the next Round did not send either is let go, and so is one
        // owed to a Device that went offline.
        p.refused(&A, older.clone(), Some(newer.clone()));
        p.start(&A);
        p.end(&A);
        assert_eq!(counts(&p), None);
        p.refused(&A, older, Some(newer));
        p.forget_owed(&A);
        assert_eq!(counts(&p), None);
    }
}
