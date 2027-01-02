// Map filtering (PLAN §19.5): four axes, AND across them, OR within each.
import { describe, expect, it } from "vitest";
import type { DocSummary, GazetteerHit, NameEntry } from "../api";
import { FRONTMATTER } from "../docTypes";
import {
  activeCount,
  characterDates,
  journeyDates,
  hasPin,
  hiddenLabels,
  kindCatalogue,
  kindOf,
  labelStyle,
  legendKinds,
  MAX_COLORED,
  pinOutline,
  pinPaint,
  splitWedges,
  toggleColored,
  type LabelBox,
  type PinBox,
  gazetteerTitle,
  hitName,
  knownPlaces,
  lookupChoices,
  pickedPlace,
  pickedPlaceForm,
  placeFields,
  aliasesUnder,
  placeRow,
  stopChoices,
  bezierLeg,
  legArrow,
  positionsOf,
  toScreen,
  onScreen,
  extentOf,
  FIRST_VIEW,
  keepMapView,
  readMapView,
  restoreMapView,
  viewOf,
  placeView,
  viewAfterFilter,
  hiddenAt,
  placeBoxes,
  controlPoint,
  filterPlaces,
  NO_FACTS,
  NO_MAP_FILTERS,
  placeBooks,
  placeTags,
  ROUTE_TOKENS,
  routePoints,
  routeToken,
  undrawable,
  type LatLon,
  type PlaceFacts,
  type StopChoice,
} from "../map";

function place(id: string, title: string): DocSummary {
  return {
    id,
    path: `Places/${title}.md`,
    title,
    label: title,
    type: "place",
    mtime: 0,
    book: null,
    chapter: null,
    verse: null,
    lat: 31.7,
    lon: 35.2,
    first_verse: null,
    start: null,
    end: null,
    artifact_kind: null,
  };
}

const EPHESUS = place("e", "Ephesus");
const CORINTH = place("c", "Corinth");
const BABYLON = place("b", "Babylon");
const PLACES = [EPHESUS, CORINTH, BABYLON];

// Acts is book 44, Revelation 66, Jeremiah 24 in the 66-book canon.
const FACTS: PlaceFacts = {
  tags: new Map([
    ["e", ["endurance", "paul"]],
    ["c", ["paul"]],
  ]),
  books: new Map([
    ["e", [44, 66]],
    ["c", [44]],
    ["b", [24]],
  ]),
  mentions: new Map([
    ["e", 3],
    ["c", 1],
    ["b", 0],
  ]),
};

const titles = (rows: DocSummary[]) => rows.map((r) => r.title);

describe("filterPlaces", () => {
  it("returns every Place when nothing is filtered", () => {
    expect(filterPlaces(PLACES, NO_MAP_FILTERS, FACTS)).toHaveLength(3);
  });

  it("matches titles case- and accent-insensitively", () => {
    const f = { ...NO_MAP_FILTERS, search: "ÉPHES" };
    // "Éphes" folds to "ephes", which is a prefix of "ephesus".
    expect(titles(filterPlaces(PLACES, f, FACTS))).toEqual(["Ephesus"]);
  });

  it("ORs within the Book axis", () => {
    const f = { ...NO_MAP_FILTERS, books: [24, 66] };
    expect(titles(filterPlaces(PLACES, f, FACTS))).toEqual([
      "Ephesus",
      "Babylon",
    ]);
  });

  it("ANDs across axes", () => {
    // Mentioned in Acts or Revelation (Ephesus, Corinth) AND titled "cor" (Corinth).
    const f = { ...NO_MAP_FILTERS, books: [44, 66], search: "cor" };
    expect(titles(filterPlaces(PLACES, f, FACTS))).toEqual(["Corinth"]);
  });

  it("has no Tag axis of its own: a Place's Tags hide nothing (the shared Tags do, lib/mapPeriod)", () => {
    expect(NO_MAP_FILTERS).not.toHaveProperty("tags");
    expect(filterPlaces(PLACES, NO_MAP_FILTERS, FACTS)).toHaveLength(3);
  });

  it("hides unmentioned Places when mentionedOnly is on", () => {
    const f = { ...NO_MAP_FILTERS, mentionedOnly: true };
    expect(titles(filterPlaces(PLACES, f, FACTS))).toEqual([
      "Ephesus",
      "Corinth",
    ]);
  });

  it("treats a Place with no facts as matching nothing but a bare filter", () => {
    const f = { ...NO_MAP_FILTERS, books: [44] };
    expect(filterPlaces(PLACES, f, NO_FACTS)).toHaveLength(0);
    expect(filterPlaces(PLACES, NO_MAP_FILTERS, NO_FACTS)).toHaveLength(3);
  });

  it("ignores a search that is only whitespace", () => {
    const f = { ...NO_MAP_FILTERS, search: "   " };
    expect(filterPlaces(PLACES, f, FACTS)).toHaveLength(3);
  });
});

describe("activeCount", () => {
  it("counts nothing when no filter is set", () => {
    expect(activeCount(NO_MAP_FILTERS)).toBe(0);
  });

  it("does not count Journeys switched on, which add Places rather than hide them", () => {
    expect(
      activeCount({ ...NO_MAP_FILTERS, journeys: ["j1", "j2"] }),
    ).toBe(0);
  });

  it("counts each chip, a non-empty search, and mentionedOnly", () => {
    expect(
      activeCount({
        ...NO_MAP_FILTERS,
        books: [44, 66],
        search: "eph",
        mentionedOnly: true,
        journeys: [],
      }),
    ).toBe(4);
  });

  it("does not count a whitespace-only search", () => {
    expect(activeCount({ ...NO_MAP_FILTERS, search: "  " })).toBe(0);
  });
});

describe("route geometry", () => {
  const A: LatLon = [0, 0];
  const B: LatLon = [0, 10];

  it("bows a leg to one side of the straight line", () => {
    const mid = bezierLeg(A, B)[12];
    expect(mid[1]).toBeCloseTo(5, 5);
    // The midpoint of the curve leaves the straight line (which has lat 0).
    expect(Math.abs(mid[0])).toBeGreaterThan(0.1);
  });

  it("separates a return leg from its outbound twin", () => {
    // The bulge is relative to travel, so a→b and b→a bow to opposite sides.
    // Two Places visited twice must not draw one line on top of another.
    const out = controlPoint(A, B);
    const back = controlPoint(B, A);
    expect(Math.sign(out[0])).toBe(-Math.sign(back[0]));
    expect(out[0]).not.toBeCloseTo(back[0], 5);
  });

  it("starts and ends exactly on the Stops", () => {
    const leg = bezierLeg(A, B);
    expect(leg[0]).toEqual(A);
    expect(leg[leg.length - 1]).toEqual(B);
  });

  it("points a leg's arrow along it as drawn on screen, north up", () => {
    // CSS degrees, clockwise from east: the screen's y grows downwards.
    expect(legArrow([[0, 0], [0, 1], [0, 2]])!.angle).toBeCloseTo(0, 5);
    expect(legArrow([[0, 0], [1, 0], [2, 0]])!.angle).toBeCloseTo(-90, 5);
    expect(legArrow([[2, 0], [1, 0], [0, 0]])!.angle).toBeCloseTo(90, 5);
    expect(Math.abs(legArrow([[0, 2], [0, 1], [0, 0]])!.angle)).toBeCloseTo(180, 5);
  });

  it("turns an arrow by Mercator's stretch, not by raw degrees", () => {
    // At 60° north a degree of latitude is drawn twice as tall as a degree of
    // longitude is wide, so a step of one each way rises at atan(2), not 45°.
    const leg: LatLon[] = [[60, 10], [60.001, 10.001], [60.002, 10.002]];
    expect(legArrow(leg)!.angle).toBeCloseTo(-63.43, 1);
  });

  it("sets the arrow on the leg, past its middle", () => {
    const leg = bezierLeg(A, B);
    const arrow = legArrow(leg)!;
    expect(arrow.at).toEqual(leg[Math.floor(leg.length * 0.6)]);
  });

  it("cycles the palette by index, wrapping and never going negative", () => {
    expect(routeToken(0)).toBe(ROUTE_TOKENS[0]);
    expect(routeToken(ROUTE_TOKENS.length)).toBe(ROUTE_TOKENS[0]);
    expect(routeToken(-1)).toBe(ROUTE_TOKENS[ROUTE_TOKENS.length - 1]);
  });
});

describe("routePoints", () => {
  const stop = (
    status: string,
    doc: { id: string; title: string; lat: number | null; lon: number | null } | null,
  ) => ({ status, doc });

  const ROUTE = [
    stop("ok", { id: "a", title: "Antioch", lat: 36.2, lon: 36.16 }),
    stop("no_coords", { id: "d", title: "Derbe", lat: null, lon: null }),
    stop("ok", { id: "e", title: "Ephesus", lat: 37.9, lon: 27.3 }),
    stop("unresolved", null),
    stop("ok", { id: "a", title: "Antioch", lat: 36.2, lon: 36.16 }),
  ];

  it("keeps only drawable Stops, in travel order", () => {
    expect(routePoints(ROUTE).map((p) => p.title)).toEqual([
      "Antioch",
      "Ephesus",
      "Antioch",
    ]);
  });

  it("numbers by position in the whole route, leaving gaps for skipped Stops", () => {
    // Derbe is 2 and cannot be drawn, so Ephesus stays 3 — renumbering would
    // misdescribe the route the user wrote.
    expect(routePoints(ROUTE).map((p) => p.n)).toEqual([1, 3, 5]);
  });

  it("counts what it could not draw", () => {
    expect(undrawable(ROUTE)).toBe(2);
    expect(undrawable([])).toBe(0);
  });

  it("draws a Place visited twice at both positions", () => {
    const pts = routePoints(ROUTE);
    expect(pts[0].id).toBe(pts[2].id);
    expect(pts[0].n).not.toBe(pts[2].n);
  });
});

describe("chip lists", () => {
  it("offers only Tags present on Places, deduplicated and sorted", () => {
    expect(placeTags(PLACES, FACTS)).toEqual(["endurance", "paul"]);
  });

  it("offers only Books present on Places, in canon order", () => {
    expect(placeBooks(PLACES, FACTS)).toEqual([24, 44, 66]);
  });

  it("offers nothing when no Place carries facts", () => {
    expect(placeTags(PLACES, NO_FACTS)).toEqual([]);
    expect(placeBooks(PLACES, NO_FACTS)).toEqual([]);
  });
});

// Acts is book 44 and 2 Timothy 55; the names are the app's language's (`api.books`).
const BOOKS = [
  { number: 44, name: "Actes" },
  { number: 55, name: "2 Timothée" },
];
// Packed VerseIds: book * 1_000_000 + chapter * 1000 + verse.
const v = (book: number, chapter: number, verse: number) => book * 1_000_000 + chapter * 1000 + verse;
// What the engine's lookup says the Vault holds of a hit (PLAN §43).
const same = (...docs: string[]): Partial<GazetteerHit> => ({ vault: docs.map((doc) => ({ doc, tie: "same" as const })) });

describe("stopChoices", () => {
  const places = [place("a", "Antioch"), place("p", "Pisidian Antioch"), place("c", "Corinth")];
  const hit = (name: string, lat = 1, lon = 2, more: Partial<GazetteerHit> = {}): GazetteerHit => ({
    id: `a-${name}`,
    name,
    lat,
    lon,
    modern_name: "",
    name_fr: null,
    verses: 1,
    first_verses: [],
    names: [],
    note: null,
    note_fr: null,
    kind: null,
    cited_verse: null,
    share_en: "alone",
    share_fr: "alone",
    vault: [],
    ...more,
  });
  // The two Antiochs as the bundled list gives them (#406).
  const syria = hit("Antioch 1", 36.2267, 36.1717, {
    id: "ae41ab4",
    modern_name: "Antioch on the Orontes",
    verses: 18,
    first_verses: [v(44, 6, 5), v(44, 11, 19), v(44, 11, 20)],
    note: "in Syria",
  });
  const pisidia = hit("Antioch 2", 38.3061, 31.1892, {
    id: "a6c704a",
    modern_name: "Antioch in Pisidia",
    verses: 4,
    first_verses: [v(44, 13, 14), v(44, 14, 19), v(44, 14, 21)],
    note: "in Pisidia",
  });

  it("offers nothing until something is typed", () => {
    expect(stopChoices("  ", places, [hit("Antioch 1")], BOOKS, "en")).toEqual([]);
  });

  it("puts the Vault's Places first, best match first", () => {
    const got = stopChoices("antioch", places, [hit("Antioch 2", 36, 36)], BOOKS, "en");
    // The engine did not recognize either as the list's Antioch: it is offered after them.
    expect(got.map((c) => (c.kind === "place" ? c.doc.title : `+${c.title}`))).toEqual(["Antioch", "Pisidian Antioch", "+Antioch"]);
  });

  it("offers gazetteer entries the Vault does not hold, as a plain title with their row", () => {
    const got = stopChoices("phil", places, [hit("Philippi", 41, 24, { verses: 0 })], BOOKS, "en");
    expect(got).toEqual([
      {
        kind: "gazetteer",
        hit: hit("Philippi", 41, 24, { verses: 0 }),
        title: "Philippi",
        row: { name: "Philippi", note: null, modern: null, verses: [], count: 0 },
      },
    ]);
  });

  it("does not offer to create a Place the Vault already holds", () => {
    const got = stopChoices("cor", places, [hit("Corinth", 37.9, 22.9, same("c"))], BOOKS, "en");
    expect(got.map((c) => c.kind)).toEqual(["place"]);
  });

  it("keeps two gazetteer places that share a name but not a location", () => {
    const got = stopChoices("beth", [], [hit("Bethlehem 1", 31.7, 35.2), hit("Bethlehem 2", 32.7, 35.2)], BOOKS, "en");
    expect(got).toHaveLength(2);
  });

  it("reads the two Antiochs differently: their note, their first verses and how many", () => {
    const got = stopChoices("antioch", [], [syria, pisidia], BOOKS, "en");
    expect(got.map((c) => (c.kind === "gazetteer" ? c.row : null))).toEqual([
      {
        name: "Antioch",
        note: "in Syria",
        modern: "Antioch on the Orontes",
        verses: ["Actes 6:5", "11:19", "11:20"],
        count: 18,
      },
      {
        name: "Antioch",
        note: "in Pisidia",
        modern: "Antioch in Pisidia",
        verses: ["Actes 13:14", "14:19", "14:21"],
        count: 4,
      },
    ]);
  });

  it("orders the Bible places as the Journey's page cites them, after the Vault's Places (PLAN §40)", () => {
    // The search for a Journey citing Acts 13:14 answers Antioch in Pisidia first, with that verse.
    const cited = { ...pisidia, cited_verse: v(44, 13, 14) };
    const sameChapter = { ...syria, cited_verse: v(44, 13, 1) };
    const got = stopChoices("antioch", [place("p", "Antioch Road")], [cited, sameChapter], BOOKS, "en");
    expect(got.map((c) => (c.kind === "place" ? c.doc.title : `${c.row.note}: ${c.row.verses.join(", ")}`))).toEqual([
      "Antioch Road",
      "in Pisidia: Actes 13:14, 14:19, 14:21",
      "in Syria: Actes 13:1, 6:5, 11:19",
    ]);
    // A page citing nothing: the order the search gives, most-mentioned first.
    const plain = stopChoices("antioch", [], [syria, pisidia], BOOKS, "en");
    expect(plain.map((c) => (c.kind === "gazetteer" ? c.row.note : null))).toEqual(["in Syria", "in Pisidia"]);
  });

  it("folds accents and case", () => {
    expect(stopChoices("CORÏNTH", places, [], BOOKS, "en").map((c) => c.kind)).toEqual(["place"]);
  });

  it("gives disambiguated gazetteer names a plain title", () => {
    expect(gazetteerTitle("Bethlehem 1")).toBe("Bethlehem");
    expect(gazetteerTitle("Mount Sinai")).toBe("Mount Sinai");
    expect(hitName(hit("Bethlehem 1"), "en")).toBe("Bethlehem");
  });

  it("names a gazetteer place in the app's language", () => {
    const antioch = { ...pisidia, name_fr: "Antioche" };
    expect(hitName(antioch, "fr")).toBe("Antioche");
    expect(hitName(antioch, "en")).toBe("Antioch");
    // No French name: the English one, without its number.
    expect(hitName(hit("Hamath 1"), "fr")).toBe("Hamath");
  });

  it("offers a gazetteer place under its name in the app's language", () => {
    const ephesus = hit("Ephesus", 37.9, 27.3, { name_fr: "Éphèse" });
    const [fr] = stopChoices("eph", [], [ephesus], BOOKS, "fr");
    expect(fr).toMatchObject({ kind: "gazetteer", title: "Éphèse", row: { name: "Éphèse" } });
    const [en] = stopChoices("eph", [], [ephesus], BOOKS, "en");
    expect(en).toMatchObject({ kind: "gazetteer", title: "Ephesus", row: { name: "Ephesus" } });
  });

  it("does not offer a place the Vault holds under its other language's name", () => {
    const ephesus = hit("Ephesus", 37.9, 27.3, { name_fr: "Éphèse" });
    const kinds = (title: string, lang: "en" | "fr") =>
      stopChoices("eph", [place("e", title)], [{ ...ephesus, ...same("e") }], BOOKS, lang).map((c) => c.kind);
    expect(kinds("Ephesus", "fr")).toEqual(["place"]);
    expect(kinds("Éphèse", "en")).toEqual(["place"]);
  });

  it("offers a held Place a Passage search finds, after the name matches and before the list's (#405)", () => {
    // "Acts 13" matches no title: the search answers by the places Acts 13 names.
    const vault = [place("cy", "Cyprus"), place("ac", "Acts 13 notes place"), place("sa", "Salamis")];
    const hits = [
      hit("Seleucia", 36, 35),
      hit("Cyprus", 35, 33, same("cy")),
      hit("Salamis", 35.2, 33.9, same("sa")),
      hit("Paphos", 34.8, 32.4),
    ];
    const got = stopChoices("Acts 13", vault, hits, BOOKS, "en");
    expect(got.map((c) => (c.kind === "place" ? c.doc.id : `+${c.title}`))).toEqual(["ac", "cy", "sa", "+Seleucia", "+Paphos"]);
  });

  it("marks a recognized Place as the user's own and offers the other Antioch (PLAN §43)", () => {
    // The Vault's "Antioch" is Antioch in Syria (by its ID): Pisidia is still offered.
    const vault = [place("a", "Antioch")];
    const got = stopChoices("antioch", vault, [{ ...syria, ...same("a") }, pisidia], BOOKS, "en");
    expect(got.map((c) => (c.kind === "place" ? c.doc.id : c.hit.id))).toEqual(["a", "a6c704a"]);
    // The user's own row reads its title, with what the list knows of it.
    expect(got[0]).toMatchObject({ kind: "place", row: { name: "Antioch", note: "in Syria", count: 18 } });
    // A Place renamed since, found by its ID: listed after the title matches, marked.
    const renamed = stopChoices("antioch", [place("h", "Home church")], [{ ...syria, ...same("h") }, pisidia], BOOKS, "en");
    expect(renamed.map((c) => (c.kind === "place" ? c.row?.name : c.hit.id))).toEqual(["Home church", "a6c704a"]);
  });

  it("offers a Place of the Vault's title as new when the engine does not recognize it", () => {
    // The Vault's Corinth is somewhere else: both rows, the list's with its verses.
    const far = hit("Corinth", 37.9, 22.9, { vault: [{ doc: "c", tie: "name" }], first_verses: [v(44, 18, 1)] });
    const got = stopChoices("cor", places, [far], BOOKS, "en");
    expect(got.map((c) => c.kind)).toEqual(["place", "gazetteer"]);
    expect(got[0]).toEqual({ kind: "place", doc: places[2] });
    expect(got[1]).toMatchObject({ row: { name: "Corinth", verses: ["Actes 18:1"] } });
    // Found by a Passage, the Place of that name is listed too.
    const byPassage = stopChoices("Acts 18", places, [far], BOOKS, "en");
    expect(byPassage.map((c) => (c.kind === "place" ? c.doc.id : `+${c.title}`))).toEqual(["c", "+Corinth"]);
  });

  it("asks which one when the Vault's Place lies near two of that name (the Jerichos)", () => {
    const j1 = hit("Jericho 1", 31.87, 35.44, { id: "j1", verses: 57 });
    const j2 = hit("Jericho 2", 31.85, 35.44, { id: "j2", verses: 1 });
    const unsure = { vault: [{ doc: "j", tie: "unsure" as const, near: [j1, j2] }] };
    const vault = [place("j", "Jericho")];
    const got = stopChoices("jer", vault, [{ ...j1, ...unsure }, { ...j2, ...unsure }], BOOKS, "en");
    expect(got.map((c) => (c.kind === "place" ? c.doc.id : c.hit.id))).toEqual(["j", "j1", "j2"]);
    expect(got[1]).toMatchObject({ kind: "gazetteer", ask: { doc: vault[0], near: [j1, j2] } });
    // Not asked without a tie of that kind.
    expect(stopChoices("jer", [], [j1], BOOKS, "en")[0]).not.toHaveProperty("ask");
  });

  it("lists a held Place once when its title matches too", () => {
    const got = stopChoices("cyp", [place("cy", "Cyprus")], [hit("Cyprus", 35, 33, same("cy"))], BOOKS, "en");
    expect(got.map((c) => (c.kind === "place" ? c.doc.id : c.title))).toEqual(["cy"]);
  });
});

describe("placeRow", () => {
  const hit = (more: Partial<GazetteerHit>): GazetteerHit => ({
    id: "x",
    name: "Lystra",
    lat: 37.6,
    lon: 32.3,
    modern_name: "Lystra",
    name_fr: null,
    verses: 6,
    first_verses: [v(44, 14, 6), v(44, 14, 8), v(44, 14, 21)],
    names: [],
    note: null,
    note_fr: null,
    kind: null,
    cited_verse: null,
    share_en: "alone",
    share_fr: "alone",
    vault: [],
    ...more,
  });

  it("names the book again only when it changes", () => {
    const row = placeRow(hit({ first_verses: [v(44, 14, 21), v(55, 3, 11)] }), BOOKS, "en");
    expect(row.verses).toEqual(["Actes 14:21", "2 Timothée 3:11"]);
  });

  it("leaves out a modern name that is the name itself", () => {
    expect(placeRow(hit({}), BOOKS, "en").modern).toBeNull();
  });

  it("shows only the first verses, and how many there are in all", () => {
    const row = placeRow(hit({ verses: 41 }), BOOKS, "en");
    expect(row.verses).toHaveLength(3);
    expect(row.count).toBe(41);
  });

  it("falls back to the book's number for a book it has no name for", () => {
    expect(placeRow(hit({ first_verses: [v(1, 12, 6)] }), BOOKS, "en").verses).toEqual(["1 12:6"]);
  });

  it("tells a place apart in French by its French note, the English one marked as English otherwise", () => {
    const pisidia = hit({ note: "in Pisidia", note_fr: "de Pisidie", modern_name: "Yalvaç" });
    expect(placeRow(pisidia, BOOKS, "fr")).toMatchObject({ note: "de Pisidie", noteLang: undefined });
    expect(placeRow(pisidia, BOOKS, "en")).toMatchObject({ note: "in Pisidia", noteLang: undefined });
    // No French note: the English one, said to be English.
    const syria = hit({ note: "in Syria", modern_name: "Antakya" });
    expect(placeRow(syria, BOOKS, "fr")).toMatchObject({ note: "in Syria", noteLang: "en" });
    // The modern name is the English source's, so it is English in a French row.
    expect(placeRow(syria, BOOKS, "fr")).toMatchObject({ modern: "Antakya", modernLang: "en" });
    expect(placeRow(syria, BOOKS, "en")).toMatchObject({ modern: "Antakya", modernLang: undefined });
  });

  it("leads with the verse of the page's Passages that names it", () => {
    const cited = placeRow(hit({ cited_verse: v(44, 14, 8) }), BOOKS, "en");
    expect(cited.verses).toEqual(["Actes 14:8", "14:6", "14:21"]);
    // Beyond its first verses, the cited one still leads, the count unchanged.
    const later = placeRow(hit({ cited_verse: v(55, 3, 11) }), BOOKS, "en");
    expect(later.verses).toEqual(["2 Timothée 3:11", "Actes 14:6", "14:8"]);
    expect(later.count).toBe(6);
  });

  it("has no verses for a region added by hand", () => {
    const row = placeRow(hit({ id: "synesis-judah", name: "Judah", verses: 0, first_verses: [] }), BOOKS, "en");
    expect(row).toEqual({ name: "Judah", note: null, modern: "Lystra", verses: [], count: 0 });
  });
});

describe("lookupChoices (the shared Place picker's Bible places)", () => {
  const gazetteerRows = (got: StopChoice[]) => got.flatMap((c) => (c.kind === "gazetteer" ? [c.row] : []));
  const hit = (name: string, lat: number, more: Partial<GazetteerHit> = {}): GazetteerHit => ({
    id: `a-${name}`,
    name,
    lat,
    lon: 30,
    modern_name: "",
    name_fr: null,
    verses: 2,
    first_verses: [v(44, 13, 14)],
    names: [],
    note: null,
    note_fr: null,
    kind: null,
    cited_verse: null,
    share_en: "alone",
    share_fr: "alone",
    vault: [],
    ...more,
  });

  it("offers only the Bible places, every one, each with its row", () => {
    const hits = Array.from({ length: 10 }, (_, i) => hit(`Antioch ${i + 1}`, i, { note: `note ${i + 1}` }));
    const got = lookupChoices("antioch", [place("a", "Antiochus")], hits, BOOKS, "en");
    expect(got).toHaveLength(10);
    expect(gazetteerRows(got)[1]).toEqual({ name: "Antioch", note: "note 2", modern: null, verses: ["Actes 13:14"], count: 2 });
  });

  it("keeps the order the page's Passages give, after the Vault's own Places", () => {
    // A Note citing Acts 13:14: the search puts Antioch in Pisidia first.
    const pisidia = hit("Antioch 2", 38, { note: "in Pisidia", verses: 4, cited_verse: v(44, 13, 14) });
    const syria = hit("Antioch 1", 36, { note: "in Syria", verses: 18, first_verses: [v(44, 6, 5)], cited_verse: v(44, 13, 1) });
    const got = lookupChoices("antioch", [], [pisidia, syria], BOOKS, "en");
    expect(gazetteerRows(got).map((r) => r.note)).toEqual(["in Pisidia", "in Syria"]);
    expect(gazetteerRows(got).map((r) => r.verses[0])).toEqual(["Actes 13:14", "Actes 13:1"]);
    // The Stop picker, which shows the Vault's Places too, puts them first.
    const stops = stopChoices("antioch", [place("a", "Antioch of mine")], [pisidia, syria], BOOKS, "en");
    expect(stops.map((c) => (c.kind === "place" ? c.doc.title : c.row.note))).toEqual(["Antioch of mine", "in Pisidia", "in Syria"]);
  });

  it("names each row in the app's language", () => {
    const got = lookupChoices("eph", [], [hit("Ephesus", 37, { name_fr: "Éphèse" })], BOOKS, "fr");
    expect(got.map((c) => (c.kind === "gazetteer" ? [c.title, c.row.name] : null))).toEqual([["Éphèse", "Éphèse"]]);
  });

  it("leaves out a Bible place the Vault already holds, listing the Place for the picker to mark", () => {
    const got = lookupChoices("cor", [place("c", "Corinth")], [hit("Corinth", 37, same("c"))], BOOKS, "en");
    expect(got.map((c) => c.kind)).toEqual(["place"]);
  });

  it("offers a held Place the picker's own matches miss, before the Bible places (#405)", () => {
    // "Acts 13" finds no Place by title or Alias, yet the Vault holds Cyprus.
    const cyprus = place("cy", "Cyprus");
    const got = lookupChoices("Acts 13", [cyprus], [hit("Seleucia", 36), hit("Cyprus", 35, same("cy"))], BOOKS, "en");
    expect(got.map((c) => (c.kind === "place" ? c.doc.id : c.title))).toEqual(["cy", "Seleucia"]);
    expect(got[0]).toMatchObject({ kind: "place", doc: cyprus, row: { name: "Cyprus", verses: ["Actes 13:14"] } });
  });
});

describe("colour does not count as a filter", () => {
  it("leaves the active count alone, since it hides nothing (§27.6)", () => {
    expect(activeCount({ ...NO_MAP_FILTERS, colorBy: "tag", colored: ["paul"] })).toBe(0);
  });
});

// ---- Place kinds (PLAN §27.2–4)

describe("kindCatalogue and kindOf", () => {
  const cat = kindCatalogue([
    { name: "oasis", label: "Oasis", icon: "palmtree" },
    // Shadowed: a built-in owns this name.
    { name: "Mountain", label: "Peak", icon: "triangle" },
    // Shadowed: an earlier custom kind owns it.
    { name: "OASIS", label: "Again", icon: "tent" },
    { name: "  ", label: "blank", icon: "tent" },
  ]);

  it("lists the five built-ins first, then custom kinds in order", () => {
    expect(cat.map((k) => k.name)).toEqual(["settlement", "mountain", "water", "region", "site", "oasis"]);
    expect(cat[5]).toMatchObject({ label: "Oasis", icon: "palmtree", builtin: false, token: "--c-kind-custom-1" });
    expect(cat[0]).toMatchObject({ label: null, builtin: true, token: "--c-kind-settlement" });
  });

  it("matches kind text ignoring case and accents", () => {
    expect(kindOf("Mountain", cat)?.name).toBe("mountain");
    expect(kindOf(" OASIS ", cat)?.name).toBe("oasis");
  });

  it("answers null for no kind or one nobody defined: the plain pin", () => {
    expect(kindOf(null, cat)).toBeNull();
    expect(kindOf("", cat)).toBeNull();
    expect(kindOf("valley", cat)).toBeNull();
  });

  it("cycles custom colours past the palette rather than running out", () => {
    const many = kindCatalogue(["a", "b", "c", "d", "e"].map((n) => ({ name: n, label: n, icon: "tent" })));
    expect(many.slice(5).map((k) => k.token)).toEqual([
      "--c-kind-custom-1",
      "--c-kind-custom-2",
      "--c-kind-custom-3",
      "--c-kind-custom-4",
      "--c-kind-custom-1",
    ]);
  });

  it("gives a region no pin and sets names by kind", () => {
    expect(hasPin(kindOf("region", cat))).toBe(false);
    expect(hasPin(kindOf("site", cat))).toBe(true);
    expect(hasPin(null)).toBe(true);
    expect(labelStyle(kindOf("water", cat))).toBe("water");
    expect(labelStyle(kindOf("mountain", cat))).toBe("mountain");
    expect(labelStyle(kindOf("region", cat))).toBe("region");
    expect(labelStyle(kindOf("oasis", cat))).toBe("place");
    expect(labelStyle(null)).toBe("place");
  });
});

// ---- Colour (PLAN §27.5–7)

describe("pinPaint", () => {
  const cat = kindCatalogue([]);
  const mountain = kindOf("mountain", cat);

  it("colours by kind by default, and a kindless Place in the Place colour", () => {
    expect(pinPaint("e", mountain, "kind", [], FACTS).tokens).toEqual(["--c-kind-mountain"]);
    expect(pinPaint("e", null, "kind", [], FACTS).tokens).toEqual(["--c-place"]);
  });

  it("colours everything alike under None, and under Tag or Book with nothing chosen", () => {
    expect(pinPaint("e", mountain, "none", [], FACTS)).toEqual({ tokens: ["--c-place"], more: false, muted: false });
    expect(pinPaint("e", mountain, "tag", [], FACTS).muted).toBe(false);
  });

  it("gives each chosen Book its colour in chip order and mutes the rest", () => {
    // Revelation (66) chosen first, Acts (44) second.
    expect(pinPaint("c", null, "book", ["66", "44"], FACTS).tokens).toEqual(["--c-route-2"]);
    expect(pinPaint("b", null, "book", ["66", "44"], FACTS)).toEqual({ tokens: ["--c-place-muted"], more: false, muted: true });
  });

  it("splits the pin of a Place matching several values, keeping chip order", () => {
    expect(pinPaint("e", null, "book", ["66", "44"], FACTS).tokens).toEqual(["--c-route-1", "--c-route-2"]);
  });

  it("matches Tags ignoring case", () => {
    expect(pinPaint("c", null, "tag", ["PAUL"], FACTS).tokens).toEqual(["--c-route-1"]);
  });

  it("shows at most three wedges and says there are more", () => {
    const facts: PlaceFacts = { ...FACTS, tags: new Map([["x", ["a", "b", "c", "d"]]]) };
    const p = pinPaint("x", null, "tag", ["a", "b", "c", "d"], facts);
    expect(p.tokens).toHaveLength(3);
    expect(p.more).toBe(true);
  });
});

describe("toggleColored", () => {
  it("adds and removes, keeping order", () => {
    expect(toggleColored(["a"], "b")).toEqual(["a", "b"]);
    expect(toggleColored(["a", "b"], "a")).toEqual(["b"]);
  });

  it("refuses a sixth value rather than dropping one", () => {
    const five = ["a", "b", "c", "d", "e"];
    expect(five).toHaveLength(MAX_COLORED);
    expect(toggleColored(five, "f")).toBe(five);
  });
});

describe("splitWedges", () => {
  it("draws one seamless disc for one colour", () => {
    expect(splitWedges(1, 10)).toHaveLength(1);
    expect(splitWedges(1, 10)[0]).not.toContain("L");
  });

  it("starts at twelve o'clock and runs clockwise", () => {
    const [a, b] = splitWedges(2, 10);
    expect(a).toBe("M 10 10 L 10 0 A 10 10 0 0 1 10 20 Z");
    expect(b).toBe("M 10 10 L 10 20 A 10 10 0 0 1 10 0 Z");
    expect(splitWedges(3, 10)).toHaveLength(3);
  });
});

// ---- Labels (PLAN §27.10)

describe("hiddenLabels", () => {
  const box = (id: string, x: number, weight: number, pinned = false): LabelBox => ({
    id,
    x,
    y: 0,
    w: 40,
    h: 12,
    weight,
    pinned,
    title: id,
  });
  const pin = (id: string, x: number, weight: number, pinned = false): PinBox => ({
    id,
    x,
    y: 0,
    w: 22,
    h: 22,
    weight,
    pinned,
    title: id,
  });

  it("keeps apart labels that do not collide", () => {
    expect(hiddenLabels([box("a", 0, 1), box("b", 100, 1)]).size).toBe(0);
  });

  it("hides the less-mentioned of two colliding labels", () => {
    expect([...hiddenLabels([box("quiet", 0, 1), box("busy", 20, 9)])]).toEqual(["quiet"]);
  });

  it("puts a Stop's name before a busier Place's", () => {
    expect([...hiddenLabels([box("stop", 0, 0, true), box("busy", 20, 99)])]).toEqual(["busy"]);
  });

  it("still hides a Stop's name that would cover someone else's pin; its number is on the pin", () => {
    const hidden = hiddenLabels([box("corinth", 12, 1, true)], [pin("corinth", -10, 1, true), pin("ephesus", 40, 9)]);
    expect([...hidden]).toEqual(["corinth"]);
    // Two Stops' names that collide: the busier keeps its name.
    expect([...hiddenLabels([box("s1", 0, 0, true), box("s2", 10, 5, true)])]).toEqual(["s1"]);
  });

  it("breaks ties by title, whatever order the Places came in", () => {
    const ab = hiddenLabels([box("a", 0, 1), box("b", 20, 1)]);
    const ba = hiddenLabels([box("b", 20, 1), box("a", 0, 1)]);
    expect([...ab]).toEqual(["b"]);
    expect([...ba]).toEqual(["b"]);
  });

  it("hides a name that would run under someone else's pin, not under its own", () => {
    // Corinth's name reaches Ephesus's pin; Ephesus is busier but pins never hide.
    const hidden = hiddenLabels([box("corinth", 12, 9), box("ephesus", 200, 1)], [pin("corinth", -10, 9), pin("ephesus", 40, 1)]);
    expect([...hidden]).toEqual(["corinth"]);
    expect(hiddenLabels([box("a", 12, 1)], [pin("a", 0, 1)]).size).toBe(0);
  });

  it("hides the name of a pin buried under a busier one, so it cannot label the wrong Place", () => {
    const labels = [box("gethsemane", 300, 2), box("jerusalem", 100, 50)];
    const pins = [pin("gethsemane", 2, 2), pin("jerusalem", 0, 50)];
    expect([...hiddenLabels(labels, pins)]).toEqual(["gethsemane"]);
    // Far enough apart, both keep their names.
    expect(hiddenLabels(labels, [pin("gethsemane", 30, 2), pin("jerusalem", 0, 50)]).size).toBe(0);
  });
});

// ---- Legend (PLAN §27.14)

describe("legendKinds", () => {
  it("lists only the kinds on screen, in catalogue order, and the plain pin if any", () => {
    const cat = kindCatalogue([{ name: "oasis", label: "Oasis", icon: "tent" }]);
    const on = [kindOf("site", cat), kindOf("settlement", cat), kindOf("site", cat), null];
    const l = legendKinds(on, cat);
    expect(l.kinds.map((k) => k.name)).toEqual(["settlement", "site"]);
    expect(l.plain).toBe(true);
    expect(legendKinds([kindOf("oasis", cat)], cat)).toEqual({ kinds: [cat[5]], plain: false });
  });
});

describe("pickedPlace (the names a picked Bible place gets, PLAN §43)", () => {
  const hit = (name: string, more: Partial<GazetteerHit> = {}): GazetteerHit => ({
    id: `id-${name}`,
    name,
    lat: 1,
    lon: 2,
    modern_name: "",
    name_fr: null,
    verses: 3,
    first_verses: [],
    names: [],
    note: null,
    note_fr: null,
    kind: null,
    cited_verse: null,
    share_en: "alone",
    share_fr: "alone",
    vault: [],
    ...more,
  });
  const ephesus = hit("Ephesus", { id: "a5feb15", name_fr: "Éphèse", modern_name: "Selçuk", names: ["Ephesian"] });
  const syria = hit("Antioch 1", {
    id: "ae41ab4",
    name_fr: "Antioche",
    note: "in Syria",
    note_fr: "de Syrie",
    share_en: "most_mentioned",
    share_fr: "most_mentioned",
  });
  const pisidia = hit("Antioch 2", {
    id: "a6c704a",
    name_fr: "Antioche",
    note: "in Pisidia",
    note_fr: "de Pisidie",
    share_en: "other",
    share_fr: "other",
  });
  const names = (h: GazetteerHit, lang: "en" | "fr", vault: DocSummary[] = []) => {
    const { title, aliases } = pickedPlace(h, lang, vault);
    return { title, aliases };
  };

  it("is titled in the app's language, its other-language name an Alias", () => {
    expect(names(ephesus, "fr")).toEqual({ title: "Éphèse", aliases: ["Ephesus"] });
    expect(names(ephesus, "en")).toEqual({ title: "Ephesus", aliases: ["Éphèse"] });
  });

  it("adds no Alias when both names are the same, and never a modern name or another spelling", () => {
    const corinth = hit("Corinth", { name_fr: "Corinth", modern_name: "Korinthos", names: ["Corinthian"] });
    expect(names(corinth, "fr")).toEqual({ title: "Corinth", aliases: [] });
    // No French name: offered under the English one in French too.
    expect(names(hit("Hamath 1", { modern_name: "Hama" }), "fr")).toEqual({ title: "Hamath", aliases: [] });
  });

  it("gives the most-mentioned of a shared name the plain title", () => {
    expect(names(syria, "en")).toEqual({ title: "Antioch", aliases: ["Antioche"] });
    expect(names(syria, "fr")).toEqual({ title: "Antioche", aliases: ["Antioch"] });
  });

  it("says which the others are, with the plain name as an Alias", () => {
    expect(names(pisidia, "fr")).toEqual({ title: "Antioche (de Pisidie)", aliases: ["Antioche", "Antioch"] });
    expect(names(pisidia, "en")).toEqual({ title: "Antioch (of Pisidia)", aliases: ["Antioch", "Antioche"] });
  });

  it("says which the most-mentioned is when the plain title is taken, renaming nothing", () => {
    // The Vault already has an "Antioch" (Pisidia, picked earlier): Syria says which it is.
    const vault = [place("p", "Antioch")];
    expect(names(syria, "en", vault)).toEqual({ title: "Antioch (of Syria)", aliases: ["Antioch", "Antioche"] });
    expect(names(syria, "fr", [place("p", "antioche")])).toEqual({
      title: "Antioche (de Syrie)",
      aliases: ["Antioche", "Antioch"],
    });
    // A name of its own keeps its title: which page it is is the pickers' question (#457).
    expect(names(ephesus, "en", [place("e", "Ephesus")]).title).toBe("Ephesus");
  });

  it("never gives a French title an English note: the modern name, else the plain title", () => {
    const other = hit("Aphek 2", { note: "in Asher", share_fr: "other", share_en: "other" });
    expect(names(other, "fr").title).toBe("Aphek");
    expect(names(other, "en").title).toBe("Aphek (of Asher)");
    const afeq = hit("Aphek 3", { note: "in Asher", modern_name: "Tel Afeq", share_fr: "other", share_en: "other" });
    expect(names(afeq, "fr").title).toBe("Aphek (Tel Afeq)");
  });

  it("never puts a sentence note in a title, only a short 'in' or 'of' label", () => {
    const cush = hit("Cush 2", {
      note: "Babylonia may refer to the Kassites",
      modern_name: "Babylonia",
      share_en: "other",
      share_fr: "other",
    });
    expect(names(cush, "en").title).toBe("Cush (Babylonia)");
    expect(names(cush, "fr").title).toBe("Cush (Babylonia)");
    const south = hit("South 2", {
      note: "the context is a reference to the queen of Sheba who visited Solomon",
      share_en: "other",
    });
    expect(names(south, "en").title).toBe("South");
    const ofX = hit("Bethlehem 2", { note: "of Zebulun", share_en: "other" });
    expect(names(ofX, "en").title).toBe("Bethlehem (of Zebulun)");
  });

  it("says which a place is by its modern name when the list gives no note", () => {
    const jericho2 = hit("Jericho 2", { modern_name: "Tell el Alayiq", share_en: "other", share_fr: "other" });
    expect(names(jericho2, "en")).toEqual({ title: "Jericho (Tell el Alayiq)", aliases: ["Jericho"] });
    // Nothing to tell it apart: the plain title.
    expect(names(hit("Jericho 3", { share_en: "other" }), "en").title).toBe("Jericho");
  });

  it("writes the bible_place ID and the Aliases with its position", () => {
    expect(pickedPlace(pisidia, "en", []).fields).toEqual({
      ...placeFields(pisidia),
      bible_place: "a6c704a",
      aliases: ["Antioch", "Antioche"],
    });
    expect(placeFields(pisidia)).toMatchObject({ bible_place: "a6c704a", lat: 1, lon: 2 });
    // No Alias, no `aliases:` line.
    expect(pickedPlace(hit("Corinth"), "en", []).fields).not.toHaveProperty("aliases");
  });
});

describe("a picked Bible place under a title it keeps (PLAN §43)", () => {
  const hit = (name: string, more: Partial<GazetteerHit> = {}): GazetteerHit => ({
    id: `id-${name}`,
    name,
    lat: 1,
    lon: 2,
    modern_name: "",
    name_fr: null,
    verses: 3,
    first_verses: [],
    names: [],
    note: null,
    note_fr: null,
    kind: null,
    cited_verse: null,
    share_en: "alone",
    share_fr: "alone",
    vault: [],
    ...more,
  });
  const lystra = hit("Lystra", { id: "a-lys", name_fr: "Lystre", modern_name: "Hatunsaray", kind: "settlement" });
  const pisidia = hit("Antioch 2", {
    id: "a6c704a",
    name_fr: "Antioche",
    note: "in Pisidia",
    note_fr: "de Pisidie",
    share_en: "other",
    share_fr: "other",
  });

  it("keeps the pick's own name as an Alias when the link names it otherwise", () => {
    // `[[Lystre]]`, Lystra picked: the page is "Lystre", and "Lystra" must not be lost.
    expect(aliasesUnder(pickedPlace(lystra, "en", []), "Lystre")).toEqual(["Lystra"]);
    expect(aliasesUnder(pickedPlace(lystra, "fr", []), "Lystra (Lycaonia)")).toEqual(["Lystre", "Lystra"]);
  });

  it("drops the title kept, and never makes a qualified title an Alias", () => {
    expect(aliasesUnder(pickedPlace(lystra, "en", []), "Lystra")).toEqual(["Lystre"]);
    // "Antioch (of Pisidia)" is not a name the text uses; its plain name already is an Alias.
    expect(aliasesUnder(pickedPlace(pisidia, "en", []), "Pisidian Antioch")).toEqual(["Antioch", "Antioche"]);
    expect(aliasesUnder(pickedPlace(pisidia, "en", []), "Antioch")).toEqual(["Antioche"]);
  });

  it("takes a title differing only in case as the name, keeping accents apart", () => {
    // `[[ephesus]]`, Ephesus picked: "Ephesus" is no second name of the page.
    const ephesus = hit("Ephesus", { id: "a-eph", name_fr: "Éphèse" });
    expect(aliasesUnder(pickedPlace(ephesus, "en", []), "ephesus")).toEqual(["Éphèse"]);
    expect(aliasesUnder(pickedPlace(ephesus, "en", []), "ephese")).toEqual(["Ephesus", "Éphèse"]);
  });

  it("keeps the pick's Aliases under its own title, one differing only in case included", () => {
    const baal = pickedPlace(hit("Baal-gad", { id: "ae12e43", name_fr: "Baal-Gad" }), "en", []);
    expect(aliasesUnder(baal, baal.title)).toEqual(["Baal-Gad"]);
  });

  it("fills the New Place form as the pick's own front matter reads", () => {
    const yalvac = { ...pisidia, modern_name: "Yalvaç", kind: "settlement" };
    const picked = pickedPlace(yalvac, "en", []);
    expect(FRONTMATTER.place!(pickedPlaceForm(yalvac, picked.aliases))).toEqual(picked.fields);
    expect(pickedPlaceForm(lystra, ["Lystra"])).toEqual({
      bible_place: "a-lys",
      aliases: JSON.stringify(["Lystra"]),
      lat: "1",
      lon: "2",
      modern_name: "Hatunsaray",
      place_kind: "settlement",
    });
    // No kind in the list: none is set, so one already chosen stays.
    expect(pickedPlaceForm(pisidia, [])).not.toHaveProperty("place_kind");
  });
});

describe("knownPlaces (the New Place dialog's notice, PLAN §43)", () => {
  const hit = (name: string, more: Partial<GazetteerHit> = {}): GazetteerHit => ({
    id: `a-${name}`,
    name,
    lat: 1,
    lon: 2,
    modern_name: "",
    name_fr: null,
    verses: 1,
    first_verses: [],
    names: [],
    note: null,
    note_fr: null,
    kind: null,
    cited_verse: null,
    share_en: "alone",
    share_fr: "alone",
    vault: [],
    ...more,
  });
  const ephesusDoc = place("e", "Éphèse");
  const antiochDoc = place("a", "Antioch");
  const home = place("h", "Grandma's house");
  const places = [ephesusDoc, antiochDoc, home];
  const names: NameEntry[] = [
    { name: "Éphèse", id: "e", type: "place", alias: false },
    { name: "Antioch", id: "a", type: "place", alias: false },
    { name: "Grandma's house", id: "h", type: "place", alias: false },
    { name: "Nana's", id: "h", type: "place", alias: true },
    // Another type's name is not a Place.
    { name: "Ephesians", id: "n", type: "note", alias: false },
  ];
  const ephesus = hit("Ephesus", {
    id: "a5feb15",
    name_fr: "Éphèse",
    modern_name: "Selçuk",
    names: ["Ephesian"],
    ...same("e"),
  });
  const titles = (r: ReturnType<typeof knownPlaces>) => r.docs.map((d) => d.title);

  it("says nothing until a name is typed, and nothing for a name the Vault does not know", () => {
    expect(knownPlaces("  ", places, names, [ephesus])).toEqual({ docs: [], shared: false });
    expect(knownPlaces("Corinth", places, names, [hit("Corinth")])).toEqual({ docs: [], shared: false });
  });

  it("knows a Place by its title or an Alias, accents and case aside", () => {
    expect(titles(knownPlaces("ephese", places, names, []))).toEqual(["Éphèse"]);
    expect(titles(knownPlaces("NANA'S ", places, names, []))).toEqual(["Grandma's house"]);
    // Another type's title is not a Place the Vault has.
    expect(titles(knownPlaces("Ephesians", places, names, []))).toEqual([]);
  });

  it("knows a recognized Place by the Bible place's other names: the other language, modern name, another spelling", () => {
    for (const typed of ["Ephesus", "Selçuk", "ephesian"])
      expect(titles(knownPlaces(typed, places, names, [ephesus]))).toEqual(["Éphèse"]);
  });

  it("does not take a name the typed one only starts, or a Place that only shares the name", () => {
    expect(titles(knownPlaces("Eph", places, names, [ephesus]))).toEqual([]);
    const elsewhere = hit("Ephesus", { vault: [{ doc: "e", tie: "name" }] });
    expect(titles(knownPlaces("Ephesus", places, names, [elsewhere]))).toEqual([]);
  });

  it("says the Vault has one of them when Bible places share the typed name", () => {
    const syria = hit("Antioch 1", { id: "ae41ab4", ...same("a") });
    const pisidia = hit("Antioch 2", { id: "a6c704a", vault: [{ doc: "a", tie: "name" }] });
    expect(knownPlaces("Antioch", places, names, [syria, pisidia])).toEqual({ docs: [antiochDoc], shared: true });
    // A name only one Bible place has.
    expect(knownPlaces("Ephesus", places, names, [ephesus]).shared).toBe(false);
  });

  it("lists each Place once, those named so first", () => {
    const judah = place("j", "Judah");
    const jerusalem = place("y", "Jerusalem");
    const all = [...places, judah, jerusalem];
    const entries = [...names, { name: "Judah", id: "j", type: "place" as const, alias: false }];
    const got = knownPlaces("Judah", all, entries, [
      hit("Jerusalem", { names: ["Judah"], ...same("y") }),
      hit("Judah", { ...same("j") }),
    ]);
    expect(titles(got)).toEqual(["Judah", "Jerusalem"]);
  });
});

describe("toScreen at fractional zooms", () => {
  // Web Mercator on 512-pixel tiles, as MapLibre draws it: the world is
  // 512 · 2^zoom pixels wide at any zoom, whole or not.
  const view = (zoom: number) => ({ center: [0, 0] as LatLon, zoom, width: 800, height: 600 });

  it("puts the centre in the middle of the box", () => {
    expect(toScreen([0, 0], view(3.25))).toEqual({ x: 400, y: 300 });
  });

  it("scales by 2^zoom between whole levels", () => {
    // lon 90 is a quarter of the world east of the centre: 512 · 2^1.5 / 4.
    const p = toScreen([0, 90], view(1.5));
    expect(p.x).toBeCloseTo(400 + 362.039, 2);
    expect(p.y).toBeCloseTo(300, 6);
  });

  it("follows Mercator north and south", () => {
    // The top of the Mercator square, ~85.0511°, is half a world above the equator.
    const p = toScreen([85.0511287798, 0], view(0.5));
    expect(p.y).toBeCloseTo(300 - 362.039, 2);
    // South is down.
    expect(toScreen([-10, 0], view(4.7)).y).toBeGreaterThan(300);
  });

  it("is continuous: half a level apart is √2 apart", () => {
    const at = (z: number) => toScreen([31.77, 35.23], { center: [31.7, 35.2], zoom: z, width: 400, height: 400 });
    const d = (z: number) => Math.hypot(at(z).x - 200, at(z).y - 200);
    expect(d(6.5) / d(6)).toBeCloseTo(Math.SQRT2, 6);
    expect(d(7) / d(6.5)).toBeCloseTo(Math.SQRT2, 6);
  });
});

describe("onScreen", () => {
  const v = { center: [0, 0] as LatLon, zoom: 5, width: 400, height: 300 };
  it("keeps what is in the box and a margin around it", () => {
    expect(onScreen([0, 0], v)).toBe(true);
    // lon 1.5 at zoom 5 is 512·32·1.5/360 ≈ 68 px east of the centre: in the box.
    expect(onScreen([0, 1.5], v)).toBe(true);
    // lon 6 is ≈ 273 px east of the centre, ≈ 73 px past the right edge.
    expect(onScreen([0, 6], v, 0)).toBe(false);
    expect(onScreen([0, 6], v, 100)).toBe(true);
  });

  it("drops a pin that a fractional zoom pushes out", () => {
    // ≈ 182 px from the centre at zoom 5, ≈ 216 px at 5.25: the edge is 200 px away.
    expect(onScreen([0, 4], { ...v, zoom: 5, width: 400 }, 0)).toBe(true);
    expect(onScreen([0, 4], { ...v, zoom: 5.25, width: 400 }, 0)).toBe(false);
  });
});

describe("hiddenAt: names at fractional zooms", () => {
  // Two Places on the equator, 1.582° apart: 72 px at zoom 5, 101.8 px at 5.5.
  // A's name runs from 15 px to 75 px east of its pin, so it reaches B's pin
  // (11 px wide each way) while they are closer than 86 px: below zoom ≈ 5.26.
  const places = [
    { id: "a", title: "A", at: [0, 0] as LatLon, weight: 9, pin: true, name: { w: 60, h: 14 } },
    { id: "b", title: "B", at: [0, 1.582] as LatLon, weight: 1, pin: true, name: { w: 60, h: 14 } },
  ];
  const view = (zoom: number) => ({ center: [0, 0.8] as LatLon, zoom, width: 800, height: 400 });

  it("hides a name that would cover a pin, even a heavier one", () => {
    expect([...hiddenAt(places, view(5.25))]).toEqual(["a"]);
  });

  it("shows it again a fraction of a level closer", () => {
    expect(hiddenAt(places, view(5.3)).size).toBe(0);
  });

  it("sets a pinless name over its point and a pinned one beside it", () => {
    const { labels, pins } = placeBoxes(
      [
        { id: "r", title: "Region", at: [0, 0.8], weight: 0, pin: false, name: { w: 80, h: 16 } },
        { id: "p", title: "P", at: [0, 0.8], weight: 0, pin: true, name: { w: 20, h: 10 } },
      ],
      view(6.5),
    );
    expect(labels).toEqual([
      expect.objectContaining({ id: "r", x: 360, y: 192, w: 80, h: 16 }),
      expect.objectContaining({ id: "p", x: 415, y: 195, w: 20, h: 10 }),
    ]);
    expect(pins).toEqual([expect.objectContaining({ id: "p", x: 389, y: 189, w: 22, h: 22 })]);
  });

  it("leaves a name not measured yet out", () => {
    const { labels } = placeBoxes([{ ...places[0], name: null }], view(5));
    expect(labels).toEqual([]);
  });
});

describe("extentOf", () => {
  it("is null for no points", () => {
    expect(extentOf([])).toBeNull();
  });

  it("spans every point, south to north and west to east", () => {
    expect(extentOf([[31.8, 35.2], [41.9, 12.5], [32.5, 44.4]])).toEqual({ south: 31.8, north: 41.9, west: 12.5, east: 44.4 });
  });

  it("takes a Border of any size without running out of stack", () => {
    const ring: LatLon[] = Array.from({ length: 300_000 }, (_, i) => [30 + (i % 1000) / 100, 30 + (i % 777) / 100]);
    expect(extentOf(ring)).toEqual({ south: 30, north: 39.99, west: 30, east: 37.76 });
  });
});

describe("viewOf: the view for a set of Places", () => {
  it("is null for no Places, so the view stays where it is", () => {
    expect(viewOf([])).toBeNull();
  });

  it("spans every Place with 30% more on every side, so no pin sits on the edge", () => {
    // Rome to Babylon: 10 degrees of latitude, 32 of longitude.
    const v = viewOf([[41.9, 12.5], [31.9, 44.5], [31.8, 35.2]])!;
    expect(v.south).toBeCloseTo(28.77);
    expect(v.north).toBeCloseTo(44.93);
    expect(v.west).toBeCloseTo(2.9);
    expect(v.east).toBeCloseTo(54.1);
  });

  it("centres one Place in a small box around it, rather than a point", () => {
    const v = viewOf([[31.78, 35.23]])!;
    expect((v.south + v.north) / 2).toBeCloseTo(31.78);
    expect((v.west + v.east) / 2).toBeCloseTo(35.23);
    expect(v.north - v.south).toBeGreaterThan(0);
    expect(v.east - v.west).toBeGreaterThan(0);
  });
});

describe("placeView: where Show on map goes for one Place", () => {
  const span = (v: { south: number; north: number; west: number; east: number }) => [v.north - v.south, v.east - v.west];

  it("centres a Place in a view wide enough to see what is around it", () => {
    const v = placeView({ at: [31.78, 35.23], border: null, region: false })!;
    expect((v.south + v.north) / 2).toBeCloseTo(31.78);
    expect((v.west + v.east) / 2).toBeCloseTo(35.23);
    expect(span(v)).toEqual([1, 1]);
  });

  it("fits a region's Border, with the margin Show all leaves", () => {
    // Egypt's rough corners: 22 to 31.5 north, 25 to 35 east.
    const v = placeView({ at: null, border: [[22, 25], [31.5, 35], [26, 30]], region: true })!;
    expect(v.south).toBeCloseTo(19.15);
    expect(v.north).toBeCloseTo(34.35);
    expect(v.west).toBeCloseTo(22);
    expect(v.east).toBeCloseTo(38);
  });

  it("fits the Border rather than the point when a Place has both", () => {
    const v = placeView({ at: [30, 31], border: [[22, 25], [31.5, 35]], region: true })!;
    expect(v.south).toBeCloseTo(19.15);
  });

  it("shows a region with no Border wider than a Place, so its name has its surroundings", () => {
    const v = placeView({ at: [31.5, 35.5], border: null, region: true })!;
    expect((v.south + v.north) / 2).toBeCloseTo(31.5);
    expect(span(v)).toEqual([4, 4]);
  });

  it("is null for a Place with neither a position nor a Border: the view stays", () => {
    expect(placeView({ at: null, border: null, region: false })).toBeNull();
    expect(placeView({ at: null, border: [], region: true })).toBeNull();
  });
});

describe("viewAfterFilter: when a filter moves the view", () => {
  // Centred on the equator at zoom 5 in a 400×300 box: about ±4.4° of longitude.
  const v = { center: [0, 0] as LatLon, zoom: 5, width: 400, height: 300 };

  it("stays when a match is on screen, even with others far away", () => {
    expect(viewAfterFilter([[0, 1], [30, 40]], v)).toBeNull();
  });

  it("moves to every match when none is on screen", () => {
    // lon 6 is ≈ 73 px past the right edge: off screen, though within the pins' drawing margin.
    expect(viewAfterFilter([[0, 6], [2, 8]], v)).toEqual(viewOf([[0, 6], [2, 8]]));
  });

  it("stays when nothing matches, so the view is not lost", () => {
    expect(viewAfterFilter([], v)).toBeNull();
  });
});

describe("FIRST_VIEW", () => {
  it("is Israel and the Jordan valley: Dan to Eilat, the coast to the far bank of the Jordan", () => {
    const inside = ([lat, lon]: LatLon) =>
      lat >= FIRST_VIEW.south && lat <= FIRST_VIEW.north && lon >= FIRST_VIEW.west && lon <= FIRST_VIEW.east;
    for (const p of [
      [33.25, 35.65], // Dan
      [29.56, 34.95], // Eilat
      [32.06, 34.77], // Jaffa
      [31.86, 35.55], // the Jordan at Jericho
      [32.33, 35.75], // the far bank, Gilead
    ] as LatLon[])
      expect(inside(p), String(p)).toBe(true);
    // Not most of Europe, nor Babylon.
    expect(inside([41.9, 12.5])).toBe(false);
    expect(inside([32.5, 44.4])).toBe(false);
  });
});

describe("the kept view, per Vault on the Device", () => {
  function memory() {
    const m = new Map<string, string>();
    return {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
      keys: () => [...m.keys()],
    };
  }

  it("reads back the view left in a Vault", () => {
    const st = memory();
    keepMapView("/vaults/a", { center: [31.5, 35.1], zoom: 7.25 }, st);
    expect(readMapView("/vaults/a", st)).toEqual({ center: [31.5, 35.1], zoom: 7.25 });
  });

  it("keeps one view per Vault; the last one left wins", () => {
    const st = memory();
    keepMapView("/vaults/a", { center: [31.5, 35.1], zoom: 7 }, st);
    keepMapView("/vaults/b", { center: [41.9, 12.5], zoom: 4 }, st);
    keepMapView("/vaults/a", { center: [32, 35.5], zoom: 9 }, st);
    expect(readMapView("/vaults/a", st)).toEqual({ center: [32, 35.5], zoom: 9 });
    expect(readMapView("/vaults/b", st)).toEqual({ center: [41.9, 12.5], zoom: 4 });
  });

  it("is null for a Vault that never had a Map open", () => {
    expect(readMapView("/vaults/new", memory())).toBeNull();
  });

  it("is null when the storage cannot be read", () => {
    const broken = {
      getItem: () => {
        throw new Error("sandboxed");
      },
    };
    expect(readMapView("/vaults/a", broken)).toBeNull();
    expect(() =>
      keepMapView("/vaults/a", { center: [31, 35], zoom: 5 }, { setItem: () => { throw new Error("full"); } }),
    ).not.toThrow();
  });

  it("refuses what is not a view on Earth", () => {
    expect(restoreMapView({ center: [31.5, 35.1], zoom: 7 })).toEqual({ center: [31.5, 35.1], zoom: 7 });
    for (const raw of [
      null,
      "x",
      {},
      { center: [31.5], zoom: 7 },
      { center: [91, 35], zoom: 7 },
      { center: [31, 181], zoom: 7 },
      { center: ["31", 35], zoom: 7 },
      { center: [31, 35], zoom: "7" },
      { center: [31, 35], zoom: Number.NaN },
      { center: [31, 35], zoom: -1 },
    ])
      expect(restoreMapView(raw), JSON.stringify(raw)).toBeNull();
  });
});

describe("positionsOf", () => {
  it("lists where the Places with coordinates stand, in order, and leaves out the others", () => {
    expect(positionsOf([{ lat: 31.7, lon: 35.2 }, { lat: null, lon: 35 }, {}, { lat: 0, lon: 0 }, { lat: 30 }])).toEqual([
      [31.7, 35.2],
      [0, 0],
    ]);
  });
});

describe("characterDates", () => {
  const row = (id: string, name: string, text: string) => ({
    doc: { id, type: "character" } as DocSummary,
    name,
    text,
    date: null,
    precision: null,
  });

  it("joins a Character's birth and death as written, either alone, or nothing", () => {
    const rows = [row("jesus", "born", "2 BCE"), row("jesus", "died", "14 Nisan 33 CE"), row("paul", "died", "c. 65 CE")];
    expect(characterDates("jesus", rows)).toBe("2 BCE – 14 Nisan 33 CE");
    expect(characterDates("paul", rows)).toBe("– c. 65 CE");
    expect(characterDates("anna", rows)).toBeNull();
  });
});

describe("journeyDates", () => {
  const doc = (id: string) => ({ id, type: "journey" }) as DocSummary;
  const row = (id: string, name: string, text: string) => ({ doc: doc(id), name, text, date: null, precision: null });
  const rows = [
    row("paul", "start", "c. 49 CE"),
    row("paul", "end", "c. 52 CE"),
    row("exodus", "start", "1513 BCE"),
    row("wander", "end", "1473 BCE"),
    row("other", "start", "33 CE"),
  ];

  it("joins a Journey's start and end as written", () => {
    expect(journeyDates("paul", rows)).toBe("c. 49 CE – c. 52 CE");
  });

  it("says a start alone, an end alone, and nothing without Dates", () => {
    expect(journeyDates("exodus", rows)).toBe("1513 BCE");
    expect(journeyDates("wander", rows)).toBe("– 1473 BCE");
    expect(journeyDates("none", rows)).toBe(null);
  });
});

describe("pinOutline", () => {
  it("dashes the pin of a Place whose main site is uncertain, whoever says so", () => {
    expect(pinOutline({ level: "uncertain", by_user: false })).toBe("dashed");
    expect(pinOutline({ level: "uncertain", by_user: true })).toBe("dashed");
  });

  it("draws Likely, Well established and unsaid sites as any other pin", () => {
    expect(pinOutline({ level: "likely", by_user: false })).toBe("solid");
    expect(pinOutline({ level: "well_established", by_user: true })).toBe("solid");
    expect(pinOutline(null)).toBe("solid");
    expect(pinOutline(undefined)).toBe("solid");
  });
});
