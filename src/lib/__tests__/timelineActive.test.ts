// The Timeline's filter row (PLAN §53): what each active filter reads as, in
// which order, and what removing one leaves.
import { describe, expect, it } from "vitest";
import { en } from "@/i18n/en";
import { fr } from "@/i18n/fr";
import { NO_PERIOD_FILTER, type PeriodFilter } from "../period";
import { NO_FILTERS, type Filters } from "../timeline";
import { activeFilters, dropFromFilters, dropFromPeriod, focusAfter } from "../timelineActive";

const filters: Filters = {
  hiddenTypes: ["place", "event"],
  props: ["born"],
  search: " paul ",
  inView: true,
  eventLines: true,
  hiddenLanes: ["a", "b", "c"],
};
const period: PeriodFilter = {
  period: { from: -1099, to: -999 },
  places: ["bethlehem", "gone"],
  tags: ["prophet"],
};
const titles = new Map([["bethlehem", "Bethlehem"]]);
const title = (id: string) => titles.get(id);
const number = (n: number) => n.toLocaleString("en");
const texts = (f: Filters, p: PeriodFilter, t = en) => activeFilters(f, p, title, t, number).map((e) => e.text);

describe("activeFilters", () => {
  it("is empty with nothing active, whatever the two display options", () => {
    expect(activeFilters(NO_FILTERS, NO_PERIOD_FILTER, title, en, number)).toEqual([]);
    expect(activeFilters({ ...NO_FILTERS, inView: false, eventLines: true }, NO_PERIOD_FILTER, title, en, number)).toEqual([]);
  });

  it("writes each one out, in the order of the row's buttons, a Place with no document by its id", () => {
    expect(texts(filters, period)).toEqual([
      "1100–1000 BCE",
      "Bethlehem",
      "gone",
      "Events hidden",
      "Places hidden",
      "Born",
      "prophet",
      "Only matches for “paul”",
      "3 hidden",
    ]);
  });

  it("reads in French", () => {
    expect(texts(filters, period, fr)).toEqual([
      "1100–1000 av. n. è.",
      "Bethlehem",
      "gone",
      "Événements masqués",
      "Lieux masqués",
      "Naissance",
      "prophet",
      "Seulement les résultats pour « paul »",
      "3 masqués",
    ]);
    expect(texts({ ...NO_FILTERS, hiddenLanes: ["a"] }, NO_PERIOD_FILTER, fr)).toEqual(["1 masqué"]);
  });

  it("writes the count of hidden Subjects in the app's number format", () => {
    const hiddenLanes = Array.from({ length: 1234 }, (_, i) => String(i));
    const f = { ...NO_FILTERS, hiddenLanes };
    expect(texts(f, NO_PERIOD_FILTER)).toEqual(["1,234 hidden"]);
    const french = activeFilters(f, NO_PERIOD_FILTER, title, fr, (n) => n.toLocaleString("fr"));
    expect(french.map((e) => e.text)).toEqual([`${(1234).toLocaleString("fr")} masqués`]);
  });

  it("gives each entry a key of its own", () => {
    const keys = activeFilters({ ...filters, props: ["prophet"] }, period, title, en, number).map((e) => e.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("removing an entry", () => {
  const entries = activeFilters(filters, period, title, en, number);
  const entry = (text: string) => entries.find((e) => e.text === text)!;
  const left = (text: string) =>
    texts(dropFromFilters(filters, entry(text)), dropFromPeriod(period, entry(text)));

  it("takes that one off and leaves every other", () => {
    for (const e of entries) expect(left(e.text)).toEqual(texts(filters, period).filter((x) => x !== e.text));
  });

  it("leaves the display options, and the part it does not touch the same object", () => {
    const f = dropFromFilters(filters, entry("Places hidden"));
    expect([f.inView, f.eventLines]).toEqual([true, true]);
    expect(dropFromPeriod(period, entry("Places hidden"))).toBe(period);
    expect(dropFromFilters(filters, entry("Bethlehem"))).toBe(filters);
  });
});

describe("focusAfter", () => {
  const entries = activeFilters(filters, period, title, en, number);
  it("is the next entry, else null: the button it belongs to", () => {
    expect(focusAfter(entries, entries[0].key)).toBe(entries[1].key);
    expect(focusAfter(entries, entries.at(-1)!.key)).toBeNull();
  });
});
