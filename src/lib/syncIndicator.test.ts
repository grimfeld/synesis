// The sync indicator's logic (spec #299): the sync state in, the words and
// the icon out. The words are checked in both languages.
import { describe, expect, it } from "vitest";
import { en } from "@/i18n/en";
import { fr } from "@/i18n/fr";
import type { PairingMember, PairingStatus } from "./api";
import { syncIndicator } from "./syncIndicator";

const member = (byte: number, name: string): PairingMember => ({ node: Array(32).fill(byte), device_id: `dev${byte}`, name, platform: "linux" });
const hex = (byte: number) => byte.toString(16).padStart(2, "0").repeat(32);

/** This Device (0x01) running with `others`, `online` of them online now. */
function running(others: number, online: number): PairingStatus {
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
  };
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
});
