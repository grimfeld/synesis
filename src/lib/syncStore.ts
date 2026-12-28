// The open Vault's sync state, held once for the whole UI (spec #299): the
// sidebar's full form, the top bars' compact one, Settings → Sync and the
// screen reader's status all read this one store, so they agree, and one
// that mounts mid-sync carries on where the others are.
//
// It listens to the engine's Pairing events once, polls once, and reads the
// status again on an event, one read at a time: events that come while one
// is under way bring one more read, not one each. It keeps what the
// indicator remembers of a sync (`seeSync`: since when it runs, how far the
// bar got) and tells its readers once the half second is up, so a sync then
// shows even when the status has not changed meanwhile.
import type { PairingEvent, PairingStatus } from "./api";
import { SHOW_AFTER_MS, seeSync, type SyncSeen } from "./syncIndicator";

/** What the store holds: the last status read, and what the indicator remembers of the sync. */
export interface SyncSnapshot {
  sync: PairingStatus | null;
  seen: SyncSeen | null;
}

/** Where the store reads from: the engine, or a test's stand-in. */
export interface SyncSource {
  status: () => Promise<PairingStatus>;
  onEvent: (cb: (e: PairingEvent) => void) => Promise<() => void>;
  now?: () => number;
}

/** How often it reads the status without an event. */
const POLL_MS = 5000;
/**
 * How long it keeps running after its last reader went: a form that
 * unmounts as another mounts (a page change) does not start it over.
 */
const LINGER_MS = 1000;

const NOTHING: SyncSnapshot = { sync: null, seen: null };

export function createSyncStore(src: SyncSource) {
  const now = src.now ?? Date.now;
  let snap = NOTHING;
  const readers = new Set<() => void>();
  const eventReaders = new Set<(e: PairingEvent) => void>();
  let users = 0;
  let stop: (() => void) | null = null;
  let linger: ReturnType<typeof setTimeout> | undefined;
  let showAt: ReturnType<typeof setTimeout> | undefined;
  let reading: Promise<void> | null = null;
  let again = false;

  const tell = () => readers.forEach((r) => r());

  function take(sync: PairingStatus | null) {
    const seen = seeSync(snap.seen, sync, now());
    snap = { sync, seen };
    clearTimeout(showAt);
    showAt = undefined;
    const left = seen ? seen.since + SHOW_AFTER_MS - now() : 0;
    if (left > 0) {
      showAt = setTimeout(() => {
        snap = { ...snap };
        tell();
      }, left);
    }
    tell();
  }

  /** Read the status again; resolves once a read started after this call is in. */
  function refresh(): Promise<void> {
    if (reading) {
      again = true;
      return reading;
    }
    reading = (async () => {
      do {
        again = false;
        let next: PairingStatus | null;
        try {
          next = await src.status();
        } catch {
          next = null;
        }
        if (stop) take(next);
      } while (again && stop);
    })().finally(() => {
      reading = null;
    });
    return reading;
  }

  function start(): () => void {
    let unlisten: (() => void) | undefined;
    let stopped = false;
    src
      .onEvent((e) => {
        eventReaders.forEach((r) => r(e));
        refresh();
      })
      .then((u) => {
        if (stopped) u();
        else unlisten = u;
      })
      .catch(() => {});
    const timer = setInterval(refresh, POLL_MS);
    return () => {
      stopped = true;
      unlisten?.();
      clearInterval(timer);
    };
  }

  /** One more user; the returned function lets it go. */
  function hold(): () => void {
    users++;
    clearTimeout(linger);
    if (!stop) {
      stop = start();
      refresh();
    }
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      if (--users > 0) return;
      linger = setTimeout(() => {
        stop?.();
        stop = null;
        clearTimeout(showAt);
        snap = NOTHING;
      }, LINGER_MS);
    };
  }

  return {
    get: (): SyncSnapshot => snap,
    /** For `useSyncExternalStore`: `cb` hears every change of the snapshot. */
    subscribe(cb: () => void): () => void {
      readers.add(cb);
      const release = hold();
      return () => {
        readers.delete(cb);
        release();
      };
    },
    /** Hear every Pairing event the engine sends. */
    onEvent(cb: (e: PairingEvent) => void): () => void {
      eventReaders.add(cb);
      const release = hold();
      return () => {
        eventReaders.delete(cb);
        release();
      };
    },
    refresh,
  };
}

export type SyncStore = ReturnType<typeof createSyncStore>;
