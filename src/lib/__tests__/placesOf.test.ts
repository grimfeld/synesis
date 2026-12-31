// Show Places on map (#563): which Places a document links to in its text,
// and the view the Map opens on for them.
import { describe, expect, it } from "vitest";
import type { DocSummary, LinkRange } from "../api";
import { linkedPlaceIds, placesOfDocument, placesOfScripture, placesOfView, type PlaceWhere } from "../placesOf";

function summary(id: string, title: string, type: DocSummary["type"]): DocSummary {
  return {
    id,
    path: `${type}/${title}.md`,
    title,
    label: title,
    type,
    mtime: 0,
    book: null,
    chapter: null,
    verse: null,
    lat: null,
    lon: null,
    first_verse: null,
    start: null,
    end: null,
  } as DocSummary;
}

function link(target: string, resolved: DocSummary | null, more: Partial<LinkRange> = {}): LinkRange {
  return { from: 0, to: 0, target, alias: null, embed: false, property: null, resolved, ...more };
}

const jerusalem = summary("p-jer", "Jerusalem", "place");
const rome = summary("p-rome", "Rome", "place");
const paul = summary("c-paul", "Paul", "character");

describe("linkedPlaceIds: the Places a document links to", () => {
  it("keeps the links that resolve to a Place, once each, in the order they come", () => {
    const ids = linkedPlaceIds([
      link("Rome", rome),
      link("Paul", paul),
      link("Jerusalem", jerusalem),
      link("Rome", rome),
      link("Nowhere", null),
    ]);
    expect(ids).toEqual(["p-rome", "p-jer"]);
  });

  it("counts a link by Alias, which the engine resolved to its Place", () => {
    expect(linkedPlaceIds([link("Aelia Capitolina", jerusalem, { alias: "the city" })])).toEqual(["p-jer"]);
  });

  it("finds none in a document that links to no Place", () => {
    expect(linkedPlaceIds([link("Paul", paul)])).toEqual([]);
  });
});

describe("placesOfDocument: what Show Places on map opens", () => {
  it("names a Note by its title and carries its Places", () => {
    const note = summary("n1", "Paul in Ephesus", "note");
    expect(placesOfDocument({ summary: note, frontmatter: {}, links: [link("Rome", rome)] })).toEqual({
      title: "Paul in Ephesus",
      ids: ["p-rome"],
    });
  });

  it("names a Clipping by its Citation, as its header does", () => {
    const clip = summary("k1", "", "clipping");
    const fm = { source: "[[Insight]]", locator: "p. 734" };
    expect(placesOfDocument({ summary: clip, frontmatter: fm, links: [link("Rome", rome)] })?.title).toBe("Insight · p. 734");
  });

  it("is null when the document links to no Place", () => {
    const note = summary("n1", "Reading plan", "note");
    expect(placesOfDocument({ summary: note, frontmatter: {}, links: [link("Paul", paul)] })).toBeNull();
  });
});

describe("placesOfView: where the Map goes for the Places of a page", () => {
  const where = (m: Record<string, Partial<PlaceWhere>>) => (id: string): PlaceWhere => ({
    at: null,
    border: null,
    region: false,
    ...m[id],
  });
  const span = (v: { south: number; north: number; west: number; east: number }) => [v.north - v.south, v.east - v.west];

  it("shows one Place with its surroundings, as Show on map does", () => {
    const { box, unplaced } = placesOfView(["a"], where({ a: { at: [31.78, 35.23] } }));
    expect((box!.south + box!.north) / 2).toBeCloseTo(31.78);
    expect((box!.west + box!.east) / 2).toBeCloseTo(35.23);
    expect(span(box!)).toEqual([1, 1]);
    expect(unplaced).toEqual([]);
  });

  it("fits every Place of many, with the margin Show all leaves", () => {
    // Jerusalem and Rome: 31.78 to 41.89 north, 12.49 to 35.23 east.
    const { box } = placesOfView(["a", "b"], where({ a: { at: [31.78, 35.23] }, b: { at: [41.89, 12.49] } }));
    expect(box!.south).toBeCloseTo(31.78 - 0.3 * 10.11);
    expect(box!.north).toBeCloseTo(41.89 + 0.3 * 10.11);
    expect(box!.west).toBeCloseTo(12.49 - 0.3 * 22.74);
    expect(box!.east).toBeCloseTo(35.23 + 0.3 * 22.74);
  });

  it("takes in a region's whole Border among many", () => {
    const { box } = placesOfView(
      ["a", "r"],
      where({ a: { at: [31, 35] }, r: { border: [[22, 25], [24, 27]], region: true } }),
    );
    expect(box!.south).toBeLessThan(22);
    expect(box!.west).toBeLessThan(25);
    expect(box!.north).toBeGreaterThan(31);
  });

  it("counts the Places with no position apart, and shows the one left with its surroundings", () => {
    const { box, unplaced } = placesOfView(["a", "b", "c"], where({ b: { at: [31.78, 35.23] } }));
    expect(unplaced).toEqual(["a", "c"]);
    expect(span(box!)).toEqual([1, 1]);
  });

  it("moves nowhere when none of them has a position", () => {
    expect(placesOfView(["a", "b"], where({}))).toEqual({ box: null, unplaced: ["a", "b"] });
  });
});

describe("placesOfScripture: the Places of a Chapter's or a Book's page (#564)", () => {
  const acts = { number: 44, name: "Actes" };
  const page = (type: DocSummary["type"], chapter: number | null): DocSummary => ({
    ...summary("s", "Acts", type),
    book: 44,
    chapter,
  });

  it("names a Chapter by its Book in the app's language and its number", () => {
    expect(placesOfScripture(page("chapter", 16), [acts], ["p-phi"])).toEqual({
      title: "Actes 16",
      ids: ["p-phi"],
    });
  });

  it("names a Book by its name alone", () => {
    expect(placesOfScripture(page("book", null), [acts], ["p-phi", "p-rome"])).toEqual({
      title: "Actes",
      ids: ["p-phi", "p-rome"],
    });
  });

  it("is null when no citing document links a Place, so the button is off", () => {
    expect(placesOfScripture(page("chapter", 16), [acts], [])).toBeNull();
  });
});
