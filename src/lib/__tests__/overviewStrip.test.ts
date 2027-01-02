// The Overview strip (CONTEXT.md) and the written range: the pure maths the
// Timeline's strip draws and drags with (`src/lib/overviewStrip.ts`).
import { describe, expect, it } from "vitest";
import type { BibleDate, DatedProperty, DocSummary } from "../api";
import {
  centreOn,
  stripDrag,
  stripGrip,
  stripWindow,
  stripYear,
  STRIP_MIN_WINDOW_PX,
  stripMarks,
  stripOutside,
  stripRanges,
  STRIP_RANGE_MIN_PX,
  stripTicks,
  stripX,
  STRIP_LABEL_PX,
  writtenRange,
  type Strip,
  type StripLabel,
} from "../overviewStrip";

const EN = {
  bce: "BCE",
  ce: "CE",
  number: (n: number) => n.toLocaleString("en"),
  years: (n: string, count: number) => `${n} year${count === 1 ? "" : "s"}`,
};
const FR = {
  bce: "av. n. è.",
  ce: "de n. è.",
  number: (n: number) => n.toLocaleString("fr"),
  years: (n: string, count: number) => `${n} an${count > 1 ? "s" : ""}`,
};

describe("writtenRange", () => {
  it("writes the years on screen as people say them, with how many", () => {
    // 1100 BCE is astronomical -1099, 1000 BCE is -999.
    expect(writtenRange([-1099, -999], EN)).to.equal("1100 BCE – 1000 BCE · 100 years");
  });

  it("writes them in French", () => {
    expect(writtenRange([-1099, -999], FR)).to.equal(
      "1100 av. n. è. – 1000 av. n. è. · 100 ans",
    );
  });

  it("crosses the change of era without a year 0", () => {
    expect(writtenRange([-9, 30], EN)).to.equal("10 BCE – 30 CE · 39 years");
  });

  it("counts one year at the closest zoom, and groups long counts in the app language", () => {
    expect(writtenRange([33, 34], EN)).to.equal("33 CE – 34 CE · 1 year");
    expect(writtenRange([-4999, 2500], EN)).to.equal("5000 BCE – 2500 CE · 7,499 years");
    expect(writtenRange([-4999, 2500], FR)).to.match(/^5000 av\. n\. è\. – 2500 de n\. è\. · 7\s499 ans$/);
  });
});

// 1000 years over 500px: two years a pixel.
const STRIP: Strip = { extent: [-1499, -499], width: 500 };

describe("the strip's window", () => {
  it("covers the view's years on the strip", () => {
    expect(stripWindow([-1299, -1099], STRIP)).to.deep.equal({ x: 100, width: 100 });
    expect(stripYear(100, STRIP)).to.equal(-1299);
  });

  it("covers the whole strip at Fit all", () => {
    expect(stripWindow(STRIP.extent, STRIP)).to.deep.equal({ x: 0, width: 500 });
  });

  it("stays wide enough to grab when the view is a few years, centred on them", () => {
    const w = stripWindow([-1000, -999], STRIP);
    expect(w.width).to.equal(STRIP_MIN_WINDOW_PX);
    expect(w.x + w.width / 2).to.be.closeTo(249.75, 0.01);
  });

  it("is cut to the strip where the view runs past the Vault's years", () => {
    expect(stripWindow([-1599, -1399], STRIP)).to.deep.equal({ x: 0, width: 50 });
    expect(stripWindow([-599, 1], STRIP)).to.deep.equal({ x: 450, width: 50 });
  });
});

describe("pressing the strip", () => {
  const view = [-1299, -1099] as [number, number]; // x 100 to 200

  it("grabs the window inside it, either edge on it, and anything else is elsewhere", () => {
    expect(stripGrip(150, view, STRIP)).to.equal("window");
    expect(stripGrip(98, view, STRIP)).to.equal("from");
    expect(stripGrip(203, view, STRIP)).to.equal("to");
    expect(stripGrip(40, view, STRIP)).to.equal("elsewhere");
    expect(stripGrip(400, view, STRIP)).to.equal("elsewhere");
  });

  it("keeps the inside of a narrow window to move it, its edges just outside", () => {
    const narrow = [-1000, -999] as [number, number];
    const w = stripWindow(narrow, STRIP);
    expect(stripGrip(w.x + w.width / 2, narrow, STRIP)).to.equal("window");
    expect(stripGrip(w.x - 3, narrow, STRIP)).to.equal("from");
    expect(stripGrip(w.x + w.width + 3, narrow, STRIP)).to.equal("to");
  });
});

describe("dragging on the strip", () => {
  const view = [-1299, -1099] as [number, number];

  it("moves the view with the window, its width kept", () => {
    expect(stripDrag(view, "window", 50, STRIP)).to.deep.equal([-1199, -999]);
    expect(stripDrag(view, "window", -50, STRIP)).to.deep.equal([-1399, -1199]);
  });

  it("zooms by moving one edge, the other staying put", () => {
    expect(stripDrag(view, "from", -50, STRIP)).to.deep.equal([-1399, -1099]);
    expect(stripDrag(view, "to", 50, STRIP)).to.deep.equal([-1299, -999]);
  });

  it("never pulls an edge past the other: one year is the closest zoom", () => {
    expect(stripDrag(view, "from", 400, STRIP)).to.deep.equal([-1100, -1099]);
    expect(stripDrag(view, "to", -400, STRIP)).to.deep.equal([-1299, -1298]);
  });

  it("stops an edge at the drawing limits", () => {
    const wide: Strip = { extent: [-4999, 2500], width: 750 }; // ten years a pixel
    expect(stripDrag([-4900, -4000], "from", -100, wide)).to.deep.equal([-4999, -4000]);
    expect(stripDrag([2000, 2400], "to", 100, wide)).to.deep.equal([2000, 2500]);
    expect(stripDrag([2000, 2400], "window", 100, wide)).to.deep.equal([2100, 2500]);
  });
});

describe("centreOn", () => {
  it("centres the view on a year, its width kept", () => {
    expect(centreOn([-1299, -1099], -700)).to.deep.equal([-800, -600]);
  });

  it("stays inside the drawing limits", () => {
    expect(centreOn([0, 1000], 2400)).to.deep.equal([1500, 2500]);
  });
});

function doc(id: string): DocSummary {
  return {
    id,
    path: `${id}.md`,
    title: id,
    label: id,
    type: "character",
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

function dated(id: string, name: string, year: number | null): DatedProperty {
  const date: BibleDate | null =
    year === null ? null : { year, month: null, day: null, certainty: "exact", last_year: null };
  return { doc: doc(id), name, text: `${year}`, date, precision: year === null ? null : "year" };
}

describe("stripMarks", () => {
  it("marks where the Dates are, counting the ones that fall together", () => {
    const marks = stripMarks(
      [
        dated("david", "born", -1040),
        dated("david", "died", -970),
        dated("saul", "died", -1040),
        dated("solomon", "died", -599), // x 450
      ],
      STRIP,
    );
    expect(marks).to.deep.equal([
      { x: 228, count: 2 }, // -1040 → x 229.5, in the bin from 228
      { x: 264, count: 1 }, // -970 → x 264.5
      { x: 450, count: 1 },
    ]);
  });

  it("leaves out Dates it cannot read and Dates outside the drawing limits", () => {
    const wide: Strip = { extent: [-4999, 2500], width: 750 };
    const marks = stripMarks(
      [dated("adam", "created", -9000), dated("x", "someday", null), dated("paul", "died", 67)],
      wide,
    );
    expect(marks).to.have.length(1);
    expect(marks[0].count).to.equal(1);
  });
});

describe("stripTicks", () => {
  const wide: Strip = { extent: [-2000, 100], width: 900 };
  const phone: Strip = { extent: [-2000, 100], width: 290 };
  /** Where each label's text runs, by its anchor. */
  const box = (l: StripLabel) =>
    l.anchor === "start"
      ? [l.x, l.x + STRIP_LABEL_PX]
      : l.anchor === "end"
        ? [l.x - STRIP_LABEL_PX, l.x]
        : [l.x - STRIP_LABEL_PX / 2, l.x + STRIP_LABEL_PX / 2];

  it("writes fewer years on a phone, never one running past an edge or into the next", () => {
    const many = stripTicks(wide);
    const few = stripTicks(phone);
    expect(few.length).to.be.greaterThan(1);
    expect(few.length).to.be.lessThan(many.length);
    for (const s of [wide, phone]) {
      const boxes = stripTicks(s).map(box);
      for (const [a, b] of boxes) {
        expect(a).to.be.at.least(0);
        expect(b).to.be.at.most(s.width);
      }
      for (let i = 1; i < boxes.length; i++) expect(boxes[i][0]).to.be.greaterThan(boxes[i - 1][1]);
    }
  });

  it("keeps a year near an edge, its label turned inwards", () => {
    // The demo Vault on a 390px phone: 4273 BCE – 348 CE over 374px.
    const s: Strip = { extent: [-4272, 348], width: 374 };
    const labels = stripTicks(s);
    expect(labels.map((l) => l.year)).to.deep.equal([-3999, -1999, 1]);
    expect(labels.map((l) => l.anchor)).to.deep.equal(["start", "middle", "end"]);
    expect(labels[0].x).to.be.closeTo(stripX(-3999, s), 0.001);
  });

  it("writes round years, as the axis does", () => {
    expect(
      stripTicks(wide).every(({ year: y }) => y === 1 || (1 - y) % 100 === 0 || y % 100 === 0),
    ).to.equal(true);
  });
});

describe("stripOutside", () => {
  // One pixel a year.
  const s: Strip = { extent: [-1000, 0], width: 1000 };
  it("covers what lies on each side of the Period, its last year left whole", () => {
    expect(stripOutside({ from: -800, to: -301 }, s)).toEqual([
      { x: 0, width: 200 },
      { x: 700, width: 300 },
    ]);
  });
  it("covers one side only at an open end or one past the strip, and nothing with no Period", () => {
    expect(stripOutside({ from: -800, to: null }, s)).toEqual([{ x: 0, width: 200 }]);
    expect(stripOutside({ from: null, to: -301 }, s)).toEqual([{ x: 700, width: 300 }]);
    expect(stripOutside({ from: -3000, to: 500 }, s)).toEqual([]);
    expect(stripOutside(null, s)).toEqual([]);
  });
  it("covers the whole strip, never more, for a Period past it", () => {
    expect(stripOutside({ from: 100, to: 200 }, s)).toEqual([{ x: 0, width: 1000 }]);
    expect(stripOutside({ from: -3000, to: -2000 }, s)).toEqual([{ x: 0, width: 1000 }]);
  });
});

describe("stripRanges (a Date that is a range)", () => {
  const range = (id: string, year: number, last: number): DatedProperty => ({
    doc: doc(id),
    name: "made",
    text: "range",
    date: { year, month: null, day: null, certainty: "exact", last_year: last },
    precision: "year",
  });

  it("draws a range over its years, to the end of its last, and not as a Date mark", () => {
    // STRIP: -1499 to -499 over 500px, two years a pixel.
    const rows = [range("coin", -1099, -1000), dated("david", "born", -1040)];
    expect(stripRanges(rows, STRIP)).to.deep.equal([{ x: 200, width: 50 }]);
    expect(stripMarks(rows, STRIP)).to.deep.equal([{ x: 228, count: 1 }]);
  });

  it("is never thinner than its hatching needs", () => {
    const [r] = stripRanges([range("coin", -1099, -1099)], STRIP);
    expect(r.x).to.equal(200);
    expect(r.width).to.equal(STRIP_RANGE_MIN_PX);
  });

  it("joins ranges that overlap into one stretch, in order", () => {
    const out = stripRanges(
      [range("b", -699, -600), range("a", -1099, -1000), range("c", -1049, -950)],
      STRIP,
    );
    expect(out).to.deep.equal([
      { x: 200, width: 75 },
      { x: 400, width: 50 },
    ]);
  });

  it("is cut to the strip and the drawing limits", () => {
    const wide: Strip = { extent: [-4999, 2500], width: 750 };
    const [r] = stripRanges([range("flint", -5199, -4899)], wide);
    expect(r.x).to.equal(0);
    expect(r.width).to.be.closeTo((101 * 750) / 7499, 1e-9);
    expect(stripRanges([range("far", -6999, -5999)], wide)).to.deep.equal([]);
  });
});
