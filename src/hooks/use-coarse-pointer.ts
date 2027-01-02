// Whether the page's main pointer is a finger (a phone, a tablet), rather than
// a mouse or a trackpad: what to call pressing something, a tap or a click.
// Its width says nothing of this: a tablet is wide, a mouse drives a narrow window.
import { useSyncExternalStore } from "react";

const QUERY = "(pointer: coarse)";

function subscribe(changed: () => void) {
  const mql = window.matchMedia(QUERY);
  mql.addEventListener("change", changed);
  return () => mql.removeEventListener("change", changed);
}

export function useCoarsePointer(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(QUERY).matches,
    () => false,
  );
}
