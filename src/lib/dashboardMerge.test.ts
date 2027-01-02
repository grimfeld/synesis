import { describe, expect, it } from "vitest";
import { mergeCards, mergeTop } from "./dashboardMerge";

type Card = { id: string; title: string };
const c = (id: string, title = ""): Card => ({ id, title });
const shown = (cards: Card[]) => cards.map((k) => (k.title ? `${k.id}:${k.title}` : k.id));

describe("mergeCards", () => {
  it("takes the file as read when nothing changed here", () => {
    const a = c("a");
    const disk = [c("a", "There"), c("z")];
    expect(mergeCards([a], [a], disk)).toEqual(disk);
  });

  it("keeps a card another Device added and the title changed here", () => {
    const a = c("a");
    expect(shown(mergeCards([a], [c("a", "Here")], [a, c("z", "Phone")]))).toEqual(["a:Here", "z:Phone"]);
  });

  it("lets a change here win over the same card changed there", () => {
    const a = c("a");
    expect(shown(mergeCards([a], [c("a", "Here")], [c("a", "There")]))).toEqual(["a:Here"]);
  });

  it("takes a change there to a card not changed here", () => {
    const a = c("a");
    const b = c("b");
    expect(shown(mergeCards([a, b], [c("a", "Here"), b], [a, c("b", "There")]))).toEqual(["a:Here", "b:There"]);
  });

  it("keeps a card added here, after the file's cards", () => {
    const a = c("a");
    expect(shown(mergeCards([a], [a, c("n")], [a, c("z")]))).toEqual(["a", "z", "n"]);
  });

  it("drops a card removed here, and one removed there that was not changed here", () => {
    const [a, b, k] = [c("a"), c("b"), c("k")];
    expect(shown(mergeCards([a, b, k], [b, k], [a, b]))).toEqual(["b"]);
  });

  it("keeps a card removed there that was changed here", () => {
    const a = c("a");
    expect(shown(mergeCards([a], [c("a", "Here")], []))).toEqual(["a:Here"]);
  });

  it("drops a card removed there that was only moved here, as the sync does", () => {
    type Placed = { id: string; title: string; y: number; h: number };
    const b: Placed = { id: "b", title: "", y: 0, h: 1 };
    expect(mergeCards([b], [{ ...b, y: 3, h: 2 }], [])).toEqual([]);
    expect(mergeCards([b], [{ ...b, y: 3, title: "Here" }], [])).toEqual([{ ...b, y: 3, title: "Here" }]);
  });

  it("counts a card equal in every key as unchanged, though not the same object", () => {
    expect(shown(mergeCards([c("a")], [c("a")], [c("a", "There")]))).toEqual(["a:There"]);
  });

  it("keeps the title changed there of a card only pushed aside here", () => {
    type Placed = { id: string; title: string; y: number };
    const b: Placed = { id: "b", title: "", y: 0 };
    expect(mergeCards([b], [{ ...b, y: 3 }], [{ ...b, title: "There" }])).toEqual([{ id: "b", title: "There", y: 3 }]);
  });

  it("lets here win a key changed on both sides, and takes the keys changed only there", () => {
    type Placed = { id: string; title: string; y: number; h: number };
    const b: Placed = { id: "b", title: "", y: 0, h: 1 };
    expect(mergeCards([b], [{ ...b, title: "Here", y: 3 }], [{ ...b, title: "There", h: 2 }])).toEqual([
      { id: "b", title: "Here", y: 3, h: 2 },
    ]);
  });

  it("merges a card's choices one by one", () => {
    type Chosen = { id: string; choices: Record<string, unknown> };
    const b: Chosen = { id: "b", choices: { page: "p1", tag: "x" } };
    const here: Chosen = { id: "b", choices: { page: "p1", tag: "y" } };
    const there: Chosen = { id: "b", choices: { page: "p2", tag: "x", lines: 3 } };
    expect(mergeCards([b], [here], [there])).toEqual([{ id: "b", choices: { page: "p2", tag: "y", lines: 3 } }]);
  });

  it("drops a key removed here from a card changed on both sides", () => {
    type Loose = { id: string; title?: string; y: number };
    const b: Loose = { id: "b", title: "Old", y: 0 };
    expect(mergeCards<Loose>([b], [{ id: "b", y: 0 }], [{ ...b, y: 4 }])).toEqual([{ id: "b", y: 4 }]);
  });
});

describe("mergeTop", () => {
  it("keeps the card pinned here though the file, read meanwhile, still pins the one before", () => {
    expect(mergeTop({ pinned: "a", page: "p" }, { pinned: "b", page: "p" }, { pinned: "a", page: "p" })).toEqual({ pinned: "b", page: "p" });
  });

  it("takes a pin another Device changed when nothing was pinned or unpinned here", () => {
    expect(mergeTop({ pinned: "a" }, { pinned: "a" }, { pinned: "c" })).toEqual({ pinned: "c" });
    expect(mergeTop({ pinned: "a" }, { pinned: "a" }, {})).toEqual({});
  });

  it("keeps a card unpinned here", () => {
    expect(mergeTop({ pinned: "a" }, {}, { pinned: "a" })).toEqual({});
  });
});
