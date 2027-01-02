// Which Places a Map card on a Dashboard shows (spec #627, ticket #629): its
// own filters, the main Map's plus Characters. Nothing chosen shows nothing;
// any one choice is enough; kinds all match, choices of one kind any; a
// Journey is drawn whole; Places picked one by one stay exactly those.
import { describe, expect, it } from "vitest";
import type { BibleDate, DatedProperty, DocSummary, DocType, Journey, PlaceTie } from "../api";
import type { PlaceFacts } from "../map";
import { dashboardMapFiltersOf, dashboardMapMatch, dashboardMapViewOf, NO_DASHBOARD_MAP_FILTERS, type DashboardMapFilters } from "../dashboardMap";

function doc(id: string, type: DocType, at: [number, number] | null = type === "place" ? [31, 35] : null): DocSummary {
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
    lat: at ? at[0] : null,
    lon: at ? at[1] : null,
    artifact_kind: null,
    first_verse: null,
    start: null,
    end: null,
  };
}

const year = (y: number): BibleDate => ({ year: y, month: null, day: null, certainty: "exact", last_year: null });
const bce = (n: number) => 1 - n;

function dated(d: DocSummary, name: string, y: number): DatedProperty {
  return { doc: d, name, text: String(y), date: year(y), precision: "year" };
}

const jerusalem = doc("jerusalem", "place"); // no Span: inside every Period
const babylon = doc("babylon", "place"); // 626–539 BCE
const bethlehem = doc("bethlehem", "place");
const nazareth = doc("nazareth", "place");
const capernaum = doc("capernaum", "place");
const corinth = doc("corinth", "place");
const troas = doc("troas", "place", null); // no coordinates
const judah = doc("judah", "place"); // a region holding Bethlehem
const samaria = doc("samaria", "place", null); // a region with a Border and no pin

const jesus = doc("jesus", "character");
const paul = doc("paul", "character");
const job = doc("job", "character");
const cana = doc("wedding-at-cana", "event");

const tie = (
  who: DocSummary,
  kind: PlaceTie["kind"],
  place: DocSummary,
  o: { event?: DocSummary; start?: BibleDate; end?: BibleDate } = {},
): PlaceTie => ({ character: who, place, kind, event: o.event ?? null, date: null, start: o.start ?? null, end: o.end ?? null });

const facts: PlaceFacts = {
  tags: new Map([
    [jerusalem.id, ["temple"]],
    [babylon.id, ["exile"]],
    [corinth.id, ["letters"]],
  ]),
  books: new Map([
    [jerusalem.id, [23, 24]],
    [babylon.id, [24, 27]],
    [bethlehem.id, [40]],
    [capernaum.id, [40, 41]],
  ]),
  mentions: new Map([
    [jerusalem.id, 9],
    [babylon.id, 4],
    [bethlehem.id, 2],
    [capernaum.id, 1],
  ]),
};

const secondTrip: Journey = {
  doc: doc("second-trip", "journey"),
  stops: [
    { target: "Troas", status: "no_coords", doc: troas },
    { target: "Corinth", status: "ok", doc: corinth },
    { target: "Jerusalem", status: "ok", doc: jerusalem },
  ],
  characters: [paul.id],
} as Journey;

const base = {
  places: [jerusalem, babylon, bethlehem, nazareth, capernaum, corinth, judah],
  journeys: [secondTrip],
  facts,
  characters: [jesus, paul, job],
  events: [cana],
  rows: [
    dated(babylon, "start", bce(626)),
    dated(babylon, "end", bce(539)),
    dated(secondTrip.doc, "start", 49),
    dated(secondTrip.doc, "end", 52),
    dated(jesus, "born", bce(2)),
    dated(jesus, "died", 33),
    dated(cana, "start", 30),
  ],
  // Regions with a Border and no pin: their Border and name are drawn, not a pin.
  regions: [samaria],
  eventLinks: [{ event: cana.id, subject: capernaum.id, tie: "place" as const }],
  placeTies: [
    tie(jesus, "born", bethlehem, { start: year(bce(2)), end: year(bce(2)) }),
    tie(jesus, "event", capernaum, { event: cana, start: year(30), end: year(30) }),
    tie(jesus, "died", jerusalem, { start: year(33), end: year(33) }),
    tie(jesus, "places", nazareth),
    // Troas has no coordinates: not a Place that can be drawn.
    tie(paul, "places", troas),
    tie(paul, "places", corinth),
  ],
  regionMembers: [{ region: judah.id, place: bethlehem.id }],
  // The Tags each document carries, as the Map reads them for the chosen Tags (`useTagsByDoc`).
  tagsByDoc: facts.tags,
};

const rome = () => doc("rome", "place");
const match = (f: Partial<DashboardMapFilters>) => dashboardMapMatch({ ...base, filters: { ...NO_DASHBOARD_MAP_FILTERS, ...f } });
const ids = (xs: { id: string }[]) => xs.map((x) => x.id).sort();

describe("dashboardMapMatch", () => {
  it("shows nothing when nothing is chosen", () => {
    const r = match({});
    expect(r.places).toEqual([]);
    expect(r.journeys).toEqual([]);
  });

  it("takes a Period alone: every Place in it, an undated one included", () => {
    expect(ids(match({ period: { from: 30, to: 40 } }).places)).toEqual(
      ids([jerusalem, bethlehem, nazareth, capernaum, corinth, judah]),
    );
    expect(ids(match({ period: { from: bce(600), to: bce(590) } }).places)).toContain(babylon.id);
  });

  it("takes any one other choice alone", () => {
    expect(ids(match({ books: [40] }).places)).toEqual(ids([bethlehem, capernaum]));
    expect(ids(match({ mentionedOnly: true }).places)).toEqual(ids([jerusalem, babylon, bethlehem, capernaum]));
    expect(ids(match({ tags: ["exile"] }).places)).toEqual([babylon.id]);
  });

  it("means any of several choices of one kind, and all of different kinds", () => {
    expect(ids(match({ books: [23, 41] }).places)).toEqual(ids([jerusalem, capernaum]));
    expect(ids(match({ books: [24], tags: ["temple"] }).places)).toEqual([jerusalem.id]);
    expect(ids(match({ books: [24], period: { from: 30, to: 40 } }).places)).toEqual([jerusalem.id]);
  });

  it("keeps Places picked one by one exactly those, never the Places inside a picked region", () => {
    expect(ids(match({ places: [judah.id, babylon.id] }).places)).toEqual(ids([babylon, judah]));
    expect(ids(match({ places: [judah.id, babylon.id], books: [24] }).places)).toEqual([babylon.id]);
  });

  it("draws a Journey whole, every Stop that can be drawn, whatever the other filters or the Period say", () => {
    // Book 40 and the Tag "exile" keep no Place together.
    const r = match({ journeys: [secondTrip.doc.id], books: [40], tags: ["exile"], period: { from: bce(600), to: bce(590) } });
    expect(r.journeys.map((j) => j.doc.id)).toEqual([secondTrip.doc.id]);
    expect(ids(r.places)).toEqual(ids([corinth, jerusalem]));
    // A Journey alone is a choice too.
    expect(ids(match({ journeys: [secondTrip.doc.id] }).places)).toEqual(ids([corinth, jerusalem]));
  });

  it("shows a Character's birth, Events with a Place, death and listed Places, as following them does", () => {
    const r = match({ characters: [jesus.id] });
    expect(ids(r.places)).toEqual(ids([bethlehem, capernaum, jerusalem, nazareth]));
    expect(r.journeys).toEqual([]);
    expect(r.placeless).toEqual([]);
  });

  it("shows every chosen Character's Places, and names those with none that can be drawn", () => {
    const r = match({ characters: [jesus.id, paul.id, job.id] });
    expect(ids(r.places)).toEqual(ids([bethlehem, capernaum, jerusalem, nazareth, corinth]));
    expect(r.placeless).toEqual([job.id]);
  });

  it("keeps only a Character's ties in the Period, and what the other kinds keep", () => {
    // Born in 2 BCE: only Bethlehem, and Nazareth, the Places of a life that is in the Period.
    expect(ids(match({ characters: [jesus.id], period: { from: bce(5), to: bce(1) } }).places)).toEqual(
      ids([bethlehem, nazareth]),
    );
    expect(ids(match({ characters: [jesus.id], books: [40] }).places)).toEqual(ids([bethlehem, capernaum]));
  });
});

describe("dashboardMapMatch, everything a card draws", () => {
  it("draws no region without a pin when nothing is chosen, nor for People, Books, Journeys or mentioned only", () => {
    expect(match({}).regions).toEqual([]);
    expect(match({ characters: [jesus.id] }).regions).toEqual([]);
    expect(match({ books: [40] }).regions).toEqual([]);
    expect(match({ journeys: [secondTrip.doc.id] }).regions).toEqual([]);
    expect(match({ mentionedOnly: true }).regions).toEqual([]);
  });

  it("draws a region without a pin its Period, Tags or Places keep, when the other kinds keep it too", () => {
    // No Span: inside every Period.
    expect(ids(match({ period: { from: 30, to: 40 } }).regions)).toEqual([samaria.id]);
    expect(ids(match({ places: [samaria.id] }).regions)).toEqual([samaria.id]);
    expect(match({ places: [rome().id] }).regions).toEqual([]);
    expect(match({ tags: ["exile"] }).regions).toEqual([]);
    // A Book it is never mentioned in: every kind must match.
    expect(match({ period: { from: 30, to: 40 }, books: [40] }).regions).toEqual([]);
  });

  it("marks the Events at the Places drawn, only in a Period", () => {
    const r = match({ characters: [jesus.id], period: { from: 29, to: 31 } });
    expect(r.events.map((m) => [m.event.id, m.place])).toEqual([[cana.id, capernaum.id]]);
    expect(match({ characters: [jesus.id] }).events).toEqual([]);
    // Its Place not drawn: no mark.
    expect(match({ places: [jerusalem.id], period: { from: 29, to: 31 } }).events).toEqual([]);
  });

  it("draws the chosen Journeys whole and nothing else of them", () => {
    const r = match({ journeys: [secondTrip.doc.id] });
    expect(r.journeys.map((j) => j.doc.id)).toEqual([secondTrip.doc.id]);
    expect(r.events).toEqual([]);
    expect(r.regions).toEqual([]);
  });
});

describe("dashboardMapFiltersOf", () => {
  it("reads a card's choices, leaving out what is not a filter", () => {
    expect(
      dashboardMapFiltersOf({
        period: { from: -600, to: null },
        places: ["a", 3],
        tags: ["x"],
        books: [40, "41"],
        mentionedOnly: true,
        journeys: ["j"],
        characters: ["c"],
        view: { zoom: 3 },
      }),
    ).toEqual({
      period: { from: -600, to: null },
      places: ["a"],
      tags: ["x"],
      books: [40],
      mentionedOnly: true,
      journeys: ["j"],
      characters: ["c"],
    });
    expect(dashboardMapFiltersOf({})).toEqual(NO_DASHBOARD_MAP_FILTERS);
    expect(dashboardMapFiltersOf({ period: "soon" }).period).toBeNull();
  });
});

describe("dashboardMapViewOf", () => {
  it("reads the view set in Edit, centre as latitude then longitude", () => {
    expect(dashboardMapViewOf({ places: ["rome"], view: { center: [41.9, 12.5], zoom: 6 } })).toEqual({ center: [41.9, 12.5], zoom: 6 });
  });

  it("is null without a view, or with one a hand edit broke: the card fits what it shows", () => {
    expect(dashboardMapViewOf({ places: ["rome"] })).toBeNull();
    expect(dashboardMapViewOf(undefined)).toBeNull();
    expect(dashboardMapViewOf({ view: { center: [120, 12.5], zoom: 6 } })).toBeNull();
    expect(dashboardMapViewOf({ view: { center: [41.9], zoom: 6 } })).toBeNull();
    expect(dashboardMapViewOf({ view: "rome" })).toBeNull();
  });

  it("is never one of the card's filters", () => {
    expect(dashboardMapFiltersOf({ view: { center: [41.9, 12.5], zoom: 6 } })).toEqual(NO_DASHBOARD_MAP_FILTERS);
  });
});
