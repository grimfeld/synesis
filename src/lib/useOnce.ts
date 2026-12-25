// One save at a time, however often its key is pressed.
import { useRef, useState } from "react";

/**
 * `once(work)` runs `work` unless an earlier one is still running, and can run
 * again when it ends, failed or not. `busy` is for what the page shows: a
 * second press can come before it renders, so it guards nothing by itself.
 */
export function useOnce() {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const once = async (work: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await work();
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return { busy, once };
}
