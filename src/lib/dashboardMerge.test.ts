import { describe, expect, it } from "vitest";
import { mergeCards } from "./dashboardMerge";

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

  it("counts a card equal in every key as unchanged, though not the same object", () => {
    expect(shown(mergeCards([c("a")], [c("a")], [c("a", "There")]))).toEqual(["a:There"]);
  });
});
