// Following a Journey on the Map (spec #544): the steps the follow panel goes
// through, and the keys that move it.
import { describe, expect, it } from "vitest";
import type { BibleDate, DatedProperty, DocSummary, DocType, EventLink, PlaceTie } from "../api";
import { en } from "@/i18n/en";
import { characterSteps, distanceKm, distanceText, distanceUnitOf, heightDifference, inUnit, journeySteps, stepAfterKey, stepEvents, stepLegs } from "../mapFollow";

const stop = (
  target: string,
  status: "ok" | "no_coords" | "unresolved" | "not_a_place",
  doc: { id: string; title: string; lat: number | null; lon: number | null } | null,
) => ({ target, status, doc });

// Paul's second missionary journey as the demo Vault writes it: out from
// Antioch and back to it, Troas with no coordinates.
const PAUL = [
  stop("Antioch", "ok", { id: "a", title: "Antioch", lat: 36.2, lon: 36.16 }),
  stop("Troas", "no_coords", { id: "t", title: "Troas", lat: null, lon: null }),
  stop("Corinth", "ok", { id: "c", title: "Corinth", lat: 37.9, lon: 22.9 }),
  stop("Lystra", "unresolved", null),
  stop("Antioch", "ok", { id: "a", title: "Antioch", lat: 36.2, lon: 36.16 }),
];

describe("journeySteps", () => {
  it("is every Stop in travel order, numbered from 1", () => {
    expect(journeySteps(PAUL).map((s) => [s.n, s.title])).toEqual([
      [1, "Antioch"],
      [2, "Troas"],
      [3, "Corinth"],
      [4, "Lystra"],
      [5, "Antioch"],
    ]);
  });

  it("makes a Place visited twice two Steps, each with its own key and number", () => {
    const steps = journeySteps(PAUL).filter((s) => s.place === "a");
    expect(steps.map((s) => s.n)).toEqual([1, 5]);
    expect(steps[0].key).not.toEqual(steps[1].key);
  });

  it("keeps a Stop with no position, with no point to go to and why", () => {
    const [, troas, , lystra] = journeySteps(PAUL);
    expect(troas).toMatchObject({ place: "t", at: null, status: "no_coords" });
    // Named as written when no page answers the link.
    expect(lystra).toMatchObject({ place: null, title: "Lystra", at: null, status: "unresolved" });
  });

  it("gives a drawable Stop its position", () => {
    expect(journeySteps(PAUL)[2].at).toEqual([37.9, 22.9]);
  });

  it("is empty for a Journey with no Stops", () => {
    expect(journeySteps([])).toEqual([]);
  });
});

describe("stepAfterKey", () => {
  it("goes back with Left and Up, on with Right and Down", () => {
    expect(stepAfterKey("ArrowLeft", 2, 5)).toBe(1);
    expect(stepAfterKey("ArrowUp", 2, 5)).toBe(1);
    expect(stepAfterKey("ArrowRight", 2, 5)).toBe(3);
    expect(stepAfterKey("ArrowDown", 2, 5)).toBe(3);
  });

  it("goes nowhere before the first or past the last", () => {
    expect(stepAfterKey("ArrowLeft", 0, 5)).toBeNull();
    expect(stepAfterKey("ArrowRight", 4, 5)).toBeNull();
  });

  it("goes to the first with Home and the last with End", () => {
    expect(stepAfterKey("Home", 3, 5)).toBe(0);
    expect(stepAfterKey("End", 1, 5)).toBe(4);
    expect(stepAfterKey("Home", 0, 5)).toBeNull();
  });

  it("ignores other keys", () => {
    expect(stepAfterKey("Enter", 2, 5)).toBeNull();
  });
});

describe("distanceKm", () => {
  it("is the straight line over the Earth, London to Paris about 344 km", () => {
    expect(distanceKm([51.5074, -0.1278], [48.8566, 2.3522])).toBeCloseTo(343.6, 0);
  });

  it("is about 111 km for a degree of latitude, and 0 to the same point", () => {
    expect(distanceKm([10, 20], [11, 20])).toBeCloseTo(111.19, 1);
    expect(distanceKm([36.2, 36.16], [36.2, 36.16])).toBe(0);
  });
});

describe("inUnit", () => {
  it("keeps kilometres, and counts a mile as 1.609344 km", () => {
    expect(inUnit(100, "kilometres")).toBe(100);
    expect(inUnit(1.609344, "miles")).toBeCloseTo(1, 9);
  });
});

describe("distanceText", () => {
  it("says the amount in the unit chosen", () => {
    const num = (n: number) => String(n);
    expect(distanceText(en, num, 344, "kilometres")).toBe("344 km");
    expect(distanceText(en, num, 2.1, "miles")).toBe("2.1 mi");
  });
});

describe("heightDifference", () => {
  it("is null when a height is not known", () => {
    expect(heightDifference(null)).toBeNull();
  });

  it("rounds as the card rounds a height: to ten metres, to the metre on low ground", () => {
    expect(heightDifference(1012)).toEqual({ way: "higher", metres: 1010 });
    expect(heightDifference(-1012)).toEqual({ way: "lower", metres: 1010 });
    expect(heightDifference(42.4)).toEqual({ way: "higher", metres: 42 });
  });

  it("is level when it rounds to nothing", () => {
    expect(heightDifference(0.2)).toEqual({ way: "level", metres: 0 });
    expect(heightDifference(-0.4)).toEqual({ way: "level", metres: 0 });
  });
});

describe("distanceUnitOf", () => {
  it("is miles once chosen, else kilometres, whatever an older or later file says", () => {
    expect(distanceUnitOf("miles")).toBe("miles");
    expect(distanceUnitOf("kilometres")).toBe("kilometres");
    expect(distanceUnitOf(undefined)).toBe("kilometres");
    expect(distanceUnitOf("leagues")).toBe("kilometres");
  });
});

describe("stepLegs", () => {
  it("has no distance before the first Stop, and one from the Stop before after it", () => {
    const steps = journeySteps([PAUL[0], PAUL[2], PAUL[4]]);
    const legs = stepLegs(steps, [null, null, null]);
    expect(legs[0]).toBeNull();
    expect(legs[1]).toMatchObject({ from: 0, past: false });
    expect(legs[1]!.km).toBeCloseTo(distanceKm([36.2, 36.16], [37.9, 22.9]), 6);
    expect(legs[2]).toMatchObject({ from: 1, past: false });
  });

  it("gives a Stop with no position no distance, and counts the next from the last Stop that has one", () => {
    const legs = stepLegs(journeySteps(PAUL), [0, null, 0, null, 0]);
    expect(legs[1]).toBeNull();
    // Corinth, after Troas: from Antioch, and it says it passed a Stop.
    expect(legs[2]).toMatchObject({ from: 0, past: true });
    expect(legs[3]).toBeNull();
    expect(legs[4]).toMatchObject({ from: 2, past: true });
  });

  it("has no distance until a Stop has a position", () => {
    const steps = journeySteps([PAUL[1], PAUL[3], PAUL[0]]);
    expect(stepLegs(steps, [null, null, null])).toEqual([null, null, null]);
  });

  it("climbs or descends by the heights of the two Stops, in metres", () => {
    const steps = journeySteps([PAUL[0], PAUL[2], PAUL[4]]);
    const legs = stepLegs(steps, [80, 754.4, 80]);
    expect(legs[1]!.climb).toBeCloseTo(674.4, 6);
    expect(legs[2]!.climb).toBeCloseTo(-674.4, 6);
  });

  it("has no climb where a height is not known", () => {
    const steps = journeySteps([PAUL[0], PAUL[2]]);
    expect(stepLegs(steps, [80, null])[1]!.climb).toBeNull();
    expect(stepLegs(steps, [])[1]!.climb).toBeNull();
  });
});

const doc = (id: string, type: DocType, title = id): DocSummary => ({
  id,
  path: `${id}.md`,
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
const date = (d: DocSummary, name: string, year: number, month: number | null = null): DatedProperty => ({
  doc: d,
  name,
  text: `${year} CE`,
  date: { year, month, day: null, certainty: "exact", last_year: null },
  precision: month ? "month" : "year",
});

describe("stepEvents", () => {
  // Paul's second missionary journey, 49 to 52 CE, naming Paul.
  const journey = doc("j", "journey");
  const inCorinth = doc("inCorinth", "event", "Paul in Corinth");
  const gallio = doc("gallio", "event", "Gallio proconsul");
  const earthquake = doc("quake", "event", "An earthquake");
  const later = doc("later", "event", "Paul back in Corinth");
  const undated = doc("undated", "event", "A letter");
  const council = doc("council", "event", "Council");
  const docs = new Map([journey, inCorinth, gallio, earthquake, later, undated, council].map((d) => [d.id, d]));
  const rows: DatedProperty[] = [
    date(journey, "start", 49),
    date(journey, "end", 52),
    date(gallio, "start", 51),
    date(inCorinth, "start", 50),
    date(inCorinth, "end", 52),
    date(earthquake, "start", 60),
    date(later, "start", 57),
    // In the last year, late in it: the Journey's "52 CE" is the whole year.
    date(council, "start", 52, 10),
  ];
  const at = (event: string, subject: string): EventLink => ({ event, subject, tie: "place" });
  const naming = (event: string, subject: string): EventLink => ({ event, subject, tie: "character" });
  const links: EventLink[] = [
    at("gallio", "corinth"),
    at("inCorinth", "corinth"),
    naming("inCorinth", "paul"),
    at("quake", "corinth"),
    at("later", "corinth"),
    naming("later", "paul"),
    at("undated", "corinth"),
    naming("undated", "paul"),
    at("council", "jerusalem"),
    // A Character tie is not a Place.
    naming("gallio", "corinth-as-character"),
  ];
  const titles = (m: ReturnType<typeof stepEvents>, place: string) => (m.get(place) ?? []).map((e) => e.doc.title);

  it("keeps the Events at the Place in the Journey's Dates or naming its Characters, those naming them first", () => {
    const m = stepEvents({ journey: "j", characters: ["paul"], links, rows, docs });
    // Naming Paul first (in date order, the undated last), then the others of its years.
    expect(titles(m, "corinth")).toEqual(["Paul in Corinth", "Paul back in Corinth", "A letter", "Gallio proconsul"]);
    expect(m.get("corinth")!.map((e) => e.names)).toEqual([true, true, true, false]);
  });

  it("counts an Event in the Journey's last year, late in that year", () => {
    const m = stepEvents({ journey: "j", characters: ["paul"], links, rows, docs });
    expect(titles(m, "jerusalem")).toEqual(["Council"]);
  });

  it("keeps only the Events naming its Characters when the Journey has no Dates", () => {
    const m = stepEvents({ journey: "j", characters: ["paul"], links, rows: rows.filter((r) => r.doc.id !== "j"), docs });
    expect(titles(m, "corinth")).toEqual(["Paul in Corinth", "Paul back in Corinth", "A letter"]);
  });

  it("keeps only the Events of its years when it names no Character", () => {
    const m = stepEvents({ journey: "j", characters: [], links, rows, docs });
    expect(titles(m, "corinth")).toEqual(["Paul in Corinth", "Gallio proconsul"]);
  });

  it("has nothing for a Place with no Event", () => {
    const m = stepEvents({ journey: "j", characters: ["paul"], links, rows, docs });
    expect(m.get("antioch")).toBeUndefined();
  });
});

// A Character's story on the Map (spec #545): where they were born, their
// Events with a Place, where they died, in date order; undated Events last;
// the Places of their whole life apart.
describe("characterSteps", () => {
  const who = doc("jesus", "character", "Jesus");
  const at = (id: string, title: string, lat: number | null = 31, lon: number | null = 35) => ({
    ...doc(id, "place", title),
    lat,
    lon,
  });
  const when = (year: number, certainty: "exact" | "approximate" | "guess" = "exact", month: number | null = null) => ({
    year,
    month,
    day: null,
    certainty,
    last_year: null,
  });
  const event = (id: string, title: string, start: string | null = null) => ({ ...doc(id, "event", title), start });
  const tie = (
    kind: PlaceTie["kind"],
    place: DocSummary,
    o: { event?: DocSummary; date?: string; start?: BibleDate; end?: BibleDate } = {},
  ): PlaceTie => ({
    character: who,
    place,
    kind,
    event: o.event ?? null,
    date: o.date ?? null,
    start: o.start ?? null,
    end: o.end ?? null,
  });
  const BETHLEHEM = at("b", "Bethlehem");
  const JORDAN = at("j", "Jordan");
  const JERUSALEM = at("jr", "Jerusalem");
  const EMMAUS = at("e", "Emmaus");
  const NAZARETH = at("n", "Nazareth", null, null);

  it("is the birth, the Events with a Place and the death, in date order, whatever order they come in", () => {
    const steps = characterSteps(
      [
        tie("died", JERUSALEM, { date: "33 CE", start: when(33) }),
        tie("event", JORDAN, { event: event("bap", "Baptism", "29 CE"), start: when(29) }),
        tie("born", BETHLEHEM, { date: "2 BCE", start: when(-1) }),
      ],
      "jesus",
    );
    expect(steps.map((s) => [s.n, s.title, s.ties?.[0].kind, s.ties?.[0].when])).toEqual([
      [1, "Bethlehem", "born", "2 BCE"],
      [2, "Jordan", "event", "29 CE"],
      [3, "Jerusalem", "died", "33 CE"],
    ]);
    expect(steps[1].ties?.[0].event).toEqual({ id: "bap", title: "Baptism" });
    expect(steps[0]).toMatchObject({ place: "b", at: [31, 35], status: "ok" });
  });

  it("puts a guessed or approximate birth or death in its place by its year, as the Timeline does", () => {
    const steps = characterSteps(
      [
        tie("event", JORDAN, { event: event("bap", "Baptism"), start: when(29) }),
        tie("born", BETHLEHEM, { date: "c. 40 CE", start: when(40, "approximate") }),
        tie("died", JERUSALEM, { date: "20 CE?", start: when(20, "guess") }),
      ],
      "jesus",
    );
    expect(steps.map((s) => s.title)).toEqual(["Jerusalem", "Jordan", "Bethlehem"]);
  });

  it("puts a birth before and a death after the Events of the same year, and sorts an Event with only an end by it", () => {
    const steps = characterSteps(
      [
        tie("died", JERUSALEM, { start: when(33) }),
        tie("event", EMMAUS, { event: event("x", "Ending"), end: when(33) }),
        tie("event", JORDAN, { event: event("y", "Late"), start: when(33) }),
        tie("born", BETHLEHEM, { start: when(33) }),
      ],
      "jesus",
    );
    expect(steps.map((s) => s.title)).toEqual(["Bethlehem", "Emmaus", "Jordan", "Jerusalem"]);
  });

  it("puts Events with no Date last, marked, and a birth or death with no Date first or after the dated", () => {
    const steps = characterSteps(
      [
        tie("event", EMMAUS, { event: event("emm", "Road to Emmaus") }),
        tie("died", JERUSALEM),
        tie("event", JORDAN, { event: event("bap", "Baptism"), start: when(29) }),
        tie("born", BETHLEHEM),
      ],
      "jesus",
    );
    expect(steps.map((s) => [s.title, s.mark ?? null])).toEqual([
      ["Bethlehem", null],
      ["Jordan", null],
      ["Jerusalem", null],
      ["Emmaus", "undated"],
    ]);
  });

  it("lists the Places of their whole life apart, after the rest, marked, in the order written", () => {
    const steps = characterSteps(
      [
        tie("places", NAZARETH),
        tie("places", JORDAN),
        tie("event", EMMAUS, { event: event("emm", "Road to Emmaus") }),
        tie("born", BETHLEHEM, { start: when(-1) }),
      ],
      "jesus",
    );
    expect(steps.map((s) => [s.n, s.title, s.mark ?? null])).toEqual([
      [1, "Bethlehem", null],
      [2, "Emmaus", "undated"],
      [3, "Nazareth", "lifelong"],
      [4, "Jordan", "lifelong"],
    ]);
    // Nazareth has no position: listed, not drawn, and said why.
    expect(steps[2]).toMatchObject({ at: null, status: "no_coords" });
  });

  it("lists only undated Events or Places of their whole life when that is all there is", () => {
    const steps = characterSteps([tie("places", JORDAN), tie("event", EMMAUS, { event: event("emm", "Road") })], "jesus");
    expect(steps.map((s) => s.mark)).toEqual(["undated", "lifelong"]);
  });

  it("makes one step of a death and an Event at the same Place one after the other, saying both", () => {
    const steps = characterSteps(
      [
        tie("died", JERUSALEM, { date: "33 CE", start: when(33) }),
        tie("event", JERUSALEM, { event: event("d", "Death of Jesus", "33 CE"), start: when(33) }),
        tie("born", BETHLEHEM, { start: when(-1) }),
      ],
      "jesus",
    );
    expect(steps.map((s) => [s.n, s.title])).toEqual([
      [1, "Bethlehem"],
      [2, "Jerusalem"],
    ]);
    expect(steps[1].ties?.map((t) => [t.kind, t.event?.title ?? null, t.when])).toEqual([
      ["event", "Death of Jesus", "33 CE"],
      ["died", null, "33 CE"],
    ]);
  });

  it("keeps each step's key unique, a Place reached twice two steps", () => {
    const steps = characterSteps(
      [
        tie("born", JERUSALEM, { start: when(-1) }),
        tie("event", JORDAN, { event: event("bap", "Baptism"), start: when(29) }),
        tie("died", JERUSALEM, { start: when(33) }),
      ],
      "jesus",
    );
    expect(steps).toHaveLength(3);
    expect(steps[0].key).not.toEqual(steps[2].key);
  });

  it("leaves out the ties of other Characters, and is empty with nothing to show", () => {
    const other: PlaceTie = { ...tie("born", BETHLEHEM), character: doc("david", "character") };
    expect(characterSteps([other], "jesus")).toEqual([]);
    expect(characterSteps([], "jesus")).toEqual([]);
  });
});
