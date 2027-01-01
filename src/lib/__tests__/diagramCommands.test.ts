// The Diagram's Commands (spec #582): named "Diagram" in the palette, and
// still found by searching for "board", the feature's older name.
// Vitest: `npm run test:unit`.
import { describe, expect, it, vi } from "vitest";
import { diagramCommands, matchesCommand } from "@/lib/commands";
import { en } from "@/i18n/en";
import { fr } from "@/i18n/fr";

function palette(docTab: "talk" | "board" | "split", t = en) {
  return diagramCommands({ docTab, setDocTab: vi.fn() }, t, "talks/a.md");
}

describe("the Diagram's Commands", () => {
  it("are the Diagram, its export and the split", () => {
    expect(palette("talk").map((c) => c.id)).toEqual(["doc.board", "board.export", "doc.split"]);
  });

  it("are named after the Diagram", () => {
    expect(palette("talk").map((c) => c.title)).toEqual(["Diagram", "Export the Diagram", "Split talk and Diagram"]);
    expect(palette("talk", fr).map((c) => c.title)).toEqual([
      "Diagramme",
      "Exporter le diagramme",
      "Discours et diagramme côte à côte",
    ]);
  });

  it.each(["talk", "board", "split"] as const)("are all found by searching for \"board\", from the %s tab", (tab) => {
    for (const t of [en, fr]) {
      const found = palette(tab, t).filter((c) => matchesCommand(c, "board"));
      expect(found.map((c) => c.id)).toEqual(["doc.board", "board.export", "doc.split"]);
    }
  });

  it("are found by searching for \"diagram\" or \"board\" with other words", () => {
    const found = (q: string) => palette("talk").filter((c) => matchesCommand(c, q)).map((c) => c.id);
    expect(found("diagram")).toEqual(["doc.board", "board.export", "doc.split"]);
    expect(found("export board")).toEqual(["board.export"]);
  });
});
