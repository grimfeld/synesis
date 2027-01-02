// A Dashboard's cards as its page holds them (spec #615): read from the cards
// file beside the page, changed in Edit, and saved back whole with
// `api.saveDashboard`. Every change spreads what was read, so keys the app
// doesn't know ride along, at the top and in each card. The pinned card
// (spec #636) is the file's own `pinned` key (`src/lib/dashboardPin.ts`). A file that cannot be
// read leaves `dashboard` null, and nothing is ever written over it. Every
// view of one Dashboard shares one copy and one save chain
// (`dashboardCardsStore.ts`).
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { toast } from "sonner";
import type { Dashboard, DashboardCard } from "@/lib/api";
import { GRID_COLUMNS, NEW_CARD_SIZE, newCardId, placeNew, readingOrder, resizeInOrder, restoreAt, sameBox, settle } from "@/lib/dashboardGrid";
import { useStore } from "@/lib/store";
import { useT } from "@/i18n";
import { columnOrder, moveInColumn, pinnedId, withPin } from "@/lib/dashboardPin";
import { cardsKey, dashboardCards } from "./dashboardCardsStore";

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
  /**
   * Move a card one step up or down in one column: with `overPinned` (the
   * pinned card sticks first there), among the cards that are not pinned.
   * Whether anything changed.
   */
  move: (id: string, step: -1 | 1, overPinned: boolean) => boolean;
  /** Make a card `h` rows tall, the reading order kept (one column). Whether anything changed. */
  resizeRows: (id: string, h: number) => boolean;
  /**
   * Remove a card, with Undo in a toast. Gives the id of the card after it as
   * shown, else before, if any: with `overPinned` (the pinned card sticks first
   * in one column), never the pinned card, which stays at the top.
   */
  remove: (id: string, overPinned: boolean) => string | null;
  /** The pinned card's id, when the file pins a card it holds. */
  pinned: string | null;
  /** Pin a card, unpinning any other (one at most), or pin none (null). */
  pin: (id: string | null) => void;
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
  const { lastChange, info } = useStore();
  const key = cardsKey(info?.root ?? "", id);
  const callbacks = useRef({ onRead, onRestored });
  callbacks.current = { onRead, onRestored };

  const subscribe = useCallback((listener: () => void) => dashboardCards.subscribe(key, id, listener), [key, id]);
  const { dashboard, failed } = useSyncExternalStore(subscribe, () => dashboardCards.get(key));
  useEffect(() => dashboardCards.onRead(key, id, () => callbacks.current.onRead?.()), [key, id]);

  // Read on opening, and again when the file changes outside the app: the
  // watcher names the Dashboard, and a sync merge names the page itself
  // (spec #614).
  useEffect(() => dashboardCards.load(key, id), [key, id]);
  const seen = useRef(lastChange);
  useEffect(() => {
    if (lastChange === seen.current) return;
    seen.current = lastChange;
    if (lastChange?.dashboards?.includes(id) || lastChange?.changed.some((c) => c.id === id)) dashboardCards.load(key, id);
  }, [lastChange, key, id]);

  /** Show `cards` in every view of this Dashboard now and save them after any save still under way. */
  const saveFailed = () => void toast.error(t.dashboard.cards_save_failed);
  const save = (cards: DashboardCard[]) => dashboardCards.save(key, cards, saveFailed);
  const cards = () => dashboardCards.cards(key);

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
    if (!was || sameBox(was, box)) return false;
    save(settle(all.map((c) => (c === was ? { ...c, ...box } : c)), cardId, GRID_COLUMNS));
    return true;
  };

  /** Save `next` unless it is `all` unchanged. Whether anything changed. */
  const saveIfChanged = (all: DashboardCard[], next: DashboardCard[]) => {
    if (next.every((c, i) => c === all[i])) return false;
    save(next);
    return true;
  };

  const move = (cardId: string, step: -1 | 1, overPinned: boolean) => {
    const all = cards();
    const pinned = overPinned ? pinnedId(dashboardCards.get(key).dashboard) : null;
    return saveIfChanged(all, moveInColumn(all, pinned, cardId, step, GRID_COLUMNS));
  };

  const resizeRows = (cardId: string, h: number) => {
    const all = cards();
    return saveIfChanged(all, resizeInOrder(all, cardId, h, GRID_COLUMNS));
  };

  const remove = (cardId: string, overPinned: boolean) => {
    const all = cards();
    const index = all.findIndex((c) => c.id === cardId);
    if (index < 0) return null;
    const card = all[index];
    // A removed card is pinned no more; Undo pins it again, unless another was pinned meanwhile.
    const pinned = pinnedId(dashboardCards.get(key).dashboard);
    const wasPinned = pinned === cardId;
    const rest = all.filter((c) => c !== card);
    dashboardCards.save(key, (d) => (wasPinned ? withPin({ ...d, cards: rest }, null) : { ...d, cards: rest }), saveFailed);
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
          const back = restoreAt(cards(), index, card, GRID_COLUMNS);
          dashboardCards.save(key, (d) => (wasPinned && pinnedId(d) === null ? withPin({ ...d, cards: back }, card.id) : { ...d, cards: back }), saveFailed);
          callbacks.current.onRestored?.(card.id);
        },
      },
    });
    // The next card as the page shows it, in the grid or in one column, where
    // the pinned card sticks first: never that one, which the focus would jump
    // back up to, but the next card under it.
    const order = overPinned ? columnOrder(all, pinned).filter((c) => c === card || c.id !== pinned) : readingOrder(all);
    const at = order.indexOf(card);
    return (order[at + 1] ?? order[at - 1])?.id ?? null;
  };

  const pin = (cardId: string | null) => dashboardCards.save(key, (d) => withPin(d, cardId), saveFailed);

  return {
    dashboard,
    failed,
    retry: () => dashboardCards.load(key, id),
    add,
    update,
    place,
    move,
    resizeRows,
    remove,
    pinned: pinnedId(dashboard),
    pin,
  };
}
