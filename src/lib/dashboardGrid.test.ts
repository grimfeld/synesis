import { describe, expect, it } from "vitest";
import {
  MAX_CARD_ROWS,
  clampToGrid,
  isOneColumn,
  newCardId,
  placeNew,
  readingOrder,
  resizeInGrid,
  resizeInOrder,
  resolveOverlaps,
  restoreAt,
  settle,
} from "./dashboardGrid";
import { moveInColumn } from "./dashboardPin";

type Box = { id: string; x: number; y: number; w: number; h: number };
const box = (id: string, x: number, y: number, w = 1, h = 1): Box => ({ id, x, y, w, h });
const places = (cards: Box[]) => cards.map((c) => `${c.id}@${c.x},${c.y} ${c.w}x${c.h}`);
const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** mulberry32: the same layouts every run, so a failure can be replayed. */
function seeded(seed: number) {
  const rand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
  return { rand, int };
}

describe("placeNew", () => {
  it("puts the first card at the top left", () => {
    expect(placeNew([], 2, 2, 4)).toEqual({ x: 0, y: 0 });
  });

  it("takes the first free spot, row by row, where the card fits whole", () => {
    // A 2x2 at the left: a second 2x2 fits to its right.
    expect(placeNew([box("a", 0, 0, 2, 2)], 2, 2, 4)).toEqual({ x: 2, y: 0 });
    // The top row is full: under the first card.
    expect(placeNew([box("a", 0, 0, 2, 2), box("b", 2, 0, 2, 2)], 2, 2, 4)).toEqual({ x: 0, y: 2 });
    // A gap one cell wide is too narrow for a 2x2.
    expect(placeNew([box("a", 0, 0, 3, 1)], 2, 1, 4)).toEqual({ x: 0, y: 1 });
  });

  it("fills a gap a removal left", () => {
    expect(placeNew([box("a", 0, 0, 2, 2), box("c", 0, 2, 2, 2)], 2, 2, 4)).toEqual({ x: 2, y: 0 });
  });

  it("finds a spot at once past an oversized card, under it as drawn", () => {
    expect(placeNew([box("a", 0, 0, 4, 1e9)], 2, 2, 4)).toEqual({ x: 0, y: MAX_CARD_ROWS });
    expect(placeNew([box("a", 0, 1e9, 4, 1)], 2, 2, 4)).toEqual({ x: 0, y: 0 });
    expect(placeNew([box("a", 0, 0, 4, 1), box("b", 0, 1e9, 4, 1)], 2, 2, 4)).toEqual({ x: 0, y: 1 });
  });
});

describe("clampToGrid", () => {
  it("keeps a card inside the columns and below the top", () => {
    expect(clampToGrid(box("a", 3, -2, 2, 1), 4)).toMatchObject({ x: 2, y: 0, w: 2, h: 1 });
    expect(clampToGrid(box("a", -1, 0, 9, 0), 4)).toMatchObject({ x: 0, y: 0, w: 4, h: 1 });
  });

  it("rounds a place that came from a drag to whole cells", () => {
    expect(clampToGrid(box("a", 1.4, 2.6, 1.5, 0.6), 4)).toMatchObject({ x: 1, y: 3, w: 2, h: 1 });
  });

  it("caps a card's rows, however tall the file says it is", () => {
    expect(clampToGrid(box("a", 0, 0, 1, 1e9), 4).h).toBe(MAX_CARD_ROWS);
  });
});

describe("resizeInGrid", () => {
  it("stops a card widened at the right edge there, where it stands", () => {
    expect(resizeInGrid(box("a", 3, 0, 2, 1), 4)).toMatchObject({ x: 3, y: 0, w: 1, h: 1 });
    expect(resizeInGrid(box("a", 2, 1, 3, 2), 4)).toMatchObject({ x: 2, y: 1, w: 2, h: 2 });
  });

  it("keeps a card at least one cell and its rows capped", () => {
    expect(resizeInGrid(box("a", 1, 0, 0, 0), 4)).toMatchObject({ x: 1, w: 1, h: 1 });
    expect(resizeInGrid(box("a", 0, 0, 1, 1e9), 4).h).toBe(MAX_CARD_ROWS);
  });
});

describe("settle", () => {
  it("leaves cards that don't overlap where they are", () => {
    const cards = [box("a", 0, 0, 2, 2), box("b", 2, 0, 2, 2)];
    expect(places(settle(cards, "a", 4))).toEqual(["a@0,0 2x2", "b@2,0 2x2"]);
  });

  it("pushes a card the moved one now covers down below it, and those under it in turn", () => {
    // b moved onto a's row: a goes under b, and c under a.
    const cards = [box("a", 0, 0, 2, 2), box("b", 0, 0, 2, 1), box("c", 0, 2, 2, 1)];
    expect(places(settle(cards, "b", 4))).toEqual(["a@0,1 2x2", "b@0,0 2x1", "c@0,3 2x1"]);
  });

  it("keeps the cards in the order they came, and never changes the moved one", () => {
    const cards = [box("a", 1, 0, 2, 1), box("b", 0, 0, 4, 1)];
    const out = settle(cards, "b", 4);
    expect(out.map((c) => c.id)).toEqual(["a", "b"]);
    expect(out[1]).toBe(cards[1]);
  });

  it("keeps a card's other keys", () => {
    const cards = [{ ...box("a", 0, 0), title: "Acts", future: 1 }, box("b", 0, 0)];
    expect(settle(cards, "b", 4)[0]).toEqual({ id: "a", x: 0, y: 1, w: 1, h: 1, title: "Acts", future: 1 });
  });
});

describe("resolveOverlaps", () => {
  it("leaves cards that don't overlap as they are, the same objects", () => {
    const cards = [box("a", 0, 0, 2, 2), box("b", 2, 0, 2, 2)];
    const out = resolveOverlaps(cards, 4);
    expect(out[0]).toBe(cards[0]);
    expect(out[1]).toBe(cards[1]);
  });

  it("moves the later of two cards at one spot down below the earlier", () => {
    // Two Devices each put a new card in the first free spot.
    const cards = [box("a", 0, 0, 2, 2), box("n1", 2, 0, 2, 2), box("n2", 2, 0, 2, 2)];
    expect(places(resolveOverlaps(cards, 4))).toEqual(["a@0,0 2x2", "n1@2,0 2x2", "n2@2,2 2x2"]);
  });

  it("pushes a chain down: each card below the one that now covers it", () => {
    const cards = [box("c", 0, 2, 2, 1), box("b", 0, 1, 2, 2), box("a", 0, 0, 2, 2)];
    expect(places(resolveOverlaps(cards, 4))).toEqual(["c@0,4 2x1", "b@0,2 2x2", "a@0,0 2x2"]);
  });

  it("keeps a card's other keys", () => {
    const cards = [box("a", 0, 0), { ...box("b", 0, 0), title: "Acts", future: 1 }];
    expect(resolveOverlaps(cards, 4)[1]).toEqual({ id: "b", x: 0, y: 1, w: 1, h: 1, title: "Acts", future: 1 });
  });

  it("leaves no two cards overlapping and every card inside the grid, on any layout (seeded)", () => {
    const { rand, int } = seeded(0x682);
    for (let run = 0; run < 500; run++) {
      const cols = rand() < 0.8 ? 4 : int(1, 6);
      // As a file may hold them: anywhere, any size, some off the grid.
      const cards = Array.from({ length: int(1, 10) }, (_, k) => box(`k${k}`, int(-1, cols + 1), int(-1, 6), int(0, cols + 1), int(0, 4)));
      const out = resolveOverlaps(cards, cols);
      const label = JSON.stringify({ run, cols, cards: places(cards) });
      expect(out.map((c) => c.id), label).toEqual(cards.map((c) => c.id));
      for (const a of out) {
        expect(a.x >= 0 && a.y >= 0 && a.w >= 1 && a.h >= 1 && a.x + a.w <= cols, label).toBe(true);
        for (const b of out) if (a !== b) expect(overlap(a, b), label).toBe(false);
      }
      // Nothing to settle a second time.
      const again = resolveOverlaps(out, cols);
      again.forEach((c, i) => expect(c, label).toBe(out[i]));
    }
  });
});

describe("restoreAt", () => {
  it("puts a removed card back at its index and its place", () => {
    const removed = box("b", 2, 0, 2, 2);
    const cards = [box("a", 0, 0, 2, 2), box("c", 0, 2, 2, 2)];
    expect(places(restoreAt(cards, 1, removed, 4))).toEqual(["a@0,0 2x2", "b@2,0 2x2", "c@0,2 2x2"]);
  });

  it("pushes down a card added in its place since", () => {
    const removed = box("b", 2, 0, 2, 2);
    const cards = [box("a", 0, 0, 2, 2), box("n", 2, 0, 2, 1)];
    expect(places(restoreAt(cards, 1, removed, 4))).toEqual(["a@0,0 2x2", "b@2,0 2x2", "n@2,2 2x1"]);
  });

  it("puts it last when the list got shorter, and never twice", () => {
    const removed = box("b", 0, 0);
    expect(restoreAt([], 3, removed, 4).map((c) => c.id)).toEqual(["b"]);
    expect(restoreAt([removed], 0, removed, 4).map((c) => c.id)).toEqual(["b"]);
  });
});

describe("newCardId", () => {
  it("never repeats an id in the file and never starts with #", () => {
    const taken = [box("c1", 0, 0)];
    const ids = new Set<string>();
    for (let i = 0; i < 50; i++) ids.add(newCardId([...taken, ...[...ids].map((id) => box(id, 0, 0))]));
    expect(ids.size).toBe(50);
    expect([...ids].some((id) => id === "c1" || id.startsWith("#"))).toBe(false);
  });
});

describe("readingOrder", () => {
  it("reads the grid row by row, left to right, whatever the order in the file", () => {
    const cards = [box("c", 0, 2, 4, 1), box("b", 2, 0, 2, 2), box("a", 0, 0, 2, 1), box("d", 0, 1, 2, 1)];
    expect(readingOrder(cards).map((c) => c.id)).toEqual(["a", "b", "d", "c"]);
  });

  it("keeps the cards themselves, and leaves the list it was given alone", () => {
    const cards = [box("b", 1, 0), box("a", 0, 0)];
    const out = readingOrder(cards);
    expect(out[0]).toBe(cards[1]);
    expect(cards.map((c) => c.id)).toEqual(["b", "a"]);
  });
});

describe("moveInColumn with nothing pinned", () => {
  const order = (cards: Box[]) => readingOrder(cards).map((c) => c.id);

  it("moves a card up before the one it followed: the two trade places", () => {
    const cards = [box("a", 0, 0, 2, 2), box("b", 2, 0, 2, 2), box("c", 0, 2, 2, 2)];
    const out = moveInColumn(cards, null, "c", -1, 4);
    expect(order(out)).toEqual(["a", "c", "b"]);
    expect(places(out)).toEqual(["a@0,0 2x2", "b@0,2 2x2", "c@2,0 2x2"]);
  });

  it("moves a card down after the one that followed it", () => {
    const cards = [box("a", 0, 0, 2, 1), box("b", 0, 1, 2, 1), box("c", 0, 2, 2, 1)];
    expect(order(moveInColumn(cards, null, "a", 1, 4))).toEqual(["b", "a", "c"]);
  });

  it("swaps cards of different widths, in one column's order", () => {
    const cards = [box("a", 0, 0, 4, 1), box("b", 3, 1, 1, 3)];
    expect(order(moveInColumn(cards, null, "b", -1, 4))).toEqual(["b", "a"]);
    expect(order(moveInColumn(cards, null, "a", 1, 4))).toEqual(["b", "a"]);
  });

  it("keeps a wide card going up inside the columns, and only one step up", () => {
    const cards = [box("a", 0, 0), box("b", 2, 0), box("c", 0, 1, 4, 1)];
    const out = moveInColumn(cards, null, "c", -1, 4);
    expect(places(out)).toEqual(["a@0,0 1x1", "b@0,2 1x1", "c@0,1 4x1"]);
    expect(order(out)).toEqual(["a", "c", "b"]);
  });

  it("moving a card down trades it with the next card only (four 2x2 cards)", () => {
    const cards = [box("a", 0, 0, 2, 2), box("b", 2, 0, 2, 2), box("c", 0, 2, 2, 2), box("d", 2, 2, 2, 2)];
    expect(order(moveInColumn(cards, null, "a", 1, 4))).toEqual(["b", "a", "c", "d"]);
  });

  it("moving a card down trades it with the next card only (a row of four)", () => {
    const cards = [box("a", 0, 0), box("b", 1, 0), box("c", 2, 0), box("d", 3, 0)];
    expect(order(moveInColumn(cards, null, "b", 1, 4))).toEqual(["a", "c", "b", "d"]);
  });

  it("swaps exactly the card and its neighbour in the reading order, on any layout (seeded)", () => {
    const { rand, int } = seeded(0x615);
    for (let run = 0; run < 500; run++) {
      const cols = rand() < 0.8 ? 4 : int(1, 6);
      let cards: Box[] = [];
      for (let n = int(2, 9), k = 0; k < n; k++) {
        const w = int(1, Math.min(cols, 4));
        const h = int(1, 3);
        const id = `k${k}`;
        if (rand() < 0.5) cards = [...cards, { id, ...placeNew(cards, w, h, cols), w, h }];
        else cards = settle([...cards, box(id, int(0, cols - w), int(0, 6), w, h)], id, cols);
      }
      const before = order(cards);
      for (let i = 0; i < before.length; i++)
        for (const step of [-1, 1] as const) {
          const j = i + step;
          const out = moveInColumn(cards, null, before[i], step, cols);
          const want = [...before];
          if (j >= 0 && j < want.length) [want[i], want[j]] = [want[j], want[i]];
          const label = JSON.stringify({ run, cols, id: before[i], step, cards: places(cards) });
          expect(order(out), label).toEqual(want);
          expect(out.map((c) => `${c.id} ${c.w}x${c.h}`), label).toEqual(cards.map((c) => `${c.id} ${c.w}x${c.h}`));
          for (const a of out) {
            expect(a.x >= 0 && a.y >= 0 && a.x + a.w <= cols, label).toBe(true);
            for (const b of out) if (a !== b) expect(overlap(a, b), label).toBe(false);
          }
        }
    }
  });

  it("leaves the first card's way up and the last card's way down as they are", () => {
    const cards = [box("a", 0, 0), box("b", 0, 1)];
    expect(moveInColumn(cards, null, "a", -1, 4)).toEqual(cards);
    expect(moveInColumn(cards, null, "b", 1, 4)).toEqual(cards);
  });
});

describe("resizeInOrder", () => {
  const order = (cards: Box[]) => readingOrder(cards).map((c) => c.id);

  it("makes a card taller without changing what follows what (four 2x2 cards)", () => {
    const cards = [box("a", 0, 0, 2, 2), box("b", 2, 0, 2, 2), box("c", 0, 2, 2, 2), box("d", 2, 2, 2, 2)];
    const taller = resizeInOrder(cards, "a", 3, 4);
    expect(places(taller)).toEqual(["a@0,0 2x3", "b@2,0 2x2", "c@0,3 2x2", "d@2,3 2x2"]);
    expect(order(resizeInOrder(taller, "a", 2, 4))).toEqual(["a", "b", "c", "d"]);
  });

  it("keeps the reading order and covers nothing, on any layout (seeded)", () => {
    const { rand, int } = seeded(0x682);
    for (let run = 0; run < 500; run++) {
      const cols = rand() < 0.8 ? 4 : int(1, 6);
      let cards: Box[] = [];
      for (let n = int(2, 9), k = 0; k < n; k++) {
        const w = int(1, Math.min(cols, 4));
        const id = `k${k}`;
        cards = settle([...cards, box(id, int(0, cols - w), int(0, 6), w, int(1, 3))], id, cols);
      }
      for (const c of cards)
        for (const h of [c.h - 1, c.h + 1]) {
          if (h < 1) continue;
          const out = resizeInOrder(cards, c.id, h, cols);
          const label = JSON.stringify({ run, cols, id: c.id, h, cards: places(cards) });
          expect(order(out), label).toEqual(order(cards));
          expect(out.find((o) => o.id === c.id)?.h, label).toBe(h);
          for (const a of out) {
            expect(a.x >= 0 && a.y >= 0 && a.x + a.w <= cols, label).toBe(true);
            for (const b of out) if (a !== b) expect(overlap(a, b), label).toBe(false);
          }
        }
    }
  });

  it("goes no further than one row, nor than the tallest card", () => {
    expect(places(resizeInOrder([box("a", 0, 0)], "a", 0, 4))).toEqual(["a@0,0 1x1"]);
    expect(resizeInOrder([box("a", 0, 0)], "a", MAX_CARD_ROWS + 1, 4)[0].h).toBe(MAX_CARD_ROWS);
  });
});

describe("isOneColumn", () => {
  it("lays cards out in one column on a phone, or when the Pane is too narrow for the grid", () => {
    expect(isOneColumn({ phone: true, width: 1200 })).toBe(true);
    expect(isOneColumn({ phone: false, width: 400 })).toBe(true);
    expect(isOneColumn({ phone: false, width: 900 })).toBe(false);
  });

  it("keeps the grid while the width is not yet measured", () => {
    expect(isOneColumn({ phone: false, width: null })).toBe(false);
  });

  it("lays cards out in one column on a touch screen held in the hand, a tablet upright or a phone either way", () => {
    expect(isOneColumn({ phone: false, handheld: true, width: 900 })).toBe(true);
    expect(isOneColumn({ phone: false, handheld: false, width: 900 })).toBe(false);
  });
});
