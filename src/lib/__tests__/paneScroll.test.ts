// Where a Pane was scrolled, kept while its tab is not shown (spec #642).
// Vitest: `npm run test:unit`.
import { describe, expect, it } from "vitest";
import { initialTabs, tabsReducer } from "@/lib/panes";
import { keepScroll, pruneScroll, restoreScroll } from "@/lib/paneScroll";

const view = { kind: "home" };

/** A Pane's box holding one scroller, scrolled `top` down, with no room yet to scroll back. */
function paneBox(top: number): HTMLElement {
  const root = document.createElement("div");
  const scroller = document.createElement("div");
  scroller.className = "talk";
  scroller.style.overflowY = "auto";
  Object.defineProperty(scroller, "scrollTop", { value: top, writable: true });
  root.append(scroller);
  document.body.append(root);
  return root;
}

/** Whether a scroll is still kept for Pane `key`: its restore waits for room, and its cancel says so. */
const stillKept = (key: number) => restoreScroll(key, view, paneBox(0))();

describe("the scroll kept per Pane", () => {
  it("is let go once no tab holds its Pane, and kept while one does", () => {
    const two = tabsReducer(initialTabs(), { type: "newTab" });
    const [first, second] = two.tabs.map((t) => t.panes[0].key);
    keepScroll(first, view, paneBox(240));
    keepScroll(second, view, paneBox(120));
    const one = tabsReducer(two, { type: "closeTab", index: 0 });
    pruneScroll(one);
    expect(stillKept(first)).toBe(false);
    expect(stillKept(second)).toBe(true);
  });
});
