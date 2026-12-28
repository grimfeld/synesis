// The sync indicator's logic (spec #299): the sync state in, the words and
// the icon out. The words are checked in both languages.
import { describe, expect, it } from "vitest";
import { en } from "@/i18n/en";
import { fr } from "@/i18n/fr";
import type { PairingMember, PairingStatus, SyncProgress } from "./api";
import { SHOW_AFTER_MS, seeSync, syncIndicator, type SyncSeen } from "./syncIndicator";

const member = (byte: number, name: string): PairingMember => ({ node: Array(32).fill(byte), device_id: `dev${byte}`, name, platform: "linux" });
const hex = (byte: number) => byte.toString(16).padStart(2, "0").repeat(32);

/** This Device (0x01) running with `others`, `online` of them online now. */
function running(others: number, online: number, progress: SyncProgress | null = null, paused: number[] = []): PairingStatus {
  const members = [member(1, "Laptop"), ...Array.from({ length: others }, (_, i) => member(i + 2, `Device ${i + 2}`))];
  return {
    state: "running",
    node: hex(1),
    relay: null,
    connected: Array.from({ length: online }, (_, i) => hex(i + 2)),
    pending: [],
    members,
    joining: false,
    round_started: 0,
    round_ended: {},
    progress,
    paused: paused.map(hex),
  };
}

const MB = 1_000_000;
const counts = (done: number, total: number, bytes_done = 0, bytes_total = 0, sync = 1): SyncProgress => ({ sync, done, total, bytes_done, bytes_total });

/** Read `statuses` one after another at the times given, as the indicator does: what it remembers after the last. */
function readings(...steps: [number, PairingStatus][]): SyncSeen | null {
  let seen: SyncSeen | null = null;
  for (const [now, status] of steps) seen = seeSync(seen, status, now);
  return seen;
}

describe("syncIndicator", () => {
  it("shows nothing when this Device is not paired, or has no other Device yet", () => {
    expect(syncIndicator(null, en.sync_indicator)).toBeNull();
    expect(syncIndicator({ state: "not_paired" }, en.sync_indicator)).toBeNull();
    expect(syncIndicator(running(0, 0), en.sync_indicator)).toBeNull();
  });

  it("says Connecting… while Pairing starts", () => {
    expect(syncIndicator({ state: "starting" }, en.sync_indicator)).toEqual({ state: "connecting", icon: "connecting", words: "Connecting…" });
    expect(syncIndicator({ state: "starting" }, fr.sync_indicator)?.words).toBe("Connexion…");
  });

  it("idle, counts the other Devices online now", () => {
    expect(syncIndicator(running(3, 2), en.sync_indicator)).toEqual({ state: "synced", icon: "synced", words: "Synced · 2 devices" });
    expect(syncIndicator(running(1, 1), en.sync_indicator)?.words).toBe("Synced · 1 device");
    expect(syncIndicator(running(3, 2), fr.sync_indicator)?.words).toBe("Synchronisé · 2 appareils");
    expect(syncIndicator(running(1, 1), fr.sync_indicator)?.words).toBe("Synchronisé · 1 appareil");
  });

  it("idle with nobody online, says so", () => {
    expect(syncIndicator(running(2, 0), en.sync_indicator)).toEqual({ state: "offline", icon: "offline", words: "No device online" });
    expect(syncIndicator(running(2, 0), fr.sync_indicator)?.words).toBe("Aucun appareil en ligne");
  });

  it("counts only the other members online, not a connection to anyone else", () => {
    const s = running(1, 1);
    if (s.state !== "running") throw new Error("running");
    s.connected.push(hex(9));
    expect(syncIndicator(s, en.sync_indicator)?.words).toBe("Synced · 1 device");
  });

  it("says Sync paused when the Pairing data is damaged", () => {
    expect(syncIndicator({ state: "damaged", message: "pairing.json: bad" }, en.sync_indicator)).toEqual({ state: "damaged", icon: "paused", words: "Sync paused" });
    expect(syncIndicator({ state: "damaged", message: "x" }, fr.sync_indicator)?.words).toBe("Synchronisation en pause");
  });

  it("says Connecting… while waiting to be let in", () => {
    const s = running(0, 0);
    if (s.state !== "running") throw new Error("running");
    s.joining = true;
    expect(syncIndicator(s, en.sync_indicator)?.state).toBe("connecting");
  });

  describe("syncing (#310)", () => {
    const syncing = (p: SyncProgress) => running(2, 2, p);

    it("shows the changes synced and in all, with a bar, once the sync has run for half a second", () => {
      const s = syncing(counts(37, 120));
      const seen = readings([1000, s]);
      expect(syncIndicator(s, en.sync_indicator, seen, 1000 + SHOW_AFTER_MS - 1)?.state).toBe("synced");
      const i = syncIndicator(s, en.sync_indicator, seen, 1000 + SHOW_AFTER_MS);
      expect(i).toMatchObject({ state: "syncing", icon: "syncing", words: "Syncing 37 of 120 changes" });
      expect(i?.progress?.value).toBeCloseTo(37 / 120);
      expect(i?.progress?.bytes).toBeNull();
      expect(syncIndicator(s, fr.sync_indicator, seen, 1000 + SHOW_AFTER_MS)?.words).toBe("Synchronisation : 37 sur 120 modifications");
      expect(syncIndicator(syncing(counts(0, 1)), en.sync_indicator, readings([0, syncing(counts(0, 1))]), SHOW_AFTER_MS)?.words).toBe("Syncing 0 of 1 change");
    });

    it("formats the numbers in the app language", () => {
      const s = syncing(counts(1200, 3400));
      const fmt = (n: number) => n.toLocaleString("fr");
      expect(syncIndicator(s, fr.sync_indicator, readings([0, s]), SHOW_AFTER_MS, fmt)?.words).toBe(`Synchronisation : ${fmt(1200)} sur ${fmt(3400)} modifications`);
    });

    it("adds the pictures' size while pictures are syncing", () => {
      const s = syncing(counts(37, 120, 12 * MB, 48 * MB));
      const i = syncIndicator(s, en.sync_indicator, readings([0, s]), SHOW_AFTER_MS);
      expect(i?.progress?.bytes).toBe("12 of 48 MB");
      expect(i?.progress?.label).toBe("Syncing 37 of 120 changes · 12 of 48 MB");
      expect(syncIndicator(s, fr.sync_indicator, readings([0, s]), SHOW_AFTER_MS)?.progress?.bytes).toBe("12 sur 48 Mo");
      const small = syncing(counts(1, 4, 1_250_000, 3_400_000));
      expect(syncIndicator(small, en.sync_indicator, readings([0, small]), SHOW_AFTER_MS)?.progress?.bytes).toBe("1.3 of 3.4 MB");
      // Every picture in: no size any more.
      const pictures_done = syncing(counts(40, 120, 48 * MB, 48 * MB));
      expect(syncIndicator(pictures_done, en.sync_indicator, readings([0, pictures_done]), SHOW_AFTER_MS)?.progress?.bytes).toBeNull();
    });

    it("a sync over within half a second never shows as syncing", () => {
      const s = syncing(counts(1, 3));
      const seen = readings([0, s], [300, running(2, 2)]);
      expect(seen).toBeNull();
      expect(syncIndicator(running(2, 2), en.sync_indicator, seen, 600)).toEqual({ state: "synced", icon: "synced", words: "Synced · 2 devices" });
    });

    it("nothing to sync never shows as syncing", () => {
      expect(readings([0, running(2, 2)])).toBeNull();
      expect(syncIndicator(running(2, 2), en.sync_indicator, null, 10_000)?.state).toBe("synced");
    });

    it("the bar never moves back when the total grows, and moves on once the count passes it", () => {
      const seen = readings([0, syncing(counts(50, 100))], [200, syncing(counts(52, 200))]);
      const now = SHOW_AFTER_MS;
      expect(syncIndicator(syncing(counts(52, 200)), en.sync_indicator, seen, now)?.progress?.value).toBeCloseTo(0.5);
      expect(syncIndicator(syncing(counts(52, 200)), en.sync_indicator, seen, now)?.words).toBe("Syncing 52 of 200 changes");
      const later = seeSync(seen, syncing(counts(150, 200)), 900);
      expect(syncIndicator(syncing(counts(150, 200)), en.sync_indicator, later, 900)?.progress?.value).toBeCloseTo(0.75);
      // The next sync starts its bar afresh.
      const next = readings([0, syncing(counts(9, 10))], [100, running(2, 2)], [5000, syncing(counts(1, 10))]);
      expect(next?.bar).toBeCloseTo(0.1);
      expect(next?.since).toBe(5000);
    });

    it("the bar never looks full while the sync still runs, nor while more is still to be listed", () => {
      const shown = (s: PairingStatus, seen: SyncSeen | null) => syncIndicator(s, en.sync_indicator, seen, SHOW_AFTER_MS)?.progress?.value ?? 0;
      for (const [done, total] of [[1195, 1200], [40, 40]]) {
        const s = syncing(counts(done, total));
        expect(Math.round(shown(s, readings([0, s])) * 100), `${done} of ${total}`).toBeLessThan(100);
      }
      // All that was listed is done, then another list comes (v0.0.29).
      const more = syncing(counts(41, 80));
      const seen = readings([0, syncing(counts(40, 40))], [100, more]);
      expect(Math.round(shown(more, seen) * 100)).toBeLessThan(100);
    });

    it("a sync that follows the last one with no gap starts its bar and its half second afresh", () => {
      const next = syncing(counts(0, 50, 0, 0, 2));
      const seen = readings([0, syncing(counts(118, 120))], [5000, next]);
      expect(seen).toMatchObject({ since: 5000, bar: 0 });
      expect(syncIndicator(next, en.sync_indicator, seen, 5000)?.state).toBe("synced");
      expect(syncIndicator(next, en.sync_indicator, seen, 5000 + SHOW_AFTER_MS)?.progress?.value).toBe(0);
    });

    it("tells a screen reader the state, not every step, and labels the compact form with the full text", () => {
      const a = syncing(counts(37, 120, 12 * MB, 48 * MB));
      const b = syncing(counts(38, 120, 13 * MB, 48 * MB));
      const ia = syncIndicator(a, en.sync_indicator, readings([0, a]), SHOW_AFTER_MS);
      const ib = syncIndicator(b, en.sync_indicator, readings([0, a], [100, b]), SHOW_AFTER_MS);
      expect(ia?.progress?.announce).toBe("Syncing…");
      expect(ib?.progress?.announce).toBe(ia?.progress?.announce);
      expect(syncIndicator(a, fr.sync_indicator, readings([0, a]), SHOW_AFTER_MS)?.progress?.announce).toBe("Synchronisation…");
    });

    it("syncing wins over Devices online or not", () => {
      const s = running(2, 0, counts(3, 9));
      expect(syncIndicator(s, en.sync_indicator, readings([0, s]), SHOW_AFTER_MS)?.state).toBe("syncing");
    });
  });

  describe("paused (#313)", () => {
    it("says which Device went offline with changes still to sync, with a warning icon", () => {
      const s = running(2, 1, null, [3]);
      expect(syncIndicator(s, en.sync_indicator)).toEqual({
        state: "paused",
        icon: "paused",
        words: "Sync paused — Device 3 went offline",
        device: { before: "Sync paused — ", name: "Device 3", after: " went offline" },
      });
      expect(syncIndicator(s, fr.sync_indicator)?.words).toBe("Synchronisation en pause — Device 3 est hors ligne");
    });

    it("names the Device that went offline last", () => {
      expect(syncIndicator(running(3, 0, null, [4, 2]), en.sync_indicator)?.words).toBe("Sync paused — Device 2 went offline");
    });

    it("ignores a paused node that is not a member", () => {
      expect(syncIndicator(running(2, 2, null, [9]), en.sync_indicator)?.state).toBe("synced");
    });

    it("clears once the engine no longer lists the Device", () => {
      expect(syncIndicator(running(2, 2, null, []), en.sync_indicator)?.state).toBe("synced");
    });

    it("syncing wins over paused, paused over idle", () => {
      const both = running(2, 1, counts(3, 9), [3]);
      expect(syncIndicator(both, en.sync_indicator, readings([0, both]), SHOW_AFTER_MS)?.state).toBe("syncing");
      // Within the half second, it is not syncing yet: paused shows.
      expect(syncIndicator(both, en.sync_indicator, readings([0, both]), SHOW_AFTER_MS - 1)?.state).toBe("paused");
      expect(syncIndicator(running(2, 0, null, [3]), en.sync_indicator)?.state).toBe("paused");
      expect(syncIndicator(running(2, 2, null, [3]), en.sync_indicator)?.state).toBe("paused");
    });
  });
});
