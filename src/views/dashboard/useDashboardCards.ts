// A Dashboard's cards as its page holds them (spec #615): read from the cards
// file beside the page, changed in Edit, and saved back whole with
// `api.saveDashboard`. Every change spreads what was read, so keys the app
// doesn't know ride along, at the top and in each card. A file that cannot be
// read leaves `dashboard` null, and nothing is ever written over it.
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api, type Dashboard, type DashboardCard } from "@/lib/api";
import { GRID_COLUMNS, NEW_CARD_SIZE, moveInOrder, newCardId, placeNew, readingOrder, restoreAt, settle } from "@/lib/dashboardGrid";
import { deliverLatest } from "@/lib/latest";
import { useStore } from "@/lib/store";
import { useT } from "@/i18n";

export interface DashboardCards {
  /** The cards file as read and changed since; null until read, or when it cannot be. */
  dashboard: Dashboard | null;
  /** The file could not be read. */
  failed: boolean;
  /** Read the file again. */
  retry: () => void;
  /** Add an empty card of `kind` in the first free spot. Gives its id. */
  add: (kind: string) => string;
  /** Change a card's keys (its title, its choices), keeping the others. */
  update: (id: string, patch: Partial<DashboardCard>) => void;
  /** Move or resize a card; the cards it now covers go down below it. Whether anything changed. */
  place: (id: string, box: Pick<DashboardCard, "x" | "y" | "w" | "h">) => boolean;
  /** Move a card one step up or down in the reading order (one column). Whether anything changed. */
  move: (id: string, step: -1 | 1) => boolean;
  /** Remove a card, with Undo in a toast. Gives the id of the card after it as read, else before, if any. */
  remove: (id: string) => string | null;
}

/**
 * `onRead` runs when the file is read after all (the page moves a focus the
 * "cannot be read" message held); `onRestored` when Undo put a card back.
 */
export function useDashboardCards(
  id: string,
  { onRead, onRestored }: { onRead?: () => void; onRestored?: (cardId: string) => void } = {},
): DashboardCards {
  const t = useT();
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const current = useRef<Dashboard | null>(null);
  const saving = useRef<Promise<void>>(Promise.resolve());
  const callbacks = useRef({ onRead, onRestored });
  callbacks.current = { onRead, onRestored };

  // Read again when the file changes outside this page: the watcher names
  // the Dashboard, and a sync merge names the page itself (spec #614).
  const { lastChange } = useStore();
  useEffect(() => {
    if (lastChange?.dashboards?.includes(id) || lastChange?.changed.some((c) => c.id === id))
      setAttempt((n) => n + 1);
  }, [lastChange, id]);
  useEffect(() => {
    return deliverLatest(
      api.getDashboard(id),
      (d) => {
        callbacks.current.onRead?.();
        current.current = d;
        setDashboard(d);
        setFailed(false);
      },
      // Reported in place, where the cards would be: not a console fault.
      () => {
        current.current = null;
        setDashboard(null);
        setFailed(true);
      },
    );
  }, [id, attempt]);

  /** Show `cards` now and save them after any save still under way. */
  const save = useCallback(
    (cards: DashboardCard[]) => {
      const was = current.current;
      if (!was) return;
      const next = { ...was, cards };
      current.current = next;
      setDashboard(next);
      saving.current = saving.current
        .then(() => api.saveDashboard(id, next))
        .catch(() => void toast.error(t.dashboard.cards_save_failed));
    },
    [id, t],
  );
  const cards = () => current.current?.cards ?? [];

  const add = (kind: string) => {
    const all = cards();
    const card: DashboardCard = {
      id: newCardId(all),
      kind,
      title: "",
      ...placeNew(all, NEW_CARD_SIZE.w, NEW_CARD_SIZE.h, GRID_COLUMNS),
      ...NEW_CARD_SIZE,
      choices: {},
    };
    save([...all, card]);
    return card.id;
  };

  const update = (cardId: string, patch: Partial<DashboardCard>) =>
    save(cards().map((c) => (c.id === cardId ? { ...c, ...patch } : c)));

  const place = (cardId: string, box: Pick<DashboardCard, "x" | "y" | "w" | "h">) => {
    const all = cards();
    const was = all.find((c) => c.id === cardId);
    if (!was || (was.x === box.x && was.y === box.y && was.w === box.w && was.h === box.h)) return false;
    save(settle(all.map((c) => (c === was ? { ...c, ...box } : c)), cardId, GRID_COLUMNS));
    return true;
  };

  const move = (cardId: string, step: -1 | 1) => {
    const all = cards();
    const next = moveInOrder(all, cardId, step, GRID_COLUMNS);
    if (next.every((c, i) => c === all[i])) return false;
    save(next);
    return true;
  };

  const remove = (cardId: string) => {
    const all = cards();
    const index = all.findIndex((c) => c.id === cardId);
    if (index < 0) return null;
    const card = all[index];
    save(all.filter((c) => c !== card));
    // Undo puts it back as it was, id, title, place, size and choices, at its
    // index among the cards there are then.
    toast(t.dashboard.card_removed, {
      action: {
        label: t.undo,
        onClick: () => {
          // Sonner hands the focus back to where it was before the toast
          // once the focus leaves it, which would take it from the restored
          // card: let it do so now, before the card is back.
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
          save(restoreAt(cards(), index, card, GRID_COLUMNS));
          callbacks.current.onRestored?.(card.id);
        },
      },
    });
    // The next card as the page shows it, in the grid or in one column.
    const order = readingOrder(all);
    const at = order.indexOf(card);
    return (order[at + 1] ?? order[at - 1])?.id ?? null;
  };

  return { dashboard, failed, retry: () => setAttempt((n) => n + 1), add, update, place, move, remove };
}
