import { describe, expect, it } from "vitest";
import { clampToGrid, newCardId, placeNew, restoreAt, settle } from "./dashboardGrid";

type Box = { id: string; x: number; y: number; w: number; h: number };
const box = (id: string, x: number, y: number, w = 1, h = 1): Box => ({ id, x, y, w, h });
const places = (cards: Box[]) => cards.map((c) => `${c.id}@${c.x},${c.y} ${c.w}x${c.h}`);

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
});

describe("clampToGrid", () => {
  it("keeps a card inside the columns and below the top", () => {
    expect(clampToGrid(box("a", 3, -2, 2, 1), 4)).toMatchObject({ x: 2, y: 0, w: 2, h: 1 });
    expect(clampToGrid(box("a", -1, 0, 9, 0), 4)).toMatchObject({ x: 0, y: 0, w: 4, h: 1 });
  });

  it("rounds a place that came from a drag to whole cells", () => {
    expect(clampToGrid(box("a", 1.4, 2.6, 1.5, 0.6), 4)).toMatchObject({ x: 1, y: 3, w: 2, h: 1 });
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
