import { describe, expect, it } from "vitest";
import { highlightedRow, movedTo } from "../paletteHighlight";

const CREATE = "__create__";

describe("the Command Palette's highlighted row", () => {
  it("is the first row", () => {
    expect(highlightedRow(["n:1", "d:2", CREATE], null, "joy")).toBe("n:1");
    expect(highlightedRow([], null, "joy")).toBe("");
  });

  it("goes to a match that arrives after Create was the only row", () => {
    const before = [CREATE];
    const moved = movedTo(before, highlightedRow(before, null, "joy"), "joy");
    expect(highlightedRow(["d:2", CREATE], moved, "joy")).toBe("d:2");
  });

  it("stays on the row the user moved to when more matches arrive", () => {
    const moved = movedTo(["n:1", "n:2", CREATE], "n:2", "joy");
    expect(highlightedRow(["n:1", "n:2", "d:3", CREATE], moved, "joy")).toBe("n:2");
    const create = movedTo(["n:1", CREATE], CREATE, "joy");
    expect(highlightedRow(["n:1", "d:3", CREATE], create, "joy")).toBe(CREATE);
  });

  it("starts again at the first row when the query changes or the row is gone", () => {
    const moved = movedTo(["n:1", "n:2", CREATE], "n:2", "joy");
    expect(highlightedRow(["n:1", "n:2", CREATE], moved, "joyf")).toBe("n:1");
    expect(highlightedRow(["n:1", CREATE], moved, "joy")).toBe("n:1");
  });
});
