//! The one merge queue (PLAN, "Pairing: batches, short steps and a sync
//! indicator"). Pairing, the file watcher and the iCloud arrival check hand
//! it what arrived; one worker takes it out in batches and merges each in
//! short steps behind the Vault's [`FairLock`]. So the same files are never
//! merged twice, two merges never run at once, and a first sync shows
//! documents while the rest is still arriving.
//!
//! A batch is handed over at the latest [`BATCH_WAIT`] after its first file
//! arrived, or as soon as [`BATCH_FILES`] are waiting. Files that arrive
//! while a batch is merged wait for the next one; handing files over never
//! waits for a merge.
//!
//! Scripture pages cited by merged documents are created when the round
//! ends ([`MergeQueue::push_round_end`]) or pauses (nothing arrived for
//! [`ROUND_PAUSE`] after a batch), so the other Device's own page arrives
//! first and each page exists once.

use std::collections::HashSet;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Condvar, Mutex, PoisonError};
use std::time::{Duration, Instant};

use crate::index::DocSummary;
use crate::sync::Arrived;
use crate::turns::{merge_in_steps, FairLock, MERGE_STEP};
use crate::vault::Vault;

/// How long the first file of a batch waits for others, at most.
pub const BATCH_WAIT: Duration = Duration::from_millis(500);
/// How many waiting files make a batch at once.
pub const BATCH_FILES: usize = 100;
/// How long nothing has to arrive after a batch for the round to count as
/// paused.
pub const ROUND_PAUSE: Duration = Duration::from_secs(2);

/// What one batch merges.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Batch {
    /// The snapshot files that arrived, each once, in arrival order.
    pub files: Vec<Arrived>,
    /// Whether to compare with every snapshot as well (the watcher's and
    /// iCloud's way: they do not know which files changed).
    pub full: bool,
    /// The Vault the batch belongs to, as [`MergeQueue::clear`] counts them.
    pub generation: u64,
    /// The round ended or paused: once the batch is merged, the Scripture
    /// pages merged documents cite are created ([`Vault::materialise_pending`]).
    pub round_end: bool,
}

#[derive(Debug, Default)]
struct Waiting {
    files: Vec<Arrived>,
    seen: HashSet<Arrived>,
    full: bool,
    round_end: bool,
    /// A batch was handed over since the round last ended: a pause ends it.
    round_open: bool,
    /// When Scripture pages last waited outside a batch
    /// ([`MergeQueue::pages_wait`]): the pause runs from then at the earliest.
    pages_since: Option<Instant>,
    /// When the first file of the waiting batch arrived.
    since: Option<Instant>,
    generation: u64,
    closed: bool,
}

/// Arrived files waiting to be merged, gathered into batches.
#[derive(Debug)]
pub struct MergeQueue {
    waiting: Mutex<Waiting>,
    more: Condvar,
    wait: Duration,
    most: usize,
    pause: Duration,
    batches: AtomicUsize,
}

impl Default for MergeQueue {
    fn default() -> MergeQueue {
        MergeQueue::new()
    }
}

impl MergeQueue {
    /// The app's queue: [`BATCH_WAIT`], [`BATCH_FILES`].
    pub fn new() -> MergeQueue {
        MergeQueue::with_limits(BATCH_WAIT, BATCH_FILES)
    }

    /// A queue that hands a batch over `wait` after its first file, or once
    /// `most` files wait.
    pub fn with_limits(wait: Duration, most: usize) -> MergeQueue {
        MergeQueue {
            waiting: Mutex::new(Waiting::default()),
            more: Condvar::new(),
            wait,
            most: most.max(1),
            pause: ROUND_PAUSE,
            batches: AtomicUsize::new(0),
        }
    }

    /// The same queue, with a round counted as paused once nothing has
    /// arrived for `pause` after a batch (default [`ROUND_PAUSE`]).
    pub fn with_pause(mut self, pause: Duration) -> MergeQueue {
        self.pause = pause;
        self
    }

    fn waiting(&self) -> std::sync::MutexGuard<'_, Waiting> {
        self.waiting.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Hand over snapshot files that arrived. A file already waiting is
    /// kept once. Never waits for a merge.
    pub fn push(&self, files: impl IntoIterator<Item = Arrived>) {
        let mut w = self.waiting();
        for f in files {
            if w.seen.insert(f.clone()) {
                w.files.push(f);
                w.since.get_or_insert_with(Instant::now);
            }
        }
        drop(w);
        self.more.notify_all();
    }

    /// Ask for the full comparison with every snapshot, in the next batch.
    pub fn push_full(&self) {
        let mut w = self.waiting();
        w.full = true;
        w.since.get_or_insert_with(Instant::now);
        drop(w);
        self.more.notify_all();
    }

    /// A Pairing round ended: once what it brought is merged, the
    /// Scripture pages it cites are created.
    pub fn push_round_end(&self) {
        let mut w = self.waiting();
        w.round_end = true;
        w.since.get_or_insert_with(Instant::now);
        drop(w);
        self.more.notify_all();
    }

    /// Scripture pages wait for a round's end outside any batch (the
    /// watcher took in a merged document's file): make sure one comes, once
    /// nothing has arrived for the pause, even when nothing else is merged.
    pub fn pages_wait(&self) {
        let mut w = self.waiting();
        w.round_open = true;
        w.pages_since = Some(Instant::now());
        drop(w);
        self.more.notify_all();
    }

    /// The Vault was closed or another opened: what waits is dropped (its
    /// files are on disk and are merged at that Vault's next opening), and
    /// a batch already taken stops at its next step.
    pub fn clear(&self) {
        let mut w = self.waiting();
        w.files.clear();
        w.seen.clear();
        w.full = false;
        w.round_end = false;
        w.round_open = false;
        w.pages_since = None;
        w.since = None;
        w.generation += 1;
    }

    /// Whether a batch of `generation` still belongs to the open Vault.
    pub fn is_current(&self, generation: u64) -> bool {
        self.waiting().generation == generation
    }

    /// No more batches: [`MergeQueue::next`] and [`MergeQueue::run`] return.
    pub fn close(&self) {
        self.waiting().closed = true;
        self.more.notify_all();
    }

    /// How many batches [`MergeQueue::run`] has merged.
    pub fn batches(&self) -> usize {
        self.batches.load(Ordering::SeqCst)
    }

    /// Wait for the next batch: everything waiting, once [`BATCH_FILES`]
    /// wait or [`BATCH_WAIT`] has passed since the first arrived. After a
    /// batch, nothing arriving for the pause (see [`MergeQueue::with_pause`])
    /// hands over an empty batch that ends the round. `None` once the queue
    /// is closed.
    pub fn next(&self) -> Option<Batch> {
        let mut w = self.waiting();
        let idle = Instant::now();
        loop {
            if w.closed {
                return None;
            }
            match w.since {
                None if w.round_open => {
                    // From when the worker went idle, or when pages last
                    // waited if that is later.
                    let waited = w.pages_since.map_or(idle, |p| p.max(idle)).elapsed();
                    if waited >= self.pause {
                        w.round_open = false;
                        w.pages_since = None;
                        return Some(Batch {
                            files: Vec::new(),
                            full: false,
                            generation: w.generation,
                            round_end: true,
                        });
                    }
                    w = self
                        .more
                        .wait_timeout(w, self.pause - waited)
                        .unwrap_or_else(PoisonError::into_inner)
                        .0;
                }
                None => w = self.more.wait(w).unwrap_or_else(PoisonError::into_inner),
                Some(since) => {
                    let waited = since.elapsed();
                    if w.files.len() >= self.most || waited >= self.wait {
                        w.since = None;
                        w.seen.clear();
                        let round_end = std::mem::take(&mut w.round_end);
                        w.round_open = !round_end;
                        return Some(Batch {
                            files: std::mem::take(&mut w.files),
                            full: std::mem::take(&mut w.full),
                            generation: w.generation,
                            round_end,
                        });
                    }
                    w = self
                        .more
                        .wait_timeout(w, self.wait - waited)
                        .unwrap_or_else(PoisonError::into_inner)
                        .0;
                }
            }
        }
    }

    /// The worker: merge batch after batch into the Vault behind `lock`, in
    /// steps of [`MERGE_STEP`], until the queue is closed. `vault` finds the
    /// Vault in what the lock guards; `changed` runs after each step, the
    /// lock still held, with the documents that step changed, and after a
    /// batch that ends the round with the Scripture pages created. A
    /// document that cannot land waits (`Vault::changes_waiting`) and every
    /// later batch takes it first; a batch that cannot start is given up,
    /// its files on disk for the next full comparison (at the latest, the
    /// next opening). `merged` runs once a batch is over, the lock
    /// released, with its files and whether it was a full comparison, so
    /// the sync's counts know what is merged (#310), and with what `taken`
    /// gave just before its merge began: what lands during it may miss it.
    pub fn run<T, L>(
        &self,
        lock: &FairLock<T>,
        mut vault: impl FnMut(&mut T) -> Option<&mut Vault>,
        mut changed: impl FnMut(&mut T, Vec<DocSummary>),
        mut taken: impl FnMut() -> L,
        mut merged: impl FnMut(L, &[Arrived], bool),
    ) {
        while let Some(batch) = self.next() {
            let generation = batch.generation;
            if !batch.files.is_empty() || batch.full {
                let landed = taken();
                self.merge(lock, &batch, &mut vault, &mut changed);
                merged(landed, &batch.files, batch.full);
            }
            if batch.round_end {
                let Ok(mut held) = lock.lock() else { continue };
                if !self.is_current(generation) {
                    continue;
                }
                let Some(v) = vault(&mut held) else { continue };
                if let Ok(created) = v.materialise_pending() {
                    changed(&mut held, created);
                }
            }
        }
    }

    /// Merge one batch in steps, as [`MergeQueue::run`] does.
    fn merge<T>(
        &self,
        lock: &FairLock<T>,
        batch: &Batch,
        vault: &mut impl FnMut(&mut T) -> Option<&mut Vault>,
        changed: &mut impl FnMut(&mut T, Vec<DocSummary>),
    ) {
        let started = {
            let Ok(mut held) = lock.lock() else { return };
            if !self.is_current(batch.generation) {
                return;
            }
            let Some(v) = vault(&mut held) else { return };
            // The full comparison takes in every file not imported yet,
            // so the files that arrived as well.
            if batch.full {
                v.start_full_merge()
            } else {
                v.start_merge(&batch.files)
            }
        };
        let Ok(steps) = started else { return };
        self.batches.fetch_add(1, Ordering::SeqCst);
        let generation = batch.generation;
        let _ = merge_in_steps(
            lock,
            steps,
            MERGE_STEP,
            |t| {
                if self.is_current(generation) {
                    vault(t)
                } else {
                    None
                }
            },
            changed,
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;

    const LONG: Duration = Duration::from_secs(20);

    fn file(n: usize) -> Arrived {
        Arrived::new("01DEVICE", &format!("DOC{n}"))
    }

    /// The next batch on a thread of its own, with how long it took.
    fn next_in_background(
        q: &Arc<MergeQueue>,
    ) -> std::thread::JoinHandle<(Option<Batch>, Duration)> {
        let q = Arc::clone(q);
        std::thread::spawn(move || {
            let started = Instant::now();
            (q.next(), started.elapsed())
        })
    }

    #[test]
    fn a_batch_is_handed_over_once_enough_files_wait() {
        let q = Arc::new(MergeQueue::with_limits(LONG, 3));
        let next = next_in_background(&q);
        q.push([file(1), file(2)]);
        q.push([file(3)]);
        let (batch, took) = next.join().unwrap();
        assert_eq!(batch.unwrap().files, [file(1), file(2), file(3)]);
        assert!(took < LONG / 2, "{took:?}");
    }

    #[test]
    fn a_few_files_wait_for_others_a_while_at_most() {
        let wait = Duration::from_millis(100);
        let q = Arc::new(MergeQueue::with_limits(wait, 100));
        let next = next_in_background(&q);
        let pushed = Instant::now();
        q.push([file(1)]);
        let (batch, _) = next.join().unwrap();
        let took = pushed.elapsed();
        assert_eq!(batch.unwrap().files, [file(1)]);
        assert!(took >= wait && took < LONG / 2, "{took:?}");
    }

    #[test]
    fn a_file_handed_over_twice_is_merged_once() {
        let q = MergeQueue::with_limits(Duration::ZERO, 100);
        q.push([file(1), file(2), file(1)]);
        q.push([file(2)]);
        assert_eq!(q.next().unwrap().files, [file(1), file(2)]);
        // Taken, it is new again for the next batch.
        q.push([file(1)]);
        assert_eq!(q.next().unwrap().files, [file(1)]);
    }

    #[test]
    fn files_arriving_after_a_batch_was_taken_wait_for_the_next() {
        let q = MergeQueue::with_limits(Duration::ZERO, 2);
        q.push([file(1), file(2)]);
        let first = q.next().unwrap();
        q.push([file(3)]);
        assert_eq!(first.files, [file(1), file(2)]);
        assert_eq!(q.next().unwrap().files, [file(3)]);
    }

    #[test]
    fn a_full_comparison_joins_the_waiting_files() {
        let q = MergeQueue::with_limits(Duration::ZERO, 100);
        q.push([file(1)]);
        q.push_full();
        q.push_full();
        let batch = q.next().unwrap();
        assert!(batch.full);
        assert_eq!(batch.files, [file(1)]);
        q.push([file(2)]);
        assert!(!q.next().unwrap().full, "asked for once");
    }

    /// What landed by the time a batch is merged is asked for before the
    /// merge begins: what lands during it may miss it (#299 review F7).
    #[test]
    fn what_landed_is_taken_before_the_merge() {
        let q = MergeQueue::with_limits(Duration::ZERO, 100);
        let said = std::cell::RefCell::new(Vec::new());
        q.push([file(1)]);
        q.run(
            &FairLock::new(()),
            |_| {
                said.borrow_mut().push("merge");
                None
            },
            |_, _| {},
            || said.borrow_mut().push("taken"),
            |_, files, _| {
                assert_eq!(files, [file(1)]);
                said.borrow_mut().push("merged");
                q.close();
            },
        );
        assert_eq!(*said.borrow(), ["taken", "merge", "merged"]);
    }

    #[test]
    fn a_batch_belongs_to_its_vault() {
        let q = MergeQueue::with_limits(Duration::ZERO, 100);
        q.push([file(1)]);
        let taken = q.next().unwrap();
        q.push([file(2)]);
        q.clear();
        assert!(
            !q.is_current(taken.generation),
            "the batch being merged stops"
        );
        q.push([file(3)]);
        let next = q.next().unwrap();
        assert_eq!(next.files, [file(3)], "what waited was dropped");
        assert!(q.is_current(next.generation));
    }

    #[test]
    fn the_end_of_a_round_comes_with_the_files_it_brought() {
        let q = MergeQueue::with_limits(Duration::ZERO, 100);
        q.push([file(1)]);
        q.push_round_end();
        let batch = q.next().unwrap();
        assert!(batch.round_end);
        assert_eq!(batch.files, [file(1)]);
        q.push([file(2)]);
        assert!(!q.next().unwrap().round_end, "told once");
    }

    #[test]
    fn a_round_end_alone_is_handed_over_alone() {
        let q = MergeQueue::with_limits(Duration::ZERO, 100);
        q.push_round_end();
        let batch = q.next().unwrap();
        assert!(batch.round_end && batch.files.is_empty() && !batch.full);
    }

    /// Nothing arriving for a while after a batch counts as the end of the
    /// round: a pause.
    #[test]
    fn a_pause_after_a_batch_ends_the_round() {
        let pause = Duration::from_millis(100);
        let q = Arc::new(MergeQueue::with_limits(Duration::ZERO, 100).with_pause(pause));
        q.push([file(1)]);
        assert!(!q.next().unwrap().round_end);
        let (batch, took) = next_in_background(&q).join().unwrap();
        let batch = batch.unwrap();
        assert!(batch.round_end && batch.files.is_empty());
        assert!(took >= pause && took < LONG / 2, "{took:?}");
        // Paused once: with nothing merged since, nothing more is handed over.
        let next = next_in_background(&q);
        std::thread::sleep(pause * 3);
        q.close();
        assert_eq!(next.join().unwrap().0, None);
    }

    #[test]
    fn pages_waiting_outside_a_batch_get_a_round_end() {
        let pause = Duration::from_millis(100);
        let q = Arc::new(MergeQueue::with_limits(Duration::ZERO, 100).with_pause(pause));
        let next = next_in_background(&q);
        std::thread::sleep(pause / 2);
        q.pages_wait();
        let (batch, took) = next.join().unwrap();
        let batch = batch.unwrap();
        assert!(batch.round_end && batch.files.is_empty() && !batch.full);
        assert!(took < LONG / 2, "{took:?}");
    }

    /// The pause runs from when pages started waiting, however long the
    /// worker had been idle before.
    #[test]
    fn pages_waiting_on_an_idle_queue_wait_for_the_pause() {
        let pause = Duration::from_millis(100);
        let q = Arc::new(MergeQueue::with_limits(Duration::ZERO, 100).with_pause(pause));
        let next = next_in_background(&q);
        std::thread::sleep(pause * 3);
        let called = Instant::now();
        q.pages_wait();
        let batch = next.join().unwrap().0.unwrap();
        let took = called.elapsed();
        assert!(batch.round_end && batch.files.is_empty());
        assert!(took >= pause && took < LONG / 2, "{took:?}");
    }

    #[test]
    fn a_closed_queue_hands_over_nothing() {
        let q = Arc::new(MergeQueue::with_limits(LONG, 100));
        let next = next_in_background(&q);
        q.push([file(1)]);
        q.close();
        assert_eq!(next.join().unwrap().0, None);
    }
}
