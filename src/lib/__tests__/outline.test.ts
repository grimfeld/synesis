// A Writing's Outline (PLAN §35.3) (Vitest): `npm run test:unit`.
import { describe, expect, it } from "vitest";
import { currentEntry, outline } from "../outline";

const BODY = [
  "Intro above every heading.", // 0
  "# Title", // 27
  "Text.", // 35
  "## par. 12", // 41
  "### Hope", // 52
  "#### Four", // 61
  "##### Five", // 71
  "###### Six", // 82
  "",
].join("\n");

describe("outline", () => {
  it("lists every heading in order, with its start, level and text", () => {
    expect(outline(BODY).map((e) => [e.from, e.level, e.text])).toEqual([
      [27, 1, "Title"],
      [41, 2, "par. 12"],
      [52, 3, "Hope"],
      [61, 4, "Four"],
      [71, 5, "Five"],
      [82, 6, "Six"],
    ]);
  });

  it("indents by level, no deeper past level 4", () => {
    expect(outline(BODY).map((e) => e.indent)).toEqual([0, 1, 2, 3, 3, 3]);
  });

  it("keeps the engine's heading rule: no tags, no code, no setext", () => {
    const body = "#tag line\n```\n# in a fence\n```\nTitle\n===\n    # indented\n## Real\n";
    expect(outline(body).map((e) => e.text)).toEqual(["Real"]);
  });

  it("is empty for a Writing with no headings", () => {
    expect(outline("Just text.\n\nMore.")).toEqual([]);
    expect(outline("")).toEqual([]);
  });

  it("shows a heading with no text by its hashes, so it can still be chosen", () => {
    expect(outline("##\nText\n").map((e) => e.text)).toEqual(["##"]);
  });
});

describe("currentEntry", () => {
  const entries = outline(BODY);

  it("is the last heading at or above the top visible line", () => {
    // The top line is the heading line itself.
    expect(currentEntry(entries, 41)).toBe(1);
    // Inside "Title"'s text, before "par. 12".
    expect(currentEntry(entries, 35)).toBe(0);
    // Past the last heading.
    expect(currentEntry(entries, BODY.length)).toBe(5);
  });

  it("is none while the text above the first heading is at the top", () => {
    expect(currentEntry(entries, 0)).toBe(-1);
    expect(currentEntry(entries, 26)).toBe(-1);
  });

  it("is none with no headings", () => {
    expect(currentEntry([], 10)).toBe(-1);
  });
});
