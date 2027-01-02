// The Hub's small Timeline (PLAN §16.9) keeps every Event naming its Subject
// in its Events row, whatever the Timeline's Lane rule says (ADR 0028).
import { describe, expect, it } from "vitest";
import type { DatedProperty, DocSummary, DocType } from "@/lib/api";
import type { Mark } from "@/lib/timeline";
import { miniLabelPart, miniLanes, miniPlaced } from "../MiniTimeline";

function doc(id: string, title: string, type: DocType): DocSummary {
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
  };
}

function dated(d: DocSummary, name: string, year: number): DatedProperty {
  return {
    doc: d,
    name,
    text: `${-year} BCE`,
    date: { year, month: null, day: null, certainty: "exact", last_year: null },
    precision: "year",
  };
}

describe("miniLanes", () => {
  it("lists every Event naming the Subject, one Character or several", () => {
    const jeremiah = doc("jeremiah", "Jeremiah", "character");
    const discovery = doc("discovery", "Discovery of the book of the law", "event");
    const fall = doc("fall", "Fall of Jerusalem", "event");
    const lanes = miniLanes(
      jeremiah,
      [dated(jeremiah, "born", -650)],
      [
        { doc: discovery, dates: [dated(discovery, "start", -622)] },
        { doc: fall, dates: [dated(fall, "start", -587)] },
      ],
    );
    expect(lanes.map((l) => l.id)).toEqual(["own", "events"]);
    expect(lanes[1].marks.map((m) => m.doc.id)).toEqual(["discovery", "fall"]);
  });
});

describe("miniPlaced", () => {
  const coin = doc("coin", "Coin", "concept");
  const mark = (key: string, label: string, from: number, to: number | null, rangeEnd?: number): Mark => ({
    key,
    doc: coin,
    label,
    text: String(from),
    from,
    to,
    ...(rangeEnd == null ? {} : { rangeEnd }),
    fromCertainty: "exact",
    toCertainty: "exact",
    type: "concept",
  });

  it("reserves no label box for a range, which draws none, so a Span beside it keeps its label", () => {
    const x = (y: number) => y;
    const minted = mark("coin:minted", "minted", 0, null, 10);
    const span = mark("coin:span", "in use", 100, 400);
    const placed = miniPlaced([minted, span], x, 1000);
    const byKey = new Map(placed.map((p) => [p.key, p]));
    expect(byKey.get("coin:minted")?.range).toBe(true);
    expect(byKey.get("coin:minted")?.label).toBeNull();
    expect(byKey.get("coin:span")?.label).toBe("in use");
  });

  /** A Span from 100 to 400 with its range ends, drawn at x = year. */
  const span = (ends: Partial<Mark>): Mark => ({ ...mark("coin:span", "in use", 100, 400), ...ends });
  const place = (m: Mark) => miniPlaced([m], (y) => y, 1000)[0];

  it("puts a Span's label on its solid part after a hatched start, in light ink", () => {
    const p = place(span({ startRangeEnd: 120, fromCertainty: "approximate" }));
    expect(p.parts?.map((q) => q.hatched)).toEqual([true, false]);
    expect(miniLabelPart(p)).toEqual({ x: 120, x2: 400, faded: false });
    expect(p.label).toBe("in use");
  });

  it("keeps a Span's label on its solid start before a hatched end, faded where its start is", () => {
    const p = place(span({ endRangeStart: 380, fromCertainty: "approximate" }));
    expect(miniLabelPart(p)).toEqual({ x: 100, x2: 380, faded: true });
  });

  it("gives a Span with no solid part no label, and no room for one", () => {
    const p = place(span({ startRangeEnd: 300, endRangeStart: 200 }));
    expect(p.parts?.map((q) => q.hatched)).toEqual([true]);
    expect(miniLabelPart(p)).toBeNull();
    expect(p.label).toBeNull();
  });
});
