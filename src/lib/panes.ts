// Panes: up to two documents side by side in a Window (spec #35).
//
// Each Pane has its own view, its own Back/Forward history and its own
// talk/Board split; `lastUsed` is the Pane the side panel, the Command Palette
// and Back follow. Every transition goes through `panesReducer`, kept free of
// React so it is tested once (`test:unit`) — the `src/lib/split.ts` precedent.
import { DEFAULT_RATIO, splitFits } from "./split";
import { isSimpleKind } from "./views";
import { generations, type Generations } from "./familyTree";
import type { SectionPath } from "./headings";

/** What a Map Pane is asked to show: a Place (its pin and card), or a Journey's whole route. */
export type MapShow = { place: string } | { journey: string } | { character: string };

/**
 * Whose Places the Map shows (Show Places on map, #563): the page's name for
 * the strip ("Places of …") and the ids of its Places, in the page's order.
 * The Map fits them and dims the others; ✕ drops it from the view.
 */
export interface PlacesOf {
  title: string;
  ids: string[];
}

/** Which face of a Composition is showing (PLAN §22.2). */
export type DocTab = "talk" | "split" | "board";

export type View =
  | { kind: "home" }
  /**
   * `section`: open the Writing with this heading scrolled to the top, its
   * heading path outermost first (PLAN §35.2); resolved against the text when
   * the view shows, so a heading renamed since opens at the top.
   */
  | { kind: "doc"; id: string; section?: SectionPath }
  /** `focus`: the local graph of that document (PLAN §10). */
  | { kind: "graph"; focus?: string }
  | { kind: "library" }
  | { kind: "clippings" }
  /**
   * `show`: what the Map should go to when it opens (Show on map, #441). A
   * request, not a place to stay: a saved layout drops it, since the Map's
   * kept view is already where it went.
   */
  | { kind: "map"; show?: MapShow; places?: PlacesOf }
  | { kind: "coverage" }
  | { kind: "timeline" }
  /**
   * Every family at once (PLAN §32), or, with `focus`, that Character's line:
   * `up` and `down` generations each way, 3 when absent (#155).
   */
  | { kind: "family-tree"; focus?: string; up?: Generations; down?: Generations }
  /** Every Dashboard, the last used on this Device first (spec #614). */
  | { kind: "dashboards" }
  | { kind: "settings" };

export interface Pane {
  /**
   * Which Pane this is, for as long as it is open: React keys it by this, so
   * swapping the Panes or closing the first one moves an editor rather than
   * remounting it (caret, scroll and Undo kept). Never saved.
   */
  key: number;
  view: View;
  back: View[];
  forward: View[];
  /** The face of a Composition showing in this Pane (PLAN §22). */
  docTab: DocTab;
  /** The talk's share of this Pane's width when split (PLAN §22.4). */
  splitRatio: number;
}

export type PaneIndex = 0 | 1;

export interface PanesState {
  panes: [Pane] | [Pane, Pane];
  lastUsed: PaneIndex;
  /** The first Pane's share of the width when two are shown. */
  ratio: number;
}

// `pane`, where an action takes it, names the Pane to act on instead of the
// last-used one, and leaves `lastUsed` alone: a Pane's own Back button, or an
// effect in a Pane that is not the one in use.
export type PaneAction =
  /** Open `view` in the last-used Pane. */
  | { type: "open"; view: View; pane?: PaneIndex }
  /**
   * Show `view` in place of the Pane's view, as no step of its history: the
   * same view with a setting changed (the Family tree's generations, #155).
   */
  | { type: "replace"; view: View; pane?: PaneIndex }
  /** Open `view` in the other Pane, opening it when there is only one. */
  | { type: "openInOther"; view: View }
  | { type: "back"; pane?: PaneIndex }
  | { type: "forward"; pane?: PaneIndex }
  /** Close a Pane (the last-used one by default); the last Pane stays. */
  | { type: "close"; pane?: PaneIndex }
  | { type: "swap" }
  | { type: "focus"; pane: PaneIndex }
  | { type: "setDocTab"; tab: DocTab; pane?: PaneIndex }
  | { type: "setSplitRatio"; ratio: number; pane?: PaneIndex }
  /** Move the divider between the two Panes. */
  | { type: "setRatio"; ratio: number }
  /** Back to a single Pane on Home, as when a Vault opens. */
  | { type: "reset" }
  /** A layout restored from `restoreLayout`. */
  | { type: "load"; state: PanesState };

/** The view of document `id`, at `section` when one is named. */
export function docView(id: string, section?: SectionPath): View {
  return section?.length ? { kind: "doc", id, section } : { kind: "doc", id };
}

/** A click's modifier keys and button, as React and the DOM both give them. */
export interface ModifierClick {
  metaKey: boolean;
  ctrlKey: boolean;
  /** 0 the main button (also a click from the keyboard), 1 the wheel. */
  button?: number;
}

/** Whether a click asks for the other Pane: Cmd-click on macOS, Ctrl-click elsewhere (spec #35). */
export function otherPane(e: ModifierClick): boolean {
  return e.metaKey || e.ctrlKey;
}

/**
 * Where a click opens what it leads to: here, in the other Pane, or in a new
 * tab behind.
 */
export type OpenIn = "here" | "other" | "newTab";

/**
 * Where click `e` opens what it leads to (spec #643): a plain click here,
 * Cmd/Ctrl-click the other Pane (spec #35), a wheel click a new tab behind
 * where `tabs` are available. `null`: this click opens nothing, as a wheel
 * click never did without tabs, nor the right button.
 */
export function clickTarget(e: ModifierClick, tabs: boolean): OpenIn | null {
  const button = e.button ?? 0;
  if (button === 0) return otherPane(e) ? "other" : "here";
  if (button === 1 && tabs) return "newTab";
  return null;
}

/** A click as the handlers of `clickHandlers` read it: a React or DOM mouse event. */
export interface OpeningClick extends ModifierClick {
  preventDefault(): void;
}

/** The handlers to spread on something a click opens (a link, a sidebar item, a view button). */
export interface ClickHandlers {
  onClick: (e: OpeningClick) => void;
  /** The wheel click, which fires no `click`. */
  onAuxClick: (e: OpeningClick) => void;
  /** Keeps a wheel click from starting auto-scroll. */
  onMouseDown: (e: OpeningClick) => void;
}

/**
 * Handlers calling `open` with where each click asks for (`clickTarget`). A
 * wheel click that opens a tab has its default prevented: no auto-scroll, no
 * paste; any other wheel click keeps its default.
 */
export function clickHandlers(tabs: boolean, open: (where: OpenIn) => void): ClickHandlers {
  const wheel = (e: OpeningClick) => clickTarget(e, tabs) === "newTab";
  return {
    onClick: (e) => {
      const where = clickTarget(e, tabs);
      if (where && where !== "newTab") open(where);
    },
    onAuxClick: (e) => {
      if (!wheel(e)) return;
      e.preventDefault();
      open("newTab");
    },
    onMouseDown: (e) => {
      if (wheel(e)) e.preventDefault();
    },
  };
}

/** How many views Back can return through, per Pane. */
export const HISTORY_LIMIT = 50;

const HOME: View = { kind: "home" };

let nextKey = 0;

function newPane(view: View): Pane {
  return { key: ++nextKey, view, back: [], forward: [], docTab: "talk", splitRatio: DEFAULT_RATIO };
}

export function initialPanes(): PanesState {
  return { panes: [newPane(HOME)], lastUsed: 0, ratio: DEFAULT_RATIO };
}

function navigate(p: Pane, view: View): Pane {
  return { ...p, view, back: [...p.back.slice(-(HISTORY_LIMIT - 1)), p.view], forward: [] };
}

function update(s: PanesState, i: PaneIndex, f: (p: Pane) => Pane): PanesState {
  const panes = s.panes.map((p, j) => (j === i ? f(p) : p)) as PanesState["panes"];
  return { ...s, panes };
}

function target(s: PanesState, a: { pane?: PaneIndex }): PaneIndex {
  return a.pane !== undefined && a.pane < s.panes.length ? a.pane : s.lastUsed;
}

/** The index of the Pane that is not `i`. */
export function otherIndex(i: PaneIndex): PaneIndex {
  return i === 0 ? 1 : 0;
}

/** Back or Forward through one Pane's history: the view left goes on the other list. */
function travel(p: Pane, dir: "back" | "forward"): Pane {
  const from = p[dir];
  if (from.length === 0) return p;
  const view = from[from.length - 1];
  const rest = from.slice(0, -1);
  if (dir === "back") return { ...p, view, back: rest, forward: [...p.forward, p.view] };
  return { ...p, view, back: [...p.back, p.view], forward: rest };
}

/** The new state for each kind of action, so every transition has its own name. */
type Handlers = {
  [K in PaneAction["type"]]: (s: PanesState, a: Extract<PaneAction, { type: K }>) => PanesState;
};

const handlers: Handlers = {
  open: (s, a) => update(s, target(s, a), (p) => navigate(p, a.view)),
  replace: (s, a) => update(s, target(s, a), (p) => ({ ...p, view: a.view })),
  back: (s, a) => update(s, target(s, a), (p) => travel(p, "back")),
  forward: (s, a) => update(s, target(s, a), (p) => travel(p, "forward")),
  openInOther(s, a) {
    if (s.panes.length === 1) return { ...s, panes: [s.panes[0], newPane(a.view)], lastUsed: 1 };
    const other = otherIndex(s.lastUsed);
    return { ...update(s, other, (p) => navigate(p, a.view)), lastUsed: other };
  },
  focus: (s, a) => (a.pane >= s.panes.length || a.pane === s.lastUsed ? s : { ...s, lastUsed: a.pane }),
  close(s, a) {
    if (s.panes.length === 1) return s;
    const closing = a.pane ?? s.lastUsed;
    return { ...s, panes: [s.panes[otherIndex(closing)]], lastUsed: 0 };
  },
  swap(s) {
    if (s.panes.length === 1) return s;
    return { panes: [s.panes[1], s.panes[0]], lastUsed: otherIndex(s.lastUsed), ratio: 1 - s.ratio };
  },
  setDocTab: (s, a) => update(s, target(s, a), (p) => (p.docTab === a.tab ? p : { ...p, docTab: a.tab })),
  setSplitRatio: (s, a) => update(s, target(s, a), (p) => ({ ...p, splitRatio: a.ratio })),
  setRatio: (s, a) => ({ ...s, ratio: a.ratio }),
  reset: () => initialPanes(),
  load: (_, a) => a.state,
};

export function panesReducer(s: PanesState, a: PaneAction): PanesState {
  // `handlers` pairs each action type with the handler for it; TypeScript
  // cannot follow that pairing through an index, hence the widening.
  const handle = handlers[a.type] as (s: PanesState, a: PaneAction) => PanesState;
  return handle(s, a);
}

/**
 * Tabs (spec #642): what is open together in a Window, one arrangement of
 * Panes per tab, one tab shown at a time. Each tab is a whole `PanesState`
 * (its Panes, their histories, its last-used Pane and divider), so switching
 * tabs brings all of it back. Pane actions go to the tab shown.
 */
export interface Tab extends PanesState {
  /** Which tab this is, for as long as it is open: the row keys it by this. Never saved. */
  key: number;
}

export interface TabsState {
  tabs: Tab[];
  /** The index of the tab on screen. */
  shown: number;
}

export type TabAction =
  | PaneAction
  /**
   * Open a tab at the end of the row on `view` (Home by default), showing the
   * face `docTab` of a Composition, and show it, unless `behind` (Open in new
   * tab, spec #643).
   */
  | { type: "newTab"; view?: View; docTab?: DocTab; behind?: boolean }
  /** Show the tab at `index`. */
  | { type: "showTab"; index: number }
  /**
   * Close the tab at `index`, by default the one shown. Closing the one shown
   * shows the one after it, else the one before. The last tab never closes.
   */
  | { type: "closeTab"; index?: number }
  /** Show the next tab (1) or the previous one (-1), going round at the ends. */
  | { type: "cycleTab"; step: 1 | -1 };

let nextTabKey = 0;

function newTab(view: View = HOME, docTab: DocTab = "talk"): Tab {
  return { panes: [{ ...newPane(view), docTab }], lastUsed: 0, ratio: DEFAULT_RATIO, key: ++nextTabKey };
}

export function initialTabs(): TabsState {
  return { tabs: [newTab()], shown: 0 };
}

/** The tab on screen: the Panes the store, the side panel and the Commands follow. */
export function shownTab(s: TabsState): Tab {
  return s.tabs[s.shown] ?? s.tabs[0];
}

/** The tab `step` away from tab `shown` of `count`, going round past either end. */
export function tabAfter(shown: number, count: number, step: 1 | -1): number {
  return (shown + step + count) % count;
}

export function tabsReducer(s: TabsState, a: TabAction): TabsState {
  switch (a.type) {
    case "newTab":
      return { tabs: [...s.tabs, newTab(a.view, a.docTab)], shown: a.behind ? s.shown : s.tabs.length };
    case "showTab":
      return a.index === s.shown || !s.tabs[a.index]
        ? s
        : { ...s, shown: a.index };
    case "closeTab": {
      const index = a.index ?? s.shown;
      if (s.tabs.length < 2 || !s.tabs[index]) return s;
      const tabs = s.tabs.filter((_, i) => i !== index);
      // The one after slides into the closed one's place; the last has none after it.
      const shown = Math.min(index < s.shown ? s.shown - 1 : s.shown, tabs.length - 1);
      return { tabs, shown };
    }
    case "cycleTab":
      return s.tabs.length < 2 ? s : { ...s, shown: tabAfter(s.shown, s.tabs.length, a.step) };
    case "reset":
      return initialTabs();
    default: {
      const tab = shownTab(s);
      const next = panesReducer(tab, a);
      if (next === tab) return s;
      const kept: Tab = { ...next, key: tab.key };
      return { ...s, tabs: s.tabs.map((t, i) => (i === s.shown ? kept : t)) };
    }
  }
}

/**
 * Which Panes are on screen in `width` CSS pixels. Two Panes need room for
 * the talk/Board split's minimum each (PLAN §22.4); below that only the
 * last-used one shows, and the other stays in state for when there is room.
 */
export function shownPanes(s: PanesState, width: number): PaneIndex[] {
  if (s.panes.length === 2 && splitFits(width)) return [0, 1];
  return [s.lastUsed];
}

/** The last-used Pane: what the side panel, the palette and Back act on. */
export function activePane(s: PanesState): Pane {
  return s.panes[s.lastUsed] ?? s.panes[0];
}

/**
 * The layout kept per Device and per Vault (spec #35): the two Panes' views,
 * the last-used one and the divider. Histories are not kept. A single Pane
 * saves nothing, so the app opens on Home as it always has.
 */
export interface SavedLayout {
  views: [View, View];
  lastUsed: PaneIndex;
  ratio: number;
}

export function savedLayout(s: PanesState): SavedLayout | null {
  if (s.panes.length !== 2) return null;
  return { views: [s.panes[0].view, s.panes[1].view], lastUsed: s.lastUsed, ratio: s.ratio };
}

/** A saved view, or Home when it names a document that is gone; null if it is not a view. */
function restoreView(raw: unknown, exists: (id: string) => boolean): View | null {
  if (!raw || typeof raw !== "object") return null;
  const v = raw as { kind?: unknown; id?: unknown; focus?: unknown; up?: unknown; down?: unknown };
  if (typeof v.kind !== "string") return null;
  // The kinds that are a kind alone come from the view registry (`views.ts`).
  if (isSimpleKind(v.kind)) return { kind: v.kind };
  if (v.kind === "doc" && typeof v.id === "string") return exists(v.id) ? { kind: "doc", id: v.id } : HOME;
  if (v.kind === "graph") return restoreGraph(v.focus, exists);
  if (v.kind === "map") return { kind: "map" };
  if (v.kind === "family-tree") return restoreFamilyTree(v, exists);
  return null;
}

/**
 * A saved Family tree: whole, or focused on a Character that still exists,
 * its generations read back as 1 to 10 or all (3 when unreadable). A focus
 * whose document is gone shows everyone: the view the Pane held is still
 * there to show, which Home would not be.
 */
function restoreFamilyTree(v: { focus?: unknown; up?: unknown; down?: unknown }, exists: (id: string) => boolean): View {
  if (typeof v.focus !== "string" || !exists(v.focus)) return { kind: "family-tree" };
  return { kind: "family-tree", focus: v.focus, up: generations(v.up), down: generations(v.down) };
}

/** A saved graph: whole, or on a document that still exists (Home if it is gone). */
function restoreGraph(focus: unknown, exists: (id: string) => boolean): View {
  if (focus === undefined) return { kind: "graph" };
  return typeof focus === "string" && exists(focus) ? { kind: "graph", focus } : HOME;
}

/** A saved divider, or half and half when it is not strictly between the edges. */
function restoreRatio(raw: unknown): number {
  return typeof raw === "number" && raw > 0 && raw < 1 ? raw : DEFAULT_RATIO;
}

/** Two Panes from a saved layout, or null when `raw` is not one. */
export function restoreLayout(raw: unknown, exists: (id: string) => boolean): PanesState | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { views?: unknown; lastUsed?: unknown; ratio?: unknown };
  if (!Array.isArray(r.views) || r.views.length !== 2) return null;
  const a = restoreView(r.views[0], exists);
  const b = restoreView(r.views[1], exists);
  if (!a || !b) return null;
  return { panes: [newPane(a), newPane(b)], lastUsed: r.lastUsed === 1 ? 1 : 0, ratio: restoreRatio(r.ratio) };
}

/** Where a Vault's layout is kept on this Device: per Vault, by its root. */
const layoutKey = (root: string) => `synesis.panes:${root}`;

/** The layout kept for the Vault at `root`, or null (one Pane on Home). */
export function readLayout(
  root: string,
  exists: (id: string) => boolean,
  storage?: Pick<Storage, "getItem">,
): PanesState | null {
  try {
    // `localStorage` is read inside the try: a sandboxed page throws on it.
    const raw = (storage ?? localStorage).getItem(layoutKey(root));
    return raw ? restoreLayout(JSON.parse(raw), exists) : null;
  } catch {
    return null;
  }
}

/** Keep `s` as the layout of the Vault at `root`; a single Pane keeps nothing. */
export function keepLayout(root: string, s: PanesState, storage?: Pick<Storage, "setItem" | "removeItem">): void {
  const saved = savedLayout(s);
  try {
    const store = storage ?? localStorage;
    if (saved) store.setItem(layoutKey(root), JSON.stringify(saved));
    else store.removeItem(layoutKey(root));
  } catch {
    /* a preference only */
  }
}
