// "Sync now" (#312): what a press waits for, and when the wait is over.
import { describe, expect, it } from "vitest";
import type { PairingMember, PairingStatus } from "./api";
import { syncNowDone, syncNowWait } from "./syncNow";

const member = (byte: number): PairingMember => ({ node: Array(32).fill(byte), device_id: `dev${byte}`, name: `Device ${byte}`, platform: "linux" });
const hex = (byte: number) => byte.toString(16).padStart(2, "0").repeat(32);

/** This Device (0x01) with 0x02 and 0x03; `online` are the others online now. */
function running(online: number[], started: number, ended: Record<number, number> = {}): PairingStatus {
  return {
    state: "running",
    node: hex(1),
    relay: null,
    connected: online.map(hex),
    pending: [],
    members: [member(1), member(2), member(3)],
    joining: false,
    round_started: started,
    round_ended: Object.fromEntries(Object.entries(ended).map(([b, r]) => [hex(Number(b)), r])),
    progress: null,
    paused: [],
  };
}

describe("syncNowWait", () => {
  it("waits for every other Device online at the press, past the last Round started", () => {
    expect(syncNowWait(running([2, 3], 7, { 2: 6, 3: 7 }))).toEqual({ devices: [hex(2), hex(3)], after: 7 });
  });

  it("waits for nothing with no Device online, or when Pairing does not run", () => {
    expect(syncNowWait(running([], 7))).toBeNull();
    expect(syncNowWait({ state: "not_paired" })).toBeNull();
    expect(syncNowWait({ state: "starting" })).toBeNull();
  });

  it("counts only members: a stranger connected is not a Device online", () => {
    const s = running([2], 1);
    if (s.state === "running") s.connected.push(hex(9));
    expect(syncNowWait(s)).toEqual({ devices: [hex(2)], after: 1 });
  });
});

describe("syncNowDone", () => {
  const wait = { devices: [hex(2), hex(3)], after: 7 };

  it("is not done until a Round started after the press has ended with each Device", () => {
    expect(syncNowDone(wait, running([2, 3], 9, { 2: 8, 3: 7 }))).toBe(false);
    expect(syncNowDone(wait, running([2, 3], 9, { 2: 8, 3: 9 }))).toBe(true);
  });

  it("a Round under way at the press does not end it: its number is at most the press's", () => {
    // Round 7 with Device 3 was under way at the press; it has ended now.
    expect(syncNowDone(wait, running([2, 3], 8, { 2: 8, 3: 7 }))).toBe(false);
  });

  it("a Device gone offline meanwhile is no longer waited for", () => {
    expect(syncNowDone(wait, running([2], 8, { 2: 8, 3: 6 }))).toBe(true);
  });

  it("ends when Pairing stops", () => {
    expect(syncNowDone(wait, { state: "not_paired" })).toBe(true);
    expect(syncNowDone(wait, null)).toBe(true);
  });
});
