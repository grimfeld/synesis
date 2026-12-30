// Hiding a Bible place's name for the whole Vault, and showing it again
// (PLAN §51), from whichever panel asked. The toast's Undo can outlive the
// panel that hid the name (another document opened meanwhile), so the panel
// on screen hears of the change here, as it hears a Paired Device's through
// `onConfigChanged`, and is told which name came back so it can move the
// focus to it.
import { getActiveEditor } from "@/editor/active";
import { api } from "./api";

/**
 * Hears a hide (`restored` undefined) or a show (`restored` the name shown
 * again). Returns true when it takes the focus for the restored name.
 */
type Listener = (restored?: string) => boolean | void;

const listeners = new Set<Listener>();

/** Call `cb` after this app hid or showed a name; returns the unsubscribe. */
export function onHiddenPlacesChanged(cb: Listener): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

function changed(restored?: string): boolean {
  let taken = false;
  for (const cb of [...listeners]) if (cb(restored) === true) taken = true;
  return taken;
}

/** Hide `name` for the whole Vault. */
export async function hideNamedPlace(name: string): Promise<void> {
  await api.hideNamedPlace(name);
  changed();
}

const onBody = () => document.activeElement == null || document.activeElement === document.body;

/**
 * Offer the hidden `name` again. The suggestions on screen move the focus to
 * it; when none are shown, a focus left on the page body goes to the
 * document's editor, else (reading mode, whose text takes no focus) to the
 * reading mode button, which brings the suggestions back.
 */
export async function showNamedPlace(name: string): Promise<void> {
  await api.showNamedPlace(name);
  if (changed(name) || !onBody()) return;
  getActiveEditor()?.focus();
  if (onBody()) document.querySelector<HTMLElement>("[data-testid=reading-toggle]")?.focus();
}
