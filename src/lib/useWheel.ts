// The wheel over a drawing that pans or zooms with it (the Family tree, the
// Graph, a Board): taken whole, so the app behind does not scroll as well.
import { useEffect, useRef, type RefObject } from "react";

/**
 * `onWheel` on `box`, the browser's own scroll cancelled. A native listener:
 * React's `onWheel` is a passive one, which cannot cancel anything. `box` may
 * come and go with the renders of the component calling this.
 */
export function useWheel(box: RefObject<Element | null>, onWheel: (e: WheelEvent) => void) {
  const latest = useRef(onWheel);
  latest.current = onWheel;
  // Every render, not once: the drawing is not there until its data is.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const listen = (e: Event) => {
      e.preventDefault();
      latest.current(e as WheelEvent);
    };
    el.addEventListener("wheel", listen, { passive: false });
    return () => el.removeEventListener("wheel", listen);
  });
}
