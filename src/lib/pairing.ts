// Pairing state for the UI: the engine's sync state and its events, held
// once for the whole UI (`syncStore`). Used by the wizard, the Settings card
// and the sync indicator in all its forms.
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { api, type PairingEvent, type PairingNodeStatus } from "./api";
import { createSyncStore, type SyncSnapshot } from "./syncStore";

export { memberNode } from "./member";

/** The one sync state: one subscription to the engine's events, one poll. */
export const syncStore = createSyncStore({ status: () => api.pairingStatus(), onEvent: (cb) => api.onPairingEvent(cb) });

const IDLE: SyncSnapshot = { sync: null, seen: null };
const noSubscription = () => () => {};

/** The shared sync state, read only while `active`. */
export function useSyncState(active = true): SyncSnapshot {
  const snap = useSyncExternalStore(active ? syncStore.subscribe : noSubscription, syncStore.get);
  return active ? snap : IDLE;
}

/**
 * `sync`: the open Vault's whole sync state, read again on every Pairing
 * event (`sync_state` among them) and every 5 seconds. `status`: the running
 * node's status, null unless Pairing runs. `lastEvent`: the last Pairing
 * event since this hook became active or `forgetEvent` was called.
 * `sync_state` is not one: it follows every Round, a failed one too, and
 * would take that one's error away.
 */
export function usePairing(active = true) {
  const { sync } = useSyncState(active);
  const [lastEvent, setLastEvent] = useState<PairingEvent | null>(null);
  useEffect(() => {
    if (!active) return;
    return syncStore.onEvent((e) => {
      if (e.kind !== "sync_state") setLastEvent(e);
    });
  }, [active]);
  const forgetEvent = useCallback(() => setLastEvent(null), []);
  const refresh = useCallback(() => syncStore.refresh(), []);
  const status: PairingNodeStatus | null = sync?.state === "running" ? sync : null;
  return { sync, status, lastEvent, forgetEvent, refresh };
}

/** Whether this platform can scan a QR code with the camera (mobile builds only). */
export function canScan(platform: string): boolean {
  return platform === "android" || platform === "ios";
}

/** Open the camera and return the scanned pairing code, or null when cancelled/unsupported. */
export async function scanCode(): Promise<string | null> {
  try {
    const mod = await import("@tauri-apps/plugin-barcode-scanner");
    const perm = await mod.checkPermissions();
    if (perm !== "granted") {
      const asked = await mod.requestPermissions();
      if (asked !== "granted") return null;
    }
    const r = await mod.scan({ windowed: false, formats: [mod.Format.QRCode] });
    return r?.content ?? null;
  } catch {
    return null;
  }
}
