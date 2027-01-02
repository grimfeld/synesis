// One copy of each Dashboard's cards, shared by every view of it (spec #615):
// the same Dashboard open in two Panes, or left and opened again while an
// Undo toast still offers its card back. Each view reads and changes this
// copy, and every save goes after the one before it on one chain, so no view
// writes a stale list over another's change. Keyed by Vault root and
// Dashboard id; `useDashboardCards` subscribes with useSyncExternalStore.
// Cards a file holds on top of each other are settled as they are read
// (`resolveOverlaps`), and written so only with the next change.
import { api, type Dashboard, type DashboardCard } from "@/lib/api";
import { GRID_COLUMNS, resolveOverlaps } from "@/lib/dashboardGrid";

export interface CardsState {
  /** The cards file as read and changed since; null until read, or when it cannot be. */
  dashboard: Dashboard | null;
  /** The file could not be read. */
  failed: boolean;
}

interface Entry {
  id: string;
  state: CardsState;
  /** Saves under way, one after the other. */
  saving: Promise<void>;
  /** Only the newest read may speak. */
  reads: number;
  /** Counts changes, so a read begun before one doesn't undo it. */
  edits: number;
  listeners: Set<() => void>;
  readListeners: Set<() => void>;
}

const EMPTY: CardsState = { dashboard: null, failed: false };
const entries = new Map<string, Entry>();

/** The key of one Dashboard in one Vault. */
export const cardsKey = (root: string, id: string) => `${root}\u0000${id}`;

function entry(key: string, id: string): Entry {
  let e = entries.get(key);
  if (!e) {
    e = { id, state: EMPTY, saving: Promise.resolve(), reads: 0, edits: 0, listeners: new Set(), readListeners: new Set() };
    entries.set(key, e);
  }
  return e;
}

function set(e: Entry, state: CardsState) {
  e.state = state;
  for (const l of [...e.listeners]) l();
}

export const dashboardCards = {
  get(key: string): CardsState {
    return entries.get(key)?.state ?? EMPTY;
  },

  subscribe(key: string, id: string, listener: () => void): () => void {
    const e = entry(key, id);
    e.listeners.add(listener);
    return () => void e.listeners.delete(listener);
  },

  /** `listener` runs when a read lands, before the views see it. */
  onRead(key: string, id: string, listener: () => void): () => void {
    const e = entry(key, id);
    e.readListeners.add(listener);
    return () => void e.readListeners.delete(listener);
  },

  /** Read the file again, once the saves under way are written. */
  load(key: string, id: string): void {
    const e = entry(key, id);
    const read = ++e.reads;
    const edits = e.edits;
    const current = () => read === e.reads && edits === e.edits;
    e.saving
      .then(() => api.getDashboard(id))
      .then(
        (d) => {
          if (!current()) return;
          for (const l of [...e.readListeners]) l();
          set(e, { dashboard: { ...d, cards: resolveOverlaps(d.cards, GRID_COLUMNS) }, failed: false });
        },
        // Reported in place, where the cards would be: not a console fault.
        () => {
          if (current()) set(e, { dashboard: null, failed: true });
        },
      );
  },

  /** The cards as every view shows them now. */
  cards(key: string): DashboardCard[] {
    return entries.get(key)?.state.dashboard?.cards ?? [];
  },

  /** Show `cards` in every view now and save them after any save under way. */
  save(key: string, cards: DashboardCard[], onFailed: () => void): void {
    const e = entries.get(key);
    const was = e?.state.dashboard;
    if (!e || !was) return;
    const next = { ...was, cards };
    e.edits++;
    set(e, { dashboard: next, failed: false });
    e.saving = e.saving.then(() => api.saveDashboard(e.id, next)).catch(onFailed);
  },
};
