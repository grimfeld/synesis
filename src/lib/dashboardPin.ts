// The pinned card of a Dashboard (spec #636): one card at most, named by the
// top-level `pinned` key of the cards file, so it follows the Dashboard to
// every Device and two Devices can never pin two. In one column (a phone, an
// upright tablet) it is drawn first and stays at the top, no taller than
// `pinnedMaxPx`, while the others scroll under it; in the grid it changes
// nothing. Pure, so the rules are unit-tested.
import type { Dashboard } from "./api";
import { GRID_COLUMNS, readingOrder, swapInOrder, type GridBox } from "./dashboardGrid";

/** The key of the cards file that names the pinned card. */
export const PINNED_KEY = "pinned";

/** The id of the pinned card, when the file pins one it holds. */
export function pinnedId(d: Pick<Dashboard, "cards"> & Record<string, unknown> | null): string | null {
  const id = d?.[PINNED_KEY];
  return typeof id === "string" && d!.cards.some((c) => c.id === id) ? id : null;
}

/** `d` with `id` pinned, or nothing pinned (no key at all), every other key kept. */
export function withPin<D extends Record<string, unknown>>(d: D, id: string | null): D {
  const { [PINNED_KEY]: _was, ...rest } = d;
  return (id === null ? rest : { ...rest, [PINNED_KEY]: id }) as D;
}

/** The cards top to bottom in one column: the pinned one first, the rest in reading order. */
export function columnOrder<C extends GridBox>(cards: readonly C[], pinned: string | null): C[] {
  const order = readingOrder(cards);
  const i = order.findIndex((c) => c.id === pinned);
  return i < 0 ? order : [order[i], ...order.slice(0, i), ...order.slice(i + 1)];
}

/**
 * The cards once `id` went one step up (`-1`) or down (`1`) in one column,
 * where the pinned card stands first: it trades places with the nearest card
 * that is not pinned, in the reading order, stepping over the pinned one,
 * which keeps its place. The pinned card itself does not move, and nothing
 * changes at either end.
 */
export function moveInColumn<C extends GridBox>(cards: readonly C[], pinned: string | null, id: string, step: -1 | 1, cols: number = GRID_COLUMNS): C[] {
  const order = readingOrder(cards).filter((c) => c.id !== pinned);
  const i = order.findIndex((c) => c.id === id);
  return i < 0 ? [...cards] : swapInOrder(cards, id, order[i + step]?.id ?? null, cols);
}

/** Of the height the cards are seen in, what the pinned card may take: half upright, 40% sideways. */
const UPRIGHT_SHARE = 0.5;
const SIDEWAYS_SHARE = 0.4;

/** The pinned card's greatest height, in pixels, in a box of this size (the page's scrolling box). */
export function pinnedMaxPx({ width, height }: { width: number; height: number }): number {
  return Math.floor(height * (height >= width ? UPRIGHT_SHARE : SIDEWAYS_SHARE));
}
