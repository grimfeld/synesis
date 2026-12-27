// The sync indicator's logic (spec #299): the open Vault's sync state in,
// the words and the icon out. The sidebar footer and Settings → Sync show
// the same words; the compact form in the top bars uses the icon.
import type { PairingStatus } from "./api";
import { memberNode } from "./pairing";

/** The words the indicator uses, `t.sync_indicator`. */
export interface SyncIndicatorWords {
  connecting: string;
  synced: (n: number) => string;
  no_device_online: string;
  paused: string;
}

export type SyncIndicatorState = "connecting" | "synced" | "offline" | "damaged";
export type SyncIndicatorIcon = "connecting" | "synced" | "offline" | "paused";

export interface SyncIndicator {
  state: SyncIndicatorState;
  icon: SyncIndicatorIcon;
  words: string;
}

/**
 * What the indicator shows, or null for nothing: not paired, or paired with
 * no other Device yet. Idle, it counts the other Devices online now.
 */
export function syncIndicator(status: PairingStatus | null, w: SyncIndicatorWords): SyncIndicator | null {
  if (!status) return null;
  switch (status.state) {
    case "not_paired":
      return null;
    case "starting":
      return { state: "connecting", icon: "connecting", words: w.connecting };
    case "damaged":
      return { state: "damaged", icon: "paused", words: w.paused };
    case "running": {
      if (status.joining) return { state: "connecting", icon: "connecting", words: w.connecting };
      const others = new Set(status.members.map(memberNode).filter((n) => n !== status.node));
      if (others.size === 0) return null;
      const online = status.connected.filter((n) => others.has(n)).length;
      return online > 0 ? { state: "synced", icon: "synced", words: w.synced(online) } : { state: "offline", icon: "offline", words: w.no_device_online };
    }
  }
}
