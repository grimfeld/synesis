// Which Events a Timeline card on a Dashboard shows (spec #628, ticket #632):
// its own filters, the main Timeline's plus Characters. Nothing chosen shows
// nothing; any one choice is enough, a Period alone too; different kinds must
// all match, several choices of one kind mean any. A Character shows their
// life, their other Dates and every Event that names them, whether or not
// that Event is on everyone's Timeline. What is hidden by hand on the main
// Timeline never reaches a card.
import { describe, expect, it } from "vitest";
import type { BibleDate, DatedProperty, DocSummary, DocType, EventCharacters, EventLink, PlaceTie } from "../api";
import { matchedLanes, type Lane } from "../timeline";
import {
  anyTimelineChosen,
  dashboardTimelineFiltersOf,
  dashboardTimelineMatch,
  NO_DASHBOARD_TIMELINE_FILTERS,
  type DashboardTimelineFilters,
} from "../dashboardTimeline";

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
    lat: null,
    lon: null,
    first_verse: null,
    start: null,
    end: null,
    artifact_kind: null,
  };
}

const year = (y: number): BibleDate => ({ year: y, month: null, day: null, certainty: "exact", last_year: null });
const bce = (n: number) => 1 - n;
const dated = (d: DocSummary, name: string, y: number): DatedProperty => ({ doc: d, name, text: String(y), date: year(y), precision: "year" });

// People.
const david = doc("david", "character"); // 1107–1037 BCE, anointed 1092 BCE
const jonathan = doc("jonathan", "character"); // died 1078 BCE
const jeremiah = doc("jeremiah", "character"); // 650–570 BCE
const job = doc("job", "character"); // no Date
// Places.
const bethlehem = doc("bethlehem", "place");
const jerusalem = doc("jerusalem", "place");
// Events.
const goliath = doc("goliath", "event"); // 1093 BCE, names David only: on his row alone
const covenant = doc("covenant", "event"); // 1080 BCE, names David and Jonathan: on everyone's Timeline
const fall = doc("fall-of-jerusalem", "event"); // 607 BCE, names Jeremiah: on everyone's (overruled)
const flood = doc("flood", "event"); // 2370 BCE, names no one
const temple = doc("temple", "event"); // 1027 BCE, at Jerusalem, names no one
const sufferings = doc("sufferings-of-job", "event"); // 1650 BCE, names Job only

const rows: DatedProperty[] = [
  dated(david, "born", bce(1107)),
  dated(david, "died", bce(1037)),
  dated(david, "anointed", bce(1092)),
  dated(jonathan, "died", bce(1078)),
  dated(jeremiah, "born", bce(650)),
  dated(jeremiah, "died", bce(570)),
  dated(goliath, "start", bce(1093)),
  dated(covenant, "start", bce(1080)),
  dated(fall, "start", bce(607)),
  dated(flood, "start", bce(2370)),
  dated(temple, "start", bce(1027)),
  dated(sufferings, "start", bce(1650)),
];

const links: EventLink[] = [
  { event: goliath.id, subject: david.id, tie: "character" },
  { event: covenant.id, subject: david.id, tie: "character" },
  { event: covenant.id, subject: jonathan.id, tie: "character" },
  { event: fall.id, subject: jeremiah.id, tie: "character" },
  { event: fall.id, subject: jerusalem.id, tie: "place" },
  { event: temple.id, subject: jerusalem.id, tie: "place" },
  { event: sufferings.id, subject: job.id, tie: "character" },
];

const characters: EventCharacters[] = [
  { event: goliath.id, count: 1, characters: [david.id], on_all_timelines: null },
  { event: covenant.id, count: 2, characters: [david.id, jonathan.id], on_all_timelines: null },
  { event: fall.id, count: 1, characters: [jeremiah.id], on_all_timelines: true },
  { event: sufferings.id, count: 1, characters: [job.id], on_all_timelines: null },
];

const placeTies: PlaceTie[] = [
  { character: david, place: bethlehem, kind: "born", event: null, date: null, start: year(bce(1107)), end: year(bce(1107)) },
];

const docs = [david, jonathan, jeremiah, job, bethlehem, jerusalem, goliath, covenant, fall, flood, temple, sufferings];

const tagsByDoc = new Map<string, string[]>([
  [david.id, ["king"]],
  [jeremiah.id, ["prophet"]],
  [fall.id, ["exile"]],
]);

/** The Lanes a card with these filters draws, as the Timeline builds them. */
function lanesOf(part: Partial<DashboardTimelineFilters>): Lane[] {
  const filters = { ...NO_DASHBOARD_TIMELINE_FILTERS, ...part };
  const match = dashboardTimelineMatch({ filters, rows, links, characters, docs, placeTies, members: [], tagsByDoc });
  return matchedLanes({ rows: match.rows, links, characters, docs, eventsTitle: "Events" }, match.filters);
}

/** The Events the card shows, anywhere: on the Events Lane or on a Subject's row. */
const eventsOf = (lanes: Lane[]) =>
  [...new Set(lanes.flatMap((l) => l.marks.filter((m) => m.type === "event").map((m) => m.doc.id)))].sort();
/** The Subjects with a row. */
const subjectsOf = (lanes: Lane[]) => lanes.filter((l) => l.doc != null).map((l) => l.id).sort();
/** The Events on one Subject's row. */
const onRow = (lanes: Lane[], id: string) =>
  (lanes.find((l) => l.id === id)?.marks ?? []).filter((m) => m.type === "event").map((m) => m.doc.id).sort();

describe("a Timeline card's filters", () => {
  it("nothing chosen shows nothing, unlike the main Timeline", () => {
    expect(anyTimelineChosen(NO_DASHBOARD_TIMELINE_FILTERS)).toBe(false);
    expect(lanesOf({})).toEqual([]);
  });

  it("reads its choices whatever a newer app or a hand edit left there", () => {
    expect(dashboardTimelineFiltersOf(undefined)).toEqual(NO_DASHBOARD_TIMELINE_FILTERS);
    expect(
      dashboardTimelineFiltersOf({
        period: { from: -1100, to: "x" },
        places: ["a", 3],
        tags: ["king"],
        kinds: ["event", "nonsense", 2],
        dates: ["born"],
        search: 7,
        characters: ["david"],
        view: { kept: true },
      }),
    ).toEqual({
      period: { from: -1100, to: null },
      places: ["a"],
      tags: ["king"],
      kinds: ["event"],
      dates: ["born"],
      search: "",
      characters: ["david"],
    });
    expect(dashboardTimelineFiltersOf({ period: { from: null, to: null } }).period).toBeNull();
  });
});

describe("a Timeline card's Characters", () => {
  it("a Character shows their life, their other Dates and every Event that names them, on their row or everyone's", () => {
    const lanes = lanesOf({ characters: [david.id] });
    expect(subjectsOf(lanes)).toEqual([david.id]);
    const marks = lanes.find((l) => l.id === david.id)!.marks;
    expect(marks.some((m) => m.to != null && m.type === "character"), "his life, as a bar").toBe(true);
    expect(marks.some((m) => m.name === "anointed"), "his other Dates").toBe(true);
    // Goliath shows on his row alone; the covenant with Jonathan is on everyone's Timeline too.
    expect(onRow(lanes, david.id)).toEqual([covenant.id, goliath.id]);
    expect(eventsOf(lanes)).toEqual([covenant.id, goliath.id]);
    // Jonathan, whom the covenant also names, is no Subject of this card.
    expect(subjectsOf(lanes)).not.toContain(jonathan.id);
  });

  it("a Character with no Date of their own still shows the Events that name them", () => {
    const lanes = lanesOf({ characters: [job.id] });
    expect(subjectsOf(lanes)).toEqual([job.id]);
    expect(onRow(lanes, job.id)).toEqual([sufferings.id]);
  });

  it("several Characters all show", () => {
    const lanes = lanesOf({ characters: [david.id, jeremiah.id] });
    expect(subjectsOf(lanes)).toEqual([david.id, jeremiah.id].sort());
    expect(eventsOf(lanes)).toEqual([covenant.id, fall.id, goliath.id].sort());
  });

  it("with a Period too, only what falls in it shows", () => {
    const lanes = lanesOf({ characters: [david.id, jeremiah.id], period: { from: bce(1095), to: bce(1085) } });
    expect(subjectsOf(lanes)).toEqual([david.id]);
    expect(eventsOf(lanes)).toEqual([goliath.id]);
  });
});

describe("a Timeline card's other filters", () => {
  it("a Period alone is enough: whatever falls in it", () => {
    const lanes = lanesOf({ period: { from: bce(1100), to: bce(1020) } });
    expect(eventsOf(lanes)).toEqual([covenant.id, goliath.id, temple.id].sort());
    expect(subjectsOf(lanes)).toEqual([david.id, jonathan.id]);
  });

  it("a Tag alone is enough, and two Tags mean either", () => {
    expect(subjectsOf(lanesOf({ tags: ["king"] }))).toEqual([david.id]);
    const lanes = lanesOf({ tags: ["king", "exile"] });
    expect(subjectsOf(lanes)).toEqual([david.id]);
    expect(eventsOf(lanes)).toContain(fall.id);
  });

  it("a Place alone is enough: the Events at it", () => {
    expect(eventsOf(lanesOf({ places: [jerusalem.id] }))).toEqual([fall.id, temple.id].sort());
  });

  it("a kind alone is enough, and two kinds mean either", () => {
    const events = lanesOf({ kinds: ["event"] });
    expect(subjectsOf(events)).toEqual([]);
    expect(eventsOf(events)).toEqual([covenant.id, fall.id, flood.id, temple.id]);
    expect(subjectsOf(lanesOf({ kinds: ["character", "place"] }))).toEqual([david.id, jeremiah.id, jonathan.id]);
  });

  it("a Date name alone is enough", () => {
    const lanes = lanesOf({ dates: ["anointed"] });
    expect(subjectsOf(lanes)).toEqual([david.id]);
    expect(lanes.find((l) => l.id === david.id)!.marks.map((m) => m.name)).toEqual(["anointed"]);
  });

  it("a title alone is enough", () => {
    expect(subjectsOf(lanesOf({ search: "JONA" }))).toEqual([jonathan.id]);
    expect(lanesOf({ search: "   " })).toEqual([]);
  });

  it("different kinds must all match", () => {
    // A Character and a Tag he does not carry: nothing.
    expect(lanesOf({ characters: [jeremiah.id], tags: ["king"] })).toEqual([]);
    // A Character and a kind: only his Events, the one naming him alone on his row.
    expect(eventsOf(lanesOf({ characters: [david.id], kinds: ["event"] }))).toEqual([covenant.id, goliath.id]);
    // A Tag and a Period: the Tag's Subjects in the Period only.
    expect(subjectsOf(lanesOf({ tags: ["king", "prophet"], period: { from: bce(700), to: bce(600) } }))).toEqual([jeremiah.id]);
  });

  it("never hides what the main Timeline hides by hand, and draws every Event line as the main one's default", () => {
    const match = dashboardTimelineMatch({
      filters: { ...NO_DASHBOARD_TIMELINE_FILTERS, characters: [david.id] },
      rows,
      links,
      characters,
      docs,
      placeTies,
      members: [],
      tagsByDoc,
    });
    expect(match.filters.hiddenLanes).toEqual([]);
  });
});
