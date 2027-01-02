// Where a Pane's view was scrolled, kept while the Pane is off screen (spec
// #642): a tab not shown keeps its Panes in state but not on the page, so
// that no live Map or editor stays behind it. When it is shown again its
// views mount afresh, and this puts their scrollers back where they were.
//
// Kept per Pane (its `key`) and per view: a Pane that showed something else
// since starts at the top as any new view does. In memory only, never saved,
// and let go with the last tab holding its Pane (`pruneScroll`).

import type { TabsState } from "@/lib/panes";

interface Kept {
  /** The view the Pane showed, as JSON. */
  view: string;
  /** Each scroller that was scrolled, found again by its class and its place among those with the same. */
  at: { cls: string; nth: number; top: number; left: number }[];
}

const kept = new Map<number, Kept>();

/** Let go of the scroll kept for Panes no tab in `s` holds any more. */
export function pruneScroll(s: TabsState) {
  const open = new Set(s.tabs.flatMap((t) => t.panes.map((p) => p.key)));
  for (const key of kept.keys()) if (!open.has(key)) kept.delete(key);
}

/** How long a view may take to load before its scroll is put back as far as it goes. */
const RESTORE_MS = 3000;

function scrollers(root: HTMLElement): HTMLElement[] {
  const found: HTMLElement[] = [];
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const el = n as HTMLElement;
    const s = getComputedStyle(el);
    if (/(auto|scroll)/.test(s.overflowY + s.overflowX)) found.push(el);
  }
  return found;
}

/** Keep where the scrollers in `root` stand, for Pane `key` showing `view`. */
export function keepScroll(key: number, view: unknown, root: HTMLElement) {
  const count = new Map<string, number>();
  const at: Kept["at"] = [];
  for (const el of scrollers(root)) {
    const cls = el.className;
    const nth = count.get(cls) ?? 0;
    count.set(cls, nth + 1);
    if (el.scrollTop > 0 || el.scrollLeft > 0) at.push({ cls, nth, top: el.scrollTop, left: el.scrollLeft });
  }
  if (at.length) kept.set(key, { view: JSON.stringify(view), at });
  else kept.delete(key);
}

/**
 * Put back what `keepScroll` kept for Pane `key`, if it still shows `view`:
 * as soon as each scroller is there with room enough, else as far as it goes
 * once the view has had time to load. A wheel, a press or a key in `root`
 * first leaves the scroll to the user. Returns the cancel, which says
 * whether it was still putting the scroll back: then what was kept stays
 * kept (a Strict Mode remount, a tab left again at once), rather than being
 * replaced by the top of a view not loaded yet.
 */
export function restoreScroll(key: number, view: unknown, root: HTMLElement): () => boolean {
  const k = kept.get(key);
  if (!k || k.view !== JSON.stringify(view)) return () => false;
  let pending = k.at;
  let frame = 0;
  let done = false;
  const start = performance.now();
  const stop = () => {
    const was = !done;
    done = true;
    cancelAnimationFrame(frame);
    for (const type of ["wheel", "pointerdown", "keydown"]) root.removeEventListener(type, stop, true);
    return was;
  };
  for (const type of ["wheel", "pointerdown", "keydown"]) root.addEventListener(type, stop, { capture: true, passive: true });
  const step = () => {
    const timedOut = performance.now() - start > RESTORE_MS;
    const byClass = new Map<string, HTMLElement[]>();
    for (const el of scrollers(root)) byClass.set(el.className, [...(byClass.get(el.className) ?? []), el]);
    pending = pending.filter((a) => {
      const el = byClass.get(a.cls)?.[a.nth];
      if (!el) return !timedOut;
      const room = el.scrollHeight - el.clientHeight >= a.top && el.scrollWidth - el.clientWidth >= a.left;
      if (!room && !timedOut) return true;
      el.scrollTop = a.top;
      el.scrollLeft = a.left;
      return false;
    });
    if (pending.length && !timedOut) frame = requestAnimationFrame(step);
    else stop();
  };
  step();
  return stop;
}
