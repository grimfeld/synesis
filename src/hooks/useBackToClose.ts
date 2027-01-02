// A layer over the page that the phone's Back closes (spec #627, ticket #630:
// an enlarged Map card). Opening it adds a step to the page's history, so
// Back (the Android button or gesture, a browser's Back) takes that step away
// and closes it instead of leaving the app; closing it any other way (its
// button, Escape) takes the step back itself, so the history is as before,
// and so does the layer going away while open (a page opened from it): no
// step is left for Back to take to nothing.
// Opened from the handler that opens it, not from an effect: StrictMode runs
// effects twice, and each run would add a step.
import { useCallback, useEffect, useRef } from "react";

const KEY = "synesisLayer";

export function useBackToClose(isOpen: boolean, setOpen: (open: boolean) => void) {
  const step = useRef<string | null>(null);
  const setOpenNow = useRef(setOpen);
  setOpenNow.current = setOpen;

  const open = useCallback(() => {
    const id = Math.random().toString(36).slice(2);
    try {
      history.pushState({ ...(history.state ?? {}), [KEY]: id }, "");
      step.current = id;
    } catch {
      // A page that cannot add to its history still opens; Back then does nothing here.
      step.current = null;
    }
    setOpenNow.current(true);
  }, []);

  const close = useCallback(() => {
    const id = step.current;
    step.current = null;
    // Its step still on top: going back closes it (`popstate` below).
    if (id && (history.state as Record<string, unknown> | null)?.[KEY] === id) history.back();
    else setOpenNow.current(false);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onBack = () => {
      step.current = null;
      setOpenNow.current(false);
    };
    window.addEventListener("popstate", onBack);
    return () => window.removeEventListener("popstate", onBack);
  }, [isOpen]);

  // Gone while open: its step, still on top, goes with it. StrictMode's
  // rehearsal of this cleanup runs before anything opened, with no step yet.
  useEffect(
    () => () => {
      const id = step.current;
      step.current = null;
      if (id && (history.state as Record<string, unknown> | null)?.[KEY] === id) history.back();
    },
    [],
  );

  return { open, close };
}
