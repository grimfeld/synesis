// Where a Dashboard's cards sit (spec #615): a grid of whole cells, each card
// at a column and row (`x`, `y`) with a width and height in cells (`w`, `h`),
// as the cards file holds them (`engine::dashboard::Card`). Pure, so the rules
// are unit-tested; `DashboardCards.tsx` draws and drags, this decides places.
//
// Cards never overlap: the one just moved, resized or put back keeps its
// place, and those it now covers go down below it (`settle`). Nothing moves
// up on its own, so a removal leaves its gap and Undo finds it free. A file
// that holds cards on top of each other anyway (two Devices' new cards at one
// spot, a hand edit) is drawn and changed as `resolveOverlaps` settles it.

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
/** The most rows a card takes, however tall its file says it is. */
export const MAX_CARD_ROWS = 24;
/** A new card's size, in cells. */
export const NEW_CARD_SIZE = { w: 2, h: 2 } as const;

const overlaps = (a: GridBox, b: GridBox) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const rows = (h: number) => Math.min(MAX_CARD_ROWS, Math.max(1, Math.round(h)));

/** Whether two boxes have the same place and size. */
export const sameBox = (a: Omit<GridBox, "id">, b: Omit<GridBox, "id">) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

/** `card` at this place and size: the same object when it is there already. */
const withBox = <C extends GridBox>(card: C, x: number, y: number, w: number, h: number): C =>
  sameBox(card, { x, y, w, h }) ? card : { ...card, x, y, w, h };

/** `card` moved down until it covers none of `placed`. */
function pushBelow<B extends GridBox>(card: B, placed: readonly GridBox[]): B {
  let cur = card;
  for (let hit = placed.filter((p) => overlaps(p, cur)); hit.length; hit = placed.filter((p) => overlaps(p, cur)))
    cur = { ...cur, y: Math.max(...hit.map((p) => p.y + p.h)) };
  return cur;
}

/** `card`, or `moved` when its place or size differs. */
const keepIfSame = <C extends GridBox>(card: C, moved: C): C => (sameBox(card, moved) ? card : moved);

/** The card in whole cells, inside the columns, below the top and at most `MAX_CARD_ROWS` tall. */
export function clampToGrid<C extends GridBox>(card: C, cols: number = GRID_COLUMNS): C {
  const w = Math.min(cols, Math.max(1, Math.round(card.w)));
  const x = Math.min(cols - w, Math.max(0, Math.round(card.x)));
  return withBox(card, x, Math.max(0, Math.round(card.y)), w, rows(card.h));
}

/**
 * The card being resized, in whole cells: its corner goes no further than the
 * right edge, and the card stays where it stands rather than moving left.
 */
export function resizeInGrid<C extends GridBox>(card: C, cols: number = GRID_COLUMNS): C {
  const x = Math.min(cols - 1, Math.max(0, Math.round(card.x)));
  const w = Math.min(cols - x, Math.max(1, Math.round(card.w)));
  return withBox(card, x, Math.max(0, Math.round(card.y)), w, rows(card.h));
}

/**
 * The first spot, row by row, where a `w`×`h` card fits whole and covers none.
 * A spot first frees up at the top or where a card ends, so only those rows
 * are tried, and below the last card every row is free.
 */
export function placeNew(cards: readonly GridBox[], w: number, h: number, cols: number = GRID_COLUMNS): { x: number; y: number } {
  const width = Math.min(w, cols);
  const drawn = cards.map((c) => clampToGrid(c, cols));
  const tops = [...new Set([0, ...drawn.map((c) => c.y + c.h)])].sort((a, b) => a - b);
  for (const y of tops)
    for (let x = 0; x + width <= cols; x++) {
      const spot = { id: "", x, y, w: width, h };
      if (!drawn.some((c) => overlaps(c, spot))) return { x, y };
    }
  return { x: 0, y: tops[tops.length - 1] };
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
    const cur = pushBelow(c, placed);
    placed.push(cur);
    moved.set(c.id, cur);
  }
  return cards.map((c) => (c.id === fixedId ? c : keepIfSame(c, moved.get(c.id)!)));
}

/**
 * The cards with none on top of another and each inside the grid: going down
 * the reading order, the earliest keeps its place (the earlier in `cards` at
 * one spot) and each later one it covers goes down below it, as `settle`
 * pushes. Same order as `cards`; a card that doesn't move is the same object.
 */
export function resolveOverlaps<C extends GridBox>(cards: readonly C[], cols: number = GRID_COLUMNS): C[] {
  const placed: GridBox[] = [];
  const moved = new Map<C, C>();
  const drawn = cards.map((c) => [c, clampToGrid(c, cols)] as const).sort(([, a], [, b]) => a.y - b.y || a.x - b.x);
  for (const [c, box] of drawn) {
    const cur = pushBelow(box, placed);
    placed.push(cur);
    moved.set(c, cur);
  }
  return cards.map((c) => keepIfSame(c, moved.get(c)!));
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
 * `cards` with `target`, the same cards with new places or sizes, laid out in
 * its order: going down it, each card keeps its place unless it would read
 * before the card ahead of it or cover a card already placed; then it goes
 * down until neither. Same order as `cards`; a card that doesn't move is the
 * same object.
 */
function layInOrder<C extends GridBox>(cards: readonly C[], target: readonly C[], cols: number): C[] {
  const placed: C[] = [];
  for (const c of target) {
    let cur = clampToGrid(c, cols);
    const prev = placed[placed.length - 1];
    if (prev && (cur.y < prev.y || (cur.y === prev.y && cur.x <= prev.x))) cur = { ...cur, y: cur.x > prev.x ? prev.y : prev.y + 1 };
    placed.push(pushBelow(cur, placed));
  }
  const moved = new Map(placed.map((c) => [c.id, c]));
  return cards.map((c) => keepIfSame(c, moved.get(c.id) ?? c));
}

/**
 * The cards once `id` is `h` rows tall, in one column: the cards after it go
 * down as they must (`layInOrder`), and the reading order stays as it was.
 */
export function resizeInOrder<C extends GridBox>(cards: readonly C[], id: string, h: number, cols: number = GRID_COLUMNS): C[] {
  return layInOrder(cards, readingOrder(cards).map((c) => (c.id === id ? { ...c, h: rows(h) } : c)), cols);
}

/**
 * The cards once `id` went one step up (`-1`) or down (`1`) in the reading
 * order: the two cards trade places, and no other card changes its place in
 * that order (`layInOrder`). Nothing changes at either end.
 */
export function moveInOrder<C extends GridBox>(cards: readonly C[], id: string, step: -1 | 1, cols: number = GRID_COLUMNS): C[] {
  const order = readingOrder(cards);
  const i = order.findIndex((c) => c.id === id);
  return i < 0 ? [...cards] : swapInOrder(cards, id, order[i + step]?.id ?? null, cols);
}

/**
 * The cards once `a` and `b` traded places in the reading order, the cards
 * between them and around them keeping theirs (`layInOrder`). Nothing changes
 * when either is missing.
 */
export function swapInOrder<C extends GridBox>(cards: readonly C[], a: string, b: string | null, cols: number = GRID_COLUMNS): C[] {
  const order = readingOrder(cards);
  const i = order.findIndex((c) => c.id === a);
  const j = order.findIndex((c) => c.id === b);
  if (i < 0 || j < 0 || i === j) return [...cards];
  const target = [...order];
  // Each of the two at the other's place.
  target[i] = { ...order[j], x: order[i].x, y: order[i].y };
  target[j] = { ...order[i], x: order[j].x, y: order[j].y };
  return layInOrder(cards, target, cols);
}

/** Below this width, in pixels, the grid's four columns are too narrow: one column. */
export const ONE_COLUMN_BELOW_PX = 640;

/**
 * Whether cards stack in one column: on a phone, on a touch screen held in the
 * hand (`handheld`: a tablet upright, a phone either way, spec #636; a tablet
 * turned sideways shows the grid), or where the grid is narrower than it needs.
 */
export function isOneColumn({ phone, handheld = false, width }: { phone: boolean; handheld?: boolean; width: number | null }): boolean {
  return phone || handheld || (width !== null && width < ONE_COLUMN_BELOW_PX);
}

/**
 * A touch screen held in the hand (`isOneColumn`'s `handheld`): a tablet held
 * upright, up to the widest tablet's width, or any touch screen too short for
 * the grid, a phone held sideways. `orientation` follows the window, which a
 * tablet's keyboard shrinks: the page keeps its layout while a box has the
 * focus (`DashboardCards.tsx`).
 */
export const HANDHELD_QUERY =
  "(pointer: coarse) and (orientation: portrait) and (max-width: 1100px), (pointer: coarse) and (max-height: 500px)";

/** An id for a new card, unique in the file and never starting with `#`. */
export function newCardId(cards: readonly { id: string }[]): string {
  const taken = new Set(cards.map((c) => c.id));
  for (;;) {
    const id = `c-${Math.random().toString(36).slice(2, 10)}`;
    if (!taken.has(id)) return id;
  }
}
