// The Pane model (Vitest, jsdom): `npm run test:unit`.
import { describe, expect, it } from "vitest";
import {
  activePane,
  docView,
  initialPanes,
  initialTabs,
  keepLayout,
  clickHandlers,
  clickTarget,
  otherPane,
  panesReducer,
  readLayout,
  restoreLayout,
  restoreTab,
  savedLayout,
  savedTab,
  shownPanes,
  tabsReducer,
  type PaneAction,
  type PanesState,
  type TabsState,
} from "../panes";

const doc = (id: string) => ({ kind: "doc", id }) as const;

function run(...actions: PaneAction[]): PanesState {
  return actions.reduce(panesReducer, initialPanes());
}

/** `s` as the only tab of a Window. */
function tabsOf(s: PanesState): TabsState {
  return { tabs: [{ ...s, key: 0 }], shown: 0 };
}

describe("open", () => {
  it("starts on Home in a single Pane", () => {
    const s = initialPanes();
    expect(s.panes).toHaveLength(1);
    expect(s.panes[0].view).toEqual({ kind: "home" });
    expect(s.lastUsed).toBe(0);
  });

  it("opens in the last-used Pane and Back returns", () => {
    const s = run({ type: "open", view: doc("a") }, { type: "open", view: doc("b") }, { type: "back" });
    expect(s.panes[0].view).toEqual(doc("a"));
  });
});

describe("forward", () => {
  it("returns to where Back came from, and a new open clears it", () => {
    const s = run({ type: "open", view: doc("a") }, { type: "back" }, { type: "forward" });
    expect(s.panes[0].view).toEqual(doc("a"));
    const t = run({ type: "open", view: doc("a") }, { type: "back" }, { type: "open", view: doc("b") }, { type: "forward" });
    expect(t.panes[0].view).toEqual(doc("b"));
  });
});

describe("a Writing opened at a Section", () => {
  it("is a doc view carrying the heading path, or a plain one without", () => {
    expect(docView("a", ["par. 12", "Hope"])).toEqual({ kind: "doc", id: "a", section: ["par. 12", "Hope"] });
    expect(docView("a")).toEqual(doc("a"));
    expect(docView("a", [])).toEqual(doc("a"));
  });

  it("keeps its Section through Back and Forward", () => {
    const at = docView("a", ["par. 12"]);
    const s = run({ type: "open", view: at }, { type: "open", view: doc("b") }, { type: "back" });
    expect(s.panes[0].view).toEqual(at);
    const t = run({ type: "open", view: at }, { type: "back" }, { type: "forward" });
    expect(t.panes[0].view).toEqual(at);
  });

  it("keeps its Section when opened in the other Pane", () => {
    const at = docView("a", ["Hope"]);
    const s = run({ type: "openInOther", view: at });
    expect(s.panes[1]?.view).toEqual(at);
  });

  it("is a new view each time, so opening the same Section again scrolls again", () => {
    const s = run({ type: "open", view: docView("a", ["Hope"]) }, { type: "open", view: docView("a", ["Hope"]) });
    expect(s.panes[0].back.at(-1)).not.toBe(s.panes[0].view);
  });
});

describe("openInOther", () => {
  it("opens a second Pane from a single one and uses it", () => {
    const s = run({ type: "open", view: doc("a") }, { type: "openInOther", view: doc("b") });
    expect(s.panes.map((p) => p.view)).toEqual([doc("a"), doc("b")]);
    expect(s.lastUsed).toBe(1);
    expect(s.panes[1]?.back).toEqual([]);
  });

  it("with two Panes, opens in the one not last used", () => {
    const s = run(
      { type: "openInOther", view: doc("b") },
      { type: "openInOther", view: doc("c") },
    );
    expect(s.panes.map((p) => p.view)).toEqual([doc("c"), doc("b")]);
    expect(s.lastUsed).toBe(0);
    expect(s.panes[0].back).toEqual([{ kind: "home" }]);
  });
});

describe("per-Pane history", () => {
  // Left: home → a → b. Right: c → d. Last used: the right.
  const twoPanes = [
    { type: "open", view: doc("a") },
    { type: "open", view: doc("b") },
    { type: "openInOther", view: doc("c") },
    { type: "open", view: doc("d") },
  ] satisfies PaneAction[];

  it("Back moves only the last-used Pane", () => {
    const s = run(...twoPanes, { type: "back" });
    expect(s.panes.map((p) => p.view)).toEqual([doc("b"), doc("c")]);
  });

  it("Back follows focus to the other Pane", () => {
    const s = run(...twoPanes, { type: "focus", pane: 0 }, { type: "back" }, { type: "back" });
    expect(s.panes.map((p) => p.view)).toEqual([{ kind: "home" }, doc("d")]);
    expect(run(...twoPanes, { type: "focus", pane: 0 }, { type: "back" }, { type: "forward" }).panes[0].view).toEqual(doc("b"));
  });
});

describe("focus", () => {
  it("sets the last-used Pane", () => {
    const s = run({ type: "openInOther", view: doc("b") }, { type: "focus", pane: 0 });
    expect(s.lastUsed).toBe(0);
  });

  it("ignores a Pane that is not open", () => {
    expect(run({ type: "focus", pane: 1 }).lastUsed).toBe(0);
  });
});

describe("close", () => {
  it("closes the last-used Pane and keeps the other, with its history", () => {
    const s = run({ type: "open", view: doc("a") }, { type: "openInOther", view: doc("b") }, { type: "close" });
    expect(s.panes).toHaveLength(1);
    expect(s.panes[0].view).toEqual(doc("a"));
    expect(s.panes[0].back).toEqual([{ kind: "home" }]);
    expect(s.lastUsed).toBe(0);
  });

  it("closes a named Pane", () => {
    const s = run({ type: "open", view: doc("a") }, { type: "openInOther", view: doc("b") }, { type: "close", pane: 0 });
    expect(s.panes.map((p) => p.view)).toEqual([doc("b")]);
    expect(s.lastUsed).toBe(0);
  });

  it("never closes the last Pane", () => {
    const s = run({ type: "open", view: doc("a") }, { type: "close" });
    expect(s.panes.map((p) => p.view)).toEqual([doc("a")]);
  });
});

describe("talk and Board, per Pane", () => {
  it("sets the face and the split ratio of the last-used Pane only", () => {
    const s = run(
      { type: "openInOther", view: doc("b") },
      { type: "setDocTab", tab: "split" },
      { type: "setSplitRatio", ratio: 0.3 },
    );
    expect(s.panes[1]).toMatchObject({ docTab: "split", splitRatio: 0.3 });
    expect(s.panes[0]).toMatchObject({ docTab: "talk", splitRatio: 0.5 });
  });

  it("keeps the face across navigation, as the single split did", () => {
    const s = run({ type: "setDocTab", tab: "split" }, { type: "open", view: doc("a") });
    expect(s.panes[0].docTab).toBe("split");
  });
});

describe("reset", () => {
  it("returns to a single Pane on Home with no history", () => {
    const s = run({ type: "open", view: doc("a") }, { type: "openInOther", view: doc("b") }, { type: "reset" });
    const { panes, ...rest } = initialPanes();
    expect({ ...s, panes: s.panes.map(({ key: _, ...p }) => p) }).toEqual({
      ...rest,
      panes: panes.map(({ key: _, ...p }) => p),
    });
  });
});

describe("Pane identity", () => {
  it("follows each Pane through a Swap, so its editor is moved and not remounted", () => {
    const s = run({ type: "open", view: doc("a") }, { type: "openInOther", view: doc("b") });
    const [k0, k1] = s.panes.map((p) => p.key);
    expect(k0).not.toBe(k1);
    const swapped = panesReducer(s, { type: "swap" });
    expect(swapped.panes.map((p) => p.key)).toEqual([k1, k0]);
  });

  it("stays with the Pane left when the first one closes", () => {
    const s = run({ type: "open", view: doc("a") }, { type: "openInOther", view: doc("b") });
    const closed = panesReducer(s, { type: "close", pane: 0 });
    expect(closed.panes.map((p) => p.key)).toEqual([s.panes[1]!.key]);
  });

  it("stays with a Pane as it navigates", () => {
    const s = run({ type: "open", view: doc("a") });
    expect(panesReducer(s, { type: "open", view: doc("b") }).panes[0].key).toBe(s.panes[0].key);
  });
});

describe("history limit", () => {
  it("keeps the last 50 views", () => {
    const opens = Array.from({ length: 60 }, (_, i) => ({ type: "open", view: doc(`d${i}`) }) as PaneAction);
    const s = run(...opens);
    expect(s.panes[0].back).toHaveLength(50);
    expect(s.panes[0].back[49]).toEqual(doc("d58"));
  });
});

describe("shownPanes", () => {
  const two = run({ type: "open", view: doc("a") }, { type: "openInOther", view: doc("b") });

  it("shows both Panes when each fits its minimum", () => {
    expect(shownPanes(two, 1280)).toEqual([0, 1]);
  });

  it("collapses to the last-used Pane when narrow, keeping the other", () => {
    expect(shownPanes(two, 375)).toEqual([1]);
    expect(shownPanes(panesReducer(two, { type: "focus", pane: 0 }), 375)).toEqual([0]);
    expect(two.panes).toHaveLength(2);
  });

  it("shows a single Pane at any width", () => {
    expect(shownPanes(initialPanes(), 375)).toEqual([0]);
    expect(shownPanes(initialPanes(), 1280)).toEqual([0]);
  });
});

describe("swap", () => {
  it("swaps the sides, and the last-used Pane moves with its document", () => {
    const s = run({ type: "open", view: doc("a") }, { type: "openInOther", view: doc("b") }, { type: "swap" });
    expect(s.panes.map((p) => p.view)).toEqual([doc("b"), doc("a")]);
    expect(s.lastUsed).toBe(0);
  });

  it("does nothing with one Pane", () => {
    const s = run({ type: "open", view: doc("a") });
    expect(panesReducer(s, { type: "swap" })).toBe(s);
  });
});

describe("the divider between Panes", () => {
  it("starts half and half and moves", () => {
    expect(initialPanes().ratio).toBe(0.5);
    expect(run({ type: "setRatio", ratio: 0.3 }).ratio).toBe(0.3);
  });

  it("keeps each document's width when the Panes swap", () => {
    const s = run({ type: "openInOther", view: doc("b") }, { type: "setRatio", ratio: 0.3 }, { type: "swap" });
    expect(s.ratio).toBeCloseTo(0.7);
  });
});

describe("saving and restoring a tab's Panes", () => {
  const all = () => true;

  it("saves nothing with a single Pane, so the app opens on Home", () => {
    expect(savedLayout(tabsOf(run({ type: "open", view: doc("a") })))).toBeNull();
  });

  it("restores both Panes, the last-used one and the divider, without history", () => {
    const s = run(
      { type: "open", view: doc("a") },
      { type: "openInOther", view: doc("b") },
      { type: "setRatio", ratio: 0.4 },
      { type: "focus", pane: 0 },
    );
    const back = restoreTab(JSON.parse(JSON.stringify(savedTab(s))), all);
    expect(back?.panes.map((p) => p.view)).toEqual([doc("a"), doc("b")]);
    expect(back?.panes[0].back).toEqual([]);
    expect(back?.lastUsed).toBe(0);
    expect(back?.ratio).toBe(0.4);
  });

  it("opens Home in place of a document that is gone", () => {
    const s = run({ type: "open", view: doc("a") }, { type: "openInOther", view: { kind: "graph", focus: "b" } });
    const back = restoreTab(savedTab(s), (id) => id === "a");
    expect(back?.panes.map((p) => p.view)).toEqual([doc("a"), { kind: "home" }]);
  });

  it("restores a Map without what it was asked to show: the kept view is where it went", () => {
    const s = run(
      { type: "open", view: { kind: "map", show: { place: "p" } } },
      { type: "openInOther", view: { kind: "map", show: { journey: "j" } } },
    );
    const back = restoreTab(JSON.parse(JSON.stringify(savedTab(s))), all);
    expect(back?.panes.map((p) => p.view)).toEqual([{ kind: "map" }, { kind: "map" }]);
  });

  it("ignores anything that is not a saved layout", () => {
    for (const raw of [null, "x", {}, { views: [doc("a")] }, { views: [{ kind: "nope" }, doc("a")], lastUsed: 0, ratio: 0.5 }])
      expect(restoreLayout(raw, all)).toBeNull();
    for (const raw of [null, "x", {}, { views: [] }, { views: [{ kind: "nope" }, doc("a")] }]) expect(restoreTab(raw, all)).toBeNull();
  });

  it("restores every kind of view, and a graph with or without its focus", () => {
    const kinds = ["home", "library", "clippings", "map", "coverage", "timeline", "family-tree", "settings"] as const;
    for (const kind of kinds) {
      const back = restoreTab({ views: [{ kind }, { kind: "graph" }], lastUsed: 1, ratio: 0.3 }, all);
      expect(back?.panes.map((p) => p.view)).toEqual([{ kind }, { kind: "graph" }]);
      expect(back?.lastUsed).toBe(1);
      expect(back?.ratio).toBe(0.3);
    }
    const focused = restoreTab({ views: [{ kind: "graph", focus: "a" }, doc("b")] }, all);
    expect(focused?.panes[0].view).toEqual({ kind: "graph", focus: "a" });
  });

  it("opens Home in place of a graph whose focus is not a document's id", () => {
    const back = restoreTab({ views: [{ kind: "graph", focus: 3 }, doc("b")] }, all);
    expect(back?.panes[0].view).toEqual({ kind: "home" });
  });

  it("restores a Family tree focused on a Character, with its generations", () => {
    const tree = { kind: "family-tree", focus: "a", up: 5, down: "all" } as const;
    const s = run({ type: "open", view: doc("b") }, { type: "openInOther", view: tree });
    const back = restoreTab(JSON.parse(JSON.stringify(savedTab(s))), all);
    expect(back?.panes[1]?.view).toEqual(tree);
    // Unreadable generations read as the default, 3.
    const odd = restoreTab({ views: [{ kind: "family-tree", focus: "a", up: 0, down: "x" }, doc("b")] }, all);
    expect(odd?.panes[0].view).toEqual({ kind: "family-tree", focus: "a", up: 3, down: 3 });
  });

  it("shows everyone in place of a Family tree whose focus is gone", () => {
    const s = run(
      { type: "open", view: doc("b") },
      { type: "openInOther", view: { kind: "family-tree", focus: "a", up: 2, down: 2 } },
    );
    const back = restoreTab(savedTab(s), (id) => id === "b");
    expect(back?.panes[1]?.view).toEqual({ kind: "family-tree" });
    const notAnId = restoreTab({ views: [{ kind: "family-tree", focus: 7 }, doc("b")] }, all);
    expect(notAnId?.panes[0].view).toEqual({ kind: "family-tree" });
  });

  it("refuses a view that is not one: no kind, a document with no id, an inherited name", () => {
    for (const bad of [5, { id: "a" }, { kind: "doc" }, { kind: "doc", id: 4 }, { kind: "toString" }])
      expect(restoreTab({ views: [bad, doc("a")] }, all)).toBeNull();
    expect(restoreTab({ views: [doc("a"), doc("b"), doc("c")] }, all)).toBeNull();
    expect(restoreTab({ views: "ab" }, all)).toBeNull();
  });

  it("keeps the divider strictly between the two edges", () => {
    for (const ratio of [0, 1, -0.2, 1.5])
      expect(restoreTab({ views: [doc("a"), doc("b")], ratio }, all)?.ratio).toBe(0.5);
  });

  it("gives each restored Pane its own identity, the Talk face and no history", () => {
    const back = restoreTab({ views: [doc("a"), doc("b")] }, all);
    expect(new Set(back?.panes.map((p) => p.key)).size).toBe(2);
    expect(back?.panes.map((p) => [p.docTab, p.back, p.forward])).toEqual([
      ["talk", [], []],
      ["talk", [], []],
    ]);
  });

  it("keeps a broken divider or last-used Pane in range", () => {
    const back = restoreTab({ views: [doc("a"), doc("b")], lastUsed: 7, ratio: "wide" }, all);
    expect(back?.lastUsed).toBe(0);
    expect(back?.ratio).toBe(0.5);
  });
});

describe("replacing a Pane's view", () => {
  it("changes the view without a step of history, so Back returns past it", () => {
    const s = run(
      { type: "open", view: { kind: "family-tree", focus: "a" } },
      { type: "open", view: { kind: "family-tree", focus: "b" } },
      { type: "replace", view: { kind: "family-tree", focus: "b", up: 5 } },
    );
    expect(activePane(s).view).toEqual({ kind: "family-tree", focus: "b", up: 5 });
    expect(activePane(s).back.at(-1)).toEqual({ kind: "family-tree", focus: "a" });
    expect(activePane(panesReducer(s, { type: "back" })).view).toEqual({ kind: "family-tree", focus: "a" });
  });
});

describe("acting on a named Pane", () => {
  const two = run({ type: "open", view: doc("a") }, { type: "openInOther", view: doc("b") });

  it("goes back in that Pane without moving the last-used one", () => {
    const s = panesReducer(two, { type: "back", pane: 0 });
    expect(s.panes.map((p) => p.view)).toEqual([{ kind: "home" }, doc("b")]);
    expect(s.lastUsed).toBe(1);
  });

  it("sets that Pane's face", () => {
    const s = panesReducer(two, { type: "setDocTab", tab: "split", pane: 0 });
    expect(s.panes[0].docTab).toBe("split");
    expect(s.panes[1]?.docTab).toBe("talk");
  });
});

describe("the layout kept on this Device, per Vault", () => {
  const all = () => true;
  const two = tabsOf(run({ type: "open", view: doc("a") }, { type: "openInOther", view: doc("b") }));

  it("comes back for the same Vault only", () => {
    localStorage.clear();
    keepLayout("/vaults/one", two);
    expect(readLayout("/vaults/one", all)?.tabs[0].panes.map((p) => p.view)).toEqual([doc("a"), doc("b")]);
    expect(readLayout("/vaults/two", all)).toBeNull();
  });

  it("is forgotten when a single Pane is left", () => {
    localStorage.clear();
    keepLayout("/v", two);
    keepLayout("/v", tabsReducer(two, { type: "close" }));
    expect(readLayout("/v", all)).toBeNull();
    expect(localStorage.length).toBe(0);
  });

  it("opens on Home when what is kept is not a layout, or storage is refused", () => {
    localStorage.clear();
    localStorage.setItem("synesis.panes:/v", "{not json");
    expect(readLayout("/v", all)).toBeNull();
    const refused = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    };
    expect(readLayout("/v", all, refused)).toBeNull();
    expect(() => keepLayout("/v", two, { storage: refused })).not.toThrow();
    expect(() => keepLayout("/v", initialTabs(), { storage: refused })).not.toThrow();
  });

  it("is never written by a second Window, which leaves the main Window's tabs kept", () => {
    localStorage.clear();
    keepLayout("/v", two);
    keepLayout("/v", initialTabs(), { secondaryWindow: true });
    keepLayout("/v", tabsReducer(two, { type: "newTab" }), { secondaryWindow: true });
    expect(readLayout("/v", all)?.tabs.map((t) => t.panes.map((p) => p.view))).toEqual([[doc("a"), doc("b")]]);
    localStorage.clear();
    keepLayout("/w", two, { secondaryWindow: true });
    expect(localStorage.length).toBe(0);
  });
});

describe("a click that asks for the other Pane", () => {
  it("is Cmd-click or Ctrl-click, not a plain click", () => {
    expect(otherPane({ metaKey: true, ctrlKey: false })).toBe(true);
    expect(otherPane({ metaKey: false, ctrlKey: true })).toBe(true);
    expect(otherPane({ metaKey: false, ctrlKey: false })).toBe(false);
  });
});

describe("where a click opens what it leads to", () => {
  const click = (button: number, mod: Partial<{ metaKey: boolean; ctrlKey: boolean }> = {}) => ({
    metaKey: false,
    ctrlKey: false,
    button,
    ...mod,
  });

  it("opens here on a plain click and in the other Pane on Cmd/Ctrl-click, with or without tabs", () => {
    for (const tabs of [true, false]) {
      expect(clickTarget(click(0), tabs)).toBe("here");
      expect(clickTarget({ metaKey: false, ctrlKey: false }, tabs)).toBe("here");
      expect(clickTarget(click(0, { metaKey: true }), tabs)).toBe("other");
      expect(clickTarget(click(0, { ctrlKey: true }), tabs)).toBe("other");
    }
  });

  it("opens a new tab on a wheel click where tabs are available, else nothing", () => {
    expect(clickTarget(click(1), true)).toBe("newTab");
    expect(clickTarget(click(1, { ctrlKey: true }), true)).toBe("newTab");
    expect(clickTarget(click(1), false)).toBeNull();
  });

  it("opens nothing on the right button or the side buttons", () => {
    for (const b of [2, 3, 4]) expect(clickTarget(click(b), true)).toBeNull();
  });
});

describe("the handlers of something a click opens", () => {
  const event = (button: number, mod: Partial<{ metaKey: boolean; ctrlKey: boolean }> = {}) => {
    const e = { metaKey: false, ctrlKey: false, button, ...mod, prevented: false, preventDefault: () => (e.prevented = true) };
    return e;
  };

  it("open here or in the other Pane on a click, leaving its default alone", () => {
    const opened: string[] = [];
    const h = clickHandlers(true, (w) => opened.push(w));
    const plain = event(0);
    h.onClick(plain);
    h.onClick(event(0, { metaKey: true }));
    expect(opened).toEqual(["here", "other"]);
    expect(plain.prevented).toBe(false);
  });

  it("open a new tab on a wheel click, with no auto-scroll or paste, where tabs are available", () => {
    const opened: string[] = [];
    const h = clickHandlers(true, (w) => opened.push(w));
    const down = event(1);
    const aux = event(1);
    h.onMouseDown(down);
    h.onAuxClick(aux);
    expect(opened).toEqual(["newTab"]);
    expect(down.prevented).toBe(true);
    expect(aux.prevented).toBe(true);
  });

  it("leave a wheel click and the right button as they were without tabs", () => {
    const opened: string[] = [];
    const h = clickHandlers(false, (w) => opened.push(w));
    const down = event(1);
    const aux = event(1);
    h.onMouseDown(down);
    h.onAuxClick(aux);
    const right = event(2);
    clickHandlers(true, (w) => opened.push(w)).onAuxClick(right);
    expect(opened).toEqual([]);
    expect([down.prevented, aux.prevented, right.prevented]).toEqual([false, false, false]);
  });
});
