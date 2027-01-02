// The Map's search (spec #534): which Places it lists, in which order, and
// what each match says about itself.
import { describe, expect, it } from "vitest";
import type { DocSummary, DocType, NameEntry } from "../api";
import { filterPlaces, NO_MAP_FILTERS } from "../map";
import { mapMatchState, searchPlaces } from "../mapSearch";

const doc = (title: string, type: DocType = "place", at: [number, number] | null = [31, 35]): DocSummary => ({
  id: title.toLowerCase().replaceAll(" ", "-"),
  path: `${title}.md`,
  title,
  label: title,
  type,
  mtime: 0,
  book: null,
  chapter: null,
  verse: null,
  lat: at?.[0] ?? null,
  lon: at?.[1] ?? null,
  first_verse: null,
  start: null,
  end: null,
  artifact_kind: null,
});

const alias = (d: DocSummary, name: string): NameEntry => ({ name, id: d.id, type: d.type, alias: true });
const named = (d: DocSummary): NameEntry => ({ name: d.title, id: d.id, type: d.type, alias: false });

const found = (docs: DocSummary[], names: NameEntry[], q: string) =>
  searchPlaces(docs, names, q).map((m) => (m.alias ? `${m.doc.title} (${m.alias})` : m.doc.title));

describe("searchPlaces", () => {
  it("lists best matches first: titles starting with the text, then a word starting with it, then anywhere, ties by title", () => {
    const docs = ["Bethany", "Mount Beth", "Elisabeth", "Beth", "Beth Shemesh", "Gibbethon"].map((t) => doc(t));
    expect(found(docs, [], "beth")).toEqual(["Beth", "Beth Shemesh", "Bethany", "Mount Beth", "Elisabeth", "Gibbethon"]);
  });

  it("finds a Place by an Alias, accents and case folded, saying which, after a title as good", () => {
    const jerusalem = doc("Jerusalem");
    const zion = doc("Zion Gate");
    const salem = doc("Salem");
    const docs = [jerusalem, zion, salem];
    const names = [...docs.map(named), alias(jerusalem, "Sion"), alias(jerusalem, "Zion"), alias(salem, "Šalem")];
    expect(found(docs, names, "zion")).toEqual(["Zion Gate", "Jerusalem (Zion)"]);
    expect(found(docs, names, "SALEM")).toEqual(["Salem", "Jerusalem"]);
  });

  it("lists a Place once, by its best name", () => {
    const tyre = doc("Old Tyre");
    const names = [named(tyre), alias(tyre, "Tyre"), alias(tyre, "Tyre of old")];
    expect(found([tyre], names, "tyre")).toEqual(["Old Tyre (Tyre)"]);
  });

  it("offers only Places, those without a position too", () => {
    const docs = [doc("Paul's harbour"), doc("Paul", "character"), doc("Paul's ship", "place", null), doc("Paul in Rome", "event")];
    expect(found(docs, [], "paul")).toEqual(["Paul's harbour", "Paul's ship"]);
  });

  it("lists nothing for an empty text", () => {
    expect(found([doc("Bethel")], [], "  ")).toEqual([]);
  });

  it("finds by title what Show only matches keeps", () => {
    const docs = ["Jérusalem", "Mer de Galilée", "galilee", "Noé"].map((t) => doc(t));
    for (const q of ["jerusalem", " GALIL ", "e", "xyz"]) {
      const kept = filterPlaces(docs, { ...NO_MAP_FILTERS, search: q }).map((d) => d.title);
      expect(found(docs, [], q).sort()).toEqual(kept.sort());
    }
  });
});

describe("mapMatchState", () => {
  const on = doc("On the Map");
  const off = doc("Filtered off");
  const region = doc("A region", "place", null);
  const lost = doc("Nowhere", "place", null);
  const facts = { drawn: new Set([on.id]), bordered: new Set([region.id]) };

  it("says a match on the Map is shown", () => {
    expect(mapMatchState(on, facts)).toBe("shown");
  });

  it("says a match with a position or a Border that the filters leave out is filtered off", () => {
    expect(mapMatchState(off, facts)).toBe("filtered");
    expect(mapMatchState(region, facts)).toBe("filtered");
  });

  it("says a match with neither a position nor a Border has no position", () => {
    expect(mapMatchState(lost, facts)).toBe("unplaced");
  });
});
