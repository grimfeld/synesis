// Grouping Unlinked mentions: one row per document, with one Section entry per
// Section the name is written in, each linking the first occurrence there.
import { describe, expect, it } from "vitest";
import { groupUnlinked } from "../unlinked";
import type { UnlinkedMention } from "../api";

const um = (id: string, start: number, section: string[] = []): UnlinkedMention =>
  ({
    doc: { id, title: id, type: "note", first_verse: null },
    start,
    end: start + 7,
    matched: "Antioch",
    excerpt: `${id}@${start}`,
    section,
  }) as UnlinkedMention;

describe("groupUnlinked", () => {
  it("gives one group per document, in the order the engine returned them", () => {
    const g = groupUnlinked([um("b", 1), um("a", 1), um("b", 9)]);
    expect(g.map((x) => x.first.doc.id)).toEqual(["b", "a"]);
    expect(g[0].items).toHaveLength(2);
  });

  it("shows the first whole-Note occurrence on the row and one entry per Section", () => {
    const [g] = groupUnlinked([
      um("a", 1),
      um("a", 5),
      um("a", 20, ["par. 12"]),
      um("a", 30, ["par. 12"]),
      um("a", 40, ["par. 12", "Hope"]),
    ]);
    expect(g.excerpt).toBe("a@1");
    expect(g.sections.map((s) => [s.section, s.excerpt, s.first.start])).toEqual([
      [["par. 12"], "a@20", 20],
      [["par. 12", "Hope"], "a@40", 40],
    ]);
  });

  it("keeps every occurrence, in order, so each can still be linked on its own", () => {
    const [g] = groupUnlinked([
      um("a", 1),
      um("a", 5),
      um("a", 20, ["par. 12"]),
      um("a", 30, ["par. 12"]),
    ]);
    // 5 and 30 stand for neither the row nor a Section entry.
    expect(g.items.map((m) => m.start)).toEqual([1, 5, 20, 30]);
  });

  it("shows the first excerpted occurrence when a whole-Note one has none", () => {
    const [g] = groupUnlinked([{ ...um("a", 1), excerpt: "" }, um("a", 5)]);
    expect(g.excerpt).toBe("a@5");
  });

  it("leaves the row without an excerpt when every occurrence sits in a Section", () => {
    const [g] = groupUnlinked([um("a", 20, ["Introduction"])]);
    expect(g.excerpt).toBe("");
    expect(g.first.start).toBe(20);
    expect(g.sections).toHaveLength(1);
  });
});
