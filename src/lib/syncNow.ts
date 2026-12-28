// "Sync now" (#312): pressing it starts a Round with every Device online at
// that moment, and the button spins until a Round started after the press
// has ended with each of them. Rounds are numbered as they start
// (`round_started`), and the status keeps the number of the last one that
// ended with each Device (`round_ended`), so a Round already under way at
// the press, numbered at most `round_started`, does not end the wait.
import type { PairingStatus } from "./api";
import { memberNode } from "./pairing";

/** What a press waits for: these Devices (node ids), each to end a Round numbered past `after`. */
export interface SyncNowWait {
  devices: string[];
  after: number;
}

/**
 * What a press waits for, from the status `pairing_sync_now` answered with
 * (as it was at the press). Null when no Device is online: nothing to wait for.
 */
export function syncNowWait(pressed: PairingStatus | null): SyncNowWait | null {
  if (pressed?.state !== "running") return null;
  const others = new Set(pressed.members.map(memberNode).filter((n) => n !== pressed.node));
  const devices = pressed.connected.filter((n) => others.has(n));
  return devices.length > 0 ? { devices, after: pressed.round_started } : null;
}

/**
 * Whether the wait is over: every Device waited for has ended a Round
 * started after the press, or is no longer online (its Round was cut, or
 * never started), or Pairing stopped.
 */
export function syncNowDone(wait: SyncNowWait, status: PairingStatus | null): boolean {
  if (status?.state !== "running") return true;
  return wait.devices.every((n) => !status.connected.includes(n) || (status.round_ended[n] ?? 0) > wait.after);
}
