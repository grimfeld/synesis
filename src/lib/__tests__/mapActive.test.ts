// The Map's filter row (spec #533): what each active filter reads as, in
// which order, and what removing one leaves.
import { describe, expect, it } from "vitest";
import { en } from "@/i18n/en";
import { fr } from "@/i18n/fr";
import { NO_MAP_FILTERS, type MapFilters } from "../map";
import { NO_PERIOD_FILTER, type PeriodFilter } from "../period";
import { clearMapFilters, dropFromMapFilters, mapActiveFilters } from "../mapActive";
import { dropFromPeriod, focusAfter } from "../timelineActive";

const filters: MapFilters = {
  search: " corin ",
  books: [2, 44],
  mentionedOnly: true,
  journeys: ["paul-2"],
  colorBy: "book",
  colored: ["44"],
};
const period: PeriodFilter = {
  period: { from: -1099, to: -999 },
  places: ["bethlehem", "gone"],
  tags: ["prophet"],
};
const titles = new Map([["bethlehem", "Bethlehem"]]);
const title = (id: string) => titles.get(id);
const books = new Map([
  [2, "Exodus"],
  [44, "Acts"],
]);
const bookName = (n: number) => books.get(n) ?? String(n);
const texts = (f: MapFilters, p: PeriodFilter, t = en) => mapActiveFilters(f, p, title, bookName, t).map((e) => e.text);

describe("mapActiveFilters", () => {
  it("is empty with nothing active, whatever the Journeys drawn and the colours", () => {
    expect(mapActiveFilters(NO_MAP_FILTERS, NO_PERIOD_FILTER, title, bookName, en)).toEqual([]);
    const drawn = { ...NO_MAP_FILTERS, journeys: ["paul-2"], colorBy: "tag" as const, colored: ["44"], search: "  " };
    expect(mapActiveFilters(drawn, NO_PERIOD_FILTER, title, bookName, en)).toEqual([]);
  });

  it("writes each one out, in the order of the row's buttons, a Place with no document by its id", () => {
    expect(texts(filters, period)).toEqual([
      "1100–1000 BCE",
      "Bethlehem",
      "gone",
      "prophet",
      "Exodus",
      "Acts",
      "Only Places something mentions",
      "Only matches for “corin”",
    ]);
  });

  it("reads in French", () => {
    expect(texts(filters, period, fr)).toEqual([
      "1100–1000 av. n. è.",
      "Bethlehem",
      "gone",
      "prophet",
      "Exodus",
      "Acts",
      fr.map_filter_mentioned,
      "Seulement les résultats pour « corin »",
    ]);
  });

  it("gives each entry a key of its own", () => {
    const keys = mapActiveFilters(filters, period, title, bookName, en).map((e) => e.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("writes each shared Tag out as an entry of its own, the Map having no Tags of its own", () => {
    const entries = mapActiveFilters(NO_MAP_FILTERS, { ...NO_PERIOD_FILTER, tags: ["prophet", "king"] }, title, bookName, en);
    expect(entries.map((e) => [e.kind, e.text])).toEqual([
      ["tag", "prophet"],
      ["tag", "king"],
    ]);
    expect(NO_MAP_FILTERS).not.toHaveProperty("tags");
  });
});

describe("removing an entry from the Map's row", () => {
  const entries = mapActiveFilters(filters, period, title, bookName, en);
  const entry = (text: string) => entries.find((e) => e.text === text)!;
  const left = (text: string) =>
    texts(dropFromMapFilters(filters, entry(text)), dropFromPeriod(period, entry(text)));

  it("takes that one off and leaves every other", () => {
    for (const e of entries) expect(left(e.text)).toEqual(texts(filters, period).filter((x) => x !== e.text));
  });

  it("leaves the Journeys and the colours, and the part it does not touch the same object", () => {
    const f = dropFromMapFilters(filters, entry("Acts"));
    expect([f.journeys, f.colorBy, f.colored]).toEqual([["paul-2"], "book", ["44"]]);
    expect(dropFromPeriod(period, entry("Acts"))).toBe(period);
    expect(dropFromMapFilters(filters, entry("Bethlehem"))).toBe(filters);
    // The Tag is the shared filter's: the Map's own filters keep theirs.
    expect(dropFromMapFilters(filters, entry("prophet"))).toBe(filters);
    expect(dropFromPeriod(period, entry("prophet")).tags).toEqual([]);
  });

  it("moves the focus to the next entry, else to the button", () => {
    expect(focusAfter(entries, entries[0].key)).toBe(entries[1].key);
    expect(focusAfter(entries, entries.at(-1)!.key)).toBeNull();
  });
});

describe("clearMapFilters", () => {
  it("takes off every filter of the Map's own and keeps the Journeys drawn and the colours", () => {
    expect(mapActiveFilters(clearMapFilters(filters), NO_PERIOD_FILTER, title, bookName, en)).toEqual([]);
    const f = clearMapFilters(filters);
    expect([f.journeys, f.colorBy, f.colored]).toEqual([["paul-2"], "book", ["44"]]);
  });
});
