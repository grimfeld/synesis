// The Events Lane's titles (spec #384): close Events share a title block, up
// to three, and more show a count; an Event's line shows only when wanted.
import { describe, expect, it } from "vitest";
import type { Certainty, DocSummary } from "../api";
import { placeMarks, type EventLine, type Mark } from "../timeline";
import { eventTitles, linesShown, wrapTitle } from "../timelineEventTitles";

function ev(id: string, from: number, to: number | null = null, title = id): Mark {
  const doc: DocSummary = {
    id,
    path: `${title}.md`,
    title,
    type: "event",
    folder: "",
    modified: 0,
    tags: [],
  } as unknown as DocSummary;
  const exact: Certainty = "exact";
  return {
    key: `${id}:date`,
    doc,
    label: title,
    text: String(from),
    from,
    to,
    fromCertainty: exact,
    toCertainty: exact,
    type: "event",
  };
}

// One plot pixel per year; the plot runs from 100 to 1000. Each letter is 6px.
const px = (y: number) => y;
const PLOT: [number, number] = [100, 1000];
const widthOf = (s: string) => s.length * 6;
const titles = (marks: Mark[], width = 120) =>
  eventTitles(placeMarks(marks, px, PLOT[1]), PLOT, widthOf, width);
const docs = (g: { marks: Mark[] }) => g.marks.map((m) => m.doc.id);

describe("eventTitles", () => {
  it("gives an Event alone its title on up to three lines, under its mark", () => {
    const [g] = titles([ev("flood", 300, null, "The flood covers the whole earth and every mountain")]);
    expect(g.x).toBe(300);
    expect(g.count).toBeNull();
    expect(g.titles).toHaveLength(1);
    expect(g.titles[0].lines).toEqual(["The flood covers the", "whole earth and", "every mountain"]);
  });

  it("shows two or three Events too close to separate together, one line each", () => {
    const groups = titles([ev("a", 300), ev("b", 340), ev("c", 380), ev("far", 700)]);
    expect(groups.map(docs)).toEqual([["a", "b", "c"], ["far"]]);
    expect(groups[0].titles.map((t) => t.lines)).toEqual([["a"], ["b"], ["c"]]);
    expect(groups[0].count).toBeNull();
    const two = titles([ev("a", 300, null, "A very long title that would wrap"), ev("b", 340)]);
    expect(two[0].titles.map((t) => t.lines.length)).toEqual([1, 1]);
  });

  it("separates Events whose titles have room side by side", () => {
    // 120px wide titles and an 8px gap: 128px apart is enough.
    expect(titles([ev("a", 300), ev("b", 428)]).map(docs)).toEqual([["a"], ["b"]]);
    expect(titles([ev("a", 300), ev("b", 427)]).map(docs)).toEqual([["a", "b"]]);
  });

  it("shows a count instead of titles beyond three close Events", () => {
    const groups = titles(["a", "b", "c", "d"].map((id, i) => ev(id, 300 + i * 20)));
    expect(groups).toHaveLength(1);
    expect(groups[0].count).toBe(4);
    expect(groups[0].titles).toEqual([]);
    expect(docs(groups[0])).toEqual(["a", "b", "c", "d"]);
  });

  it("counts every member of a Cluster as an Event", () => {
    // Points 5px apart merge into one Cluster, holding three Events with a fourth beside.
    const groups = titles([ev("a", 300), ev("b", 305), ev("c", 310), ev("d", 350)]);
    expect(groups).toHaveLength(1);
    expect(groups[0].count).toBe(4);
  });

  it("keeps a title inside the plot: a Span from before it starts at its edge", () => {
    const [span, late] = titles([ev("exile", 0, 400), ev("late", 990)]);
    expect(span.x).toBe(100);
    expect(late.x).toBe(1000 - 120);
  });

  it("leaves out Events off the plot", () => {
    expect(titles([ev("early", 50), ev("gone", 0, 90), ev("late", 1200)])).toEqual([]);
  });
});

describe("wrapTitle", () => {
  it("cuts the last line with an ellipsis when the title runs on", () => {
    expect(wrapTitle("one two three four", 50, widthOf, 2)).toEqual(["one two", "three…"]);
  });

  it("cuts a word wider than the line", () => {
    expect(wrapTitle("Mahershalalhashbaz", 60, widthOf, 3)).toEqual(["Mahershal…"]);
  });
});

describe("linesShown", () => {
  const line = (doc: string): EventLine => ({
    key: `${doc}:date`,
    doc,
    x: 300,
    x2: null,
    fromCertainty: "exact",
    toCertainty: "exact",
  });
  const all = [line("a"), line("b"), line("c")];

  it("draws every line when Event lines is on", () => {
    expect(linesShown(all, { all: true, active: new Set(), picked: null })).toEqual(all);
  });

  it("draws only the pointed-at and the picked Event's lines when it is off", () => {
    expect(linesShown(all, { all: false, active: new Set(), picked: null })).toEqual([]);
    expect(
      linesShown(all, { all: false, active: new Set(["b:date"]), picked: "c" }).map((l) => l.doc),
    ).toEqual(["b", "c"]);
  });
});
