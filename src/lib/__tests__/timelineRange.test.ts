// A Date that is a range (ADR 0036) on the Timeline: drawn as a hatched bar
// over its years, to the end of its last year, never thinner than its
// hatching needs; still one Date, never a Span.
import { describe, expect, it } from "vitest";
import type { BibleDate, Certainty, DatedProperty, DocSummary, DocType } from "../api";
import {
  buildLanes,
  drawableLanes,
  eventLines,
  extentOf,
  outsideLimits,
  placeMarks,
  RANGE_MIN_PX,
  rangeBar,
  rangeEndOf,
  vaultExtent,
  type Mark,
} from "../timeline";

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

describe("rangeEndOf", () => {
  it("ends a range at the end of its last year", () => {
    // 180–100 BCE: astronomical -179 to -99; its last year ends at -98.
    expect(rangeEndOf(date(-179, -99))).to.equal(-98);
    // 4th century CE: 301 to 400, ending with 400.
    expect(rangeEndOf(date(301, 400))).to.equal(401);
  });

  it("gives nothing for a Date that is no range", () => {
    expect(rangeEndOf(date(-1000))).to.equal(null);
    expect(rangeEndOf(date(-1000, null, "guess"))).to.equal(null);
  });
});

describe("rangeBar", () => {
  it("runs from the first year to the end of the last", () => {
    // Two pixels per year from 1 CE.
    const x = (y: number) => (y - 1) * 2;
    expect(rangeBar({ from: 301, rangeEnd: 401 }, x)).to.deep.equal([600, 800]);
  });

  it("is never thinner than its hatching needs, growing from its start", () => {
    // All the Bible's years on a phone: an 80-year range is a few pixels.
    const x = (y: number) => (y + 4000) / 20;
    const [a, b] = rangeBar({ from: -179, rangeEnd: -98 }, x);
    expect(a).to.equal(x(-179));
    expect(b - a).to.equal(RANGE_MIN_PX);
  });

  it("is wide enough to show a few stripes", () => {
    expect(RANGE_MIN_PX).to.be.at.least(8);
  });
});

describe("a range on a Lane", () => {
  const coin = doc("coin", "Coin of Antiochus", "concept");

  it("is one Date with its range end, never a Span", () => {
    const [lane] = buildLanes([dated(coin, "minted", "180–100 BCE", date(-179, -99))], [], "Events");
    const [m] = lane.marks;
    expect(m.from).to.equal(-179);
    expect(m.to).to.equal(null);
    expect(m.rangeEnd).to.equal(-98);
    expect(m.text).to.equal("180–100 BCE");
    expect(m.name).to.equal("minted");
  });

  it("leaves a single Date with no range end", () => {
    const [lane] = buildLanes([dated(coin, "minted", "c. 150 BCE", date(-149, null, "approximate"))], [], "Events");
    expect(lane.marks[0].rangeEnd).to.equal(undefined);
  });

  it("keeps a Birth given as a range a Birth, not a lifespan", () => {
    const jacob = doc("jacob", "Jacob");
    const [lane] = buildLanes([dated(jacob, "born", "1850–1800 BCE", date(-1849, -1799))], [], "Events");
    expect(lane.marks).to.have.length(1);
    expect(lane.marks[0].name).to.equal("born");
    expect(lane.marks[0].to).to.equal(null);
  });

  it("draws a Span with range ends from the start's first year to the end's last, the ranges carried", () => {
    const jacob = doc("jacob", "Jacob");
    const [lane] = buildLanes(
      [
        dated(jacob, "born", "1900–1850 BCE", date(-1899, -1849)),
        dated(jacob, "died", "1760–1700 BCE", date(-1759, -1699)),
      ],
      [],
      "Events",
    );
    expect(lane.marks).to.have.length(1);
    const [span] = lane.marks;
    expect(span.from).to.equal(-1899);
    expect(span.to).to.equal(-1698);
    expect(span.rangeEnd).to.equal(undefined);
    expect(span.startRangeEnd).to.equal(-1848);
    expect(span.endRangeStart).to.equal(-1759);
  });

  it("makes an Event dated by a range one range mark", () => {
    const e = doc("e", "Temple rebuilt", "event");
    const [lane] = buildLanes([dated(e, "start", "c. 520–515 BCE", date(-519, -514, "approximate"))], [], "Events");
    expect(lane.id).to.equal("events");
    expect(lane.marks[0].rangeEnd).to.equal(-513);
    expect(lane.marks[0].label).to.equal("Temple rebuilt");
  });

  it("stretches the extent to the end of its last year", () => {
    const lanes = buildLanes([dated(coin, "minted", "200–100 BCE", date(-199, -99))], [], "Events");
    const [lo, hi] = extentOf(lanes);
    expect(lo).to.be.below(-199);
    expect(hi).to.be.above(-98);
    const [vlo, vhi] = vaultExtent(lanes);
    expect(vlo).to.be.below(-199);
    expect(vhi).to.be.above(-98);
  });
});

describe("a range partly outside the drawing limits", () => {
  const flint = doc("flint", "Flint blade", "concept");
  const rows = [dated(flint, "made", "5200–4900 BCE", date(-5199, -4899))];

  it("is drawn as far as the limits go", () => {
    const lanes = drawableLanes(buildLanes(rows, [], "Events"));
    expect(lanes).to.have.length(1);
    expect(lanes[0].marks[0].from).to.equal(-5199);
  });

  it("is not listed as not drawn", () => {
    expect(outsideLimits(rows)).to.deep.equal([]);
  });

  it("is listed when wholly outside", () => {
    const far = [dated(flint, "made", "7000–6000 BCE", date(-6999, -5999))];
    expect(outsideLimits(far)).to.have.length(1);
    expect(drawableLanes(buildLanes(far, [], "Events"))).to.deep.equal([]);
  });
});

describe("placing a range", () => {
  const d = doc("d", "Coin", "concept");
  const mark = (key: string, from: number, rangeEnd?: number): Mark => ({
    key,
    doc: d,
    label: key,
    text: key,
    from,
    to: null,
    rangeEnd,
    fromCertainty: "exact",
    toCertainty: "exact",
    type: "concept",
  });
  const px = (y: number) => y;

  it("places a lone range as a hatched bar over its years", () => {
    const [p] = placeMarks([mark("r", 100, 181)], px, 1000);
    expect(p.range).to.equal(true);
    expect(p.x).to.equal(100);
    expect(p.x2).to.equal(181);
  });

  it("gives a short range its minimum width", () => {
    const [p] = placeMarks([mark("r", 100, 101)], px, 1000);
    expect((p.x2 as number) - p.x).to.equal(RANGE_MIN_PX);
  });

  it("joins a Cluster with Dates too close to draw apart", () => {
    const out = placeMarks([mark("r", 100, 181), mark("a", 105)], px, 1000);
    expect(out).to.have.length(1);
    expect(out[0].marks.map((m) => m.key)).to.deep.equal(["r", "a"]);
    expect(out[0].x2).to.equal(null);
    expect(out[0].range).to.equal(undefined);
  });

  it("carries a point over its bar, as over a Span's", () => {
    const out = placeMarks([mark("r", 100, 181), mark("a", 150)], px, 1000);
    const point = out.find((p) => p.marks[0].key === "a")!;
    expect(point.overSpan).to.equal(true);
  });

  it("gives an Event dated by a range a hatched band", () => {
    const e = doc("e", "Temple rebuilt", "event");
    const m = { ...mark("e", 100, 160), doc: e, type: "event" as const };
    const lines = eventLines(placeMarks([m], px, 1000), px, [0, 1000]);
    expect(lines).to.have.length(1);
    expect(lines[0].x).to.equal(100);
    expect(lines[0].x2).to.equal(160);
    expect(lines[0].range).to.equal(true);
  });
});
