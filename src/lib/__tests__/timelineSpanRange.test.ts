// A Span whose start or end is a range (spec #658): its sure years solid, its
// unsure years hatched, the whole bar hatched when no year is sure; the
// hatched part never thinner than a range on its own (`RANGE_MIN_PX`).
import { describe, expect, it } from "vitest";
import type { BibleDate, Certainty, DatedProperty, DocSummary, DocType } from "../api";
import {
  buildLanes,
  eventLines,
  MIN_CORE_PX,
  placeMarks,
  RANGE_MIN_PX,
  spanParts,
  type Mark,
} from "../timeline";
import { footprintYears, rowSubjects } from "../timelineRows";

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

function date(year: number, last: number | null = null, certainty: Certainty = "exact"): BibleDate {
  return { year, month: null, day: null, certainty, last_year: last };
}

function dated(d: DocSummary, name: string, text: string, at: BibleDate): DatedProperty {
  return { doc: d, name, text, date: at, precision: "year" };
}

/** One pixel per year: plot x reads as the year. */
const px = (y: number) => y;

const span = (o: Partial<Mark>): Mark => ({
  key: "s",
  doc: doc("s", "Someone"),
  label: "Someone",
  text: "",
  from: 100,
  to: 300,
  fromCertainty: "exact",
  toCertainty: "exact",
  type: "character",
  ...o,
});

describe("a Span with a range end, on a Lane", () => {
  const solon = doc("solon", "Solon");

  it("carries where its start's range ends, and draws to its exact end", () => {
    // Born 640–610 BCE (astronomical -639 to -609, ending at -608), died 560 BCE.
    const [lane] = buildLanes(
      [
        dated(solon, "born", "640–610 BCE", date(-639, -609)),
        dated(solon, "died", "560 BCE", date(-559)),
      ],
      [],
      "Events",
    );
    expect(lane.marks).to.have.length(1);
    const [m] = lane.marks;
    expect(m.from).to.equal(-639);
    expect(m.to).to.equal(-559);
    expect(m.startRangeEnd).to.equal(-608);
    expect(m.endRangeStart).to.equal(undefined);
    expect(m.text).to.equal("640–610 BCE – 560 BCE");
  });

  it("carries where its end's range begins, and draws to the end of its last year", () => {
    const [lane] = buildLanes(
      [
        dated(solon, "born", "638 BCE", date(-637)),
        dated(solon, "died", "560–550 BCE", date(-559, -549)),
      ],
      [],
      "Events",
    );
    const [m] = lane.marks;
    expect(m.from).to.equal(-637);
    expect(m.to).to.equal(-548);
    expect(m.startRangeEnd).to.equal(undefined);
    expect(m.endRangeStart).to.equal(-559);
  });

  it("carries nothing for a Span whose ends are single Dates", () => {
    const [lane] = buildLanes(
      [
        dated(solon, "born", "c. 638 BCE", date(-637, null, "approximate")),
        dated(solon, "died", "560? BCE", date(-559, null, "guess")),
      ],
      [],
      "Events",
    );
    const [m] = lane.marks;
    expect(m.startRangeEnd).to.equal(undefined);
    expect(m.endRangeStart).to.equal(undefined);
    expect(m.to).to.equal(-559);
  });

  it("carries a City's start range on a Span that runs on", () => {
    const city = doc("tyre", "Tyre", "place");
    const [lane] = buildLanes([dated(city, "start", "2800–2700 BCE", date(-2799, -2699))], [], "Events");
    const [m] = lane.marks;
    expect(m.runsOn).to.equal(true);
    expect(m.startRangeEnd).to.equal(-2698);
  });
});

describe("spanParts", () => {
  it("gives nothing for a Span whose ends are no ranges: it is drawn as today", () => {
    expect(spanParts(span({}), px, 1000)).to.equal(null);
    expect(spanParts(span({ fromCertainty: "guess", toCertainty: "approximate" }), px, 1000)).to.equal(null);
  });

  it("hatches the start's range and draws the sure years after it solid", () => {
    expect(spanParts(span({ from: 100, startRangeEnd: 131, to: 300 }), px, 1000)).to.deep.equal([
      { x: 100, x2: 131, hatched: true },
      { x: 131, x2: 300, hatched: false },
    ]);
  });

  it("draws the sure years solid and hatches the end's range", () => {
    expect(spanParts(span({ from: 100, endRangeStart: 250, to: 271 }), px, 1000)).to.deep.equal([
      { x: 100, x2: 250, hatched: false },
      { x: 250, x2: 271, hatched: true },
    ]);
  });

  it("hatches both ranges with the sure years solid between them", () => {
    expect(
      spanParts(span({ from: 100, startRangeEnd: 131, endRangeStart: 250, to: 271 }), px, 1000),
    ).to.deep.equal([
      { x: 100, x2: 131, hatched: true },
      { x: 131, x2: 250, hatched: false },
      { x: 250, x2: 271, hatched: true },
    ]);
  });

  it("hatches the whole bar when the start's and end's ranges overlap", () => {
    // Born 100–150, died 140–200: no year is sure.
    expect(
      spanParts(span({ from: 100, startRangeEnd: 151, endRangeStart: 140, to: 201 }), px, 1000),
    ).to.deep.equal([{ x: 100, x2: 201, hatched: true }]);
  });

  it("hatches the whole bar when the ranges only touch", () => {
    expect(
      spanParts(span({ from: 100, startRangeEnd: 151, endRangeStart: 151, to: 201 }), px, 1000),
    ).to.deep.equal([{ x: 100, x2: 201, hatched: true }]);
  });

  it("hatches the whole bar when an exact end falls within the start's range", () => {
    expect(spanParts(span({ from: 100, startRangeEnd: 151, to: 140 }), px, 1000)).to.deep.equal([
      { x: 100, x2: 151, hatched: true },
    ]);
  });

  it("keeps a whole hatched bar as wide as a range on its own", () => {
    const x = (y: number) => y / 50;
    const [only, ...rest] = spanParts(span({ from: 100, startRangeEnd: 151, endRangeStart: 140, to: 201 }), x, 1000)!;
    expect(rest).to.deep.equal([]);
    expect(only.hatched).to.equal(true);
    expect(only.x).to.equal(2);
    expect(only.x2 - only.x).to.equal(RANGE_MIN_PX);
  });

  it("keeps a short hatched start as wide as a range on its own, the solid part after it", () => {
    // Ten years a pixel: a 31-year range is three pixels.
    const x = (y: number) => y / 10;
    const [start, sure] = spanParts(span({ from: 100, startRangeEnd: 131, to: 1000 }), x, 1000)!;
    expect(start).to.deep.equal({ x: 10, x2: 10 + RANGE_MIN_PX, hatched: true });
    expect(sure).to.deep.equal({ x: 10 + RANGE_MIN_PX, x2: 100, hatched: false });
  });

  it("keeps a short hatched end as wide as a range on its own, growing the bar from its start", () => {
    const x = (y: number) => y / 10;
    const [sure, end] = spanParts(span({ from: 100, endRangeStart: 1000, to: 1021 }), x, 1000)!;
    expect(sure).to.deep.equal({ x: 10, x2: 100, hatched: false });
    expect(end).to.deep.equal({ x: 100, x2: 100 + RANGE_MIN_PX, hatched: true });
  });

  it("never lets the hatching hide sure years: their solid part keeps a core", () => {
    // Fifty years a pixel: the whole Span is a few pixels, its sure years one.
    const x = (y: number) => y / 50;
    const parts = spanParts(span({ from: 100, startRangeEnd: 131, endRangeStart: 180, to: 211 }), x, 1000)!;
    expect(parts.map((p) => p.hatched)).to.deep.equal([true, false, true]);
    const [start, sure, end] = parts;
    expect(start.x2 - start.x).to.equal(RANGE_MIN_PX);
    expect(sure.x).to.equal(start.x2);
    expect(sure.x2 - sure.x).to.equal(MIN_CORE_PX);
    expect(end.x).to.equal(sure.x2);
    expect(end.x2 - end.x).to.equal(RANGE_MIN_PX);
  });

  it("runs a Span that runs on solid to the plot's right edge after its hatched start", () => {
    expect(spanParts(span({ from: 100, startRangeEnd: 201, to: null, runsOn: true }), px, 900)).to.deep.equal([
      { x: 100, x2: 201, hatched: true },
      { x: 201, x2: 900, hatched: false },
    ]);
  });
});

describe("placing a Span with a range end", () => {
  it("places its parts, the bar ending where the last part does", () => {
    const x = (y: number) => y / 10;
    const [p] = placeMarks([span({ from: 100, endRangeStart: 1000, to: 1021 })], x, 1000);
    expect(p.parts?.map((q) => q.hatched)).to.deep.equal([false, true]);
    expect(p.x).to.equal(10);
    expect(p.x2).to.equal(100 + RANGE_MIN_PX);
    expect(p.range).to.equal(undefined);
  });

  it("places a Span whose ends are no ranges without parts", () => {
    const [p] = placeMarks([span({})], px, 1000);
    expect(p.parts).to.equal(undefined);
    expect(p.x2).to.equal(300);
  });

  it("gives an Event with a range end a band in the same parts", () => {
    const e = doc("e", "Exile", "event");
    const m = span({ doc: e, type: "event", from: 100, startRangeEnd: 131, to: 300 });
    const [line] = eventLines(placeMarks([m], px, 1000), px, [0, 1000]);
    expect(line.parts).to.deep.equal([
      { x: 100, x2: 131, hatched: true },
      { x: 131, x2: 300, hatched: false },
    ]);
  });
});

describe("packing a Span with a range end", () => {
  it("counts the bar its hatching widens into the row's footprint", () => {
    const solon = doc("solon", "Solon");
    const lanes = buildLanes(
      [dated(solon, "born", "640 BCE", date(-639)), dated(solon, "died", "560–559 BCE", date(-559, -558))],
      [],
      "Events",
    );
    const [it] = rowSubjects(lanes, () => 0);
    // Ten years a pixel: the two-year end is drawn RANGE_MIN_PX wide from -559.
    const [, end] = footprintYears(it, 10);
    expect(end).to.equal(-559 + RANGE_MIN_PX * 10);
  });
});
