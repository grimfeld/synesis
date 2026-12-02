// A Writing's headings and Sections (Vitest): `npm run test:unit`.
// The same cases as the engine's `heading_tests` (document.rs) and the
// Board excerpt's subpath tests (excerpt.rs): both ends keep one rule.
import { describe, expect, it } from "vitest";
import { headings, sectionAt, subpathSection } from "../headings";

const texts = (body: string) => headings(body).map((h) => [h.level, h.text]);

describe("headings", () => {
  it("finds ATX headings with their level, text and line start", () => {
    const body = "# Title\n\nText.\n\n## par. 12\n\n### Hope\n";
    expect(texts(body)).toEqual([
      [1, "Title"],
      [2, "par. 12"],
      [3, "Hope"],
    ]);
    expect(headings(body)[1].from).toBe(body.indexOf("## par. 12"));
  });

  it("follows the CommonMark rule", () => {
    // Up to three spaces of indent; four make code.
    expect(texts("   # Three")).toEqual([[1, "Three"]]);
    expect(texts("    # Four")).toEqual([]);
    // A tab after the hashes, or nothing at all.
    expect(texts("#\tTab\n##\n")).toEqual([
      [1, "Tab"],
      [2, ""],
    ]);
    // Seven hashes are text.
    expect(texts("####### Seven")).toEqual([]);
    // Text is trimmed; a closing run of hashes is kept, as the engine keeps it.
    expect(texts("##   Spaced   ")).toEqual([[2, "Spaced"]]);
  });

  it("gives each line its own span, CRLF and a last line without newline included", () => {
    const body = "# A\r\ntext\r\n## B";
    expect(headings(body)).toEqual([
      { from: 0, to: 5, level: 1, text: "A" },
      { from: 11, to: 15, level: 2, text: "B" },
    ]);
    // Blank lines and a trailing newline keep the offsets on the right line.
    const spaced = "\n\n# C\n\n";
    expect(headings(spaced)).toEqual([{ from: 2, to: 6, level: 1, text: "C" }]);
  });

  it("does not take a Tag for a heading", () => {
    expect(texts("#endurance is the theme.")).toEqual([]);
  });

  it("skips a heading inside a code fence, closed or not", () => {
    expect(texts("# A\n\n```\n# comment\n```\n\n# B")).toEqual([
      [1, "A"],
      [1, "B"],
    ]);
    expect(texts("# A\n```\n# never closed\n")).toEqual([[1, "A"]]);
    // A fence opened mid-line is still a fence, as the engine reads it.
    expect(texts("x ```\n# inside\n```\n# after")).toEqual([[1, "after"]]);
  });

  it("reads a CRLF body the same", () => {
    expect(texts("# Title\r\n\r\n## Next\r\n")).toEqual([
      [1, "Title"],
      [2, "Next"],
    ]);
  });
});

describe("sectionAt: Obsidian's nested-subpath rule", () => {
  const body =
    "## par. 10\n\n### Hope\n\nTen.\n\n## par. 12\n\nTwelve.\n\n### Faith\n\nF.\n\n### Hope\n\nTwelve's hope.\n\n## par. 14\n\nFourteen.";
  const at = (path: string[], text = body) => {
    const h = sectionAt(headings(text), path);
    return h && text.slice(h.from).split("\n")[0];
  };

  it("finds a heading by its text, ignoring case", () => {
    expect(at(["par. 12"])).toBe("## par. 12");
    expect(at(["PAR. 14"])).toBe("## par. 14");
  });

  it("finds each later heading inside the one before", () => {
    const h = sectionAt(headings(body), ["par. 12", "Hope"]);
    expect(h && body.slice(h.from, h.from + 20)).toBe("### Hope\n\nTwelve's h");
    // Any depth below, not only direct children.
    expect(at(["A", "C"], "# A\n\n## B\n\n### C\n\nc\n\n# D")).toBe("### C");
  });

  it("does not look past the earlier heading's Section", () => {
    expect(at(["par. 12", "Hope"], "## par. 12\n\nx\n\n## par. 14\n\n### Hope\n")).toBeUndefined();
  });

  it("finds nothing for a renamed or removed heading, or an empty path", () => {
    expect(at(["par. 13"])).toBeUndefined();
    expect(at([])).toBeUndefined();
  });
});

describe("subpathSection", () => {
  it("reads a link subpath as a heading path", () => {
    expect(subpathSection("#Cross-references")).toEqual(["Cross-references"]);
    expect(subpathSection("#par. 12#Hope")).toEqual(["par. 12", "Hope"]);
  });

  it("has no Section for a block id or nothing", () => {
    expect(subpathSection("#^quote1")).toBeUndefined();
    expect(subpathSection("#")).toBeUndefined();
    expect(subpathSection(undefined)).toBeUndefined();
  });
});
