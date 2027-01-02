// Tabs (spec #642): a list of Pane arrangements, one shown. Vitest: `npm run test:unit`.
import { describe, expect, it } from "vitest";
import {
  activePane,
  initialTabs,
  restoreLayout,
  savedLayout,
  shownTab,
  tabAfter,
  tabsReducer,
  type TabAction,
  type TabsState,
} from "../panes";
import { tabLabel, tabTitles } from "../tabs";

const doc = (id: string) => ({ kind: "doc", id }) as const;

function run(...actions: TabAction[]): TabsState {
  return actions.reduce(tabsReducer, initialTabs());
}

describe("tabs", () => {
  it("start as one tab holding one Pane on Home", () => {
    const s = initialTabs();
    expect(s.tabs).toHaveLength(1);
    expect(s.shown).toBe(0);
    expect(activePane(shownTab(s)).view).toEqual({ kind: "home" });
  });

  it("send every Pane action to the tab shown", () => {
    const s = run({ type: "open", view: doc("a") }, { type: "openInOther", view: doc("b") });
    expect(shownTab(s).panes.map((p) => p.view)).toEqual([doc("a"), doc("b")]);
  });
});

describe("newTab", () => {
  it("opens a tab on Home at the end of the row and shows it at once", () => {
    const s = run({ type: "open", view: doc("a") }, { type: "newTab" }, { type: "showTab", index: 0 }, { type: "newTab" });
    expect(s.tabs).toHaveLength(3);
    expect(s.shown).toBe(2);
    expect(shownTab(s).panes).toHaveLength(1);
    expect(activePane(shownTab(s)).view).toEqual({ kind: "home" });
    expect(activePane(shownTab(s)).back).toEqual([]);
  });

  it("leaves the tab it came from as it was", () => {
    const s = run({ type: "open", view: doc("a") }, { type: "openInOther", view: doc("b") }, { type: "newTab" });
    expect(s.tabs[0].panes.map((p) => p.view)).toEqual([doc("a"), doc("b")]);
    expect(s.tabs[0].lastUsed).toBe(1);
  });
});

describe("newTab with a view (Open in new tab, spec #643)", () => {
  it("opens the view, with its face of a Composition, in a tab at the end and shows it", () => {
    const s = run(
      { type: "open", view: doc("a") },
      { type: "newTab" },
      { type: "showTab", index: 0 },
      { type: "newTab", view: doc("a"), docTab: "board" },
    );
    expect(s.tabs).toHaveLength(3);
    expect(s.shown).toBe(2);
    const tab = shownTab(s);
    expect(tab.panes).toHaveLength(1);
    expect(activePane(tab).view).toEqual(doc("a"));
    expect(activePane(tab).docTab).toBe("board");
    expect(activePane(tab).back).toEqual([]);
  });

  it("opens behind when asked, leaving the tab in use shown", () => {
    const s = run({ type: "open", view: doc("a") }, { type: "newTab", view: doc("b"), behind: true });
    expect(s.tabs).toHaveLength(2);
    expect(s.shown).toBe(0);
    expect(activePane(s.tabs[1]).view).toEqual(doc("b"));
    expect(activePane(s.tabs[1]).docTab).toBe("talk");
  });
});

describe("showTab", () => {
  it("brings back the tab's Panes, their histories and its last-used Pane", () => {
    const s = run(
      { type: "open", view: doc("a") },
      { type: "open", view: doc("b") },
      { type: "openInOther", view: doc("c") },
      { type: "focus", pane: 0 },
      { type: "newTab" },
      { type: "open", view: doc("z") },
      { type: "showTab", index: 0 },
    );
    const tab = shownTab(s);
    expect(tab.panes.map((p) => p.view)).toEqual([doc("b"), doc("c")]);
    expect(tab.lastUsed).toBe(0);
    expect(tab.panes[0].back).toEqual([{ kind: "home" }, doc("a")]);
    expect(activePane(s.tabs[1]).view).toEqual(doc("z"));
  });

  it("keeps each Pane's key, so a tab shown again is the same Panes", () => {
    const s = run({ type: "open", view: doc("a") }, { type: "newTab" });
    const key = s.tabs[0].panes[0].key;
    expect(shownTab(tabsReducer(s, { type: "showTab", index: 0 })).panes[0].key).toBe(key);
    expect(s.tabs[1].panes[0].key).not.toBe(key);
  });

  it("gives each tab a key of its own that its Pane actions keep", () => {
    const s = run({ type: "newTab" }, { type: "newTab" });
    expect(new Set(s.tabs.map((t) => t.key)).size).toBe(3);
    const key = s.tabs[2].key;
    const t = ([
      { type: "open", view: doc("a") },
      { type: "openInOther", view: doc("b") },
      { type: "swap" },
      { type: "close" },
    ] satisfies TabAction[]).reduce(tabsReducer, s);
    expect(t.tabs[2].key).toBe(key);
  });

  it("ignores a tab that is not there, or the one already shown", () => {
    const s = run({ type: "newTab" });
    expect(tabsReducer(s, { type: "showTab", index: 5 })).toBe(s);
    expect(tabsReducer(s, { type: "showTab", index: -1 })).toBe(s);
    expect(tabsReducer(s, { type: "showTab", index: 1 })).toBe(s);
  });
});

describe("reset and load", () => {
  it("reset goes back to one tab on Home", () => {
    const s = run({ type: "newTab" }, { type: "open", view: doc("a") }, { type: "reset" });
    expect(s.tabs).toHaveLength(1);
    expect(activePane(shownTab(s)).view).toEqual({ kind: "home" });
  });

  it("the saved layout is every tab and the one shown, not only the tab shown", () => {
    const s = run({ type: "open", view: doc("a") }, { type: "openInOther", view: doc("b") }, { type: "newTab" });
    expect(savedLayout(s)).toEqual({
      tabs: [
        { views: [doc("a"), doc("b")], lastUsed: 1, ratio: 0.5 },
        { views: [{ kind: "home" }], lastUsed: 0, ratio: 0.5 },
      ],
      shown: 1,
    });
  });
});

describe("closeTab", () => {
  const views = (s: TabsState) => s.tabs.map((t) => activePane(t).view);

  it("closes the tab shown and shows the one after it", () => {
    const s = run(
      { type: "open", view: doc("a") },
      { type: "newTab" },
      { type: "open", view: doc("b") },
      { type: "newTab" },
      { type: "open", view: doc("c") },
      { type: "showTab", index: 1 },
      { type: "closeTab" },
    );
    expect(views(s)).toEqual([doc("a"), doc("c")]);
    expect(s.shown).toBe(1);
  });

  it("shows the one before when the last tab closes", () => {
    const s = run({ type: "open", view: doc("a") }, { type: "newTab" }, { type: "open", view: doc("b") }, { type: "closeTab" });
    expect(views(s)).toEqual([doc("a")]);
    expect(s.shown).toBe(0);
  });

  it("closes another tab by its index, keeping the one shown on screen", () => {
    const base = run(
      { type: "open", view: doc("a") },
      { type: "newTab" },
      { type: "open", view: doc("b") },
      { type: "newTab" },
      { type: "open", view: doc("c") },
      { type: "showTab", index: 1 },
    );
    const before = tabsReducer(base, { type: "closeTab", index: 0 });
    expect(views(before)).toEqual([doc("b"), doc("c")]);
    expect(activePane(shownTab(before)).view).toEqual(doc("b"));
    const after = tabsReducer(base, { type: "closeTab", index: 2 });
    expect(views(after)).toEqual([doc("a"), doc("b")]);
    expect(activePane(shownTab(after)).view).toEqual(doc("b"));
  });

  it("brings back the tab shown next as it was: its Panes and their keys", () => {
    const s = run({ type: "open", view: doc("a") }, { type: "openInOther", view: doc("b") }, { type: "newTab" });
    const keys = s.tabs[0].panes.map((p) => p.key);
    const t = tabsReducer(s, { type: "closeTab" });
    expect(shownTab(t).panes.map((p) => [p.view, p.key])).toEqual([
      [doc("a"), keys[0]],
      [doc("b"), keys[1]],
    ]);
  });

  it("never closes the last tab, nor one that is not there", () => {
    const one = run({ type: "open", view: doc("a") });
    expect(tabsReducer(one, { type: "closeTab" })).toBe(one);
    const two = run({ type: "newTab" });
    expect(tabsReducer(two, { type: "closeTab", index: 2 })).toBe(two);
    expect(tabsReducer(two, { type: "closeTab", index: -1 })).toBe(two);
  });
});

describe("a tab's name", () => {
  const names = { home: "Home", map: "Map", graph: "Graph" } as Record<string, string>;
  const titles = (s: TabsState, i: number) =>
    tabTitles(s.tabs[i], (v) => (v.kind === "doc" ? (v.id === "david.md" ? "David on the Run" : undefined) : names[v.kind]));

  it("is its page's title, or both Panes' titles in their order", () => {
    const s = run({ type: "open", view: doc("david.md") }, { type: "openInOther", view: { kind: "map" } }, { type: "newTab" });
    expect(titles(s, 0)).toEqual(["David on the Run", "Map"]);
    expect(tabLabel(titles(s, 0))).toBe("David on the Run | Map");
    expect(titles(s, 1)).toEqual(["Home"]);
    expect(tabLabel(titles(s, 1))).toBe("Home");
  });

  it("names a document with no known title by its file name", () => {
    const s = run({ type: "open", view: doc("notes/Some idea.md") });
    expect(titles(s, 0)).toEqual(["Some idea"]);
  });
});

describe("cycleTab", () => {
  const three = () => run({ type: "newTab" }, { type: "newTab" }, { type: "showTab", index: 0 });

  it("shows the next tab, going round from the last to the first", () => {
    const shown: number[] = [];
    let s = three();
    for (let i = 0; i < 4; i++) {
      s = tabsReducer(s, { type: "cycleTab", step: 1 });
      shown.push(s.shown);
    }
    expect(shown).toEqual([1, 2, 0, 1]);
  });

  it("shows the previous tab, going round from the first to the last", () => {
    const shown: number[] = [];
    let s = three();
    for (let i = 0; i < 4; i++) {
      s = tabsReducer(s, { type: "cycleTab", step: -1 });
      shown.push(s.shown);
    }
    expect(shown).toEqual([2, 1, 0, 2]);
  });

  it("does nothing with one tab", () => {
    const s = initialTabs();
    expect(tabsReducer(s, { type: "cycleTab", step: 1 })).toBe(s);
    expect(tabsReducer(s, { type: "cycleTab", step: -1 })).toBe(s);
  });
});

describe("the tab one step away", () => {
  it("is the next or the one before, going round past either end", () => {
    expect(tabAfter(0, 3, 1)).toBe(1);
    expect(tabAfter(2, 3, 1)).toBe(0);
    expect(tabAfter(1, 3, -1)).toBe(0);
    expect(tabAfter(0, 3, -1)).toBe(2);
  });

  it("is the same tab when it is the only one", () => {
    expect(tabAfter(0, 1, 1)).toBe(0);
    expect(tabAfter(0, 1, -1)).toBe(0);
  });
});

describe("tabs kept when the app opens again (spec #644)", () => {
  const all = () => true;
  const roundTrip = (s: TabsState, exists: (id: string) => boolean = all) =>
    restoreLayout(JSON.parse(JSON.stringify(savedLayout(s))), exists);

  it("bring back every tab with its Panes, and show the tab that was shown", () => {
    const s = run(
      { type: "open", view: doc("a") },
      { type: "openInOther", view: doc("b") },
      { type: "setRatio", ratio: 0.3 },
      { type: "focus", pane: 0 },
      { type: "newTab" },
      { type: "open", view: { kind: "library" } },
      { type: "newTab" },
      { type: "open", view: doc("c") },
      { type: "showTab", index: 1 },
    );
    const back = roundTrip(s);
    expect(back?.tabs.map((t) => t.panes.map((p) => p.view))).toEqual([[doc("a"), doc("b")], [{ kind: "library" }], [doc("c")]]);
    expect(back?.tabs[0].lastUsed).toBe(0);
    expect(back?.tabs[0].ratio).toBe(0.3);
    expect(back?.shown).toBe(1);
  });
});

describe("tabs kept: one tab, older layouts, pages gone", () => {
  const all = () => true;
  const roundTrip = (s: TabsState, exists: (id: string) => boolean = all) =>
    restoreLayout(JSON.parse(JSON.stringify(savedLayout(s))), exists);

  it("keep nothing for one tab with one Pane, so the app opens on Home", () => {
    expect(savedLayout(run({ type: "open", view: doc("a") }))).toBeNull();
  });

  it("bring one tab with two Panes back as today", () => {
    const back = roundTrip(run({ type: "open", view: doc("a") }, { type: "openInOther", view: doc("b") }));
    expect(back?.tabs.map((t) => t.panes.map((p) => p.view))).toEqual([[doc("a"), doc("b")]]);
    expect(back?.tabs[0].lastUsed).toBe(1);
    expect(back?.shown).toBe(0);
  });

  it("restore a layout saved before tabs as one tab", () => {
    const back = restoreLayout({ views: [doc("a"), { kind: "library" }], lastUsed: 1, ratio: 0.4 }, all);
    expect(back?.tabs).toHaveLength(1);
    expect(back?.tabs[0].panes.map((p) => p.view)).toEqual([doc("a"), { kind: "library" }]);
    expect(back?.tabs[0].lastUsed).toBe(1);
    expect(back?.tabs[0].ratio).toBe(0.4);
    expect(back?.shown).toBe(0);
  });

  it("show Home in place of a page deleted since, in every tab", () => {
    const s = run(
      { type: "open", view: doc("a") },
      { type: "newTab" },
      { type: "open", view: doc("b") },
      { type: "openInOther", view: { kind: "graph", focus: "a" } },
    );
    const back = roundTrip(s, (id) => id === "b");
    expect(back?.tabs.map((t) => t.panes.map((p) => p.view))).toEqual([[{ kind: "home" }], [doc("b"), { kind: "home" }]]);
  });

  it("drop a Map's show request from every tab", () => {
    const s = run(
      { type: "open", view: { kind: "map", show: { place: "p" } } },
      { type: "newTab" },
      { type: "open", view: { kind: "map", show: { character: "c" } } },
    );
    expect(roundTrip(s)?.tabs.map((t) => t.panes.map((p) => p.view))).toEqual([[{ kind: "map" }], [{ kind: "map" }]]);
  });

  it("give each restored tab and Pane its own identity", () => {
    const s = run({ type: "newTab" }, { type: "open", view: doc("a") }, { type: "openInOther", view: doc("b") });
    const back = roundTrip(s);
    expect(new Set(back?.tabs.map((t) => t.key)).size).toBe(2);
    expect(new Set(back?.tabs.flatMap((t) => t.panes.map((p) => p.key))).size).toBe(3);
    expect(back?.tabs.map((t) => t.key)).not.toEqual(s.tabs.map((t) => t.key));
  });

  it("skip a tab that cannot be read, and show the one in its place", () => {
    const raw = {
      tabs: [{ views: [doc("a")] }, { views: [{ kind: "nope" }] }, { views: [doc("c")] }, "x"],
      shown: 1,
    };
    const back = restoreLayout(raw, all);
    expect(back?.tabs.map((t) => t.panes.map((p) => p.view))).toEqual([[doc("a")], [doc("c")]]);
    expect(back?.shown).toBe(1);
    expect(restoreLayout({ tabs: [{ views: [doc("a")] }, 5], shown: 1 }, all)?.shown).toBe(0);
  });

  it("keep the tab shown in range, and read nothing from a list with no tab", () => {
    for (const shown of [7, -1, "x", 1.5])
      expect(restoreLayout({ tabs: [{ views: [doc("a")] }, { views: [doc("b")] }], shown }, all)?.shown).toBe(shown === 7 ? 1 : 0);
    expect(restoreLayout({ tabs: [], shown: 0 }, all)).toBeNull();
    expect(restoreLayout({ tabs: [{ views: [] }, { views: [doc("a"), doc("b"), doc("c")] }] }, all)).toBeNull();
  });

  it("load the restored tabs in place of the ones open", () => {
    const restored = roundTrip(run({ type: "open", view: doc("a") }, { type: "newTab" }, { type: "open", view: doc("b") }))!;
    const s = tabsReducer(run({ type: "open", view: doc("z") }), { type: "loadTabs", state: restored });
    expect(s).toBe(restored);
    expect(activePane(shownTab(s)).view).toEqual(doc("b"));
  });
});
