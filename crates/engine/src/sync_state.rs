//! The sync state of the open Vault (spec #299): whether Pairing is off,
//! starting, damaged or running, and, running, the node's own status (which
//! of the other Devices are online now). The engine owns it so that the
//! Pairing status command can return all of it, and a Window opened at any
//! moment shows the right thing. A change is announced, at most 4 times a
//! second (`Throttle`), through the callback the shell gives `SyncState::new`;
//! the announcement only says that it changed.

use crate::p2p::{Event, Status};
use serde::Serialize;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// The least time between two announcements: at most 4 a second.
pub const ANNOUNCE_GAP: Duration = Duration::from_millis(250);

/// Where Pairing stands for the open Vault.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Phase {
    /// This Device is not paired for the Vault (or no Vault is open).
    NotPaired,
    /// The node is starting: the snapshots it needs are being published.
    Starting,
    /// The Pairing data could not be read, so sync is paused (#66).
    Damaged { message: String },
    /// The node runs; its own status says the rest.
    Running,
}

/// What the Pairing status command answers: the whole sync state.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum PairingStatus {
    NotPaired,
    Starting,
    Damaged {
        message: String,
    },
    /// The node's status: its members, and in `connected` the other
    /// Devices online now.
    Running(Box<Status>),
}

/// The sync state of the open Vault, shared by the shell and its commands.
pub struct SyncState {
    phase: Mutex<Phase>,
    throttle: Mutex<Throttle>,
    announce: Box<dyn Fn() + Send + Sync>,
}

impl SyncState {
    /// `announce` is called when the state changed, at most 4 times a
    /// second; the shell sends `Event::SyncState` from it.
    pub fn new(announce: impl Fn() + Send + Sync + 'static) -> Arc<SyncState> {
        Arc::new(SyncState {
            phase: Mutex::new(Phase::NotPaired),
            throttle: Mutex::new(Throttle::new(ANNOUNCE_GAP)),
            announce: Box::new(announce),
        })
    }

    pub fn phase(&self) -> Phase {
        self.phase.lock().unwrap().clone()
    }

    /// Move to `phase`, announcing it when it is a change.
    pub fn set_phase(self: &Arc<Self>, phase: Phase) {
        let changed = {
            let mut p = self.phase.lock().unwrap();
            let changed = *p != phase;
            *p = phase;
            changed
        };
        if changed {
            self.changed();
        }
    }

    /// The whole state, `node` being the running node's status, if any.
    pub fn status(&self, node: Option<Status>) -> PairingStatus {
        match (self.phase(), node) {
            (Phase::NotPaired, _) | (Phase::Running, None) => PairingStatus::NotPaired,
            (Phase::Starting, _) => PairingStatus::Starting,
            (Phase::Damaged { message }, _) => PairingStatus::Damaged { message },
            (Phase::Running, Some(s)) => PairingStatus::Running(Box::new(s)),
        }
    }

    /// Something in the state changed (a Device came online or left, say):
    /// announce it now, or with the next announcement when one went less
    /// than `ANNOUNCE_GAP` ago.
    pub fn changed(self: &Arc<Self>) {
        let next = self.throttle.lock().unwrap().changed(Instant::now());
        match next {
            Announce::Now => (self.announce)(),
            Announce::Waiting => {}
            Announce::After(wait) => {
                let me = self.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(wait);
                    me.throttle.lock().unwrap().sent(Instant::now());
                    (me.announce)();
                });
            }
        }
    }
}

/// Whether one of the node's events changes the sync state: a Device
/// coming online or leaving, the members changing, a join answered, a
/// Round ended with a Device.
/// Deliveries do not; their files reach the UI through their own events.
pub fn changes_state(e: &Event) -> bool {
    matches!(
        e,
        Event::Peer { .. }
            | Event::Membership
            | Event::Approved
            | Event::Denied
            | Event::RoundOver { .. }
            | Event::Progress
    )
}

/// What to do with one change of the sync state.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Announce {
    /// Announce it now.
    Now,
    /// Announce it once this much has passed, then call `Throttle::sent`.
    After(Duration),
    /// An announcement is already waiting; it carries this change too.
    Waiting,
}

/// At most one announcement per `gap`, the last change never lost: a change
/// that comes too soon after the last announcement waits for the rest of
/// the gap, and the changes that follow it meanwhile go with it.
#[derive(Debug)]
pub struct Throttle {
    gap: Duration,
    /// When the last announcement went.
    last: Option<Instant>,
    /// An announcement is scheduled and not sent yet.
    waiting: bool,
}

impl Throttle {
    pub fn new(gap: Duration) -> Throttle {
        Throttle {
            gap,
            last: None,
            waiting: false,
        }
    }

    /// The state changed at `now`.
    pub fn changed(&mut self, now: Instant) -> Announce {
        if self.waiting {
            return Announce::Waiting;
        }
        let since = self.last.map(|l| now.saturating_duration_since(l));
        match since {
            Some(since) if since < self.gap => {
                self.waiting = true;
                Announce::After(self.gap - since)
            }
            _ => {
                self.last = Some(now);
                Announce::Now
            }
        }
    }

    /// The waiting announcement went at `now`.
    pub fn sent(&mut self, now: Instant) {
        self.waiting = false;
        self.last = Some(now);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, Instant};

    const GAP: Duration = Duration::from_millis(250);

    #[test]
    fn the_first_change_is_announced_at_once() {
        let mut t = Throttle::new(GAP);
        assert_eq!(t.changed(Instant::now()), Announce::Now);
    }

    #[test]
    fn a_change_inside_the_gap_waits_for_the_rest_of_it_and_carries_the_next_ones() {
        let mut t = Throttle::new(GAP);
        let start = Instant::now();
        assert_eq!(t.changed(start), Announce::Now);
        let at = |ms| start + Duration::from_millis(ms);
        assert_eq!(
            t.changed(at(100)),
            Announce::After(Duration::from_millis(150))
        );
        assert_eq!(t.changed(at(120)), Announce::Waiting);
        assert_eq!(t.changed(at(240)), Announce::Waiting);
        t.sent(at(250));
        // The next one counts from that announcement.
        assert_eq!(
            t.changed(at(300)),
            Announce::After(Duration::from_millis(200))
        );
        t.sent(at(500));
        assert_eq!(t.changed(at(750)), Announce::Now, "a whole gap later");
    }

    #[test]
    fn at_most_four_announcements_a_second() {
        let mut t = Throttle::new(GAP);
        let start = Instant::now();
        let mut due: Option<Instant> = None;
        let mut sent = 0;
        // A change every 10 ms for one second, with the waiting one sent on time.
        for ms in (0..1000).step_by(10) {
            let now = start + Duration::from_millis(ms);
            if due.is_some_and(|d| d <= now) {
                t.sent(now);
                sent += 1;
                due = None;
            }
            match t.changed(now) {
                Announce::Now => sent += 1,
                Announce::After(d) => due = Some(now + d),
                Announce::Waiting => {}
            }
        }
        assert_eq!(sent, 4);
        assert!(due.is_some(), "the last change still waits to be announced");
    }
}

#[cfg(test)]
mod state_tests {
    use super::*;
    use crate::p2p::Event;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;

    fn counted() -> (Arc<SyncState>, Arc<AtomicUsize>) {
        let count = Arc::new(AtomicUsize::new(0));
        let c = count.clone();
        let state = SyncState::new(move || {
            c.fetch_add(1, Ordering::SeqCst);
        });
        (state, count)
    }

    fn json(s: PairingStatus) -> serde_json::Value {
        serde_json::to_value(s).unwrap()
    }

    #[test]
    fn the_status_tells_not_paired_starting_and_damaged_apart() {
        let (state, _) = counted();
        assert_eq!(
            json(state.status(None)),
            serde_json::json!({"state": "not_paired"})
        );
        state.set_phase(Phase::Starting);
        assert_eq!(
            json(state.status(None)),
            serde_json::json!({"state": "starting"})
        );
        state.set_phase(Phase::Damaged {
            message: "pairing.json: bad".into(),
        });
        assert_eq!(
            json(state.status(None)),
            serde_json::json!({"state": "damaged", "message": "pairing.json: bad"})
        );
    }

    #[test]
    fn running_the_status_is_the_nodes_with_the_devices_online_now() {
        let (state, _) = counted();
        state.set_phase(Phase::Running);
        let node = Status {
            node: "aa".into(),
            relay: None,
            connected: vec!["bb".into()],
            pending: vec![],
            members: vec![],
            joining: false,
            round_started: 4,
            round_ended: [("bb".to_string(), 3)].into_iter().collect(),
            progress: Some(crate::sync_progress::SyncProgress {
                sync: 2,
                done: 37,
                total: 120,
                bytes_done: 12_000_000,
                bytes_total: 48_000_000,
            }),
            paused: vec!["bb".into()],
        };
        let s = json(state.status(Some(node)));
        assert_eq!(s["state"], "running");
        assert_eq!(s["node"], "aa");
        assert_eq!(s["connected"], serde_json::json!(["bb"]));
        // The Rounds "Sync now" waits on (#312).
        assert_eq!(s["round_started"], 4);
        assert_eq!(s["round_ended"], serde_json::json!({"bb": 3}));
        // How far the sync has got (#310).
        assert_eq!(
            s["progress"],
            serde_json::json!({"sync": 2, "done": 37, "total": 120, "bytes_done": 12_000_000, "bytes_total": 48_000_000})
        );
        // The Devices that went offline owing changes (#313).
        assert_eq!(s["paused"], serde_json::json!(["bb"]));
        // Running, but the node is gone (stopped meanwhile): not paired.
        assert_eq!(
            json(state.status(None)),
            serde_json::json!({"state": "not_paired"})
        );
    }

    #[test]
    fn a_change_is_announced_once_and_a_quick_second_one_soon_after() {
        let (state, count) = counted();
        state.set_phase(Phase::Starting);
        assert_eq!(count.load(Ordering::SeqCst), 1, "announced at once");
        state.set_phase(Phase::Starting);
        assert_eq!(
            count.load(Ordering::SeqCst),
            1,
            "no change, no announcement"
        );
        state.set_phase(Phase::Running);
        state.changed();
        state.changed();
        assert_eq!(count.load(Ordering::SeqCst), 1, "too soon: it waits");
        std::thread::sleep(Duration::from_millis(600));
        assert_eq!(
            count.load(Ordering::SeqCst),
            2,
            "the waiting ones went as one"
        );
    }

    #[test]
    fn the_devices_coming_and_going_change_the_state_and_deliveries_do_not() {
        let peer = Event::Peer {
            node: "bb".into(),
            connected: true,
        };
        assert!(changes_state(&peer));
        assert!(changes_state(&Event::Membership));
        assert!(changes_state(&Event::Approved));
        // A Round ended with a Device: "Sync now" waits on it (#312).
        assert!(changes_state(&Event::RoundOver { node: "bb".into() }));
        // The sync's counts moved (#310).
        assert!(changes_state(&Event::Progress));
        assert!(!changes_state(&Event::Synced { files: 3 }));
        assert!(!changes_state(&Event::Config { names: vec![] }));
        assert!(!changes_state(&Event::SyncState));
    }
}
