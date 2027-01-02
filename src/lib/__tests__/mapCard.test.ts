// A Place's card on the Map (PLAN §48): what it says about the Place, read
// from what the Vault records and from the bundled heights.
import { describe, expect, it } from "vitest";
import type { DatedProperty, DocSummary, DocType, EventLink, Journey, PlaceTie } from "../api";
import { en } from "@/i18n/en";
import { fr } from "@/i18n/fr";
import { kindCatalogue, kindOf } from "../map";
import {
  type PinCardInput,
  CARD_GAP,
  cardContents,
  cardPlace,
  EVENT_MARK_STEP,
  heightLine,
  pinCard,
  scrollToShow,
  tieLine,
  type CardContentsInput,
} from "../mapCard";
import { hubTies } from "../ties";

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
    artifact_kind: null,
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

  it("says how sure the main site is where the Place's page does", () => {
    const card = (site: PinCardInput["site"]) => pinCard({ doc: jerusalem, kind: null, rows: [], site }).certainty;
    const uncertain = { level: "uncertain", by_user: false } as const;
    expect(card({ site_certainty: uncertain, site_settled: false })).toEqual(uncertain);
    // Well established and nothing left to weigh: the page says nothing, nor does the card.
    expect(card({ site_certainty: { level: "well_established", by_user: false }, site_settled: true })).toBeNull();
    // Unless it is the user's own word.
    expect(card({ site_certainty: { level: "well_established", by_user: true }, site_settled: true })).toEqual({
      level: "well_established",
      by_user: true,
    });
    expect(card({ site_certainty: null, site_settled: false })).toBeNull();
    expect(card(undefined)).toBeNull();
  });
});

describe("cardPlace", () => {
  const box = { w: 1000, h: 600 };
  const size = { w: 288, h: 160 };

  it("stands below a pin in the top half, centred on it", () => {
    expect(cardPlace({ x: 500, y: 100 }, box, size)).toMatchObject({ left: 356, top: 116 });
  });

  it("stands above a pin in the bottom half", () => {
    expect(cardPlace({ x: 500, y: 400 }, box, size)).toMatchObject({ left: 356, top: 224 });
  });

  it("is never taller than the room on its pin's side, so a long card never covers its pin", () => {
    const tall = { w: 288, h: 900 };
    // Below a pin at 100: 600 - 116 - 8.
    expect(cardPlace({ x: 500, y: 100 }, box, tall)).toMatchObject({ top: 116, maxHeight: 476 });
    // Above a pin at 400: 400 - 16 - 8, from the Map's top margin.
    expect(cardPlace({ x: 500, y: 400 }, box, tall)).toMatchObject({ top: 8, maxHeight: 376 });
    // A short card is left its own height.
    expect(cardPlace({ x: 500, y: 100 }, box, size).maxHeight).toBe(476);
  });

  it("has the whole Map's height, less its margins, once its pin has left the Map", () => {
    expect(cardPlace({ x: 500, y: -300 }, box, size).maxHeight).toBe(584);
    expect(cardPlace({ x: 500, y: 2000 }, box, size).maxHeight).toBe(584);
  });

  it("above its pin, leaves room for the whole stack of the pin's Event marks", () => {
    // Three marks, 11px apart above the pin: the card ends a gap above the highest.
    const p = cardPlace({ x: 500, y: 400 }, box, size, 3);
    expect(p.top + size.h).toBe(400 - CARD_GAP - 3 * EVENT_MARK_STEP);
    expect(p.maxHeight).toBe(400 - CARD_GAP - 3 * EVENT_MARK_STEP - 8);
    // Below its pin the marks are not in the way.
    expect(cardPlace({ x: 500, y: 100 }, box, size, 3)).toMatchObject({ top: 116 });
  });

  it("goes below its pin when the stack of marks leaves no room above", () => {
    // A pin at 300 on a 600px Map with 20 marks: 300 - 16 - 220 - 8 = 56px above, 276px below.
    expect(cardPlace({ x: 500, y: 300 }, box, size, 20)).toMatchObject({ top: 316, maxHeight: 276 });
    // With room for the card above, it stays there.
    expect(cardPlace({ x: 500, y: 400 }, box, size, 2).top).toBe(400 - CARD_GAP - 2 * EVENT_MARK_STEP - size.h);
  });

  it("stays inside the Map near its edges, and when its pin has left it", () => {
    expect(cardPlace({ x: 10, y: 100 }, box, size).left).toBe(8);
    expect(cardPlace({ x: 990, y: 100 }, box, size).left).toBe(1000 - 288 - 8);
    expect(cardPlace({ x: 500, y: -300 }, box, size).top).toBe(8);
    expect(cardPlace({ x: 500, y: 2000 }, box, size).top).toBe(600 - 160 - 8);
  });
});

// What the card holds (spec #433, ticket #437): only what the Vault records,
// each part left out when it has nothing in it.
function page(id: string, type: DocType, title = id): DocSummary {
  return { ...place(id, null), path: `${id}.md`, title, label: title, type };
}

function when(d: DocSummary, name: string, year: number, text = String(year)): DatedProperty {
  return { doc: d, name, text, date: { year, month: null, day: null, certainty: "exact", last_year: null }, precision: "year" };
}

function tie(character: DocSummary, at: DocSummary, kind: PlaceTie["kind"], extra: Partial<PlaceTie> = {}): PlaceTie {
  return { character, place: at, kind, event: null, date: null, start: null, end: null, ...extra };
}

describe("cardContents", () => {
  const jerusalem = place("jerusalem");
  const bethlehem = place("bethlehem");
  const corinth = place("corinth");
  const judah = place("judah");
  const david = page("david", "character", "David");
  const jesus = page("jesus", "character", "Jesus");
  const paul = page("paul", "character", "Paul");
  const temple = { ...page("temple", "event", "Solomon's temple built"), start: "1034 BCE" };
  const fall = { ...page("fall", "event", "Destruction of Jerusalem"), start: "607 BCE" };
  const pentecost = { ...page("pentecost", "event", "Pentecost 33"), start: "33 CE" };
  const census = page("census", "event", "A census"); // undated
  const birth = { ...page("birth", "event", "Birth of Jesus"), start: "2 BCE" };
  const exodus = page("exodus", "journey", "The Exodus route");
  const second = page("second", "journey", "Paul's second journey");
  const stop = (d: DocSummary | null) => ({ target: d?.title ?? "Nowhere", doc: d, status: "ok" }) as Journey["stops"][number];

  const base: CardContentsInput = {
    id: jerusalem.id,
    ties: [
      tie(david, jerusalem, "places"),
      tie(david, bethlehem, "born", { date: "c. 1107 BCE" }),
      tie(jesus, bethlehem, "born", { date: "2 BCE" }),
      tie(jesus, jerusalem, "died", { date: "33 CE" }),
      tie(jesus, jerusalem, "event", { event: pentecost }),
      tie(paul, corinth, "places"),
    ],
    links: [
      { event: pentecost.id, subject: jerusalem.id, tie: "place" },
      { event: fall.id, subject: jerusalem.id, tie: "place" },
      { event: census.id, subject: jerusalem.id, tie: "place" },
      { event: temple.id, subject: jerusalem.id, tie: "place" },
      { event: birth.id, subject: bethlehem.id, tie: "place" },
      { event: pentecost.id, subject: jesus.id, tie: "character" },
    ] as EventLink[],
    docs: new Map([temple, fall, pentecost, census, birth, jerusalem, bethlehem, corinth, judah].map((d) => [d.id, d])),
    rows: [when(temple, "start", -1033), when(fall, "start", -606), when(pentecost, "start", 33), when(birth, "start", -1)],
    journeys: [
      { doc: exodus, stops: [stop(corinth), stop(null)], characters: [] },
      { doc: second, stops: [stop(corinth), stop(jerusalem), stop(jerusalem)], characters: [] },
    ],
    fact: { doc: jerusalem.id, kind: "settlement", tags: [], books: [10, 40], mentions: 12, site_certainty: null, site_settled: false },
  };
  const titles = (xs: { doc: DocSummary }[]) => xs.map((x) => x.doc.title);

  it("lists the Events there in date order, the undated last, each with its Dates as written", () => {
    const c = cardContents(base);
    expect(titles(c.events)).toEqual(["Solomon's temple built", "Destruction of Jerusalem", "Pentecost 33", "A census"]);
    expect(c.events[0]).toMatchObject({ when: "1034 BCE", at: null });
    expect(c.events[3].when).toBeNull();
    // An Event's start and end together.
    const reign = { ...page("reign", "event", "Reign"), start: "1037 BCE", end: "998 BCE" };
    const r = cardContents({ ...base, docs: new Map([[reign.id, reign]]), links: [{ event: reign.id, subject: jerusalem.id, tie: "place" }] });
    expect(r.events[0].when).toBe("1037 BCE – 998 BCE");
    // An end alone never reads as a start.
    const ended = { ...page("ended", "event", "Ended"), end: "998 BCE" };
    const e = cardContents({ ...base, docs: new Map([[ended.id, ended]]), links: [{ event: ended.id, subject: jerusalem.id, tie: "place" }] });
    expect(e.events[0].when).toBe("– 998 BCE");
  });

  it("lists every Character tied to the Place, by name, with each way the tie holds", () => {
    const c = cardContents(base);
    expect(titles(c.characters)).toEqual(["David", "Jesus"]);
    expect(c.characters[0].ways).toEqual([{ kind: "lived", at: null }]);
    expect(c.characters[1].ways).toEqual([
      { kind: "died", date: "33 CE", at: null },
      { kind: "event", event: pentecost, at: null },
    ]);
  });

  it("counts the documents that mention the Place, and its Books", () => {
    const c = cardContents(base);
    expect(c.mentions).toBe(12);
    expect(c.books).toEqual([10, 40]);
  });

  it("lists the Journeys that stop there, once each", () => {
    expect(cardContents(base).journeys).toEqual([second]);
  });

  it("holds nothing for a Place the Vault says nothing about", () => {
    const c = cardContents({ ...base, id: "nowhere", fact: undefined });
    expect(c).toEqual({ events: [], characters: [], mentions: 0, books: [], journeys: [] });
  });

  it("in a Period, keeps only the Events and Characters the Period keeps", () => {
    const c = cardContents({
      ...base,
      period: { events: new Set([fall.id]), inYears: new Set([fall.id]), characters: new Set([jesus.id]) },
    });
    expect(titles(c.events)).toEqual(["Destruction of Jerusalem"]);
    expect(titles(c.characters)).toEqual(["Jesus"]);
    // The rest is not a matter of years.
    expect(c.mentions).toBe(12);
    expect(c.journeys).toEqual([second]);
  });

  it("in a Period, ties a Character by no Event outside it, and keeps the life ties", () => {
    const period = { events: new Set([fall.id]), inYears: new Set([fall.id]), characters: new Set([jesus.id]) };
    expect(cardContents({ ...base, period }).characters[0].ways).toEqual([{ kind: "died", date: "33 CE", at: null }]);
  });

  it("in a Period, keeps the Event tie of an Event in its years that the shared Tags leave off the list", () => {
    const c = cardContents({
      ...base,
      ties: [tie(jesus, jerusalem, "event", { event: pentecost })],
      period: { events: new Set([fall.id]), inYears: new Set([fall.id, pentecost.id]), characters: new Set([jesus.id]) },
    });
    expect(c.characters[0].ways).toEqual([{ kind: "event", event: pentecost, at: null }]);
  });

  it("in a Period, shows no Event tie outside its years, even a Character's only one", () => {
    // 30-40 CE keeps Paul, whose only tie here is an Event of 49 CE: no tie line.
    const council = { ...page("council", "event", "Council of Jerusalem"), start: "49 CE" };
    const c = cardContents({
      ...base,
      ties: [tie(paul, jerusalem, "event", { event: council })],
      period: { events: new Set([pentecost.id]), inYears: new Set([pentecost.id]), characters: new Set([paul.id]) },
    });
    expect(titles(c.characters)).toEqual(["Paul"]);
    expect(c.characters[0].ways).toEqual([]);
  });

  it("on a region's card, takes in the Places inside its Border, saying where", () => {
    const c = cardContents({
      ...base,
      id: judah.id,
      members: [
        { place: jerusalem.id, region: judah.id },
        { place: bethlehem.id, region: judah.id },
        { place: corinth.id, region: "achaia" },
      ],
      ties: [...base.ties, tie(paul, judah, "places")],
      fact: { doc: judah.id, kind: "region", tags: [], books: [], mentions: 3, site_certainty: null, site_settled: false },
    });
    expect(titles(c.events)).toEqual(["Solomon's temple built", "Destruction of Jerusalem", "Birth of Jesus", "Pentecost 33", "A census"]);
    expect(c.events.find((e) => e.doc.id === birth.id)?.at).toEqual(bethlehem);
    expect(titles(c.characters)).toEqual(["David", "Jesus", "Paul"]);
    expect(c.characters[0].ways).toEqual([
      { kind: "lived", at: jerusalem },
      { kind: "born", date: "c. 1107 BCE", at: bethlehem },
    ]);
    // Paul names Judah itself, not Corinth, which lies in another region.
    expect(c.characters[2].ways).toEqual([{ kind: "lived", at: null }]);
    expect(c.journeys).toEqual([second]);
    expect(c.mentions).toBe(3);
  });

  // One merge of a Character's ties (`hubTies`): the card lists what the
  // Place's Hub lists, in the same order, and only the Period takes any out.
  it("ties each Character by the same ways, in the same order, as the Place's Hub", () => {
    const ties = [
      tie(jesus, jerusalem, "event", { event: pentecost }),
      tie(jesus, jerusalem, "died", { date: "33 CE" }),
      tie(jesus, jerusalem, "places"),
      tie(jesus, jerusalem, "places"),
      tie(jesus, jerusalem, "event", { event: fall }),
      tie(jesus, jerusalem, "event", { event: pentecost }),
    ];
    const [hub] = hubTies(ties, jerusalem.id);
    const [row] = cardContents({ ...base, ties }).characters;
    expect(row.ways).toEqual(hub.ways);
    expect(row.ways).toEqual([
      { kind: "lived", at: null },
      { kind: "died", date: "33 CE", at: null },
      { kind: "event", event: pentecost, at: null },
      { kind: "event", event: fall, at: null },
    ]);
  });

  it("keeps a second birth or death the Hub keeps", () => {
    // Two `born` Dates, as written: the Hub lists both, and so does the card.
    const ties = [tie(jesus, jerusalem, "born", { date: "2 BCE" }), tie(jesus, jerusalem, "born", { date: "2 BCE" })];
    expect(hubTies(ties, jerusalem.id)[0].life).toHaveLength(2);
    expect(cardContents({ ...base, ties }).characters[0].ways).toEqual([
      { kind: "born", date: "2 BCE", at: null },
      { kind: "born", date: "2 BCE", at: null },
    ]);
  });
});

describe("tieLine", () => {
  const bethlehem = place("bethlehem");
  it("says how a Character is tied to the card's Place, and when", () => {
    const w = en.map_card_tie;
    expect(tieLine({ kind: "lived", at: null }, w)).toBe("Lived here");
    expect(tieLine({ kind: "born", date: "c. 1107 BCE", at: null }, w)).toBe("Born here · c. 1107 BCE");
    expect(tieLine({ kind: "died", date: "33 CE", at: null }, w)).toBe("Died here · 33 CE");
    expect(tieLine({ kind: "born", date: null, at: null }, w)).toBe("Born here");
  });

  it("names the Place inside a region's Border the tie is at", () => {
    const w = en.map_card_tie;
    expect(tieLine({ kind: "lived", at: bethlehem }, w)).toBe("Lived in Bethlehem");
    expect(tieLine({ kind: "born", date: "2 BCE", at: bethlehem }, w)).toBe("Born in Bethlehem · 2 BCE");
    expect(tieLine({ kind: "died", date: null, at: bethlehem }, w)).toBe("Died in Bethlehem");
  });

  it("says it in French too", () => {
    const w = fr.map_card_tie;
    expect(tieLine({ kind: "lived", at: null }, w)).toBe("A vécu ici");
    expect(tieLine({ kind: "born", date: "2 BCE", at: bethlehem }, w)).toBe("Naissance à Bethlehem · 2 BCE");
    expect(tieLine({ kind: "died", date: null, at: null }, w)).toBe("Décès ici");
  });
});

// An Event mark's click opens its Place's card scrolled to that Event (#438):
// the card's own scroll, never the Map's or the page's.
describe("scrollToShow", () => {
  const view = { top: 100, height: 200 };
  it("keeps the scroll when the row is in view", () => {
    expect(scrollToShow(view, { top: 150, height: 30 })).toBe(100);
    expect(scrollToShow(view, { top: 100, height: 200 })).toBe(100);
  });
  it("scrolls down just far enough to show a row below", () => {
    expect(scrollToShow(view, { top: 320, height: 30 })).toBe(150);
  });
  it("scrolls up to a row above", () => {
    expect(scrollToShow(view, { top: 40, height: 30 })).toBe(40);
  });
  it("shows the top of a row taller than the view", () => {
    expect(scrollToShow(view, { top: 400, height: 500 })).toBe(400);
  });
});
