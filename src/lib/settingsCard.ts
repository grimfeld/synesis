// Opening Settings at one of its cards: the sync indicator opens it with the
// Sync card in view (spec #299). The card is not part of the View, which is
// saved with the layout; it is a one-time request the Settings view takes.
import { useEffect, useRef } from "react";
import type { View } from "./panes";

export type SettingsCard = "sync";

/** Sent when a card is asked for, so a Settings view already open hears it. */
export const SETTINGS_CARD_EVENT = "synesis:settings-card";

let pending: SettingsCard | null = null;

/** Go to Settings with `card` in view. */
export function openSettingsAt(navigate: (v: View) => void, card: SettingsCard) {
  pending = card;
  navigate({ kind: "settings" });
  window.dispatchEvent(new Event(SETTINGS_CARD_EVENT));
}

/** Whether `card` was asked for; the request is used up. */
export function takeSettingsCard(card: SettingsCard): boolean {
  if (pending !== card) return false;
  pending = null;
  return true;
}

/** In the Settings view: call `show` when `card` is asked for. */
export function useSettingsCard(card: SettingsCard, show: () => void) {
  const latest = useRef(show);
  useEffect(() => {
    latest.current = show;
  });
  useEffect(() => {
    const take = () => {
      if (takeSettingsCard(card)) requestAnimationFrame(() => latest.current());
    };
    take();
    window.addEventListener(SETTINGS_CARD_EVENT, take);
    return () => window.removeEventListener(SETTINGS_CARD_EVENT, take);
  }, [card]);
}
