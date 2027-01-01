// The Hub's small Timeline (PLAN §16.9) keeps every Event naming its Subject
// in its Events row, whatever the Timeline's Lane rule says (ADR 0028).
import { describe, expect, it } from "vitest";
import type { DatedProperty, DocSummary, DocType } from "@/lib/api";
import { miniLanes } from "../MiniTimeline";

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
