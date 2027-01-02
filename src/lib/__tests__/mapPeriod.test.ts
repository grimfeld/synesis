// The Map in a Period (CONTEXT.md: Period, Map): Places through the Period
// module, Journeys that overlap it, and Events in it as marks at their Place.
import { describe, expect, it } from "vitest";
import type { DatedProperty, DocSummary, DocType, EventLink, Journey, PlaceTie } from "../api";
import { NO_MAP_FILTERS, filterPlaces, type PlaceFacts } from "../map";
import { mapInPeriod, mapTagChoices } from "../mapPeriod";

function doc(id: string, type: DocType): DocSummary {
  return {
    id,
    path: `${id}.md`,
    title: id,
    label: id,
    type,
    mtime: 0,
    book: null,
    chapter: null,
    verse: null,
    lat: type === "place" ? 31 : null,
    lon: type === "place" ? 35 : null,
    first_verse: null,
    start: null,
    end: null,
    artifact_kind: null,
  };
}

function dated(d: DocSummary, name: string, year: number): DatedProperty {
  return {
    doc: d,
    name,
    text: String(year),
    date: { year, month: null, day: null, certainty: "exact", last_year: null },
    precision: "year",
  };
}

const bce = (n: number) => 1 - n;

const jerusalem = doc("jerusalem", "place"); // no Span
const babylon = doc("babylon-empire", "place"); // 626–539 BCE
const ephesus = doc("ephesus", "place");
const fall = doc("fall-of-jerusalem", "event"); // 587 BCE, at Jerusalem
const pentecost = doc("pentecost", "event"); // 33 CE, at Jerusalem
const riot = doc("riot-at-ephesus", "event"); // undated, at Ephesus
const exile = doc("exile-road", "journey"); // 597–586 BCE
const paulTrip = doc("paul-trip", "journey"); // 49–52 CE
const wander = doc("wander", "journey"); // undated
const david = doc("david", "character");

const journey = (d: DocSummary): Journey => ({ doc: d, stops: [], characters: [] });

const input = {
  places: [jerusalem, babylon, ephesus],
  journeys: [journey(exile), journey(paulTrip), journey(wander)],
  events: [fall, pentecost, riot],
  rows: [
    dated(babylon, "start", bce(626)),
    dated(babylon, "end", bce(539)),
    dated(fall, "start", bce(587)),
    dated(pentecost, "start", 33),
    dated(exile, "start", bce(597)),
    dated(exile, "end", bce(586)),
    dated(paulTrip, "start", 49),
    dated(paulTrip, "end", 52),
    dated(david, "born", bce(1107)),
  ],
  eventLinks: [
    { event: fall.id, subject: jerusalem.id, tie: "place" },
    { event: pentecost.id, subject: jerusalem.id, tie: "place" },
    { event: riot.id, subject: ephesus.id, tie: "place" },
    // A Character named by an Event is not where the mark goes.
    { event: fall.id, subject: david.id, tie: "character" },
  ] as EventLink[],
};

const ids = (xs: { id: string }[]) => xs.map((x) => x.id).sort();

describe("mapInPeriod", () => {
  it("draws every Place and Journey, and no Event marks, without a Period", () => {
    const r = mapInPeriod({ ...input, period: null });
    expect(ids(r.places)).toEqual(["babylon-empire", "ephesus", "jerusalem"]);
    expect(r.journeys.map((j) => j.doc.id)).toEqual(["exile-road", "paul-trip", "wander"]);
    expect(r.events).toEqual([]);
    expect(r.undated).toBe(0);
  });

  it("keeps the Places the Period module keeps", () => {
    const r = mapInPeriod({ ...input, period: { from: 30, to: 60 } });
    // Babylon fell in 539 BCE; Places with no Span stay.
    expect(ids(r.places)).toEqual(["ephesus", "jerusalem"]);
  });

  it("keeps only the Journeys whose Span overlaps the Period, and undated ones", () => {
    const r = mapInPeriod({ ...input, period: { from: bce(600), to: bce(580) } });
    expect(r.journeys.map((j) => j.doc.id)).toEqual(["exile-road", "wander"]);
  });

  it("marks the Events in the Period at their Place, and counts the undated", () => {
    const r = mapInPeriod({ ...input, period: { from: bce(600), to: bce(580) } });
    expect(r.events).toEqual([{ event: fall, place: jerusalem.id }]);
    // The riot at Ephesus has no Date: left out, and counted.
    expect(r.undated).toBe(1);
    const nt = mapInPeriod({ ...input, period: { from: 30, to: 60 } });
    expect(nt.events).toEqual([{ event: pentecost, place: jerusalem.id }]);
  });

  it("says which Events the Period keeps, wherever they are, for a Place's card", () => {
    expect([...mapInPeriod({ ...input, period: { from: bce(600), to: bce(580) } }).eventsIn]).toEqual([fall.id]);
    // Without a Period, every Event, dated or not.
    expect([...mapInPeriod({ ...input, period: null }).eventsIn].sort()).toEqual(ids([fall, pentecost, riot]));
  });

  it("says which Events lie in the Period's years, whatever the shared Tags", () => {
    const period = { from: 30, to: 60 };
    // A Tag no Event carries: the filter keeps none, their years keep Pentecost.
    const r = mapInPeriod({ ...input, period, tags: ["none"] });
    expect([...r.eventsIn]).toEqual([]);
    expect([...r.eventsInYears]).toEqual([pentecost.id]);
  });

  it("keeps a region with no coordinates only in the Periods its Span overlaps", () => {
    // Its Border is drawn without a pin, so the Period alone decides.
    const judah = { ...doc("judah", "place"), lat: null, lon: null };
    const edom = { ...doc("edom", "place"), lat: null, lon: null }; // no Span
    const rows = [...input.rows, dated(judah, "start", bce(930)), dated(judah, "end", bce(607))];
    const kept = (period: { from: number; to: number } | null) =>
      ids(mapInPeriod({ ...input, rows, regions: [judah, edom], period }).regions);
    expect(kept(null)).toEqual(["edom", "judah"]);
    expect(kept({ from: bce(640), to: bce(580) })).toEqual(["edom", "judah"]);
    expect(kept({ from: 30, to: 60 })).toEqual(["edom"]);
  });

  it("marks no Event at a Place the Period hides", () => {
    const r = mapInPeriod({
      ...input,
      eventLinks: [{ event: fall.id, subject: babylon.id, tie: "place" }],
      period: { from: 30, to: 60 },
      rows: [...input.rows, dated(fall, "start", 40)].filter(
        (row) => !(row.doc.id === fall.id && row.date!.year < 0),
      ),
    });
    expect(r.events).toEqual([]);
  });
});

// The shared Tags and Places on the Map: the same rules as the Timeline's,
// through the ties (CONTEXT.md: Period, Character).
describe("mapInPeriod with the shared Tags and Places", () => {
  const peter = doc("peter", "character");
  const year = (y: number) => ({ year: y, month: null, day: null, certainty: "exact", last_year: null });
  const shared = {
    ...input,
    rows: [...input.rows, dated(david, "died", bce(1037)), dated(peter, "born", 1), dated(peter, "died", 64)],
    characters: [david, peter],
    placeTies: [
      { character: david, place: jerusalem, kind: "places", event: null, date: null, start: null, end: null },
      { character: peter, place: jerusalem, kind: "event", event: pentecost, date: null, start: year(33), end: null },
    ] as PlaceTie[],
    tagsByDoc: new Map([
      ["david", ["king"]],
      ["peter", ["apostle"]],
      ["ephesus", ["apostle"]],
    ]),
  };

  it("keeps a Place carrying a shared Tag, or where someone carrying it is tied", () => {
    const kept = (tags: string[], period: { from: number; to: number } | null) =>
      ids(mapInPeriod({ ...shared, tags, period }).places);
    expect(kept(["king"], null)).toEqual(["jerusalem"]);
    expect(kept(["king"], { from: bce(1050), to: bce(1040) })).toEqual(["jerusalem"]);
    // David is dead by 30 CE: Jerusalem has no king then.
    expect(kept(["king"], { from: 30, to: 60 })).toEqual([]);
    // Ephesus carries "apostle" itself; Peter is in Jerusalem at Pentecost.
    expect(kept(["apostle"], { from: 30, to: 60 })).toEqual(["ephesus", "jerusalem"]);
    expect(kept(["apostle"], { from: 40, to: 60 })).toEqual(["ephesus"]);
  });

  it("keeps a Place where someone carrying the Tag is tied at any time, without a Period", () => {
    const kept = (tags: string[]) => ids(mapInPeriod({ ...shared, tags, period: null }).places);
    // Peter is in Jerusalem only at Pentecost (33 CE); with no Period that counts.
    expect(kept(["apostle"])).toEqual(["ephesus", "jerusalem"]);
    expect(kept(["nobody"])).toEqual([]);
  });

  it("ORs within the Tags, and ANDs them with the Places and the Map's own filters", () => {
    const kept = (o: { tags: string[]; chosenPlaces?: string[]; books?: number[] }, period: { from: number; to: number } | null) => {
      const r = mapInPeriod({ ...shared, tags: o.tags, chosenPlaces: o.chosenPlaces, period });
      const facts: PlaceFacts = { tags: new Map(), books: new Map([["ephesus", [44]], ["jerusalem", [24]]]), mentions: new Map() };
      return ids(filterPlaces(r.places, { ...NO_MAP_FILTERS, books: o.books ?? [] }, facts));
    };
    // David (king) is in Jerusalem in 1050–1040 BCE, Peter (apostle) not yet:
    // Jerusalem stays for the one, Ephesus (no Span) for carrying the other.
    expect(kept({ tags: ["king"] }, { from: 30, to: 60 })).toEqual([]);
    expect(kept({ tags: ["king", "apostle"] }, { from: bce(1050), to: bce(1040) })).toEqual(["ephesus", "jerusalem"]);
    expect(kept({ tags: ["king", "nobody"] }, { from: bce(1050), to: bce(1040) })).toEqual(["jerusalem"]);
    expect(kept({ tags: ["apostle"], chosenPlaces: [ephesus.id] }, null)).toEqual(["ephesus"]);
    expect(kept({ tags: ["king"], chosenPlaces: [ephesus.id] }, null)).toEqual([]);
    expect(kept({ tags: ["apostle"], books: [44] }, null)).toEqual(["ephesus"]);
    expect(kept({ tags: ["king"], books: [44] }, null)).toEqual([]);
  });

  it("draws only the chosen Places, any of them, and their Event marks", () => {
    const r = mapInPeriod({ ...shared, chosenPlaces: [ephesus.id, babylon.id], period: { from: 30, to: 60 } });
    // Babylon is chosen but lies outside the Period.
    expect(ids(r.places)).toEqual(["ephesus"]);
    expect(r.events).toEqual([]);
    // Journeys are routes, not Places: only the Period decides them.
    expect(r.journeys.map((j) => j.doc.id)).toEqual(["paul-trip", "wander"]);
  });

  it("draws a chosen region, the Places inside its Border, and their Event marks", () => {
    // Judah's Border takes in Jerusalem; it is drawn without a pin.
    const judah = { ...doc("judah", "place"), lat: null, lon: null };
    const rows = [...shared.rows, dated(judah, "start", bce(930)), dated(judah, "end", bce(587))];
    const r = mapInPeriod({
      ...shared,
      rows,
      regions: [judah],
      regionMembers: [{ place: jerusalem.id, region: judah.id }],
      chosenPlaces: [judah.id],
      period: { from: bce(640), to: bce(580) },
    });
    expect(ids(r.places)).toEqual(["jerusalem"]);
    expect(ids(r.regions)).toEqual(["judah"]);
    expect(r.events).toEqual([{ event: fall, place: jerusalem.id }]);
    // In Paul's day the Kingdom of Judah is gone: its Border is hidden, and
    // choosing it takes nothing in (a changed rule is another Place).
    const later = mapInPeriod({
      ...shared,
      rows,
      regions: [judah],
      regionMembers: [{ place: jerusalem.id, region: judah.id }],
      chosenPlaces: [judah.id],
      period: { from: 30, to: 60 },
    });
    expect(ids(later.regions)).toEqual([]);
    expect(ids(later.places)).toEqual([]);
  });

  it("lists on a region's card the Characters at the Places inside it", () => {
    const judah = doc("judah", "place");
    const r = mapInPeriod({
      ...shared,
      places: [...shared.places, judah],
      regionMembers: [{ place: jerusalem.id, region: judah.id }],
      period: { from: bce(1050), to: bce(1040) },
    });
    expect(ids(r.charactersAt.get(judah.id) ?? [])).toEqual(["david"]);
  });

  it("lists the Characters at each Place in the Period", () => {
    const at = (period: { from: number; to: number } | null) =>
      ids(mapInPeriod({ ...shared, period }).charactersAt.get(jerusalem.id) ?? []);
    expect(at(null)).toEqual(["david", "peter"]);
    expect(at({ from: bce(1050), to: bce(1040) })).toEqual(["david"]);
    expect(at({ from: 30, to: 40 })).toEqual(["peter"]);
    expect(at({ from: 40, to: 60 })).toEqual([]);
  });
});

// A birth or a death at a Place on the Map (CONTEXT.md: Tie): the pin card
// lists the Character when that Date is in the Period, never for their life.
describe("mapInPeriod with a birth or a death Place", () => {
  const bethlehem = doc("bethlehem", "place");
  const jesus = doc("jesus", "character");
  const year = (y: number) => ({ year: y, month: null, day: null, certainty: "exact" as const, last_year: null });
  const life = (
    place: DocSummary,
    kind: "born" | "died",
    date: string | null,
    y: number | null,
  ): PlaceTie => ({
    character: jesus,
    place,
    kind,
    event: null,
    date,
    start: y == null ? null : year(y),
    end: y == null ? null : year(y),
  });
  const base = {
    ...input,
    places: [...input.places, bethlehem],
    rows: [...input.rows, dated(jesus, "born", bce(2)), dated(jesus, "died", 33)],
    characters: [jesus],
  };
  const card = (placeTies: PlaceTie[], place: string, period: { from: number; to: number } | null) =>
    ids(mapInPeriod({ ...base, placeTies, period }).charactersAt.get(place) ?? []);

  it("lists a Character on the pin card of the Place they were born or died at, in its Period", () => {
    const ties = [life(bethlehem, "born", "2 BCE", bce(2)), life(jerusalem, "died", "14 Nisan 33 CE", 33)];
    expect(card(ties, bethlehem.id, { from: bce(5), to: 1 })).toEqual(["jesus"]);
    expect(card(ties, jerusalem.id, { from: 30, to: 40 })).toEqual(["jesus"]);
    // Alive in 10–20 CE, but neither born nor dead then.
    expect(card(ties, bethlehem.id, { from: 10, to: 20 })).toEqual([]);
    expect(card(ties, jerusalem.id, { from: 10, to: 20 })).toEqual([]);
    // Without a Period, every tie counts.
    expect(card(ties, bethlehem.id, null)).toEqual(["jesus"]);
  });

  it("keeps a chosen Place's Character born there only in that Date's Period", () => {
    const ties = [life(bethlehem, "born", "2 BCE", bce(2))];
    const kept = (period: { from: number; to: number }) =>
      ids(mapInPeriod({ ...base, placeTies: ties, chosenPlaces: [bethlehem.id], period }).places);
    expect(kept({ from: bce(5), to: 1 })).toEqual(["bethlehem"]);
    const r = mapInPeriod({ ...base, placeTies: ties, chosenPlaces: [bethlehem.id], tags: [], period: { from: 10, to: 20 } });
    expect(r.charactersAt.get(bethlehem.id)).toBeUndefined();
  });

  it("lists a Character whose birth Date cannot be read only without a Period", () => {
    const ties = [life(bethlehem, "born", "in Herod's days", null)];
    expect(card(ties, bethlehem.id, null)).toEqual(["jesus"]);
    expect(card(ties, bethlehem.id, { from: bce(5), to: 40 })).toEqual([]);
  });
});

// The Tags the Map's Tag filter offers: only those that can keep a Place, so
// a choice never matches nothing without a Period (the §16.12 rule).
describe("mapTagChoices", () => {
  const peter = doc("peter", "character");
  const ties = [
    { character: peter, place: jerusalem, kind: "event", event: pentecost, date: null, start: null, end: null },
  ] as PlaceTie[];
  const links: EventLink[] = [{ event: fall.id, subject: jerusalem.id, tie: "place" }];

  it("offers a Place's own Tags and those of what is tied to a Place, once each, sorted", () => {
    const placeTags = new Map([["ephesus", ["Coast", "apostle"]]]);
    const docTags = [
      { doc: "peter", tag: "apostle" },
      { doc: "fall-of-jerusalem", tag: "exile" },
      { doc: "fall-of-jerusalem", tag: "coast" },
      // Tied to nothing: no Place could be kept by it.
      { doc: "david", tag: "king" },
    ];
    expect(mapTagChoices(placeTags, docTags, ties, links)).toEqual(["apostle", "Coast", "exile"]);
  });

  it("offers the Tag of an undated Character tied to a Place that nothing else carries", () => {
    // Moses has no Date: the Timeline never shows him, the Map's Tags still do.
    const moses = doc("moses", "character");
    const lifelong = [
      ...ties,
      { character: moses, place: jerusalem, kind: "places", event: null, date: null, start: null, end: null },
    ] as PlaceTie[];
    const docTags = [{ doc: "moses", tag: "prophet" }];
    expect(mapTagChoices(new Map(), docTags, lifelong, links)).toEqual(["prophet"]);
  });

  it("never offers the Tag of an Event that names Characters and no Place", () => {
    const withCharacters: EventLink[] = [...links, { event: "council", subject: "peter", tie: "character" }];
    const docTags = [{ doc: "council", tag: "council" }];
    expect(mapTagChoices(new Map(), docTags, ties, withCharacters)).toEqual([]);
  });

  it("offers nothing when nothing carries a Tag", () => {
    expect(mapTagChoices(new Map(), [], ties, links)).toEqual([]);
  });
});
