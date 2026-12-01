// Section entries under a document's row on a Hub (PLAN §35.2): which entries
// a document gets, and how a deep heading path is shortened to fit.
import { describe, expect, it } from "vitest";
import { breadcrumb, sectionEntries, wholeExcerpt } from "../sections";

const at = (section: string[], excerpt: string) => ({ section, excerpt });

describe("sectionEntries", () => {
  it("gives one entry per Section, in order, with its first Mention's excerpt", () => {
    expect(
      sectionEntries([
        at([], "above the first heading"),
        at(["par. 12"], "John 3:16 a"),
        at(["par. 12"], "John 3:16 again"),
        at(["par. 12", "Hope"], "John 3:16 b"),
        at(["par. 14"], "John 3:16 c"),
      ]),
    ).toEqual([
      at(["par. 12"], "John 3:16 a"),
      at(["par. 12", "Hope"], "John 3:16 b"),
      at(["par. 14"], "John 3:16 c"),
    ]);
  });

  it("gives none to a document whose Mentions all belong to the whole Note", () => {
    expect(sectionEntries([at([], "x"), at([], "y")])).toEqual([]);
  });

  it("tells a nested path from a heading whose text holds the separator", () => {
    expect(sectionEntries([at(["a", "b"], "1"), at(["a › b"], "2")])).toHaveLength(2);
  });

  it("treats a row from an older engine, with no section, as the whole Note", () => {
    expect(sectionEntries([{ excerpt: "x" }])).toEqual([]);
  });
});

describe("wholeExcerpt", () => {
  it("is the excerpt of the first Mention outside every Section", () => {
    expect(wholeExcerpt([at(["par. 12"], "in"), at([], "out"), at([], "later")])).toBe(
      "out",
    );
  });

  it("skips an occurrence with no excerpt, such as a front-matter Tag", () => {
    expect(wholeExcerpt([at([], ""), at([], "[[Paul]] first.")])).toBe("[[Paul]] first.");
  });

  it("is empty when every Mention sits in a Section", () => {
    expect(wholeExcerpt([at(["par. 12"], "in")])).toBe("");
  });
});

describe("breadcrumb", () => {
  it("keeps a short path whole", () => {
    expect(breadcrumb(["par. 12", "Hope"])).toEqual({
      elided: false,
      parents: ["par. 12"],
      last: "Hope",
    });
  });

  it("a single heading has no parents", () => {
    expect(breadcrumb(["Introduction"])).toEqual({
      elided: false,
      parents: [],
      last: "Introduction",
    });
  });

  it("drops the outermost parents first when the path is too long", () => {
    expect(
      breadcrumb(["A rather long chapter title", "par. 12", "Hope"], 20),
    ).toEqual({ elided: true, parents: ["par. 12"], last: "Hope" });
  });

  it("keeps the deepest heading whole however long it is", () => {
    const long = "A very long heading that alone exceeds any budget";
    expect(breadcrumb(["par. 12", long], 10)).toEqual({
      elided: true,
      parents: [],
      last: long,
    });
  });
});
