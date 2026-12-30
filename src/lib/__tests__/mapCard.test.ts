// A Place's card on the Map (PLAN §45): what it says about the Place, read
// from what the Vault records and from the bundled heights.
import { describe, expect, it } from "vitest";
import type { DatedProperty, DocSummary } from "../api";
import { kindCatalogue, kindOf } from "../map";
import { cardPlace, heightLine, pinCard } from "../mapCard";

function place(id: string, at: [number, number] | null = [31.77, 35.23]): DocSummary {
  return {
    id,
    path: `Places/${id}.md`,
    title: id[0].toUpperCase() + id.slice(1),
    label: id,
    type: "place",
    mtime: 0,
    book: null,
    chapter: null,
    verse: null,
    lat: at?.[0] ?? null,
    lon: at?.[1] ?? null,
    first_verse: null,
    start: null,
    end: null,
  };
}

function dated(d: DocSummary, name: string, text: string): DatedProperty {
  return { doc: d, name, text, date: null, precision: null };
}

const kinds = kindCatalogue([]);

describe("heightLine", () => {
  it("says a height above the sea to the nearest ten metres", () => {
    expect(heightLine(754.25)).toEqual({ metres: 750, side: "above" });
    expect(heightLine(2814)).toEqual({ metres: 2810, side: "above" });
  });

  it("says a height below the sea, as at Jericho", () => {
    expect(heightLine(-258)).toEqual({ metres: 260, side: "below" });
    expect(heightLine(-412.5)).toEqual({ metres: 410, side: "below" });
  });

  it("keeps the metre on low ground, where ten would be most of it", () => {
    expect(heightLine(12.75)).toEqual({ metres: 13, side: "above" });
    expect(heightLine(-3.25)).toEqual({ metres: 3, side: "below" });
  });

  it("says nothing where there is no terrain: no tile, or the bundle's flat sea", () => {
    expect(heightLine(null)).toBeNull();
    expect(heightLine(0)).toBeNull();
    expect(heightLine(0.25)).toBeNull();
  });
});

describe("pinCard", () => {
  const jerusalem = place("jerusalem");
  const judah = place("judah");
  const babylon = place("babylon", [32.54, 44.42]);

  it("names the Place and its kind", () => {
    const card = pinCard({ doc: jerusalem, kind: kindOf("settlement", kinds), rows: [] });
    expect(card.id).toBe("jerusalem");
    expect(card.title).toBe("Jerusalem");
    expect(card.kind?.name).toBe("settlement");
  });

  it("lists the Place's own Dates as written, in the order given, and no one else's", () => {
    const rows = [
      dated(babylon, "start", "626 BCE"),
      dated(judah, "start", "997 BCE"),
      dated(judah, "end", "607 BCE"),
    ];
    const card = pinCard({ doc: judah, kind: kindOf("region", kinds), rows });
    expect(card.dates).toEqual([
      { name: "start", text: "997 BCE" },
      { name: "end", text: "607 BCE" },
    ]);
  });

  it("asks for a height for a Place with a position, but never for a region", () => {
    expect(pinCard({ doc: jerusalem, kind: kindOf("settlement", kinds), rows: [] }).height).toBe(true);
    expect(pinCard({ doc: jerusalem, kind: null, rows: [] }).height).toBe(true);
    expect(pinCard({ doc: judah, kind: kindOf("region", kinds), rows: [] }).height).toBe(false);
    // A Place with no position, named by its Border alone.
    expect(pinCard({ doc: place("edom", null), kind: null, rows: [] }).height).toBe(false);
  });
});

describe("cardPlace", () => {
  const box = { w: 1000, h: 600 };
  const size = { w: 288, h: 160 };

  it("stands below a pin in the top half, centred on it", () => {
    expect(cardPlace({ x: 500, y: 100 }, box, size)).toEqual({ left: 356, top: 116 });
  });

  it("stands above a pin in the bottom half", () => {
    expect(cardPlace({ x: 500, y: 400 }, box, size)).toEqual({ left: 356, top: 224 });
  });

  it("stays inside the Map near its edges, and when its pin has left it", () => {
    expect(cardPlace({ x: 10, y: 100 }, box, size).left).toBe(8);
    expect(cardPlace({ x: 990, y: 100 }, box, size).left).toBe(1000 - 288 - 8);
    expect(cardPlace({ x: 500, y: -300 }, box, size).top).toBe(8);
    expect(cardPlace({ x: 500, y: 2000 }, box, size).top).toBe(600 - 160 - 8);
  });
});
