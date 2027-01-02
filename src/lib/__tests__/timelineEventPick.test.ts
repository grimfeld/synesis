// Picking an Event (spec #445): who was alive then, their ages, and how the
// Event pick sits beside a picked Subject.
import { describe, expect, it } from "vitest";
import type { BibleDate, Certainty, DatedProperty, DocSummary, DocType } from "../api";
import { buildLanes, type Lane } from "../timeline";
import { pickedLane, type TimelinePick } from "../timelinePick";
import {
  ageAt,
  aliveAt,
  closeEventPick,
  eventDetails,
  eventNeighbours,
  eventStart,
  pickEvent,
  pickedEventMark,
  viewOnEvent,
} from "../timelineEventPick";

function doc(id: string, type: DocType = "character"): DocSummary {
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
    lat: null,
    lon: null,
    first_verse: null,
    start: null,
    end: null,
    artifact_kind: null,
  };
}

/** A Date in astronomical years (1 BCE is 0), exact unless said otherwise. */
function date(year: number, month: number | null = null, day: number | null = null, certainty: Certainty = "exact"): BibleDate {
  return { year, month, day, certainty, last_year: null };
}

/** One Date Property row, as `api.timeline` returns it. */
function row(d: DocSummary, name: string, at: BibleDate | null): DatedProperty {
  return { doc: d, name, text: at ? String(at.year) : "??", date: at, precision: at?.day ? "day" : at?.month ? "month" : "year" };
}

describe("ageAt", () => {
  it("counts whole years across the era change, with no year 0 to correct for", () => {
    // Born 6 BCE (astronomical -5), the Event in 10 CE: fifteen years.
    expect(ageAt(date(-5, 3, 1), date(10, 6, 1))).toEqual({ age: 15, about: false });
  });

  it("is a year less before the birthday comes round", () => {
    expect(ageAt(date(-5, 6, 10), date(10, 6, 9))).toEqual({ age: 14, about: false });
    expect(ageAt(date(-5, 6, 10), date(10, 6, 10))).toEqual({ age: 15, about: false });
    expect(ageAt(date(-5, 6, 10), date(10, 5, 30))).toEqual({ age: 14, about: false });
  });

  it("says about when either Date is known only to the year", () => {
    expect(ageAt(date(-1106), date(-1076, 3, 1))).toEqual({ age: 30, about: true });
    expect(ageAt(date(-1106, 3, 1), date(-1076))).toEqual({ age: 30, about: true });
  });

  it("says about when the birthday cannot be told from the Dates: the same month, a day missing", () => {
    expect(ageAt(date(10, 4, 14), date(40, 4)).about).toBe(true);
    // Another month settles it, days or no days.
    expect(ageAt(date(10, 4), date(40, 7))).toEqual({ age: 30, about: false });
  });

  it("says about when either Date is approximate or a guess", () => {
    expect(ageAt(date(-5, 3, 1, "approximate"), date(10, 6, 1))).toEqual({ age: 15, about: true });
    expect(ageAt(date(-5, 3, 1), date(10, 6, 1, "guess"))).toEqual({ age: 15, about: true });
    expect(ageAt(date(-5, 3, 1, "guess"), date(10, 6, 1, "approximate")).about).toBe(true);
  });
});

describe("aliveAt", () => {
  const jesus = doc("jesus");
  const john = doc("john");
  const adam = doc("adam");
  const paul = doc("paul");
  const lone = doc("lone");
  const city = doc("jericho", "place");
  const rows: DatedProperty[] = [
    // Born 2 BCE (astronomical -1), died 33 CE.
    row(jesus, "born", date(-1, null, null, "approximate")),
    row(jesus, "died", date(33, 4, 3)),
    // Born 6 BCE, died c. 30 CE.
    row(john, "born", date(-5, null, null, "guess")),
    row(john, "died", date(30, null, null, "approximate")),
    row(adam, "born", date(-3999)),
    row(adam, "died", date(-3069)),
    // Born c. 5 CE, his death never written.
    row(paul, "born", date(5, null, null, "approximate")),
    // A death alone.
    row(lone, "died", date(40)),
    // A Place's Span is no life.
    row(city, "start", date(-2000)),
    row(city, "end", date(1900)),
  ];
  const names = (at: BibleDate) => aliveAt(rows, at).map((a) => a.doc.id);

  it("lists the Characters whose birth-to-death Span holds the moment, whatever its certainty, eldest first", () => {
    expect(names(date(20, 6, 1))).toEqual(["john", "jesus"]);
  });

  it("counts no Character with one Date only, and no Place", () => {
    expect(names(date(20, 6, 1))).not.toContain("paul");
    expect(names(date(40))).not.toContain("lone");
    expect(names(date(0))).not.toContain("jericho");
  });

  it("holds its ends: born or died the moment's year, when the Dates cannot tell them apart", () => {
    // John's death is known to the year 30: an Event in June 30 is within it.
    expect(names(date(30, 6, 1))).toContain("john");
    // Jesus died on 3 April 33: by 4 April he is not.
    expect(names(date(33, 4, 3))).toContain("jesus");
    expect(names(date(33, 4, 4))).not.toContain("jesus");
    expect(names(date(31))).toEqual(["jesus"]);
  });

  it("gives each an age at the moment across the era change, about when a Date is not sure", () => {
    // 1 BCE is astronomical 0: Jesus born 2 BCE is one, John born 6 BCE is five.
    expect(aliveAt(rows, date(0, 6, 1)).map((a) => [a.doc.id, a.age, a.about])).toEqual([
      ["john", 5, true],
      ["jesus", 1, true],
    ]);
  });

  it("leaves out a Date that does not read", () => {
    const broken = [row(jesus, "born", null), row(jesus, "died", date(33))];
    expect(aliveAt(broken, date(20))).toEqual([]);
  });

  it("lists no one when no Span holds the moment", () => {
    expect(names(date(-1500))).toEqual([]);
  });
});

describe("eventStart", () => {
  const ev = doc("exodus", "event");
  it("is the Event's start, whatever comes first in the file", () => {
    const rows = [row(ev, "end", date(-1472)), row(ev, "start", date(-1512, 1, 15))];
    expect(eventStart(rows, "exodus")).toEqual(date(-1512, 1, 15));
  });

  it("is its first Date that reads when it has no start", () => {
    const rows = [row(ev, "start", null), row(ev, "crossing", date(-1512)), row(ev, "other", date(-1400))];
    expect(eventStart(rows, "exodus")).toEqual(date(-1512));
  });

  it("is null for an Event with no Date that reads", () => {
    expect(eventStart([row(ev, "start", null)], "exodus")).toBeNull();
    expect(eventStart([], "exodus")).toBeNull();
  });
});

describe("eventDetails", () => {
  const ev = doc("wedding", "event");
  const cana = doc("cana", "place");
  const jesus = doc("jesus");
  const mary = doc("mary");
  const docs = [ev, cana, jesus, mary];
  it("names the Event's Places and Characters from its links, in their order", () => {
    const links = [
      { event: "wedding", subject: "jesus", tie: "character" as const },
      { event: "other", subject: "cana", tie: "place" as const },
      { event: "wedding", subject: "cana", tie: "place" as const },
      { event: "wedding", subject: "mary", tie: "character" as const },
    ];
    const d = eventDetails("wedding", links, docs);
    expect(d.places.map((p) => p.id)).toEqual(["cana"]);
    expect(d.characters.map((c) => c.id)).toEqual(["jesus", "mary"]);
  });

  it("has nothing to list for an Event naming no one and nowhere", () => {
    expect(eventDetails("wedding", [], docs)).toEqual({ places: [], characters: [] });
  });
});

describe("the Event pick", () => {
  const david = doc("david");
  const saul = doc("saul");
  const anointed = doc("anointed", "event");
  const battle = doc("battle", "event");
  // The anointing names David alone, so it sits on his Lane only (ADR 0028);
  // the battle names both and is on the Events Lane, and on each of theirs.
  const lanes: Lane[] = buildLanes(
    [
      row(david, "born", date(-1106)),
      row(david, "died", date(-1036)),
      row(saul, "born", date(-1120)),
      row(saul, "died", date(-1076)),
      row(anointed, "start", date(-1090)),
      row(battle, "start", date(-1080)),
    ],
    [
      { event: "anointed", subject: "david", tie: "character" },
      { event: "battle", subject: "david", tie: "character" },
      { event: "battle", subject: "saul", tie: "character" },
    ],
    "Events",
    (n) => n,
    {
      characters: [
        { event: "anointed", count: 1, characters: ["david"], on_all_timelines: null },
        { event: "battle", count: 2, characters: ["david", "saul"], on_all_timelines: null },
      ],
      docs: [david, saul, anointed, battle],
    },
  );

  it("finds the picked Event's mark, on the Events Lane or on its one Character's Lane", () => {
    expect(pickedEventMark(lanes, "battle")?.from).toBe(-1080);
    expect(pickedEventMark(lanes, "anointed")?.from).toBe(-1090);
    // Deleted, or its Dates removed: nothing, which closes the pick.
    expect(pickedEventMark(lanes, "gone")).toBeNull();
    expect(pickedEventMark(lanes, "david")).toBeNull();
  });

  it("keeps a picked Subject's Lane open for an Event on it", () => {
    const subject: TimelinePick = { kind: "subject", id: "david" };
    const davidLane = pickedLane(lanes, subject);
    const pick = pickEvent(subject, "battle", davidLane);
    expect(pick).toEqual({ kind: "event", id: "battle", subject: "david" });
    expect(pickedLane(lanes, pick)?.id).toBe("david");
    // Another Event on it keeps it; closing the Event's card goes back to the Subject.
    const next = pickEvent(pick, "anointed", davidLane);
    expect(next).toEqual({ kind: "event", id: "anointed", subject: "david" });
    expect(closeEventPick(next)).toEqual(subject);
  });

  it("closes the Subject's Lane for an Event not on it, and has nothing to go back to", () => {
    const saulLane = pickedLane(lanes, { kind: "subject", id: "saul" });
    const pick = pickEvent({ kind: "subject", id: "saul" }, "anointed", saulLane);
    expect(pick).toEqual({ kind: "event", id: "anointed" });
    expect(pickedLane(lanes, pick)).toBeNull();
    expect(closeEventPick(pick)).toBeNull();
    expect(pickEvent(null, "battle", null)).toEqual({ kind: "event", id: "battle" });
  });
});

describe("Previous and Next", () => {
  const ev = (id: string, title = id) => ({ ...doc(id, "event"), title, label: title });
  const census = ev("census", "Census");
  const birth = ev("birth", "Birth of Jesus");
  const magi = ev("magi", "Visit of the Magi");
  const flight = ev("flight", "Flight to Egypt");
  const herod = ev("herod", "Death of Herod");
  // Three Events on one Date, and one before and one after it.
  const events = (only?: string[]) =>
    buildLanes(
      [
        row(census, "start", date(-7)),
        row(birth, "start", date(-5)),
        row(magi, "start", date(-5)),
        row(flight, "start", date(-5)),
        row(herod, "start", date(-3)),
      ].filter((r) => !only || only.includes(r.doc.id)),
      [],
      "Events",
    ).find((l) => l.id === "events")!.marks;
  const all = events();
  const at = (id: string) => all.find((m) => m.doc.id === id)!;
  const ids = (n: ReturnType<typeof eventNeighbours>) => [n.previous?.doc.id ?? null, n.next?.doc.id ?? null];

  it("steps by Date, Events on the same Date in the order of their titles", () => {
    expect(ids(eventNeighbours(all, at("census")))).toEqual([null, "birth"]);
    expect(ids(eventNeighbours(all, at("birth")))).toEqual(["census", "flight"]);
    expect(ids(eventNeighbours(all, at("flight")))).toEqual(["birth", "magi"]);
    expect(ids(eventNeighbours(all, at("magi")))).toEqual(["flight", "herod"]);
    expect(ids(eventNeighbours(all, at("herod")))).toEqual(["magi", null]);
  });

  it("keeps that order whatever order the marks come in", () => {
    const shuffled = [all[4], all[2], all[0], all[3], all[1]];
    expect(ids(eventNeighbours(shuffled, at("flight")))).toEqual(["birth", "magi"]);
  });

  it("tells two Events with one title and one Date apart by their ids", () => {
    const a = { ...at("magi"), doc: { ...magi, id: "magi-a" } };
    const b = { ...at("magi"), doc: { ...magi, id: "magi-b" } };
    expect(ids(eventNeighbours([b, a], a))).toEqual([null, "magi-b"]);
    expect(ids(eventNeighbours([b, a], b))).toEqual(["magi-a", null]);
  });

  it("has nothing either side of the only Event", () => {
    const one = events(["census"]);
    expect(ids(eventNeighbours(one, one[0]))).toEqual([null, null]);
  });

  it("finds the neighbours of an Event the list leaves out, where it would sit", () => {
    // Filtered off the Events Lane, the picked Event still steps to those around its Date.
    const shown = events(["census", "birth", "herod"]);
    expect(ids(eventNeighbours(shown, at("magi")))).toEqual(["birth", "herod"]);
  });

  it("goes through each Event once, though it has several marks on the list", () => {
    const twice = [...all, { ...at("birth"), key: "birth:other" }];
    expect(ids(eventNeighbours(twice, at("census")))).toEqual([null, "birth"]);
    expect(ids(eventNeighbours(twice, at("flight")))).toEqual(["birth", "magi"]);
  });

  it("skips what is not an Event, on a Subject's Lane", () => {
    const jesus = doc("jesus");
    const lane = buildLanes(
      [row(jesus, "born", date(-5)), row(birth, "start", date(-5)), row(herod, "start", date(-3))],
      [
        { event: "birth", subject: "jesus", tie: "character" },
        { event: "herod", subject: "jesus", tie: "character" },
      ],
      "Events",
    ).find((l) => l.id === "jesus")!.marks;
    const herodMark = lane.find((m) => m.doc.id === "herod")!;
    expect(ids(eventNeighbours(lane, herodMark))).toEqual(["birth", null]);
  });
});

describe("viewOnEvent", () => {
  const mark = (from: number, to: number | null = null) => ({ from, to });

  it("centres the view on an Event's Date and keeps its width", () => {
    expect(viewOnEvent(mark(-5), [-100, 0])).toEqual([-55, 45]);
  });

  it("centres a Span shorter than the view on its middle", () => {
    expect(viewOnEvent(mark(-20, 0), [-100, 0])).toEqual([-60, 40]);
  });

  it("centres an Event dated by a range on the middle of its bar", () => {
    expect(viewOnEvent({ from: -20, to: null, rangeEnd: 0 }, [-100, 0])).toEqual([-60, 40]);
  });

  it("widens the view to a Span longer than it, with room either side", () => {
    const [from, to] = viewOnEvent(mark(-40, 40), [0, 10]);
    expect(from).toBeLessThan(-40);
    expect(to).toBeGreaterThan(40);
  });
});

describe("aliveAt with Dates that are ranges (#659)", () => {
  const range = (year: number, last: number): BibleDate => ({ ...date(year), last_year: last });
  const jesus = doc("jesus");
  const baruch = doc("baruch");
  const simeon = doc("simeon");
  const enoch = doc("enoch");
  const rows: DatedProperty[] = [
    row(jesus, "born", date(-1)),
    row(jesus, "died", date(33)),
    // Born some time in 640–610 BCE (astronomical -639 to -609), died 560 BCE.
    row(baruch, "born", range(-639, -609)),
    row(baruch, "died", date(-559)),
    // Born 60 BCE, died some time in 10–20 CE.
    row(simeon, "born", date(-59)),
    row(simeon, "died", range(10, 20)),
    // Long gone by then, whatever the range.
    row(enoch, "born", range(-3400, -3380)),
    row(enoch, "died", range(-3100, -3050)),
  ];
  const seen = (at: BibleDate) =>
    aliveAt(rows, at).map((a) => ({ id: a.doc.id, perhaps: a.perhaps, age: a.age, oldest: a.oldest }));

  it("lists someone born in a range holding the moment as perhaps, aged up to its far end (the spec's example)", () => {
    // 620 BCE: born 640–610, so perhaps not yet born; at most twenty.
    expect(seen(date(-619))).toEqual([{ id: "baruch", perhaps: true, age: 0, oldest: 20 }]);
  });

  it("lists someone born in a range before the moment as surely alive, with the lowest and highest ages (the spec's example)", () => {
    // 600 BCE: born 640–610, died 560: ten to forty, no perhaps.
    expect(seen(date(-599))).toEqual([{ id: "baruch", perhaps: false, age: 10, oldest: 40 }]);
  });

  it("lists someone whose death is a range holding the moment as perhaps, with a single age", () => {
    expect(seen(date(15))).toEqual([
      { id: "simeon", perhaps: true, age: 74, oldest: 74 },
      { id: "jesus", perhaps: false, age: 16, oldest: 16 },
    ]);
    // Before the range begins, surely alive.
    expect(seen(date(5)).find((a) => a.id === "simeon")).toEqual({ id: "simeon", perhaps: false, age: 64, oldest: 64 });
    // After it ends, not alive.
    expect(seen(date(21)).map((a) => a.id)).toEqual(["jesus"]);
  });

  it("weighs an Event dated by a range against every year in it", () => {
    // 1–10 CE: Jesus and Simeon surely alive throughout, ages over the range.
    expect(seen(range(1, 10))).toEqual([
      { id: "simeon", perhaps: false, age: 60, oldest: 69 },
      { id: "jesus", perhaps: false, age: 2, oldest: 11 },
    ]);
    // 30–40 CE: Jesus died in 33, inside it; Simeon surely gone by 20.
    expect(seen(range(30, 40))).toEqual([{ id: "jesus", perhaps: true, age: 31, oldest: 34 }]);
    // 605–595 BCE against born 640–610: surely born by then, five to forty-five.
    expect(seen(range(-604, -594))).toEqual([{ id: "baruch", perhaps: false, age: 5, oldest: 45 }]);
  });

  it("lists nobody whose ranges cannot reach the moment", () => {
    expect(seen(date(-3000)).map((a) => a.id)).toEqual([]);
    expect(seen(range(-3500, -3401))).toEqual([]);
  });

  it("says nobody without a range is perhaps, and gives their age as before", () => {
    expect(aliveAt(rows, date(25)).find((a) => a.doc.id === "jesus")).toMatchObject({
      perhaps: false,
      age: 26,
      oldest: 26,
      about: true,
    });
  });
});
