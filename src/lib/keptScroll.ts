// Where a Pane's step was scrolled, so Back returns to the same spot (spec
// #615: a link opened from a Dashboard's card, then Back). A step is the View
// object in the Pane's history: Back hands back that very object, so it keys
// the spots, and a step dropped from the history takes its spots with it.
import { useEffect, useRef, type UIEvent } from "react";
import { useStore } from "./store";

const kept = new WeakMap<object, Map<string, number>>();

/** How many frames a spot the box is not yet tall enough for is tried again. */
const RESTORE_FRAMES = 60;
/** What the reader does to scroll elsewhere, which ends the trying. */
const READER_MOVES = ["wheel", "touchstart", "keydown", "pointerdown"] as const;

/**
 * Keep and restore the scroll of one box of the current step, named `name`
 * among that step's boxes. Give the box `ref` and `onScroll`; `ready` says its
 * content is there, tall as it will be. Restored once, after the effects of
 * what the box holds (an editor draws its text in its own effect).
 */
export function useKeptScroll<T extends HTMLElement>(name: string, ready: boolean) {
  const step = useStore().view;
  const ref = useRef<T>(null);
  const restored = useRef(false);
  useEffect(() => {
    const el = ref.current;
    if (!ready || restored.current || !el) return;
    restored.current = true;
    const top = kept.get(step)?.get(name);
    if (top === undefined) return;
    // An editor measures its lines as they are drawn, so the box may not be
    // tall enough yet for the spot: try again a few frames, until it is
    // reached or the reader scrolls elsewhere.
    let frames = RESTORE_FRAMES;
    let frame = 0;
    let done = false;
    const stop = () => {
      done = true;
      cancelAnimationFrame(frame);
    };
    const tryAt = () => {
      el.scrollTop = top;
      if (Math.abs(el.scrollTop - top) > 1 && --frames > 0) frame = requestAnimationFrame(tryAt);
      else done = true;
    };
    tryAt();
    for (const ev of READER_MOVES) el.addEventListener(ev, stop, { once: true, passive: true });
    return () => {
      // Cut short by the page, not by the reader: the next run tries again.
      if (!done) restored.current = false;
      cancelAnimationFrame(frame);
      for (const ev of READER_MOVES) el.removeEventListener(ev, stop);
    };
  }, [ready, step, name]);
  const onScroll = (e: UIEvent<T>) => {
    let spots = kept.get(step);
    if (!spots) kept.set(step, (spots = new Map()));
    spots.set(name, e.currentTarget.scrollTop);
  };
  return { ref, onScroll };
}
