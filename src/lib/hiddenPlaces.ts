// Hiding a Bible place's name for the whole Vault, and showing it again
// (PLAN §51), from whichever panel asked. The toast's Undo can outlive the
// panel that hid the name (another document opened meanwhile), so the panel
// on screen hears of the change here, as it hears a Paired Device's through
// `onConfigChanged`.
import { api } from "./api";

const listeners = new Set<() => void>();

/** Call `cb` after this app hid or showed a name; returns the unsubscribe. */
export function onHiddenPlacesChanged(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

function changed() {
  for (const cb of [...listeners]) cb();
}

/** Hide `name` for the whole Vault. */
export async function hideNamedPlace(name: string): Promise<void> {
  await api.hideNamedPlace(name);
  changed();
}

/** Offer the hidden `name` again. */
export async function showNamedPlace(name: string): Promise<void> {
  await api.showNamedPlace(name);
  changed();
}
