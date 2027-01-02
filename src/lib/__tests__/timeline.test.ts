// Timeline geometry (PLAN §16): Lanes, year projection, extent.
import { describe, expect, it } from "vitest";
import type {
  BibleDate,
  Certainty,
  DatedProperty,
  DocSummary,
  DocType,
  EventCharacters,
  EventLink,
} from "../api";
import {
  activeCount,
  buildLanes,
  clearFilters,
  hiddenLaneList,
  hiddenMatches,
  markTitle,
  matchedLanes,
  cullToView,
  emphasizedLines,
  eventLines,
  extentOf,
  filterRows,
  formatYear,
  NO_FILTERS,
  niceStep,
  yearTicks,
  TIMELINE_LIMITS,
  MIN_VIEW_YEARS,
  clampView,
  zoomAround,
  panView,
  vaultExtent,
  openingView,
  outsideLimits,
  drawableLanes,
  NO_HISTORY,
  recordView,
  goBack,
  canGoBack,
  HISTORY_MAX,
  TICK_LABEL_PX,
  placeMarks,
  resolveLabels,
  runsOnAttr,
  showsForEveryone,
  spanFade,
  yearOf,
  type Mark,
  type Placed,
} from "../timeline";
import { filterByPeriod, itemsOf, NO_PERIOD_FILTER, tiesOf } from "../period";

const ERAS = { bce: "BCE", ce: "CE" };

function doc(id: string, title: string, type: DocType = "character"): DocSummary {
  return {
    id,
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
  };
}

function date(
  year: number,
  certainty: Certainty = "exact",
  month: number | null = null,
  day: number | null = null,
): BibleDate {
  return { year, month, day, certainty, last_year: null };
}

function dated(
  d: DocSummary,
  name: string,
  year: number | null,
  certainty: Certainty = "exact",
): DatedProperty {
  return {
    doc: d,
    name,
    text: year === null ? "sometime" : `${Math.abs(year)}`,
    date: year === null ? null : date(year, certainty),
    precision: year === null ? null : "year",
  };
}

describe("yearOf", () => {
  it("reads a bare year, and 0 as 1 BCE", () => {
    expect(yearOf(date(-1513))).to.equal(-1513);
    expect(yearOf(date(0))).to.equal(0);
  });

  it("places months and days inside the year", () => {
    expect(yearOf({ year: 33, month: 1, day: 1, certainty: "exact", last_year: null })).to.equal(33);
    expect(yearOf({ year: 33, month: 7, day: null, certainty: "exact", last_year: null })).to.be.closeTo(33.5, 0.01);
    // 14 Nisan 33 CE: part-way through the year, but still inside it.
    const nisan = yearOf({ year: 33, month: 1, day: 14, certainty: "exact", last_year: null });
    expect(nisan).to.be.greaterThan(33);
    expect(nisan).to.be.lessThan(34);
  });
});

describe("formatYear", () => {
  it("says years the way a reader would", () => {
    expect(formatYear(33, ERAS)).to.equal("33 CE");
    expect(formatYear(-1512, ERAS)).to.equal("1513 BCE");
    // Astronomical 0 is 1 BCE; there is no year zero in the text.
    expect(formatYear(0, ERAS)).to.equal("1 BCE");
    expect(formatYear(32.7, ERAS)).to.equal("33 CE");
  });
});

describe("niceStep", () => {
  it("keeps at least five ticks across the span", () => {
    expect(niceStep(60000)).to.equal(10000);
    // 40000 / 10000 is only four ticks, so it drops to the next step down.
    expect(niceStep(40000)).to.equal(5000);
    expect(niceStep(600)).to.equal(100);
    expect(niceStep(3)).to.equal(1);
  });

  it("thins the ticks until their labels fit a narrow plot", () => {
    // 5000 years on a 250px phone plot: two labels fit, not five.
    const step = niceStep(5000, 250);
    expect(Math.floor(5000 / step) + 1).to.be.at.most(Math.floor(250 / TICK_LABEL_PX));
    // A desktop plot keeps the five-tick step.
    expect(niceStep(5000, 1200)).to.equal(1000);
  });
});

describe("yearTicks", () => {
  const labels = (from: number, to: number, plotW = 1200) =>
    yearTicks(from, to, plotW).map((y) => formatYear(y, ERAS));

  it("lands on round years as people say them, on both sides of the era change", () => {
    // 4000 BCE is astronomical -3999: a tick at -4000 would read 4001 BCE.
    expect(labels(-4200, 700)).to.deep.equal([
      "4000 BCE",
      "3500 BCE",
      "3000 BCE",
      "2500 BCE",
      "2000 BCE",
      "1500 BCE",
      "1000 BCE",
      "500 BCE",
      "1 CE",
      "500 CE",
    ]);
  });

  it("marks the era change with 1 CE and never writes a year 0", () => {
    expect(labels(-1100, 1100)).to.include("1 CE");
    // A step of 20: 20 BCE is the first round year before the change, 20 CE after it.
    expect(labels(-60, 60)).to.deep.equal([
      "60 BCE",
      "40 BCE",
      "20 BCE",
      "1 CE",
      "20 CE",
      "40 CE",
      "60 CE",
    ]);
  });

  it("leaves out a round year too close to 1 CE for its label to fit", () => {
    // Steps of two: 2 CE sits one year from 1 CE, half a step.
    const got = labels(-9, 9);
    expect(got).to.include("1 CE");
    expect(got).not.to.include("2 CE");
    expect(got).to.include("4 CE");
  });

  it("counts every year at a step of one, 1 BCE then 1 CE", () => {
    expect(labels(-1.5, 3)).to.deep.equal(["2 BCE", "1 BCE", "1 CE", "2 CE", "3 CE"]);
  });

  it("keeps every tick inside the view", () => {
    for (const y of yearTicks(-1234.5, 567.8, 900)) {
      expect(y).to.be.at.least(-1234.5);
      expect(y).to.be.at.most(567.8);
    }
  });
});

describe("the drawing limits", () => {
  it("run from 5000 BCE to 2500 CE", () => {
    const [lo, hi] = TIMELINE_LIMITS;
    expect(formatYear(lo, ERAS)).to.equal("5000 BCE");
    expect(formatYear(hi, ERAS)).to.equal("2500 CE");
    expect(MIN_VIEW_YEARS).to.equal(1);
  });

  it("keep a view inside them, sliding it back rather than shrinking it", () => {
    expect(clampView([-6000, -5000])).to.deep.equal([-4999, -3999]);
    expect(clampView([2000, 3000])).to.deep.equal([1500, 2500]);
    expect(clampView([-1000, 0])).to.deep.equal([-1000, 0]);
  });

  it("never let a view be wider than they are, or narrower than one year", () => {
    expect(clampView([-20000, 20000])).to.deep.equal([-4999, 2500]);
    const [a, b] = clampView([33.4, 33.5]);
    expect(b - a).to.be.closeTo(1, 1e-9);
    expect((a + b) / 2).to.be.closeTo(33.45, 1e-9);
  });
});

describe("zoomAround", () => {
  /** Where `year` sits across the view, 0 at its left edge and 1 at its right. */
  const at = (v: [number, number], year: number) => (year - v[0]) / (v[1] - v[0]);

  it("keeps the year it zooms around in place", () => {
    const view: [number, number] = [-2000, 0];
    const z = zoomAround(view, 0.5, -1500);
    expect(z[1] - z[0]).to.be.closeTo(1000, 1e-9);
    expect(at(z, -1500)).to.be.closeTo(at(view, -1500), 1e-9);
  });

  it("zooms around the centre when no year is given", () => {
    expect(zoomAround([-2000, 0], 2)).to.deep.equal([-3000, 1000]);
  });

  it("stops at one year across, and at the limits", () => {
    const close = zoomAround([30, 40], 0.0001, 33);
    expect(close[1] - close[0]).to.be.closeTo(1, 1e-9);
    expect(zoomAround([-2000, 0], 100, -1000)).to.deep.equal([...TIMELINE_LIMITS]);
    // Zooming out near a limit slides the view in rather than past it.
    const edge = zoomAround([-4999, -3999], 2, -4999);
    expect(edge).to.deep.equal([-4999, -2999]);
  });
});

describe("panView", () => {
  it("moves the view by years without resizing it, and stops at a limit", () => {
    expect(panView([-1000, 0], 250)).to.deep.equal([-750, 250]);
    expect(panView([-1000, 0], 10000)).to.deep.equal([1500, 2500]);
    expect(panView([-1000, 0], -10000)).to.deep.equal([-4999, -3999]);
  });
});

describe("the view history (Back)", () => {
  /** The Vault extent Fit all shows. */
  const EXTENT: [number, number] = [-2100, 100];
  /** Back all the way: each view returned to, latest first. */
  const backs = (h: ReturnType<typeof recordView>) => {
    const out: (readonly number[] | null)[] = [];
    for (let b = goBack(h); b; b = goBack(b.history)) out.push(b.view);
    return out;
  };

  it("returns to Fit all itself, which then follows the Vault extent", () => {
    // Zoom in from Fit all, then Back: null, not a copy of the extent.
    const h = recordView(NO_HISTORY, null, [-1500, -500], EXTENT);
    expect(backs(h)).to.deep.equal([null]);
  });

  it("records no step between Fit all and a view showing the extent", () => {
    let h = recordView(NO_HISTORY, null, [...EXTENT], EXTENT);
    h = recordView(h, [...EXTENT], null, EXTENT);
    h = recordView(h, null, null, EXTENT);
    expect(canGoBack(h)).to.equal(false);
  });

  it("is empty to start with, and Back then gives nothing", () => {
    expect(canGoBack(NO_HISTORY)).to.equal(false);
    expect(goBack(NO_HISTORY)).to.equal(null);
  });

  it("goes back to the view before each move, latest first", () => {
    let h = recordView(NO_HISTORY, [-2000, 0], [-1000, 0], EXTENT);
    h = recordView(h, [-1000, 0], [-500, 0], EXTENT);
    expect(canGoBack(h)).to.equal(true);
    const one = goBack(h)!;
    expect(one.view).to.deep.equal([-1000, 0]);
    const two = goBack(one.history)!;
    expect(two.view).to.deep.equal([-2000, 0]);
    expect(canGoBack(two.history)).to.equal(false);
  });

  it("makes one continuous gesture one step", () => {
    // A drag: the first move records where it started, the rest are the same gesture.
    let h = recordView(NO_HISTORY, [-2000, 0], [-1990, 10], EXTENT, "drag-1");
    h = recordView(h, [-1990, 10], [-1980, 20], EXTENT, "drag-1");
    h = recordView(h, [-1980, 20], [-1970, 30], EXTENT, "drag-1");
    expect(goBack(h)).to.deep.equal({ history: NO_HISTORY, view: [-2000, 0] });
  });

  it("starts a new step for another gesture, or for a move with none", () => {
    let h = recordView(NO_HISTORY, [-2000, 0], [-1900, 100], EXTENT, "drag-1");
    h = recordView(h, [-1900, 100], [-1500, 0], EXTENT, "wheel-2");
    h = recordView(h, [-1500, 0], [-1400, 0], EXTENT);
    h = recordView(h, [-1400, 0], [-1300, 0], EXTENT);
    const views: (readonly number[] | null)[] = [];
    while (canGoBack(h)) {
      const b = goBack(h)!;
      views.push(b.view);
      h = b.history;
    }
    expect(views).to.deep.equal([[-1400, 0], [-1500, 0], [-1900, 100], [-2000, 0]]);
  });

  it("does not coalesce a gesture across a Back", () => {
    let h = recordView(NO_HISTORY, [-2000, 0], [-1000, 0], EXTENT, "drag-1");
    h = goBack(h)!.history;
    h = recordView(h, [-1000, 0], [-900, 0], EXTENT, "drag-1");
    expect(canGoBack(h)).to.equal(true);
  });

  it("records no step for a move that leaves the view as it was", () => {
    // Zoom out at the limits, Zoom in at one year, a pan against a limit.
    const all: [number, number] = [...TIMELINE_LIMITS];
    let h = recordView(NO_HISTORY, all, zoomAround(all, 2), EXTENT);
    const year: [number, number] = [33, 34];
    h = recordView(h, year, zoomAround(year, 0.5), EXTENT);
    const edge: [number, number] = [1500, 2500];
    h = recordView(h, edge, panView(edge, 100), EXTENT, "wheel-1");
    // Float rounding is no change either.
    h = recordView(h, [-1000.1, 0.2], [-1000.1 + 1e-10, 0.2 - 1e-10], EXTENT);
    expect(canGoBack(h)).to.equal(false);
  });

  it("zoom out at the limits leaves canGoBack false", () => {
    const all: [number, number] = [...TIMELINE_LIMITS];
    expect(canGoBack(recordView(NO_HISTORY, all, zoomAround(all, 2), EXTENT))).to.equal(false);
  });

  it("lets a gesture that starts with no change record once it moves", () => {
    let h = recordView(NO_HISTORY, [1500, 2500], [1500, 2500], EXTENT, "drag-1");
    h = recordView(h, [1500, 2500], [1400, 2400], EXTENT, "drag-1");
    expect(goBack(h)!.view).to.deep.equal([1500, 2500]);
  });

  it("forgets the oldest steps past its length", () => {
    let h = NO_HISTORY;
    for (let i = 0; i < HISTORY_MAX + 5; i++) h = recordView(h, [i, i + 10], [i + 1, i + 11], EXTENT);
    let n = 0;
    let last: readonly number[] | null = null;
    while (canGoBack(h)) {
      const b = goBack(h)!;
      last = b.view;
      h = b.history;
      n++;
    }
    expect(n).to.equal(HISTORY_MAX);
    expect(last).to.deep.equal([5, 15]);
  });
});

describe("buildLanes", () => {
  const david = doc("david", "David");
  const flood = doc("flood", "The Flood", "event");

  it("pairs born/died into one span mark labelled by the Subject", () => {
    const lanes = buildLanes(
      [dated(david, "born", -1107), dated(david, "died", -1037)],
      [],
      "Events",
    );
    expect(lanes).to.have.length(1);
    expect(lanes[0].marks).to.have.length(1);
    const [m] = lanes[0].marks;
    expect(m.label).to.equal("David");
    expect(m.from).to.equal(-1107);
    expect(m.to).to.equal(-1037);
  });

  it("draws every other Date as a point labelled by its Property name", () => {
    const lanes = buildLanes(
      [
        dated(david, "born", -1107),
        dated(david, "died", -1037),
        dated(david, "anointed", -1077),
      ],
      [],
      "Events",
    );
    const anointed = lanes[0].marks.find((m) => m.label === "anointed");
    expect(anointed?.to).to.equal(null);
    expect(anointed?.from).to.equal(-1077);
  });

  it("leaves an unpaired born as a point, not a span", () => {
    const lanes = buildLanes([dated(david, "born", -1107)], [], "Events");
    expect(lanes[0].marks[0].to).to.equal(null);
    // No labeller given: the Property's own name, which is what a caller that
    // has no dictionary should see.
    expect(lanes[0].marks[0].label).to.equal("born");
  });

  it("labels a lone Date through the labeller it is given", () => {
    // The views hand in `propertyLabel`, so a bare `born` reads as a word in
    // the reader's language and not as a front-matter key.
    const lanes = buildLanes(
      [dated(david, "born", -1107)],
      [],
      "Events",
      (name) => (name === "born" ? "Naissance" : name),
    );
    expect(lanes[0].marks[0].label).to.equal("Naissance");
  });

  it("keeps a point's stored name, and its tooltip shows it when the label differs", () => {
    const lanes = buildLanes(
      [dated(david, "reign_start", -1010), dated(david, "anointed", -1025)],
      [],
      "Events",
      (name) => (name === "reign_start" ? "Reign start" : name),
    );
    const reign = lanes[0].marks.find((m) => m.name === "reign_start") as Mark;
    expect(reign.label).to.equal("Reign start");
    expect(markTitle(reign)).to.equal(`Reign start · ${reign.text} (reign_start)`);
    // A label that is the key already says it once.
    const anointed = lanes[0].marks.find((m) => m.name === "anointed") as Mark;
    expect(markTitle(anointed)).to.equal(`anointed · ${anointed.text}`);
  });

  it("gives a span and an Event mark no stored name to show", () => {
    const lanes = buildLanes(
      [dated(david, "born", -1107), dated(david, "died", -1037), dated(flood, "start", -2370)],
      [],
      "Events",
    );
    for (const m of lanes.flatMap((l) => l.marks)) {
      expect(m.name).to.equal(undefined);
      expect(markTitle(m)).to.equal(`${m.label} · ${m.text}`);
    }
  });

  it("labels a span by its Subject, never by the labeller", () => {
    // A paired Span is one mark carrying the Subject's title; the Property
    // names are spent making the pair and have nothing left to say.
    const lanes = buildLanes(
      [dated(david, "born", -1107), dated(david, "died", -1037)],
      [],
      "Events",
      () => "should not be used",
    );
    expect(lanes[0].marks[0].label).to.equal(david.title);
  });

  it("puts Events on their own Lane first, ahead of Subjects", () => {
    const lanes = buildLanes(
      [dated(flood, "start", -2370), dated(david, "born", -1107)],
      [],
      "Events",
    );
    expect(lanes.map((l) => l.id)).to.deep.equal(["events", "david"]);
    expect(lanes[0].title).to.equal("Events");
    expect(lanes[0].doc).to.equal(null);
  });

  it("draws an Event once: its span, else its start, else the Date it has", () => {
    const one = (rows: DatedProperty[]) => {
      const [lane] = buildLanes(rows, [], "Events");
      expect(lane.marks).to.have.length(1);
      return lane.marks[0];
    };
    const span = one([
      dated(flood, "announced", -2490),
      dated(flood, "start", -2370),
      dated(flood, "end", -2369),
    ]);
    expect([span.from, span.to, span.label]).to.deep.equal([-2370, -2369, "The Flood"]);
    const start = one([dated(flood, "announced", -2490), dated(flood, "start", -2370)]);
    expect([start.from, start.to]).to.deep.equal([-2370, null]);
    const other = one([dated(flood, "announced", -2490)]);
    expect([other.from, other.label]).to.deep.equal([-2490, "The Flood"]);
  });

  it("leaves out an Event none of whose Dates reads", () => {
    const lanes = buildLanes(
      [dated(flood, "start", null), dated(david, "born", -1107)],
      [{ event: "flood", subject: "david", tie: "character" }],
      "Events",
    );
    expect(lanes.map((l) => l.id)).to.deep.equal(["david"]);
    expect(lanes[0].marks).to.have.length(1);
  });

  it("omits the Events Lane when nothing dated is an Event", () => {
    const lanes = buildLanes([dated(david, "born", -1107)], [], "Events");
    expect(lanes.map((l) => l.id)).to.deep.equal(["david"]);
  });

  it("also draws an Event on the Lane of each Subject it names", () => {
    const lanes = buildLanes(
      [dated(flood, "start", -2370), dated(david, "born", -1107)],
      [{ event: "flood", subject: "david", tie: "character" }],
      "Events",
    );
    const dl = lanes.find((l) => l.id === "david")!;
    expect(dl.marks.map((m) => m.label)).to.include("The Flood");
    // The copy keeps its own key, so React does not see two marks as one.
    expect(new Set(dl.marks.map((m) => m.key)).size).to.equal(dl.marks.length);
  });

  it("ignores a link to a Subject or Event that is not dated", () => {
    const lanes = buildLanes(
      [dated(david, "born", -1107)],
      [{ event: "missing", subject: "david", tie: "character" }],
      "Events",
    );
    expect(lanes.find((l) => l.id === "david")!.marks).to.have.length(1);
  });

  it("drops Dates that did not parse, and Subjects left with none", () => {
    const lanes = buildLanes(
      [dated(david, "born", null), dated(doc("p", "Paul"), "born", 5)],
      [],
      "Events",
    );
    expect(lanes.map((l) => l.id)).to.deep.equal(["p"]);
  });

  it("orders Subject Lanes by earliest Date, then title", () => {
    const paul = doc("paul", "Paul");
    const abel = doc("abel", "Abel");
    const lanes = buildLanes(
      [dated(paul, "born", 5), dated(abel, "born", 5), dated(david, "born", -1107)],
      [],
      "Events",
    );
    expect(lanes.map((l) => l.id)).to.deep.equal(["david", "abel", "paul"]);
  });

  it("carries each end's certainty on a span", () => {
    const job = doc("job", "Job");
    const lanes = buildLanes(
      [
        dated(job, "born", -1999, "guess"),
        dated(job, "died", -1799, "approximate"),
        dated(david, "born", -1107),
        dated(david, "died", -1037),
      ],
      [],
      "Events",
    );
    const span = (id: string) => lanes.find((l) => l.id === id)!.marks[0];
    expect([span("job").fromCertainty, span("job").toCertainty]).to.deep.equal([
      "guess",
      "approximate",
    ]);
    expect([span("david").fromCertainty, span("david").toCertainty]).to.deep.equal([
      "exact",
      "exact",
    ]);
  });

  it("gives a point its own Date's certainty at both ends", () => {
    const lanes = buildLanes([dated(david, "anointed", -1077, "guess")], [], "Events");
    const [m] = lanes[0].marks;
    expect([m.fromCertainty, m.toCertainty]).to.deep.equal(["guess", "guess"]);
  });

  it("orders a guessed Date's Lane by its written year", () => {
    const job = doc("job", "Job");
    const lanes = buildLanes(
      [dated(david, "born", -1107), dated(job, "born", -1999, "guess")],
      [],
      "Events",
    );
    expect(lanes.map((l) => l.id)).to.deep.equal(["job", "david"]);
    expect(lanes[0].first).to.equal(-1999);
  });
});

describe("showsForEveryone", () => {
  const ev = (
    count: number,
    characters: string[],
    on_all_timelines: boolean | null = null,
  ): EventCharacters => ({ event: "e", count, characters, on_all_timelines });

  it("shows an Event naming no Character, or two and more, for everyone", () => {
    expect(showsForEveryone(ev(0, []))).toBe(true);
    expect(showsForEveryone(ev(2, ["a", "b"]))).toBe(true);
    expect(showsForEveryone(ev(3, ["a"]))).toBe(true);
  });

  it("keeps an Event naming exactly one Character to that Character", () => {
    expect(showsForEveryone(ev(1, ["a"]))).toBe(false);
  });

  it("lets on_all_timelines overrule the count both ways", () => {
    expect(showsForEveryone(ev(1, ["a"], true))).toBe(true);
    expect(showsForEveryone(ev(2, ["a", "b"], false))).toBe(false);
    // Agreeing with the count changes nothing.
    expect(showsForEveryone(ev(1, ["a"], false))).toBe(false);
    expect(showsForEveryone(ev(2, ["a", "b"], true))).toBe(true);
  });

  it("ignores the overrule on an Event naming no Character", () => {
    expect(showsForEveryone(ev(0, [], false))).toBe(true);
  });

  it("shows for everyone when none of the named Characters has a page", () => {
    expect(showsForEveryone(ev(1, []))).toBe(true);
    expect(showsForEveryone(ev(2, [], false))).toBe(true);
  });

  it("shows an Event the engine did not count for everyone, as before", () => {
    expect(showsForEveryone(undefined)).toBe(true);
  });
});

describe("buildLanes: the Lane rule (ADR 0028)", () => {
  const david = doc("david", "David");
  const saul = doc("saul", "Saul");
  const jerusalem = doc("jerusalem", "Jerusalem", "place");
  const anointed = doc("anointed", "David anointed king", "event");
  const war = doc("war", "War with the Philistines", "event");
  const rows = [
    dated(david, "born", -1107),
    dated(saul, "born", -1150),
    dated(jerusalem, "start", -1800),
    dated(anointed, "start", -1077),
    dated(war, "start", -1080),
  ];
  const links: EventLink[] = [
    { event: "anointed", subject: "jerusalem", tie: "place" },
    { event: "anointed", subject: "david", tie: "character" },
    { event: "war", subject: "david", tie: "character" },
    { event: "war", subject: "saul", tie: "character" },
  ];
  const counts = (
    one: Partial<EventCharacters> = {},
    two: Partial<EventCharacters> = {},
  ): EventCharacters[] => [
    { event: "anointed", count: 1, characters: ["david"], on_all_timelines: null, ...one },
    { event: "war", count: 2, characters: ["david", "saul"], on_all_timelines: null, ...two },
  ];
  const lanesOf = (characters: EventCharacters[], r = rows, l = links, docs: DocSummary[] = []) =>
    buildLanes(r, l, "Events", (n) => n, { characters, docs });
  const marksOn = (lanes: ReturnType<typeof lanesOf>, id: string) =>
    lanes.find((x) => x.id === id)?.marks.map((m) => m.doc.id) ?? [];
  const markOf = (lanes: ReturnType<typeof lanesOf>, lane: string, event: string) =>
    lanes.find((x) => x.id === lane)!.marks.find((m) => m.doc.id === event)!;

  it("keeps an Event naming two Characters on the Events Lane, echoed small on theirs", () => {
    const lanes = lanesOf(counts());
    expect(marksOn(lanes, "events")).toEqual(["war"]);
    expect(markOf(lanes, "david", "war").echo).toBe(true);
    expect(markOf(lanes, "saul", "war").echo).toBe(true);
  });

  it("takes an Event naming one Character off the Events Lane, onto its Character's and its Place's Lanes, as readable as their own Dates", () => {
    const lanes = lanesOf(counts());
    expect(marksOn(lanes, "events")).not.toContain("anointed");
    expect(marksOn(lanes, "david")).toContain("anointed");
    expect(marksOn(lanes, "jerusalem")).toContain("anointed");
    expect(marksOn(lanes, "saul")).not.toContain("anointed");
    const m = markOf(lanes, "david", "anointed");
    expect(m.echo).toBeFalsy();
    expect(m.label).toBe("David anointed king");
    expect(markOf(lanes, "jerusalem", "anointed").echo).toBeFalsy();
  });

  it("keeps an Event naming no Character on the Events Lane", () => {
    const lanes = lanesOf([
      { event: "anointed", count: 0, characters: [], on_all_timelines: false },
      counts()[1],
    ]);
    expect(marksOn(lanes, "events")).toEqual(["anointed", "war"]);
  });

  it("follows the overrule both ways", () => {
    const on = lanesOf(counts({ on_all_timelines: true }));
    expect(marksOn(on, "events")).toContain("anointed");
    expect(markOf(on, "david", "anointed").echo).toBe(true);
    const off = lanesOf(counts({}, { on_all_timelines: false }));
    expect(marksOn(off, "events")).toEqual([]);
    // Switched off with several Characters: on each of their Lanes.
    expect(markOf(off, "david", "war").echo).toBeFalsy();
    expect(markOf(off, "saul", "war").echo).toBeFalsy();
  });

  it("omits the Events Lane when every dated Event shows on its Characters' Lanes only", () => {
    const lanes = lanesOf(counts({}, { on_all_timelines: false }));
    expect(lanes.map((l) => l.id)).not.toContain("events");
  });

  it("shows an Event for everyone when its one named Character has no page", () => {
    const lanes = lanesOf(counts({ characters: [] }));
    expect(marksOn(lanes, "events")).toContain("anointed");
  });

  it("gives a Character with no Dates a Lane from the Events shown only there", () => {
    const jonathan = doc("jonathan", "Jonathan");
    const covenant = doc("covenant", "Covenant with Jonathan", "event");
    const lanes = lanesOf(
      [{ event: "covenant", count: 1, characters: ["jonathan"], on_all_timelines: null }],
      [dated(covenant, "start", -1090), dated(david, "born", -1107)],
      [{ event: "covenant", subject: "jonathan", tie: "character" }],
      [jonathan, david],
    );
    expect(lanes.map((l) => l.id)).toEqual(["david", "jonathan"]);
    const lane = lanes.find((l) => l.id === "jonathan")!;
    expect([lane.title, lane.type, lane.doc, lane.first]).toEqual([
      "Jonathan",
      "character",
      jonathan,
      -1090,
    ]);
    expect(lane.marks.map((m) => [m.doc.id, m.echo ?? false])).toEqual([["covenant", false]]);
  });

  it("gives an undated Character no Lane from an Event shown for everyone", () => {
    const jonathan = doc("jonathan", "Jonathan");
    const covenant = doc("covenant", "Covenant with Jonathan", "event");
    const lanes = lanesOf(
      [{ event: "covenant", count: 1, characters: ["jonathan"], on_all_timelines: true }],
      [dated(covenant, "start", -1090)],
      [{ event: "covenant", subject: "jonathan", tie: "character" }],
      [jonathan],
    );
    expect(lanes.map((l) => l.id)).toEqual(["events"]);
  });

  it("gives an undated Place no Lane: the Event shows on its Place's Lane only when it has one", () => {
    const lanes = lanesOf(counts(), rows.filter((r) => r.doc.id !== "jerusalem"), links, [jerusalem]);
    expect(lanes.map((l) => l.id)).not.toContain("jerusalem");
  });

  it("puts every Event on the Events Lane without counts, as the small Timeline does", () => {
    const lanes = buildLanes(rows, links, "Events");
    expect(marksOn(lanes, "events")).toEqual(["anointed", "war"]);
  });
});

describe("the Timeline's filters and the Lane rule (ADR 0028)", () => {
  // Jeremiah's Hub: an Event naming him alone, in Jerusalem, and one he shares.
  const jeremiah = doc("jeremiah", "Jeremiah");
  const baruch = doc("baruch", "Baruch");
  const jonathan = doc("jonathan", "Jonathan"); // no Date of his own
  const jerusalem = doc("jerusalem", "Jerusalem", "place");
  const discovery = doc("discovery", "Discovery of the book of the law", "event");
  const scroll = doc("scroll", "The scroll is burned", "event");
  const covenant = doc("covenant", "Covenant with Jonathan", "event");
  const rows = [
    dated(jeremiah, "born", -650),
    dated(baruch, "born", -640),
    dated(jerusalem, "start", -1800),
    // A Date no Character carries, so filtering by it keeps the Event alone.
    dated(discovery, "date", -622),
    dated(scroll, "start", -604),
    dated(covenant, "start", -1090),
  ];
  const links: EventLink[] = [
    { event: "discovery", subject: "jerusalem", tie: "place" },
    { event: "discovery", subject: "jeremiah", tie: "character" },
    { event: "scroll", subject: "jeremiah", tie: "character" },
    { event: "scroll", subject: "baruch", tie: "character" },
    { event: "covenant", subject: "jonathan", tie: "character" },
  ];
  const characters: EventCharacters[] = [
    { event: "discovery", count: 1, characters: ["jeremiah"], on_all_timelines: null },
    { event: "scroll", count: 2, characters: ["jeremiah", "baruch"], on_all_timelines: null },
    { event: "covenant", count: 1, characters: ["jonathan"], on_all_timelines: null },
  ];
  const docs = [jeremiah, baruch, jonathan, jerusalem, discovery, scroll, covenant];
  const input = { rows, links, characters, docs, eventsTitle: "Events" };
  const lanes = (f: Partial<typeof NO_FILTERS>, r = rows) =>
    matchedLanes({ ...input, rows: r }, { ...NO_FILTERS, ...f });
  const on = (ls: ReturnType<typeof lanes>) =>
    Object.fromEntries(ls.map((l) => [l.id, l.marks.map((m) => m.doc.id)]));

  it("shows a one-Character Event matching the search on its Character's Lane, though the Character does not match", () => {
    expect(on(lanes({ search: "book of the law" }))).toEqual({ jeremiah: ["discovery"] });
  });

  it("shows a one-Character Event carrying the chosen Date on its Character's Lane", () => {
    expect(on(lanes({ props: ["date"] }))).toEqual({ jeremiah: ["discovery"] });
  });

  it("shows a one-Character Event carrying the chosen Tag on its Character's Lane", () => {
    const tags = new Map([["discovery", ["reform"]]]);
    const items = itemsOf(rows, docs, tags);
    const { visible } = filterByPeriod(items, { ...NO_PERIOD_FILTER, tags: ["Reform"] }, tiesOf([], links));
    const keep = new Set(visible.map((it) => it.doc.id));
    const r = rows.filter((x) => keep.has(x.doc.id));
    // A Place where something carrying the Tag happens keeps its Lane too.
    expect(on(lanes({}, r))).toEqual({
      jerusalem: ["jerusalem", "discovery"],
      jeremiah: ["discovery"],
    });
  });

  it("shows a one-Character Event in a Period that holds it on its Character's Lane, though the Character is outside it", () => {
    const items = itemsOf(rows, docs, new Map());
    const period = { ...NO_PERIOD_FILTER, period: { from: -630, to: -610 } };
    const { visible } = filterByPeriod(items, period, tiesOf([], links));
    const keep = new Set(visible.map((it) => it.doc.id));
    const r = rows.filter((x) => keep.has(x.doc.id));
    // Jerusalem stands from 1800 BCE on, so its Lane is in the Period too.
    expect(on(lanes({}, r))).toEqual({
      jerusalem: ["jerusalem", "discovery"],
      jeremiah: ["discovery"],
    });
  });

  it("removes the Characters' Lanes with their one-Character Events when the kind is off; they stay on their Place's Lane", () => {
    expect(on(lanes({ hiddenTypes: ["character"] }))).toEqual({
      events: ["scroll"],
      jerusalem: ["jerusalem", "discovery"],
    });
    expect(on(lanes({ hiddenTypes: ["character"], search: "book of the law" }))).toEqual({});
  });

  it("hides the Events shown only on a Lane hidden by hand; they stay on their Place's Lane", () => {
    expect(on(lanes({ hiddenLanes: ["jeremiah"] }))).toEqual({
      events: ["scroll"],
      baruch: ["baruch", "scroll"],
      jerusalem: ["jerusalem", "discovery"],
      jonathan: ["covenant"],
    });
  });

  it("brings the Events back with their Lane", () => {
    expect(on(lanes({ hiddenLanes: [] })).jeremiah).toEqual(["jeremiah", "discovery", "scroll"]);
  });

  it("hides a Lane made from Events alone, and its Events with it", () => {
    expect(on(lanes({ hiddenLanes: ["jonathan"] }))).not.toHaveProperty("jonathan");
    expect(on(lanes({ hiddenLanes: ["jonathan"] })).events).not.toContain("covenant");
  });

  it("never brings back a Lane hidden by hand for an Event's own match, and offers it back when that is all that matches", () => {
    const f = { ...NO_FILTERS, search: "book of the law", hiddenLanes: ["jeremiah"] };
    expect(on(matchedLanes(input, f))).toEqual({});
    const unhidden = matchedLanes(input, { ...f, hiddenLanes: [] });
    expect(hiddenMatches(unhidden, f.hiddenLanes)).toEqual(["jeremiah"]);
  });

  it("offers back a hidden Lane made from Events alone when its Event matches", () => {
    const f = { ...NO_FILTERS, search: "covenant", hiddenLanes: ["jonathan"] };
    expect(matchedLanes(input, f)).toEqual([]);
    expect(hiddenMatches(matchedLanes(input, { ...f, hiddenLanes: [] }), f.hiddenLanes)).toEqual(["jonathan"]);
  });
});

describe("a Place's Span", () => {
  const babylon = doc("babylon", "Babylon", "place");

  it("draws start and end as one span labelled by the Place", () => {
    const lanes = buildLanes(
      [dated(babylon, "start", -2000), dated(babylon, "end", -539)],
      [],
      "Events",
    );
    const [m] = lanes[0].marks;
    expect(m.label).to.equal("Babylon");
    expect(m.from).to.equal(-2000);
    expect(m.to).to.equal(-539);
    expect(m.runsOn ?? false).to.equal(false);
  });

  it("draws a Place with start only running on", () => {
    // A city still standing: open-ended, not a point.
    const lanes = buildLanes([dated(babylon, "start", -2000)], [], "Events");
    expect(lanes[0].marks).to.have.length(1);
    const [m] = lanes[0].marks;
    expect(m.runsOn).to.equal(true);
    expect(m.label).to.equal("Babylon");
    expect(m.from).to.equal(-2000);
    // The end is the plot's edge, not a year the extent should stretch to.
    expect(m.to).to.equal(null);
    const [p] = placeMarks(lanes[0].marks, (y) => y + 3000, 1500);
    expect(p.x).to.equal(1000);
    expect(p.x2).to.equal(1500);
  });

  it("does not draw a Place running on when its end is there but unreadable", () => {
    // `end: 539` with no era is a mistake to fix, not a city still standing.
    const lanes = buildLanes(
      [dated(babylon, "start", -2000), dated(babylon, "end", null)],
      [],
      "Events",
    );
    expect(lanes[0].marks).to.have.length(1);
    expect(lanes[0].marks[0].runsOn ?? false).to.equal(false);
    expect(lanes[0].marks[0].to).to.equal(null);
  });

  it("marks the placed bar that runs on, never a Cluster", () => {
    const lanes = buildLanes([dated(babylon, "start", -2000)], [], "Events");
    const [p] = placeMarks(lanes[0].marks, (y) => y + 3000, 1500);
    expect(runsOnAttr(p)).to.equal("true");
    const point = buildLanes([dated(babylon, "founded", -2000)], [], "Events");
    expect(runsOnAttr(placeMarks(point[0].marks, (y) => y, 0)[0])).to.equal(undefined);
  });

  it("keeps a running-on Place in view however far right the view is", () => {
    const lanes = buildLanes([dated(babylon, "start", -2000)], [], "Events");
    expect(cullToView(lanes, 0, 100)).to.have.length(1);
    expect(cullToView(lanes, -3000, -2500)).to.have.length(0);
  });

  it("leaves another type's lone start a point", () => {
    const lanes = buildLanes(
      [dated(doc("j", "Exodus", "journey"), "start", -1513)],
      [],
      "Events",
    );
    expect(lanes[0].marks[0].runsOn ?? false).to.equal(false);
    expect(lanes[0].marks[0].to).to.equal(null);
  });
});

describe("extentOf", () => {
  const david = doc("david", "David");

  it("pads the range it covers", () => {
    const lanes = buildLanes(
      [dated(david, "born", -1100), dated(david, "died", -1000)],
      [],
      "Events",
    );
    const [lo, hi] = extentOf(lanes);
    expect(lo).to.be.lessThan(-1100);
    expect(hi).to.be.greaterThan(-1000);
  });

  it("gives a lone point real width instead of a zero range", () => {
    const lanes = buildLanes([dated(david, "born", 33)], [], "Events");
    const [lo, hi] = extentOf(lanes);
    expect(hi - lo).to.be.greaterThan(9);
  });

  it("falls back when there is nothing dated at all", () => {
    expect(extentOf([])).to.deep.equal([-2000, 100]);
    expect(extentOf([], [0, 10])).to.deep.equal([0, 10]);
  });
});

describe("vaultExtent", () => {
  const david = doc("david", "David");
  const adam = doc("adam", "Adam");
  const later = doc("later", "Later");

  it("covers the Dates with a small margin", () => {
    const lanes = buildLanes(
      [dated(david, "born", -1100), dated(david, "died", -1000)],
      [],
      "Events",
    );
    const [lo, hi] = vaultExtent(lanes);
    expect(lo).to.be.within(-1110, -1100);
    expect(hi).to.be.within(-1000, -990);
  });

  it("gives one Date a minimum width", () => {
    const [lo, hi] = vaultExtent(buildLanes([dated(david, "born", 33)], [], "Events"));
    expect(hi - lo).to.be.greaterThan(9);
    expect(lo).to.be.lessThan(33);
    expect(hi).to.be.greaterThan(33);
  });

  it("ignores the Dates outside the limits", () => {
    const lanes = buildLanes(
      [
        dated(david, "born", -1040),
        dated(david, "died", -970),
        dated(adam, "created", -9000),
        dated(later, "foretold", 9999),
      ],
      [],
      "Events",
    );
    const [lo, hi] = vaultExtent(lanes);
    expect(lo).to.be.within(-1050, -1040);
    expect(hi).to.be.within(-970, -960);
  });

  it("takes a Span with one end outside up to the limit, and no further", () => {
    const lanes = buildLanes(
      [dated(adam, "born", -6000), dated(adam, "died", -4990)],
      [],
      "Events",
    );
    const [lo, hi] = vaultExtent(lanes);
    expect(lo).to.equal(TIMELINE_LIMITS[0]);
    expect(hi).to.be.greaterThan(-4990);
    expect(hi).to.be.lessThan(-4900);
  });

  it("falls back when no Date is inside the limits", () => {
    expect(vaultExtent([])).to.deep.equal([-2000, 100]);
    const outside = buildLanes([dated(adam, "created", -9000)], [], "Events");
    expect(vaultExtent(outside)).to.deep.equal([-2000, 100]);
  });
});

describe("openingView", () => {
  const moses = doc("moses", "Moses");
  const paul = doc("paul", "Paul");
  const augustine = doc("augustine", "Augustine");

  it("opens from the earliest Date to about 100 CE when there are later ones", () => {
    const lanes = buildLanes(
      [dated(moses, "born", -1000), dated(augustine, "born", 500)],
      [],
      "Events",
    );
    // -1000 to 100, padded by 6% of 1100 years on each side.
    const [lo, hi] = openingView(lanes);
    expect(lo).to.be.closeTo(-1066, 1e-9);
    expect(hi).to.be.closeTo(166, 1e-9);
    // Fit all still reaches 500 CE.
    expect(vaultExtent(lanes)[1]).to.be.greaterThan(500);
  });

  it("opens on every Date when nothing is after about 100 CE, as Fit all does", () => {
    const lanes = buildLanes(
      [dated(moses, "born", -1000), dated(paul, "died", 64)],
      [],
      "Events",
    );
    expect(openingView(lanes)).to.deep.equal(vaultExtent(lanes));
  });

  it("opens on every Date when the first one is after 1 CE", () => {
    const lanes = buildLanes(
      [dated(paul, "born", 5), dated(augustine, "died", 430)],
      [],
      "Events",
    );
    expect(openingView(lanes)).to.deep.equal(vaultExtent(lanes));
  });

  it("opens from the earliest Date to about 100 CE when the first one is exactly 1 CE", () => {
    const lanes = buildLanes(
      [dated(paul, "born", 1), dated(augustine, "died", 430)],
      [],
      "Events",
    );
    // 1 to 100, padded by 6% of 99 years on each side; not the whole extent.
    const [lo, hi] = openingView(lanes);
    expect(lo).to.be.closeTo(1 - 0.06 * 99, 1e-9);
    expect(hi).to.be.closeTo(100 + 0.06 * 99, 1e-9);
    expect(openingView(lanes)).not.to.deep.equal(vaultExtent(lanes));
  });

  it("opens on every Date when the last one is exactly 100 CE", () => {
    const lanes = buildLanes(
      [dated(moses, "born", -1000), dated(paul, "died", 100)],
      [],
      "Events",
    );
    expect(openingView(lanes)).to.deep.equal(vaultExtent(lanes));
  });

  it("counts only the Dates inside the limits", () => {
    const lanes = buildLanes(
      [dated(moses, "born", -1000), dated(augustine, "foretold", 9999)],
      [],
      "Events",
    );
    expect(openingView(lanes)).to.deep.equal(vaultExtent(lanes));
  });

  it("falls back as the Vault extent does when nothing is dated", () => {
    expect(openingView([])).to.deep.equal([-2000, 100]);
  });
});

describe("outsideLimits", () => {
  it("lists the readable Dates outside the limits, and changes none", () => {
    const adam = doc("adam", "Adam");
    const rows = [
      dated(adam, "created", -9000),
      dated(adam, "born", -4000),
      dated(adam, "foretold", 3000),
      dated(adam, "someday", null),
    ];
    const out = outsideLimits(rows);
    expect(out.map((r) => r.name)).to.deep.equal(["created", "foretold"]);
    expect(out[0]).to.equal(rows[0]);
    expect(rows[0].date?.year).to.equal(-9000);
  });
});

describe("drawableLanes", () => {
  const adam = doc("adam", "Adam");
  const david = doc("david", "David");

  it("drops a point outside the limits, and a Lane left with nothing", () => {
    const lanes = drawableLanes(
      buildLanes(
        [dated(adam, "created", -9000), dated(david, "born", -1040), dated(david, "far", 4000)],
        [],
        "Events",
      ),
    );
    expect(lanes.map((l) => l.id)).to.deep.equal(["david"]);
    expect(lanes[0].marks.map((m) => m.name)).to.deep.equal(["born"]);
  });

  it("keeps a Span with one end outside, its Dates unchanged", () => {
    const [lane] = drawableLanes(
      buildLanes([dated(adam, "born", -6000), dated(adam, "died", -4990)], [], "Events"),
    );
    expect(lane.marks).to.have.length(1);
    expect(lane.marks[0].from).to.equal(-6000);
    expect(lane.marks[0].to).to.equal(-4990);
  });

  it("drops a Span wholly outside", () => {
    expect(
      drawableLanes(
        buildLanes([dated(adam, "born", -7000), dated(adam, "died", -6000)], [], "Events"),
      ),
    ).to.deep.equal([]);
  });
});

describe("placeMarks", () => {
  const d = doc("d", "David");
  const mark = (key: string, from: number, to: number | null = null, label = key): Mark => ({
    key,
    doc: d,
    label,
    text: label,
    from,
    to,
    fromCertainty: "exact",
    toCertainty: "exact",
    type: "character",
  });
  // One plot pixel per year, so distances in the test read as pixels.
  const RIGHT = 1000;
  const px = (y: number) => y;

  it("leaves points far apart alone", () => {
    const out = placeMarks([mark("a", 0), mark("b", 100)], px, RIGHT);
    expect(out).to.have.length(2);
    expect(out.every((p) => p.marks.length === 1)).to.equal(true);
    expect(out.map((p) => p.label)).to.deep.equal(["a", "b"]);
  });

  it("merges points closer than the Cluster threshold", () => {
    const out = placeMarks([mark("a", 0), mark("b", 5), mark("c", 9)], px, RIGHT);
    expect(out).to.have.length(1);
    expect(out[0].marks.map((m) => m.key)).to.deep.equal(["a", "b", "c"]);
    // A Cluster is labelled by how many it stands for, and centred on them.
    expect(out[0].label).to.equal("3");
    expect(out[0].x).to.equal(4.5);
    expect(out[0].key).to.contain("cluster");
  });

  it("splits a Cluster once zoom pushes the points apart", () => {
    const marks = [mark("a", 0), mark("b", 5)];
    expect(placeMarks(marks, px, RIGHT)).to.have.length(1);
    // Ten plot pixels per year: the same two Dates now sit 50px apart.
    expect(placeMarks(marks, (y) => y * 10, RIGHT)).to.have.length(2);
  });

  it("keeps Clustering across a chain of near neighbours", () => {
    // Each step is under the threshold, so all four belong to one Cluster.
    const out = placeMarks([mark("a", 0), mark("b", 10), mark("c", 20), mark("d", 30)], px, RIGHT);
    expect(out).to.have.length(1);
    expect(out[0].marks).to.have.length(4);
  });

  it("never Clusters spans, and never merges a span into a point", () => {
    const out = placeMarks([mark("s", 0, 8, "span"), mark("a", 1), mark("b", 2)], px, RIGHT);
    const span = out.find((p) => p.x2 != null)!;
    expect(span.marks).to.have.length(1);
    expect(span.label).to.equal("span");
    // The two points still Cluster with each other.
    expect(out.filter((p) => p.x2 == null)).to.have.length(1);
  });

  it("gives a zero-width span a visible minimum", () => {
    const [span] = placeMarks([mark("s", 40, 40, "span")], px, RIGHT);
    expect(span.x2! - span.x).to.be.greaterThan(0);
  });

  it("Clusters identical Dates that no zoom could separate", () => {
    const out = placeMarks([mark("a", -1513), mark("b", -1513)], (y) => y * 1000, RIGHT);
    expect(out).to.have.length(1);
    expect(out[0].label).to.equal("2");
  });
});

describe("resolveLabels", () => {
  const placed = (key: string, x: number, label: string, x2: number | null = null): Placed => ({
    key,
    marks: [],
    x,
    x2,
    label,
  });
  // Every label is ten pixels wide, whatever it says.
  const w = () => 10;

  it("keeps labels that do not overlap", () => {
    const out = resolveLabels([placed("a", 0, "a"), placed("b", 100, "b")], w);
    expect(out.map((p) => p.label)).to.deep.equal(["a", "b"]);
  });

  it("blanks the later of two labels that would collide", () => {
    const out = resolveLabels([placed("a", 0, "a"), placed("b", 4, "b")], w);
    expect(out.find((p) => p.key === "a")!.label).to.equal("a");
    expect(out.find((p) => p.key === "b")!.label).to.equal(null);
  });

  it("lets a span keep its label over a point that came first", () => {
    // The point sits left of the span, but the span outranks it.
    const out = resolveLabels([placed("p", 5, "point"), placed("s", 0, "span", 6)], w);
    expect(out.find((p) => p.key === "s")!.label).to.equal("span");
    expect(out.find((p) => p.key === "p")!.label).to.equal(null);
  });

  it("does not depend on the order marks arrive in", () => {
    const a = placed("a", 0, "a");
    const b = placed("b", 4, "b");
    const kept = (ps: Placed[]) =>
      resolveLabels(ps, w)
        .filter((p) => p.label != null)
        .map((p) => p.key);
    expect(kept([a, b])).to.deep.equal(kept([b, a]));
  });

  it("keeps a label off a neighbouring mark's own shape", () => {
    // The right-hand mark sits where the left one's label would run.
    const out = resolveLabels(
      [placed("a", 0, "a"), { ...placed("b", 20, "b"), marks: [1, 2] as never }],
      () => 40,
    );
    expect(out.find((p) => p.key === "a")!.label).to.equal(null);
  });

  it("always keeps a Cluster's count, which is drawn inside its circle", () => {
    const cluster = { ...placed("c", 0, "3"), marks: [1, 2, 3] as never };
    const out = resolveLabels([cluster, placed("a", 2, "a")], () => 40);
    expect(out.find((p) => p.key === "c")!.label).to.equal("3");
  });

  it("leaves an already blank label blank", () => {
    const out = resolveLabels([{ ...placed("a", 0, "a"), label: null }], w);
    expect(out[0].label).to.equal(null);
  });
});

describe("filterRows", () => {
  const jer = doc("jer", "Jérémie");
  const fall = doc("fall", "Fall of Jerusalem", "event");
  const rows = [dated(jer, "born", -650), dated(jer, "died", -570), dated(fall, "start", -586)];

  it("keeps every row with no filter set", () => {
    expect(filterRows(rows, NO_FILTERS)).toEqual(rows);
  });

  it("drops the rows of a hidden kind", () => {
    expect(filterRows(rows, { ...NO_FILTERS, hiddenTypes: ["event"] })).toEqual(rows.slice(0, 2));
  });

  it("keeps only the chosen Date Properties, ignoring case and accents", () => {
    expect(filterRows(rows, { ...NO_FILTERS, props: ["BORN"] })).toEqual([rows[0]]);
  });

  it("keeps the documents whose title holds the search, ignoring case and accents", () => {
    expect(filterRows(rows, { ...NO_FILTERS, search: "  jeremie " })).toEqual(rows.slice(0, 2));
    expect(filterRows(rows, { ...NO_FILTERS, search: "   " })).toEqual(rows);
  });

  it("starts with no hidden Lanes", () => {
    expect(NO_FILTERS.hiddenLanes).toEqual([]);
  });

  it("drops a hidden Subject's Lane and keeps the Events naming it on the Events Lane and other Lanes", () => {
    const moses = doc("moses", "Moses");
    const aaron = doc("aaron", "Aaron");
    const exodus = doc("exodus", "Exodus", "event");
    const all = [
      dated(moses, "born", -1520),
      dated(aaron, "born", -1523),
      dated(exodus, "start", -1446),
    ];
    const links: EventLink[] = [
      { event: "exodus", subject: "moses", tie: "character" },
      { event: "exodus", subject: "aaron", tie: "character" },
    ];
    const lanes = buildLanes(filterRows(all, { ...NO_FILTERS, hiddenLanes: ["moses"] }), links, "Events");
    expect(lanes.map((l) => l.id)).toEqual(["events", "aaron"]);
    expect(lanes[0].marks.map((m) => m.doc.id)).toEqual(["exodus"]);
    expect(lanes[1].marks.map((m) => m.doc.id)).toEqual(["aaron", "exodus"]);
  });

  it("never drops an Event, even if its id is in the hidden list", () => {
    expect(filterRows(rows, { ...NO_FILTERS, hiddenLanes: ["fall"] })).toEqual(rows);
  });
});

describe("eventLines", () => {
  const ev = (
    id: string,
    from: number,
    to: number | null = null,
    certainty: [Certainty, Certainty] = ["exact", "exact"],
  ): Mark => ({
    key: `${id}:date`,
    doc: doc(id, id, "event"),
    label: id,
    text: id,
    from,
    to,
    fromCertainty: certainty[0],
    toCertainty: certainty[1],
    type: "event",
  });
  // One plot pixel per year; the plot runs from 100 to 1000.
  const px = (y: number) => y;
  const PLOT: [number, number] = [100, 1000];
  const lines = (marks: Mark[]) => eventLines(placeMarks(marks, px, PLOT[1]), px, PLOT);

  it("draws one line at a point Event's x", () => {
    expect(lines([ev("flood", 300)])).to.deep.equal([
      {
        key: "flood:date",
        doc: "flood",
        x: 300,
        x2: null,
        fromCertainty: "exact",
        toCertainty: "exact",
      },
    ]);
  });

  it("draws a band from a Span's start to its end", () => {
    expect(lines([ev("exile", 400, 470)])).to.deep.equal([
      {
        key: "exile:date",
        doc: "exile",
        x: 400,
        x2: 470,
        fromCertainty: "exact",
        toCertainty: "exact",
      },
    ]);
  });

  it("carries a guessed point's certainty through, for a dotted line", () => {
    const [line] = lines([ev("flood", 300, null, ["guess", "guess"])]);
    expect(line.fromCertainty).to.equal("guess");
  });

  it("carries each end's certainty to a band, so it fades as its bar does", () => {
    const [band] = lines([ev("exile", 400, 470, ["exact", "approximate"])]);
    expect([band.fromCertainty, band.toCertainty]).to.deep.equal(["exact", "approximate"]);
  });

  it("gives each member of a Cluster its own line at its own Date", () => {
    const out = lines([ev("a", 500), ev("b", 505), ev("c", 510)]);
    expect(out.map((l) => [l.doc, l.x])).to.deep.equal([
      ["a", 500],
      ["b", 505],
      ["c", 510],
    ]);
  });

  it("draws no line for an Event that is not on the Lane", () => {
    // Filtered out before buildLanes: no mark, so no line.
    expect(lines([])).to.deep.equal([]);
  });

  it("drops lines and bands that fall wholly outside the plot", () => {
    const out = lines([ev("before", 20), ev("edge", 100), ev("crossing", 50, 150), ev("after", 1200)]);
    expect(out.map((l) => l.doc)).to.deep.equal(["crossing", "edge"]);
  });
});

describe("emphasizedLines", () => {
  const p = (...keys: string[]) => ({ marks: keys.map((key) => ({ key })) });

  it("strengthens the line of an Event mark hovered with a mouse", () => {
    const out = emphasizedLines([{ lane: "events", pointer: "mouse", ...p("flood:date") }]);
    expect([...out]).to.deep.equal(["flood:date"]);
  });

  it("strengthens every member's line while a Cluster's card is open", () => {
    const out = emphasizedLines([{ lane: "events", pointer: "mouse", ...p("a:date", "b:date") }]);
    expect([...out].sort()).to.deep.equal(["a:date", "b:date"]);
  });

  it("strengthens nothing when nothing is hovered", () => {
    expect(emphasizedLines([null, null]).size).to.equal(0);
  });

  it("gives touch and pen no emphasis", () => {
    expect(emphasizedLines([{ lane: "events", pointer: "touch", ...p("flood:date") }]).size).to.equal(0);
    expect(emphasizedLines([{ lane: "events", pointer: "pen", ...p("flood:date") }]).size).to.equal(0);
  });

  it("ignores marks on a Subject Lane, whose keys are not line keys", () => {
    const out = emphasizedLines([{ lane: "people/david", pointer: "mouse", ...p("people/david:flood:date") }]);
    expect(out.size).to.equal(0);
  });

  it("joins a hovered mark and an open card", () => {
    const out = emphasizedLines([
      { lane: "events", pointer: "mouse", ...p("flood:date") },
      { lane: "events", pointer: "mouse", ...p("a:date", "b:date") },
    ]);
    expect([...out].sort()).to.deep.equal(["a:date", "b:date", "flood:date"]);
  });
});

describe("activeCount", () => {
  it("draws only the pointed-at Event's line by default and does not count drawing them all", () => {
    expect(NO_FILTERS.eventLines).toBe(false);
    expect(activeCount({ ...NO_FILTERS, eventLines: true })).toBe(0);
    expect(activeCount({ ...NO_FILTERS, eventLines: true, search: "Paul" })).toBe(1);
  });

  it("counts some hidden Lanes as one filter, however many there are", () => {
    expect(activeCount({ ...NO_FILTERS, hiddenLanes: ["moses"] })).toBe(1);
    expect(activeCount({ ...NO_FILTERS, hiddenLanes: ["moses", "aaron", "miriam"] })).toBe(1);
    expect(activeCount({ ...NO_FILTERS, hiddenLanes: ["moses"], search: "a", props: ["born"] })).toBe(3);
  });
});

describe("clearFilters", () => {
  it("drops every restriction, hidden Lanes included, and keeps the modes", () => {
    const f = {
      hiddenTypes: ["event" as DocType],
      props: ["born"],
      search: "Paul",
      inView: false,
      eventLines: false,
      hiddenLanes: ["moses", "aaron"],
    };
    expect(clearFilters(f)).toEqual({ ...NO_FILTERS, inView: false, eventLines: false });
    expect(activeCount(clearFilters(f))).toBe(0);
  });
});

describe("hiddenMatches", () => {
  const moses = doc("moses", "Moses");
  const miriam = doc("miriam", "Miriam");
  const aaron = doc("aaron", "Aaron");
  const rows = [dated(moses, "born", -1520), dated(miriam, "born", -1530), dated(aaron, "born", -1523)];

  it("names the hidden Lanes the other filters would have shown", () => {
    const f = { ...NO_FILTERS, search: "m", hiddenLanes: ["moses", "miriam", "aaron"] };
    // Built as if nothing were hidden: these are the Lanes the search matches.
    const unhidden = buildLanes(filterRows(rows, { ...f, hiddenLanes: [] }), [], "Events");
    expect(hiddenMatches(unhidden, f.hiddenLanes).sort()).toEqual(["miriam", "moses"]);
  });

  it("is empty when no hidden Lane matches", () => {
    const unhidden = buildLanes(filterRows(rows, { ...NO_FILTERS, search: "aaron" }), [], "Events");
    expect(hiddenMatches(unhidden, ["moses"])).toEqual([]);
    expect(hiddenMatches(unhidden, [])).toEqual([]);
  });
});

describe("hiddenLaneList", () => {
  it("resolves hidden ids to their documents, sorted by title, skipping ids with no document", () => {
    const docs = [doc("z", "Zacharie"), doc("e", "Élie"), doc("a", "Abraham", "place"), doc("x", "Other")];
    expect(hiddenLaneList(["z", "gone", "e", "a"], docs).map((d) => d.title)).toEqual([
      "Abraham",
      "Élie",
      "Zacharie",
    ]);
    expect(hiddenLaneList([], docs)).toEqual([]);
  });
});

describe("spanFade", () => {
  const offsets = (w: number, a: Certainty, b: Certainty) =>
    spanFade(w, a, b)!.map((s) => Number(s.offset.toFixed(3)));
  const opacities = (w: number, a: Certainty, b: Certainty) =>
    spanFade(w, a, b)!.map((s) => s.opacity);

  it("leaves a span with two exact ends solid", () => {
    expect(spanFade(200, "exact", "exact")).to.equal(null);
  });

  it("fades only the approximate end, over about 15% of the bar", () => {
    expect(offsets(200, "exact", "approximate")).to.deep.equal([0, 0, 0.85, 1]);
    const [start, , , end] = opacities(200, "exact", "approximate");
    expect(start).to.equal(1);
    expect(end).to.be.lessThan(1);
  });

  it("fades a guessed start over about 40%, and an approximate end over 15%", () => {
    expect(offsets(200, "guess", "approximate")).to.deep.equal([0, 0.4, 0.85, 1]);
  });

  it("starts a guessed end lighter than an approximate one", () => {
    const [guess, , , approx] = opacities(200, "guess", "approximate");
    expect(guess).to.be.lessThan(approx);
    expect(guess).to.be.greaterThan(0);
  });

  it("keeps a solid fifth in the middle when both ends are guesses", () => {
    expect(offsets(200, "guess", "guess")).to.deep.equal([0, 0.4, 0.6, 1]);
  });

  it("keeps a solid core of a few pixels on a short bar", () => {
    // 10px with two guesses: 4px solid, the 6px left shared by the two fades.
    expect(offsets(10, "guess", "guess")).to.deep.equal([0, 0.3, 0.7, 1]);
    // A bar no wider than the core is all core.
    expect(offsets(3, "guess", "approximate")).to.deep.equal([0, 0, 1, 1]);
  });
});
