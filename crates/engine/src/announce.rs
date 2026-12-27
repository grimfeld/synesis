//! Telling the interface what a merge changed (spec #297, #316). During a
//! first sync a merge step changes documents every 50 ms; telling the
//! interface's store each time would flood it. So changed documents are
//! gathered and announced together at most once every [`ANNOUNCE_EVERY`],
//! except the documents open in a Window: someone may be typing in one, and
//! the arriving edit should reach their editor at once.

use std::time::{Duration, Instant};

/// How often gathered changes are announced, at most.
pub const ANNOUNCE_EVERY: Duration = Duration::from_secs(1);

/// Changed documents waiting to be announced.
pub struct Announcer<T> {
    every: Duration,
    id: fn(&T) -> &str,
    waiting: Vec<T>,
    last: Option<Instant>,
}

impl<T> Announcer<T> {
    /// An announcer for documents told apart by `id`, every [`ANNOUNCE_EVERY`].
    pub fn new(id: fn(&T) -> &str) -> Announcer<T> {
        Announcer::every(ANNOUNCE_EVERY, id)
    }

    pub fn every(every: Duration, id: fn(&T) -> &str) -> Announcer<T> {
        Announcer {
            every,
            id,
            waiting: Vec::new(),
            last: None,
        }
    }

    /// Documents a merge step changed; `open` says which are open in a
    /// Window. Returns what to announce now: the open ones, plus everything
    /// gathered when [`ANNOUNCE_EVERY`] has passed since the last time.
    pub fn changed(&mut self, docs: Vec<T>, open: impl Fn(&str) -> bool, now: Instant) -> Vec<T> {
        let id = self.id;
        let mut out = Vec::new();
        for d in docs {
            // Each document once, with its latest summary.
            self.waiting.retain(|w| id(w) != id(&d));
            if open(id(&d)) {
                out.push(d);
            } else {
                self.waiting.push(d);
            }
        }
        out.extend(self.due(now));
        out
    }

    /// What was gathered, once it is due; nothing before.
    pub fn due(&mut self, now: Instant) -> Vec<T> {
        if self.waiting.is_empty() || self.last.is_some_and(|l| now < l + self.every) {
            return Vec::new();
        }
        self.last = Some(now);
        std::mem::take(&mut self.waiting)
    }

    /// When what was gathered is due, if anything waits.
    pub fn next_due(&self) -> Option<Instant> {
        match self.waiting.is_empty() {
            true => None,
            false => Some(self.last.map_or_else(Instant::now, |l| l + self.every)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SEC: Duration = Duration::from_secs(1);

    fn docs(ids: &[&str]) -> Vec<String> {
        ids.iter().map(|s| s.to_string()).collect()
    }

    fn announcer() -> Announcer<String> {
        Announcer::every(SEC, |s: &String| s.as_str())
    }

    const NONE_OPEN: fn(&str) -> bool = |_| false;

    #[test]
    fn the_first_change_is_announced_at_once_then_the_rest_wait_a_second() {
        let mut a = announcer();
        let t0 = Instant::now();
        assert_eq!(a.changed(docs(&["a"]), NONE_OPEN, t0), docs(&["a"]));
        assert_eq!(a.next_due(), None);
        let half = t0 + SEC / 2;
        assert_eq!(a.changed(docs(&["b", "c"]), NONE_OPEN, half), docs(&[]));
        assert_eq!(a.changed(docs(&["b", "d"]), NONE_OPEN, half), docs(&[]));
        assert_eq!(a.next_due(), Some(t0 + SEC));
        assert_eq!(a.due(half), docs(&[]));
        // Each document once, at most once a second.
        assert_eq!(a.due(t0 + SEC), docs(&["c", "b", "d"]));
        assert_eq!(a.next_due(), None);
        assert_eq!(a.due(t0 + 3 * SEC), docs(&[]));
    }

    #[test]
    fn a_step_after_a_quiet_second_is_announced_with_what_waited() {
        let mut a = announcer();
        let t0 = Instant::now();
        a.changed(docs(&["a"]), NONE_OPEN, t0);
        a.changed(docs(&["b"]), NONE_OPEN, t0 + SEC / 2);
        assert_eq!(
            a.changed(docs(&["c"]), NONE_OPEN, t0 + SEC),
            docs(&["b", "c"])
        );
        assert_eq!(a.changed(docs(&["d"]), NONE_OPEN, t0 + SEC), docs(&[]));
        assert_eq!(a.next_due(), Some(t0 + 2 * SEC));
    }

    #[test]
    fn a_document_open_in_a_window_is_announced_at_once() {
        let mut a = announcer();
        let t0 = Instant::now();
        let open = |id: &str| id == "open";
        a.changed(docs(&["a"]), open, t0);
        assert_eq!(
            a.changed(docs(&["b", "open"]), open, t0 + SEC / 4),
            docs(&["open"])
        );
        assert_eq!(
            a.changed(docs(&["open"]), open, t0 + SEC / 2),
            docs(&["open"])
        );
        // The gathered ones keep their pace.
        assert_eq!(a.next_due(), Some(t0 + SEC));
        assert_eq!(a.due(t0 + SEC), docs(&["b"]));
    }

    #[test]
    fn a_document_already_waiting_goes_out_with_the_open_one_once() {
        let mut a = announcer();
        let t0 = Instant::now();
        a.changed(docs(&["x"]), NONE_OPEN, t0);
        a.changed(docs(&["open"]), NONE_OPEN, t0 + SEC / 4);
        let open = |id: &str| id == "open";
        assert_eq!(
            a.changed(docs(&["open"]), open, t0 + SEC / 2),
            docs(&["open"])
        );
        assert_eq!(a.due(t0 + SEC), docs(&[]));
    }
}
