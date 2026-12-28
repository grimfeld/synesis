// The one sync state every indicator reads (spec #299): one subscription to
// the engine's events, one poll, refreshes coalesced, and what the indicator
// remembers of a sync (since when, how far the bar got) kept once, so a form
// that mounts mid-sync neither starts over nor disagrees with the others.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PairingEvent, PairingStatus, SyncProgress } from "./api";
import { createSyncStore, type SyncSource } from "./syncStore";
import { SHOW_AFTER_MS } from "./syncIndicator";

const running = (progress: SyncProgress | null): PairingStatus => ({
  state: "running",
  node: "01",
  relay: null,
  connected: [],
  pending: [],
  members: [],
  joining: false,
  round_started: 0,
  round_ended: {},
  progress,
  paused: [],
});
const counts = (done: number, total: number): SyncProgress => ({ sync: 1, done, total, bytes_done: 0, bytes_total: 0 });

/** A played engine: `status` answers with `current`, each answer held until `answer()` when `held`. */
function playedEngine() {
  const e = {
    current: running(null) as PairingStatus,
    held: false,
    waiting: [] as (() => void)[],
    asked: 0,
    listens: 0,
    unlistens: 0,
    emit: (_: PairingEvent) => {},
    resolveListen: null as null | (() => void),
    deferListen: false,
    answer() {
      const w = e.waiting.splice(0);
      w.forEach((f) => f());
    },
  };
  const src: SyncSource = {
    status: () => {
      e.asked++;
      const reply = e.current;
      if (!e.held) return Promise.resolve(reply);
      return new Promise((resolve) => e.waiting.push(() => resolve(reply)));
    },
    onEvent: (cb) => {
      e.listens++;
      e.emit = cb;
      const un = () => {
        e.unlistens++;
      };
      if (!e.deferListen) return Promise.resolve(un);
      return new Promise((resolve) => (e.resolveListen = () => resolve(un)));
    },
    now: () => Date.now(),
  };
  return { e, src };
}

const flush = () => vi.advanceTimersByTimeAsync(0);

describe("the shared sync state", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("listens and polls once however many forms read it", async () => {
    const { e, src } = playedEngine();
    const store = createSyncStore(src);
    const offs = [store.subscribe(() => {}), store.subscribe(() => {}), store.onEvent(() => {})];
    await flush();
    expect(e.listens).toBe(1);
    expect(e.asked).toBe(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(e.asked).toBe(2);
    offs.forEach((off) => off());
  });

  it("hands every event to every event reader, and reads the status again once for a burst", async () => {
    const { e, src } = playedEngine();
    const store = createSyncStore(src);
    const seen: string[][] = [[], []];
    const offs = [store.subscribe(() => {}), store.onEvent((ev) => seen[0].push(ev.kind)), store.onEvent((ev) => seen[1].push(ev.kind))];
    await flush();
    e.held = true;
    const before = e.asked;
    e.emit({ kind: "sync_state" });
    e.emit({ kind: "membership" });
    e.emit({ kind: "sync_state" });
    expect(seen).toEqual([
      ["sync_state", "membership", "sync_state"],
      ["sync_state", "membership", "sync_state"],
    ]);
    expect(e.asked - before, "one read under way").toBe(1);
    e.answer();
    await flush();
    expect(e.asked - before, "and one more for what came meanwhile").toBe(2);
    e.answer();
    await flush();
    expect(e.asked - before).toBe(2);
    offs.forEach((off) => off());
  });

  it("a form that mounts mid-sync keeps the sync's start and its bar", async () => {
    const { e, src } = playedEngine();
    const store = createSyncStore(src);
    e.current = running(counts(37, 120));
    const off = store.subscribe(() => {});
    await flush();
    const first = store.get().seen!;
    expect(first.bar).toBeCloseTo(37 / 120);
    await vi.advanceTimersByTimeAsync(SHOW_AFTER_MS);
    // The total grows while the only form unmounts and another mounts.
    e.current = running(counts(38, 200));
    off();
    const again = store.subscribe(() => {});
    await vi.advanceTimersByTimeAsync(100);
    e.emit({ kind: "sync_state" });
    await flush();
    expect(store.get().seen).toEqual({ sync: 1, since: first.since, bar: first.bar });
    again();
  });

  it("tells its readers once the half second is up, so a sync then shows", async () => {
    const { e, src } = playedEngine();
    const store = createSyncStore(src);
    e.current = running(counts(1, 3));
    const told = vi.fn();
    const off = store.subscribe(told);
    await flush();
    told.mockClear();
    await vi.advanceTimersByTimeAsync(SHOW_AFTER_MS);
    expect(told).toHaveBeenCalled();
    off();
  });

  it("stops listening and polling a while after its last reader goes, even one that went before it listened", async () => {
    const { e, src } = playedEngine();
    e.deferListen = true;
    const store = createSyncStore(src);
    const off = store.subscribe(() => {});
    off();
    await vi.advanceTimersByTimeAsync(2000);
    // The listener came after everyone went: it is let go at once.
    e.resolveListen!();
    await flush();
    expect(e.unlistens).toBe(1);
    const asked = e.asked;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(e.asked, "no poll once stopped").toBe(asked);
    expect(store.get()).toEqual({ sync: null, seen: null });
  });

  it("reads nothing when the status cannot be read", async () => {
    const { src } = playedEngine();
    const store = createSyncStore({ ...src, status: () => Promise.reject(new Error("no engine")) });
    const off = store.subscribe(() => {});
    await flush();
    expect(store.get().sync).toBeNull();
    off();
  });
});
