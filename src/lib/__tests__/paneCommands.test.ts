// The Pane and Window Commands (spec #35, #51): which ones the palette offers,
// and what each does. Vitest: `npm run test:unit`.
import { createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/windows", async (orig) => ({
  ...(await orig<typeof import("@/lib/windows")>()),
  openInNewWindow: vi.fn(() => Promise.resolve()),
}));

import { paneCommands, tabCommands } from "@/lib/commands";
import { openInNewWindow } from "@/lib/windows";
import {
  activePane,
  initialPanes,
  initialTabs,
  panesReducer,
  tabsReducer,
  type PanesState,
  type View,
} from "@/lib/panes";
import { en } from "@/i18n/en";

const doc: View = { kind: "doc", id: "notes/a.md" };
const one = panesReducer(initialPanes(), { type: "open", view: doc });
const two = panesReducer(one, { type: "openInOther", view: { kind: "home" } });

function palette(panes: PanesState, o: { fit?: boolean; windows?: boolean } = {}) {
  const store = {
    twoPanesFit: o.fit ?? true,
    view: activePane(panes).view,
    panes,
    openInOther: vi.fn(),
    dispatchPanes: vi.fn(),
  };
  const list = paneCommands(store, en, o.windows ?? false);
  const run = (id: string) => list.find((c) => c.id === id)!.run();
  return { ids: list.map((c) => c.id), titles: list.map((c) => c.title), run, store };
}

describe("the Pane Commands", () => {
  it("offer Open in other Pane where two fit, opening what the last-used Pane shows", () => {
    const p = palette(one);
    expect(p.ids).toEqual(["pane.open_other"]);
    expect(p.titles).toEqual([en.pane_open_other]);
    p.run("pane.open_other");
    expect(p.store.openInOther).toHaveBeenCalledWith(doc);
    expect(palette(one, { fit: false }).ids).toEqual([]);
  });

  // The palette runs it from a timeout, where React renders the new Pane in a
  // task of its own: on a busy machine the next frame, where the focus moves,
  // can come first (CI, PR #712). The Pane must be there by then.
  it("open the other Pane before the next frame, so the focus lands in it", async () => {
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    let open = () => {};
    function Panes() {
      const [count, setCount] = useState(1);
      open = () => setCount(2);
      return createElement(
        "div",
        null,
        [0, 1].slice(0, count).map((i) =>
          createElement("div", {
            key: i,
            "data-testid": "pane",
            "data-pane": i,
            "data-last-used": String(i === count - 1),
          }),
        ),
      );
    }
    flushSync(() => root.render(createElement(Panes)));
    // The frame before React's task.
    const raf = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 0;
    });
    try {
      const store = { twoPanesFit: true, view: doc, panes: one, openInOther: () => open(), dispatchPanes: vi.fn() };
      const list = paneCommands(store, en, false);
      await new Promise<void>((r) =>
        setTimeout(() => {
          list.find((c) => c.id === "pane.open_other")!.run();
          r();
        }, 0),
      );
      expect(document.activeElement?.closest("[data-testid=pane]")?.getAttribute("data-pane")).toBe("1");
    } finally {
      raf.mockRestore();
      root.unmount();
      host.remove();
    }
  });

  it("offer Close Pane and Swap Panes only with two open", () => {
    const p = palette(two, { fit: false });
    expect(p.ids).toEqual(["pane.close", "pane.swap"]);
    p.run("pane.close");
    p.run("pane.swap");
    expect(p.store.dispatchPanes.mock.calls).toEqual([[{ type: "close" }], [{ type: "swap" }]]);
  });

  it("offer Open in new Window for a document, where there are Windows", () => {
    const p = palette(one, { fit: false, windows: true });
    expect(p.ids).toEqual(["window.open"]);
    p.run("window.open");
    expect(openInNewWindow).toHaveBeenCalledWith("notes/a.md");
    expect(palette(one, { fit: false }).ids).toEqual([]);
    expect(palette(initialPanes(), { fit: false, windows: true }).ids).toEqual([]);
  });
});

const home = { view: { kind: "home" } as const, docTab: "talk" as const };

describe("the tab Commands", () => {
  it("offer New tab with Mod+T where tabs are available, opening a tab", () => {
    const dispatchPanes = vi.fn();
    const list = tabCommands({ ...home, twoPanesFit: true, dispatchPanes, tabs: initialTabs() }, en);
    const newTab = list.find((c) => c.id === "tab.new");
    expect([newTab?.title, newTab?.shortcut]).toEqual([en.tab_new, "Mod+T"]);
    newTab!.run();
    expect(dispatchPanes).toHaveBeenCalledWith({ type: "newTab" });
    expect(tabCommands({ ...home, twoPanesFit: false, dispatchPanes, tabs: initialTabs() }, en)).toEqual([]);
  });

  it("offer Open in new tab where tabs are available, opening the page in use with its face in a tab shown at once", () => {
    const dispatchPanes = vi.fn();
    const view = { kind: "doc", id: "notes/a.md" } as const;
    const list = tabCommands({ view, docTab: "split", twoPanesFit: true, dispatchPanes, tabs: initialTabs() }, en);
    const open = list.find((c) => c.id === "tab.open_new");
    expect(open?.title).toBe(en.tab_open_new);
    open!.run();
    expect(dispatchPanes).toHaveBeenCalledWith({ type: "newTab", view, docTab: "split" });
    const ids = tabCommands({ view, docTab: "talk", twoPanesFit: false, dispatchPanes, tabs: initialTabs() }, en).map((c) => c.id);
    expect(ids).not.toContain("tab.open_new");
  });

  it("offer Next and Previous tab on Ctrl+Tab and Ctrl+Shift+Tab with two tabs, over the editor", () => {
    const dispatchPanes = vi.fn();
    const tabs = tabsReducer(initialTabs(), { type: "newTab" });
    const list = tabCommands({ ...home, twoPanesFit: true, dispatchPanes, tabs }, en);
    const cycle = list.filter((c) => c.id === "tab.next" || c.id === "tab.previous");
    expect(cycle.map((c) => [c.id, c.title, c.shortcut, c.overEditor])).toEqual([
      ["tab.next", en.tab_next, "Ctrl+Tab", true],
      ["tab.previous", en.tab_previous, "Ctrl+Shift+Tab", true],
    ]);
    cycle[0].run();
    expect(dispatchPanes).toHaveBeenLastCalledWith({ type: "cycleTab", step: 1 });
    cycle[1].run();
    expect(dispatchPanes).toHaveBeenLastCalledWith({ type: "cycleTab", step: -1 });
  });

  it("leave Ctrl+Tab alone with one tab, or where tabs aren't available", () => {
    const dispatchPanes = vi.fn();
    const ids = (twoPanesFit: boolean, tabs = initialTabs()) =>
      tabCommands({ ...home, twoPanesFit, dispatchPanes, tabs }, en).map((c) => c.id);
    expect(ids(true)).toEqual(["tab.new", "tab.open_new"]);
    expect(ids(false, tabsReducer(initialTabs(), { type: "newTab" }))).toEqual([]);
  });

  it("offer Close tab with Mod+W only with a tab to close, closing the one shown", () => {
    const dispatchPanes = vi.fn();
    const twoTabs = tabsReducer(initialTabs(), { type: "newTab" });
    const close = tabCommands({ ...home, twoPanesFit: true, tabs: twoTabs, dispatchPanes }, en).find((c) => c.id === "tab.close");
    expect([close?.title, close?.shortcut, close?.inAppMenu]).toEqual([en.tab_close, "Mod+W", true]);
    close!.run();
    expect(dispatchPanes).toHaveBeenCalledWith({ type: "closeTab" });
    const ids = (o: { twoPanesFit: boolean; tabs: typeof twoTabs }) =>
      tabCommands({ ...home, ...o, dispatchPanes }, en).map((c) => c.id);
    expect(ids({ twoPanesFit: true, tabs: initialTabs() })).not.toContain("tab.close");
    expect(ids({ twoPanesFit: false, tabs: twoTabs })).not.toContain("tab.close");
  });
});
