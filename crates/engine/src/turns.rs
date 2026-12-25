//! Taking turns at the Vault: a lock that serves its callers in the order
//! they asked, and a merge that runs in short steps behind it.
//!
//! A merge that gives a plain `Mutex` back and asks for it again at once
//! usually gets it again: the waiting caller is only woken, and loses the
//! race. [`FairLock`] hands the lock to whoever asked first, so a command
//! waiting for the Vault gets it between two merge steps.

use std::ops::{Deref, DerefMut};
use std::sync::{Condvar, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use crate::index::DocSummary;
use crate::sync::MergeBatch;
use crate::vault::Vault;
use crate::{Error, Result};

/// The time a merge step holds the Vault in the app, at most (unless one
/// document takes longer by itself).
pub const MERGE_STEP: Duration = Duration::from_millis(50);

/// A mutual-exclusion lock that serves callers first come, first served.
#[derive(Debug, Default)]
pub struct FairLock<T> {
    queue: Mutex<Queue>,
    turn: Condvar,
    value: Mutex<T>,
}

/// Tickets, as at a counter: each caller takes the next one and waits until
/// it is served.
#[derive(Debug, Default)]
struct Queue {
    next: u64,
    serving: u64,
}

/// The value of a [`FairLock`], held. Dropping it serves the next caller.
pub struct FairGuard<'a, T> {
    lock: &'a FairLock<T>,
    value: Option<MutexGuard<'a, T>>,
}

/// A holder of the lock panicked; what it guards may be half changed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[error("a lock holder panicked")]
pub struct Poisoned;

impl<T> FairLock<T> {
    pub fn new(value: T) -> FairLock<T> {
        FairLock {
            queue: Mutex::new(Queue::default()),
            turn: Condvar::new(),
            value: Mutex::new(value),
        }
    }

    /// Wait for every caller that asked before, then hold the value.
    pub fn lock(&self) -> std::result::Result<FairGuard<'_, T>, Poisoned> {
        let mut q = self.queue.lock().unwrap_or_else(PoisonError::into_inner);
        let ticket = q.next;
        q.next += 1;
        while q.serving != ticket {
            q = self.turn.wait(q).unwrap_or_else(PoisonError::into_inner);
        }
        drop(q);
        // Only the caller being served gets here, so this never waits.
        match self.value.lock() {
            Ok(value) => Ok(FairGuard {
                lock: self,
                value: Some(value),
            }),
            Err(_) => {
                self.serve_next();
                Err(Poisoned)
            }
        }
    }

    /// How many callers wait for the lock, not counting its holder.
    pub fn waiting(&self) -> usize {
        let q = self.queue.lock().unwrap_or_else(PoisonError::into_inner);
        (q.next - q.serving).saturating_sub(1) as usize
    }

    pub fn into_inner(self) -> std::result::Result<T, Poisoned> {
        self.value.into_inner().map_err(|_| Poisoned)
    }

    fn serve_next(&self) {
        let mut q = self.queue.lock().unwrap_or_else(PoisonError::into_inner);
        q.serving += 1;
        drop(q);
        self.turn.notify_all();
    }
}

impl<T> Deref for FairGuard<'_, T> {
    type Target = T;
    fn deref(&self) -> &T {
        self.value.as_deref().expect("held until dropped")
    }
}

impl<T> DerefMut for FairGuard<'_, T> {
    fn deref_mut(&mut self) -> &mut T {
        self.value.as_deref_mut().expect("held until dropped")
    }
}

impl<T> Drop for FairGuard<'_, T> {
    fn drop(&mut self) {
        // The value first, so the next caller finds it free.
        self.value = None;
        self.lock.serve_next();
    }
}

/// Merge `batch` into the Vault behind `lock`, one step of at most `budget`
/// per hold of the lock (see [`Vault::merge_step`]). Between two steps the
/// lock is given back and asked for again, so every caller already waiting
/// gets the Vault first. `vault` finds the Vault in what the lock guards;
/// when it finds none (the Vault was closed), the rest of the batch is
/// dropped: its files are on disk and are merged at the next opening.
/// `after_step` runs after each step, still holding the lock, with the
/// documents that step changed.
pub fn merge_in_steps<T>(
    lock: &FairLock<T>,
    mut batch: MergeBatch,
    budget: Duration,
    mut vault: impl FnMut(&mut T) -> Option<&mut Vault>,
    mut after_step: impl FnMut(&mut T, Vec<DocSummary>),
) -> Result<()> {
    while !batch.is_empty() {
        let mut held = lock.lock().map_err(|e| Error::Invalid(e.to_string()))?;
        let Some(v) = vault(&mut held) else {
            return Ok(());
        };
        let changed = v.merge_step(&mut batch, budget)?;
        after_step(&mut held, changed);
    }
    Ok(())
}

/// Publish every document missing a snapshot (see
/// [`Vault::start_publish_missing`]) from the Vault behind `lock`, one step
/// of at most `budget` per hold of the lock, as [`merge_in_steps`] merges.
/// `vault` finds the Vault in what the lock guards; when it finds none (the
/// Vault was closed), the rest is left for the next time. `after_step` runs
/// after each step, still holding the lock. Returns how many were published.
pub fn publish_in_steps<T>(
    lock: &FairLock<T>,
    budget: Duration,
    mut vault: impl FnMut(&mut T) -> Option<&mut Vault>,
    mut after_step: impl FnMut(&mut T),
) -> Result<usize> {
    let mut batch = {
        let mut held = lock.lock().map_err(|e| Error::Invalid(e.to_string()))?;
        let Some(v) = vault(&mut held) else {
            return Ok(0);
        };
        v.start_publish_missing()?
    };
    let mut n = 0;
    while !batch.is_empty() {
        let mut held = lock.lock().map_err(|e| Error::Invalid(e.to_string()))?;
        let Some(v) = vault(&mut held) else {
            return Ok(n);
        };
        n += v.publish_step(&mut batch, budget)?;
        after_step(&mut held);
    }
    Ok(n)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;

    /// Callers are served in the order they asked, even when the holder asks
    /// again the moment it lets go.
    #[test]
    fn callers_are_served_in_the_order_they_asked() {
        let lock = Arc::new(FairLock::new(Vec::new()));
        let mut held = lock.lock().unwrap();
        held.push(0);
        let waiters: Vec<_> = (1..=3)
            .map(|i| {
                let l = Arc::clone(&lock);
                let w = std::thread::spawn(move || l.lock().unwrap().push(i));
                while lock.waiting() < i {
                    std::thread::yield_now();
                }
                w
            })
            .collect();
        drop(held);
        lock.lock().unwrap().push(4);
        for w in waiters {
            w.join().unwrap();
        }
        assert_eq!(*lock.lock().unwrap(), [0, 1, 2, 3, 4]);
        assert_eq!(lock.waiting(), 0);
    }

    /// A holder that panics serves the next caller all the same, which
    /// learns the value may be half changed.
    #[test]
    fn a_panicking_holder_does_not_block_the_rest() {
        let lock = Arc::new(FairLock::new(0));
        let l = Arc::clone(&lock);
        let _ = std::thread::spawn(move || {
            let _held = l.lock().unwrap();
            panic!("the holder fails");
        })
        .join();
        assert_eq!(lock.lock().err(), Some(Poisoned));
        assert_eq!(lock.lock().err(), Some(Poisoned), "the lock is free again");
    }
}
