// Where a Dashboard's cards sit (spec #615): a grid of whole cells, each card
// at a column and row (`x`, `y`) with a width and height in cells (`w`, `h`),
// as the cards file holds them (`engine::dashboard::Card`). Pure, so the rules
// are unit-tested; `DashboardCards.tsx` draws and drags, this decides places.
//
// Cards never overlap: the one just moved, resized or put back keeps its
// place, and those it now covers go down below it (`settle`). Nothing moves
// up on its own, so a removal leaves its gap and Undo finds it free.

/** What the grid reads of a card. Other keys ride along untouched. */
export interface GridBox {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Columns of the grid on a computer. */
export const GRID_COLUMNS = 4;
/** Height of one row, in pixels. */
export const GRID_ROW_PX = 96;
/** A new card's size, in cells. */
export const NEW_CARD_SIZE = { w: 2, h: 2 } as const;

const overlaps = (a: GridBox, b: GridBox) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** The card in whole cells, inside the columns and below the top. */
export function clampToGrid<C extends GridBox>(card: C, cols: number = GRID_COLUMNS): C {
  const w = Math.min(cols, Math.max(1, Math.round(card.w)));
  const h = Math.max(1, Math.round(card.h));
  const x = Math.min(cols - w, Math.max(0, Math.round(card.x)));
  const y = Math.max(0, Math.round(card.y));
  return card.x === x && card.y === y && card.w === w && card.h === h ? card : { ...card, x, y, w, h };
}

/** The first spot, row by row, where a `w`×`h` card fits whole and covers none. */
export function placeNew(cards: readonly GridBox[], w: number, h: number, cols: number = GRID_COLUMNS): { x: number; y: number } {
  const width = Math.min(w, cols);
  for (let y = 0; ; y++)
    for (let x = 0; x + width <= cols; x++) {
      const spot = { id: "", x, y, w: width, h };
      if (!cards.some((c) => overlaps(c, spot))) return { x, y };
    }
}

/**
 * The cards once `fixedId` holds its place: each card it covers goes down
 * below it, and so on down the grid. Same order as `cards`; a card that
 * doesn't move is the same object, the one fixed included.
 */
export function settle<C extends GridBox>(cards: readonly C[], fixedId: string, cols: number = GRID_COLUMNS): C[] {
  const fixed = cards.find((c) => c.id === fixedId);
  if (!fixed) return [...cards];
  const placed: GridBox[] = [clampToGrid(fixed, cols)];
  const moved = new Map<string, C>();
  const others = cards
    .filter((c) => c.id !== fixedId)
    .map((c) => clampToGrid(c, cols))
    .sort((a, b) => a.y - b.y || a.x - b.x);
  for (const c of others) {
    let cur = c;
    for (let hit = placed.filter((p) => overlaps(p, cur)); hit.length; hit = placed.filter((p) => overlaps(p, cur)))
      cur = { ...cur, y: Math.max(...hit.map((p) => p.y + p.h)) };
    placed.push(cur);
    moved.set(c.id, cur);
  }
  return cards.map((c) => {
    if (c.id === fixedId) return c;
    const m = moved.get(c.id)!;
    return m.x === c.x && m.y === c.y && m.w === c.w && m.h === c.h ? c : m;
  });
}

/** `cards` with `card` put back at `index` (or last) and its place, settled. */
export function restoreAt<C extends GridBox>(cards: readonly C[], index: number, card: C, cols: number = GRID_COLUMNS): C[] {
  const rest = cards.filter((c) => c.id !== card.id);
  rest.splice(Math.min(Math.max(0, index), rest.length), 0, card);
  return settle(rest, card.id, cols);
}

/**
 * The cards as one column reads them, on a phone or in a narrow Pane: row by
 * row from the top, left to right in a row. The same objects; `cards` is left
 * as it was.
 */
export function readingOrder<C extends GridBox>(cards: readonly C[]): C[] {
  return [...cards].sort((a, b) => a.y - b.y || a.x - b.x);
}

/**
 * The cards once `id` went one step up (`-1`) or down (`1`) in the reading
 * order: the two cards trade places, and no other card changes its place in
 * that order. Going down the new order, each card keeps its place unless it
 * would read before the card ahead of it or cover a card already placed;
 * then it goes down until neither. Nothing changes at either end.
 */
export function moveInOrder<C extends GridBox>(cards: readonly C[], id: string, step: -1 | 1, cols: number = GRID_COLUMNS): C[] {
  const order = readingOrder(cards);
  const i = order.findIndex((c) => c.id === id);
  const j = i + step;
  if (i < 0 || j < 0 || j >= order.length) return [...cards];
  const target = [...order];
  [target[i], target[j]] = [order[j], order[i]];
  const spot = new Map<C, { x: number; y: number }>([
    [order[i], { x: order[j].x, y: order[j].y }],
    [order[j], { x: order[i].x, y: order[i].y }],
  ]);
  const placed: GridBox[] = [];
  const moved = new Map<C, C>();
  for (const c of target) {
    let cur = clampToGrid({ ...c, ...spot.get(c) }, cols);
    const prev = placed[placed.length - 1];
    if (prev && (cur.y < prev.y || (cur.y === prev.y && cur.x <= prev.x))) cur = { ...cur, y: cur.x > prev.x ? prev.y : prev.y + 1 };
    for (let hit = placed.filter((p) => overlaps(p, cur)); hit.length; hit = placed.filter((p) => overlaps(p, cur)))
      cur = { ...cur, y: Math.max(...hit.map((p) => p.y + p.h)) };
    placed.push(cur);
    moved.set(c, cur);
  }
  return cards.map((c) => {
    const m = moved.get(c)!;
    return m.x === c.x && m.y === c.y && m.w === c.w && m.h === c.h ? c : m;
  });
}

/** Below this width, in pixels, the grid's four columns are too narrow: one column. */
export const ONE_COLUMN_BELOW_PX = 640;

/** Whether cards stack in one column: on a phone, or where the grid is narrower than it needs. */
export function isOneColumn({ phone, width }: { phone: boolean; width: number | null }): boolean {
  return phone || (width !== null && width < ONE_COLUMN_BELOW_PX);
}

/** An id for a new card, unique in the file and never starting with `#`. */
export function newCardId(cards: readonly { id: string }[]): string {
  const taken = new Set(cards.map((c) => c.id));
  for (;;) {
    const id = `c-${Math.random().toString(36).slice(2, 10)}`;
    if (!taken.has(id)) return id;
  }
}
