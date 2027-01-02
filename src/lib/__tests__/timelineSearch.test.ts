// The Timeline's search (PLAN §53): what it lists, in which order, and what
// each match says about itself.
import { describe, expect, it } from "vitest";
import type { DatedProperty, DocSummary, DocType, EventCharacters, EventLink } from "../api";
import { drawableLanes, filterRows, matchedLanes, NO_FILTERS, type Filters } from "../timeline";
import { matchFacts, searchTimeline, timelineFacts } from "../timelineSearch";

const doc = (title: string, type: DocType = "character"): DocSummary => ({
  id: title.toLowerCase().replaceAll(" ", "-"),
  path: `${title}.md`,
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
  artifact_kind: null,
});

const dated = (d: DocSummary, name: string, text: string, year: number): DatedProperty => ({
  doc: d,
  name,
  text,
  date: { year, month: null, day: null, certainty: "exact", last_year: null },
  precision: "year",
});

const titles = (docs: DocSummary[], q: string) => searchTimeline(docs, q).map((d) => d.title);

describe("searchTimeline", () => {
  it("lists best matches first: titles starting with the text, then a word starting with it, then anywhere, ties by title", () => {
    const docs = ["Joanna", "Mary Anna", "Hannah", "Annas", "Anna", "Susanna", "Hill (Anna's)"].map((t) => doc(t));
    expect(titles(docs, "anna")).toEqual([
      "Anna",
      "Annas",
      "Hill (Anna's)",
      "Mary Anna",
      "Hannah",
      "Joanna",
      "Susanna",
    ]);
  });

  it("looks at every place the text is in the title for a word starting with it", () => {
    expect(titles([doc("Aaron"), doc("Baaron Aaron")], "aaron")).toEqual(["Aaron", "Baaron Aaron"]);
    expect(titles([doc("Xar Ar"), doc("Bar")], "ar")).toEqual(["Xar Ar", "Bar"]);
  });

  it("offers only what the Timeline can show: Subjects of its kinds and Events", () => {
    const docs = [
      doc("Paul"),
      doc("Paul in Ephesus", "event"),
      doc("Paul's first journey", "journey"),
      doc("Paul's harbour", "place"),
      doc("Paul's ransom", "concept"),
      doc("Paul, a note", "note"),
      doc("Paul, a book", "source"),
    ];
    expect(titles(docs, "paul")).toEqual([
      "Paul",
      "Paul in Ephesus",
      "Paul's first journey",
      "Paul's harbour",
      "Paul's ransom",
    ]);
  });

  it("lists nothing for an empty text", () => {
    expect(titles([doc("Paul")], "  ")).toEqual([]);
  });

  it("agrees with the title filter, accents and case folded", () => {
    const docs = ["Jérémie", "Élie", "jeremy", "Noé", "Mer de Jérémie"].map((t) => doc(t));
    const rows = docs.map((d) => dated(d, "born", "600 BCE", -599));
    for (const q of ["jeremie", " JÉRÉM ", "e", "xyz"]) {
      const kept = filterRows(rows, { ...NO_FILTERS, search: q }).map((r) => r.doc.title);
      expect(titles(docs, q).sort()).toEqual(kept.sort());
    }
    expect(titles(docs, "jeremie")).toEqual(["Jérémie", "Mer de Jérémie"]);
  });
});

describe("matchFacts", () => {
  const david = doc("David");
  const paul = doc("Paul");
  const nobody = doc("Nobody");
  const adamant = doc("Adamant");
  const city = doc("City", "place");
  const exodus = doc("Exodus", "event");
  const conversion = doc("Conversion", "event");
  const docs = [david, paul, nobody, adamant, city, exodus, conversion];
  const rows = [
    dated(david, "born", "c. 1107 BCE", -1106),
    dated(david, "died", "1037 BCE", -1036),
    dated(david, "anointed", "1070 BCE", -1069),
    dated(adamant, "born", "9000 BCE", -8999),
    dated(city, "start", "1200 BCE", -1199),
    dated(exodus, "start", "1513 BCE", -1512),
    // Naming Paul alone, who has no Date of his own: shown on his Lane only.
    dated(conversion, "start", "c. 34 CE", 34),
  ];
  const links: EventLink[] = [{ event: conversion.id, subject: paul.id, tie: "character" }];
  const characters: EventCharacters[] = [{ event: conversion.id, count: 1, characters: [paul.id], on_all_timelines: null }];
  const facts = (over: Partial<Filters> = {}) => {
    const f = { ...NO_FILTERS, ...over };
    const input = { rows, links, characters, docs, eventsTitle: "Events" };
    return timelineFacts({
      rows,
      lanes: drawableLanes(matchedLanes(input, NO_FILTERS)),
      matched: drawableLanes(matchedLanes(input, f)),
      hiddenLanes: f.hiddenLanes,
    });
  };

  it("gives a match's Dates as written, a Span as one", () => {
    const f = facts();
    expect(matchFacts(david, f)).toEqual({ dates: ["c. 1107 BCE – 1037 BCE", "1070 BCE"], state: "shown" });
    expect(matchFacts(exodus, f)).toEqual({ dates: ["1513 BCE"], state: "shown" });
    expect(matchFacts(city, f).dates).toEqual(["1200 BCE –"]);
  });

  it("finds a Subject shown by its Events alone, with no Date of its own", () => {
    expect(matchFacts(paul, facts())).toEqual({ dates: [], state: "shown" });
  });

  it("says when the Timeline can draw nothing: no Date, one that does not read, one outside its limits", () => {
    const f = facts();
    expect(matchFacts(nobody, f)).toEqual({ dates: [], state: "undrawn" });
    // The engine lists no Date that does not read; an Event's own come with the document.
    const unread = { ...doc("Unread", "event"), start: "soon after" };
    expect(matchFacts(unread, f)).toEqual({ dates: ["soon after"], state: "undrawn" });
    expect(matchFacts(adamant, f)).toEqual({ dates: ["9000 BCE"], state: "undrawn" });
  });

  it("tells a match filtered off from one hidden by hand", () => {
    const f = facts({ hiddenTypes: ["event"], hiddenLanes: [david.id] });
    expect(matchFacts(exodus, f).state).toBe("filtered");
    expect(matchFacts(david, f).state).toBe("hidden");
    expect(matchFacts(city, f).state).toBe("shown");
    // Nothing a filter leaves out was there to draw.
    expect(matchFacts(nobody, f).state).toBe("undrawn");
  });

  it("says hidden for an Event shown only on a Lane hidden by hand", () => {
    expect(matchFacts(conversion, facts({ hiddenLanes: [paul.id] })).state).toBe("hidden");
    expect(matchFacts(exodus, facts({ hiddenLanes: [paul.id] })).state).toBe("shown");
  });
});
