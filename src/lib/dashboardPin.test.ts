import { describe, expect, it } from "vitest";
import { columnOrder, moveInColumn, pinnedId, pinnedMaxPx, withPin } from "./dashboardPin";

const card = (id: string, x: number, y: number) => ({ id, kind: "document", title: "", x, y, w: 2, h: 2, choices: {} });
const file = (pinned?: unknown) => ({ page: "p", cards: [card("a", 0, 0), card("b", 2, 0), card("c", 0, 2)], ...(pinned === undefined ? {} : { pinned }) });

describe("pinnedId", () => {
  it("names the card the file pins", () => {
    expect(pinnedId(file("b"))).toBe("b");
  });

  it("pins nothing when the file pins no card, or a card it does not hold", () => {
    expect(pinnedId(file())).toBeNull();
    expect(pinnedId(file("gone"))).toBeNull();
    expect(pinnedId(file(3))).toBeNull();
    expect(pinnedId(null)).toBeNull();
  });
});

describe("withPin", () => {
  it("pins one card at most: pinning another unpins the first", () => {
    expect(pinnedId(withPin(file("a"), "c"))).toBe("c");
  });

  it("leaves no key when nothing is pinned, and keeps every other key", () => {
    const d = { ...file("a"), theme: "dark" };
    const out = withPin(d, null);
    expect("pinned" in out).toBe(false);
    expect(out.theme).toBe("dark");
    expect(out.cards).toBe(d.cards);
  });
});

describe("columnOrder", () => {
  it("puts the pinned card first, the others in the grid's reading order", () => {
    const cards = [card("c", 0, 2), card("b", 2, 0), card("a", 0, 0)];
    expect(columnOrder(cards, "c").map((k) => k.id)).toEqual(["c", "a", "b"]);
    expect(columnOrder(cards, null).map((k) => k.id)).toEqual(["a", "b", "c"]);
  });
});

describe("moveInColumn", () => {
  // In one column: a, then the pinned p (drawn first), then b, c.
  const cards = [card("a", 0, 0), { ...card("p", 0, 2), w: 4 }, card("b", 0, 4), card("c", 2, 4)];
  const ids = (cs: typeof cards) => columnOrder(cs, "p").map((k) => k.id);

  it("steps over the pinned card, trading places with the nearest card that is not pinned", () => {
    expect(ids(cards)).toEqual(["p", "a", "b", "c"]);
    const up = moveInColumn(cards, "p", "b", -1);
    expect(ids(up)).toEqual(["p", "b", "a", "c"]);
    expect(up.find((k) => k.id === "p")).toBe(cards[1]);
    expect(ids(moveInColumn(cards, "p", "a", 1))).toEqual(["p", "b", "a", "c"]);
    expect(ids(moveInColumn(cards, "p", "b", 1))).toEqual(["p", "a", "c", "b"]);
  });

  it("changes nothing for the first card under the pinned one going up, the last going down, or the pinned card itself", () => {
    for (const [id, step] of [["a", -1], ["c", 1], ["p", -1], ["p", 1]] as const)
      expect(moveInColumn(cards, "p", id, step).every((k, i) => k === cards[i]), `${id} ${step}`).toBe(true);
  });

  it("moves in the reading order when nothing is pinned", () => {
    expect(columnOrder(moveInColumn(cards, null, "b", -1), null).map((k) => k.id)).toEqual(["a", "b", "p", "c"]);
  });
});

describe("pinnedMaxPx", () => {
  it("leaves at least half of the height to the other cards when held upright", () => {
    expect(pinnedMaxPx({ width: 390, height: 800 })).toBe(400);
  });

  it("takes less when held sideways, so it never fills the screen", () => {
    expect(pinnedMaxPx({ width: 844, height: 390 })).toBe(156);
  });
});
