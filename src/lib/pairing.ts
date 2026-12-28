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
 * event since this hook became active. `lastError`: what the last Round or
 * join that failed said, until `forgetError`: the events that follow it say
 * nothing of whether it still holds.
 */
export function usePairing(active = true) {
  const { sync } = useSyncState(active);
  const [lastEvent, setLastEvent] = useState<PairingEvent | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  useEffect(() => {
    if (!active) return;
    return syncStore.onEvent((e) => {
      setLastEvent(e);
      if (e.kind === "error") setLastError(e.message);
    });
  }, [active]);
  const forgetError = useCallback(() => setLastError(null), []);
  const refresh = useCallback(() => syncStore.refresh(), []);
  const status: PairingNodeStatus | null = sync?.state === "running" ? sync : null;
  return { sync, status, lastEvent, lastError, forgetError, refresh };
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
