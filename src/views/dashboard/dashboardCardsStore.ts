// One copy of each Dashboard's cards, shared by every view of it (spec #615):
// the same Dashboard open in two Panes, or left and opened again while an
// Undo toast still offers its card back. Each view reads and changes this
// copy. Reads and saves go one after the other on one chain, each however
// the one before it ended (a step that throws is a fault, not a reason to
// stop saving), and a save writes the cards as they are when its turn comes,
// so no view writes a stale list over another's change. A read that lands after changes made here
// meanwhile is merged with them card by card (`mergeCards`), so neither a
// card another Device added nor the change made here is lost. Keyed by Vault
// root and Dashboard id; `useDashboardCards` subscribes with
// useSyncExternalStore. Cards a file holds on top of each other are settled
// as they are read (`resolveOverlaps`), and written so only with the next
// change.
import { api, type Dashboard, type DashboardCard } from "@/lib/api";
import { GRID_COLUMNS, resolveOverlaps } from "@/lib/dashboardGrid";
import { mergeCards } from "@/lib/dashboardMerge";
import { registerFlush } from "@/lib/pending";

export interface CardsState {
  /** The cards file as read and changed since; null until read, or when it cannot be. */
  dashboard: Dashboard | null;
  /** The file could not be read. */
  failed: boolean;
}

interface Entry {
  id: string;
  state: CardsState;
  /** Reads and saves under way, one after the other. */
  chain: Promise<void>;
  /** The cards as the file last held them, read or written here: what changes here are changes from. */
  base: DashboardCard[] | null;
  /** Only the newest read may say the file cannot be read. */
  reads: number;
  /** Counts changes, so a read begun before one doesn't throw it away. */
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
    e = { id, state: EMPTY, chain: Promise.resolve(), base: null, reads: 0, edits: 0, listeners: new Set(), readListeners: new Set() };
    entries.set(key, e);
  }
  return e;
}

/** Run `step` once the reads and saves under way are done, however they ended. */
function queue(e: Entry, step: () => Promise<void>) {
  // A step reports its own failures (a failed read, a failed save); anything
  // else it throws is a fault, logged here, so the chain never stays rejected.
  e.chain = e.chain.then(step).catch((err: unknown) => console.error(err));
}

function set(e: Entry, state: CardsState) {
  e.state = state;
  for (const l of [...e.listeners]) l();
}

// A save names a Dashboard, not its Vault: those under way land before the
// Vault is changed (`releaseVault`), not in the next one.
registerFlush("dashboard-cards", async () => {
  await Promise.all([...entries.values()].map((e) => e.chain));
});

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

  /** Read the file again, once the reads and saves under way are done. */
  load(key: string, id: string): void {
    const e = entry(key, id);
    const read = ++e.reads;
    const edits = e.edits;
    queue(e, () =>
      api.getDashboard(id).then(
        (d) => {
          const disk = resolveOverlaps(d.cards, GRID_COLUMNS);
          const here = e.state.dashboard?.cards;
          // Changes made here since the last read or save stay, on top of
          // what changed in the file; a save still to come writes them.
          const cards = here && e.base ? resolveOverlaps(mergeCards(e.base, here, disk), GRID_COLUMNS) : disk;
          e.base = disk;
          for (const l of [...e.readListeners]) l();
          set(e, { dashboard: { ...d, cards }, failed: false });
        },
        // Reported in place, where the cards would be: not a console fault.
        () => {
          if (read !== e.reads || edits !== e.edits) return;
          e.base = null;
          set(e, { dashboard: null, failed: true });
        },
      ),
    );
  },

  /** The cards as every view shows them now. */
  cards(key: string): DashboardCard[] {
    return entries.get(key)?.state.dashboard?.cards ?? [];
  },

  /** Show `cards` in every view now and save them after any read or save under way. */
  save(key: string, cards: DashboardCard[], onFailed: () => void): void {
    const e = entries.get(key);
    const was = e?.state.dashboard;
    if (!e || !was) return;
    e.edits++;
    set(e, { dashboard: { ...was, cards }, failed: false });
    queue(e, async () => {
      // The cards as they are now, with a read merged in since.
      const now = e.state.dashboard;
      if (!now || now.cards === e.base) return;
      try {
        await api.saveDashboard(e.id, now);
        e.base = now.cards;
      } catch {
        onFailed();
      }
    });
  },
};
