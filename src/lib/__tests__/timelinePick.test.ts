// The picked Subject's Lane (spec #444): its labels on several lines, its
// years, and which other Subjects share none of them.
import { describe, expect, it } from "vitest";
import type { DatedProperty, DocSummary, DocType, PlaceTie } from "../api";
import { FRONTMATTER } from "../docTypes";
import { buildLanes, placeMarks, TIMELINE_LIMITS, type Lane, type Mark } from "../timeline";
import {
  clusterGesture,
  dimmedLanes,
  laneName,
  laneYears,
  layoutPickedLane,
  markName,
  pickZoomView,
  lifePlaces,
  pickedLabelItems,
  pickedLane,
  spotEventFields,
  stackLabels,
  LABEL_GAP,
} from "../timelinePick";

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

/** A mark of `owner`'s on a Lane: its own Date, or an Event's copy (`echo`). */
function mark(owner: DocSummary, from: number, to: number | null = null, extra: Partial<Mark> = {}): Mark {
  return {
    key: `${owner.id}:${from}`,
    doc: owner,
    label: owner.title,
    text: String(from),
    from,
    to,
    fromCertainty: "exact",
    toCertainty: "exact",
    type: owner.type,
    ...extra,
  };
}

function lane(d: DocSummary | null, marks: Mark[]): Lane {
  return {
    id: d?.id ?? "events",
    title: d?.title ?? "Events",
    type: d?.type ?? "event",
    doc: d,
    first: Math.min(...marks.map((m) => m.from)),
    marks,
  };
}

describe("stackLabels", () => {
  // Every label is ten pixels wide per character, so widths read as text length.
  const w = (s: string) => s.length * 10;
  const PLOT: [number, number] = [0, 1000];

  it("keeps labels far apart on the first line", () => {
    const out = stackLabels(
      [
        { key: "a", x: 0, text: "aa" },
        { key: "b", x: 100, text: "bb" },
      ],
      w,
      PLOT,
      3,
    );
    expect(out.map((l) => [l.key, l.line])).to.deep.equal([
      ["a", 0],
      ["b", 0],
    ]);
  });

  it("moves a label that would overlap down a line, then further", () => {
    const out = stackLabels(
      [
        { key: "a", x: 0, text: "aaaa" },
        { key: "b", x: 20, text: "bb" },
        { key: "c", x: 30, text: "cc" },
        // Clear of "a" on the first line once "a" ends at 40, plus the gap.
        { key: "d", x: 60, text: "dd" },
      ],
      w,
      PLOT,
      3,
    );
    expect(Object.fromEntries(out.map((l) => [l.key, l.line]))).to.deep.equal({
      a: 0,
      b: 1,
      c: 2,
      d: 0,
    });
  });

  it("gives the marks' labels their lines before the Places', and leaves out a Place's that fits none", () => {
    const out = stackLabels(
      [
        { key: "place", x: 0, text: "pppp", place: "p" },
        { key: "a", x: 5, text: "aaaa" },
        { key: "b", x: 10, text: "bbbb" },
      ],
      w,
      PLOT,
      2,
    );
    expect(out.map((l) => [l.key, l.line])).to.deep.equal([
      ["a", 0],
      ["b", 1],
    ]);
  });

  it("lays labels out by where they start, not by the order given", () => {
    const out = stackLabels(
      [
        { key: "late", x: 20, text: "bb" },
        { key: "early", x: 0, text: "aaaa" },
      ],
      w,
      PLOT,
      3,
    );
    expect(Object.fromEntries(out.map((l) => [l.key, l.line]))).to.deep.equal({
      early: 0,
      late: 1,
    });
  });

  it("leaves out a label whose mark is outside the plot, rather than sliding it in", () => {
    const out = stackLabels(
      [
        { key: "before", x: -50, text: "aa" },
        { key: "after", x: 1200, text: "bb" },
        { key: "in", x: 500, text: "cc" },
      ],
      w,
      PLOT,
      3,
    );
    expect(out.map((l) => l.key)).to.deep.equal(["in"]);
  });

  it("ends an end-anchored label at its x", () => {
    const [l] = stackLabels([{ key: "a", x: 500, text: "aaa", anchor: "end" }], w, PLOT, 3);
    expect(l.x).to.equal(470);
  });

  it("slides a label in from an edge rather than clipping it", () => {
    const out = stackLabels(
      [
        { key: "right", x: 990, text: "aaa" },
        { key: "left", x: 10, text: "bbb", anchor: "end" },
      ],
      w,
      PLOT,
      3,
    );
    expect(Object.fromEntries(out.map((l) => [l.key, l.x]))).to.deep.equal({
      right: 970,
      left: 0,
    });
  });
});

describe("laneYears", () => {
  it("runs from a Subject's first Date to its last, a Span to its end", () => {
    const david = doc("david");
    expect(laneYears(lane(david, [mark(david, -1040, -970), mark(david, -1010)]))).to.deep.equal([
      -1040, -970,
    ]);
  });

  it("leaves out the Events on its Lane when it has Dates of its own", () => {
    const david = doc("david");
    const goliath = doc("goliath-falls", "event");
    expect(
      laneYears(lane(david, [mark(david, -1040, -970), mark(goliath, -1100, null, { echo: true })])),
    ).to.deep.equal([-1040, -970]);
  });

  it("is a Lane made of Events alone: their years", () => {
    const timothy = doc("timothy");
    const ev = doc("ev", "event");
    const other = doc("ev2", "event");
    expect(laneYears(lane(timothy, [mark(ev, 50), mark(other, 60, 62)]))).to.deep.equal([50, 62]);
  });

  it("runs on to the drawing limit for a Span that runs on", () => {
    const city = doc("jerusalem", "place");
    expect(laneYears(lane(city, [mark(city, -3000, null, { runsOn: true })]))).to.deep.equal([
      -3000,
      TIMELINE_LIMITS[1],
    ]);
  });
});

describe("dimmedLanes", () => {
  const abraham = doc("abraham");
  const isaac = doc("isaac");
  const david = doc("david");
  const ev = doc("flood", "event");
  const lanes = [
    lane(null, [mark(ev, -2370)]),
    lane(abraham, [mark(abraham, -2018, -1843)]),
    lane(isaac, [mark(isaac, -1918, -1738)]),
    lane(david, [mark(david, -1107, -1037)]),
  ];

  it("dims the Subjects that share no year with the picked one", () => {
    expect([...dimmedLanes(lanes, [-2018, -1843])]).to.deep.equal(["david"]);
  });

  it("counts a shared first or last year as shared", () => {
    expect([...dimmedLanes(lanes, [-1738, -1107])].sort()).to.deep.equal(["abraham"]);
  });

  it("counts the Events on a Lane: a Subject with one there in those years is not dimmed", () => {
    const peter = doc("peter");
    const confession = doc("confession", "event");
    const withEvent = [...lanes, lane(peter, [mark(peter, 64), mark(confession, -1900, null, { echo: true })])];
    expect(dimmedLanes(withEvent, [-2018, -1843]).has("peter")).to.equal(false);
  });

  it("never dims the Events Lane", () => {
    expect(dimmedLanes(lanes, [3000, 3001]).has("events")).to.equal(false);
  });
});

describe("pickedLane", () => {
  const david = doc("david");
  const ev = doc("anointed", "event");
  const lanes = [
    lane(null, [mark(ev, -1077)]),
    lane(david, [mark(david, -1107, -1037), mark(ev, -1077, null, { echo: true, key: "david:ev" })]),
  ];

  it("is the picked Subject's whole Lane, every Event on it labelled", () => {
    const l = pickedLane(lanes, { kind: "subject", id: "david" });
    expect(l?.id).to.equal("david");
    expect(l?.marks).to.have.length(2);
    expect(l?.marks.some((m) => m.echo)).to.equal(false);
  });

  it("is null once the Subject has no Lane: deleted, or its Dates removed", () => {
    expect(pickedLane(lanes, { kind: "subject", id: "goliath" })).to.equal(null);
  });

  it("is never the Events Lane", () => {
    expect(pickedLane(lanes, { kind: "subject", id: "events" })).to.equal(null);
  });
});

describe("lifePlaces", () => {
  const jesus = doc("jesus");
  const tie = (kind: PlaceTie["kind"], place: string, character = jesus): PlaceTie => ({
    character,
    place: doc(place, "place"),
    kind,
    event: null,
    date: null,
    start: null,
    end: null,
  });

  it("is a Character's birth and death Places, and none of its other Places", () => {
    const ties = [tie("born", "bethlehem"), tie("places", "nazareth"), tie("died", "jerusalem")];
    const out = lifePlaces(ties, "jesus");
    expect(out.born?.id).to.equal("bethlehem");
    expect(out.died?.id).to.equal("jerusalem");
  });

  it("is someone else's for nobody", () => {
    expect(lifePlaces([tie("born", "ur", doc("abraham"))], "jesus")).to.deep.equal({});
  });
});

describe("pickedLabelItems", () => {
  const jesus = doc("jesus");
  const year = (y: number) => ({ year: y, month: null, day: null, certainty: "exact" as const, last_year: null });
  const row = (name: string, y: number): DatedProperty => ({
    doc: jesus,
    name,
    text: String(y),
    date: year(y),
    precision: "year",
  });
  const px = (y: number) => y + 100;
  const placesOf = { born: doc("bethlehem", "place"), died: doc("jerusalem", "place") };

  it("labels each mark, and puts the Places at either end of a born–died Span", () => {
    const [lane] = buildLanes([row("born", -4), row("died", 30), row("baptised", 29)], [], "Events");
    const items = pickedLabelItems(placeMarks(lane.marks, px, 1000), placesOf, [0, 1000]);
    expect(items.map((i) => [i.text, i.x, i.anchor ?? "start", i.place ?? null])).to.deep.equal([
      ["jesus", 96, "start", null],
      ["bethlehem", 96, "start", "bethlehem"],
      ["jerusalem", 130, "end", "jerusalem"],
      ["baptised", 129, "start", null],
    ]);
  });

  it("puts a Place beside a lone Born Date", () => {
    const [lane] = buildLanes([row("born", -4)], [], "Events", (n) => (n === "born" ? "Born" : n));
    const items = pickedLabelItems(placeMarks(lane.marks, px, 1000), { born: placesOf.born }, [0, 1000]);
    expect(items.map((i) => [i.text, i.x])).to.deep.equal([
      ["Born", 96],
      ["bethlehem", 96],
    ]);
  });

  it("starts a Span's label where its bar comes into view", () => {
    const [lane] = buildLanes([row("born", -4), row("died", 30)], [], "Events");
    const items = pickedLabelItems(placeMarks(lane.marks, px, 1000), {}, [110, 1000]);
    expect(items.map((i) => [i.text, i.x])).to.deep.equal([["jesus", 110]]);
  });

  it("gives a Cluster no label but its count, and still its Place", () => {
    const [lane] = buildLanes([row("born", -4), row("circumcised", -4)], [], "Events");
    const items = pickedLabelItems(placeMarks(lane.marks, px, 1000), { born: placesOf.born }, [0, 1000]);
    expect(items.map((i) => i.text)).to.deep.equal(["bethlehem"]);
  });
});

describe("pickZoomView", () => {
  it("shows a Subject's years with a tenth of them to spare on each side", () => {
    expect(pickZoomView([-4, 96])).to.deep.equal([-14, 106]);
  });

  it("gives a short life or a lone Date some years around it", () => {
    expect(pickZoomView([64, 64])).to.deep.equal([59, 69]);
    expect(pickZoomView([10, 20])).to.deep.equal([5, 25]);
  });

  it("stays inside the drawing limits", () => {
    const [lo, hi] = pickZoomView([TIMELINE_LIMITS[0], TIMELINE_LIMITS[1]]);
    expect(lo).to.equal(TIMELINE_LIMITS[0]);
    expect(hi).to.equal(TIMELINE_LIMITS[1]);
  });
});

describe("clusterGesture", () => {
  const david = doc("david");
  const cluster = (marks: Mark[]) => ({ key: "c", marks, x: 0, x2: null, label: null });

  it("zooms a Cluster whose Dates differ", () => {
    const p = cluster([mark(david, -1010), mark(david, -1000)]);
    expect(clusterGesture(p, [-1500, -500])).to.equal("zoom");
  });

  it("lists a Cluster whose Dates are identical: no zoom can split it", () => {
    const p = cluster([mark(david, -1000), mark(doc("e", "event"), -1000)]);
    expect(clusterGesture(p, [-1500, -500])).to.equal("list");
  });

  it("lists a Cluster still together at the closest zoom", () => {
    const p = cluster([mark(david, -1000), mark(david, -999.99)]);
    expect(clusterGesture(p, [-1000.5, -999.5])).to.equal("list");
  });
});

describe("markName", () => {
  const jesus = doc("Jesus");

  it("says a Span's title and its Dates", () => {
    const m = mark(jesus, -4, 33, { label: "Jesus", text: "2 BCE – 33 CE" });
    expect(markName(m)).to.equal("Jesus, 2 BCE – 33 CE");
  });

  it("says which Date a point is", () => {
    const m = mark(jesus, 26, null, { label: "Baptised", text: "26 CE" });
    expect(markName(m)).to.equal("Jesus, Baptised 26 CE");
  });

  it("says an Event's title on a Subject's Lane", () => {
    const ev = doc("Crucifixion", "event");
    const m = mark(ev, 33, null, { label: "Crucifixion", text: "14 Nisan 33 CE" });
    expect(markName(m)).to.equal("Crucifixion, 14 Nisan 33 CE");
  });
});

describe("laneName", () => {
  it("says a Subject's title and its own Dates, not the Events on its Lane", () => {
    const david = doc("David");
    const ev = doc("Anointing", "event");
    const l = lane(david, [
      mark(david, -1040, -970, { label: "David", text: "1040 BCE – 970 BCE" }),
      mark(ev, -1025, null, { label: "Anointing", text: "1025 BCE" }),
      mark(david, -1010, null, { label: "Crowned", text: "1010 BCE", key: "d:crowned" }),
    ]);
    expect(laneName(l)).to.equal("David, 1040 BCE – 970 BCE, Crowned 1010 BCE");
  });

  it("says the title alone on a Lane of Events only", () => {
    const peter = doc("Peter");
    const l = lane(peter, [mark(doc("Pentecost", "event"), 30, null, { label: "Pentecost" })]);
    expect(laneName(l)).to.equal("Peter");
  });
});

describe("layoutPickedLane", () => {
  it("merges a mark whose label fits no line under the cap into a Cluster", () => {
    const s = doc("s");
    const marks = [mark(s, 0, null, { label: "aaaa" }), mark(s, 1, null, { label: "bbbb" }), mark(s, 2, null, { label: "cccc" })];
    // Twenty pixels a year: the marks stand apart, but their labels overlap.
    const placed = placeMarks(marks, (y) => y * 20 + 100, 1000);
    expect(placed).to.have.length(3);
    const out = layoutPickedLane(placed, {}, [0, 1000], (t) => t.length * 10, 2);
    expect(out.placed.map((p) => p.marks.map((m) => m.label))).to.deep.equal([["aaaa"], ["bbbb", "cccc"]]);
    expect(out.placed[1]).to.include({ key: "cluster:s:1", x: 130, x2: null, label: "2" });
    expect(out.labels.map((l) => [l.key, l.line])).to.deep.equal([["s:0", 0]]);
  });

  describe("never Clusters a Span: the life bar and both its Places stay", () => {
    const paul = doc("Paul");
    const places = { born: doc("Tarsus", "place"), died: doc("Rome", "place") };
    const life = (from: number, to: number) =>
      mark(paul, from, to, { key: "Paul:born-died", label: "Paul", text: `${from} – ${to}` });
    const events = (years: number[], name = "Event") =>
      years.map((y, i) => {
        const ev = doc(`${name} ${i}`, "event");
        return mark(ev, y, null, { key: `e${i}`, label: ev.title });
      });
    const width = (t: string) => t.length * 5.7;
    function check(out: ReturnType<typeof layoutPickedLane>, from: number, to: number) {
      const bar = out.placed.find((p) => p.key === "Paul:born-died");
      expect(bar, "the life is still a bar of its own").toBeDefined();
      expect(bar!.marks).to.have.length(1);
      expect(bar!.x2).to.equal(to);
      expect(bar!.x).to.equal(from);
      for (const p of out.placed) if (p.marks.length > 1) expect(p.marks.every((m) => m.to == null)).to.equal(true);
      const texts = out.labels.map((l) => l.text);
      expect(texts).to.include("Tarsus");
      expect(texts).to.include("Rome");
      expect(out.labels.find((l) => l.text === "Rome")!.x).to.equal(to - width("Rome"));
    }

    it("with Events crowding the start of a life: 40–110, Events at 28 to 40", () => {
      const marks = [life(40, 110), ...events([28, 31, 34, 37, 40], "Journey")];
      const out = layoutPickedLane(placeMarks(marks, (y) => y * 6, 1000), places, [0, 1000], width, 4);
      check(out, 240, 660);
    });

    it("with Events in its first years: 4.5–50, Events in years 1 to 5", () => {
      const marks = [life(4.5, 50), ...events([1, 2, 3, 4, 5])];
      const px = (y: number) => 100 + y * 20;
      const out = layoutPickedLane(placeMarks(marks, px, 1100), places, [100, 1100], width, 3);
      check(out, 190, 1100);
    });
  });

  it("gives a lone point the line a Span's label held when no other point can join it", () => {
    const s = doc("s");
    const marks = [mark(s, 0, 40, { key: "s:life", label: "a long life" }), mark(s, 1, null, { label: "pt" })];
    const placed = placeMarks(marks, (y) => y * 10 + 100, 1000);
    const out = layoutPickedLane(placed, {}, [0, 1000], (t) => t.length * 10, 1);
    expect(out.placed.map((p) => [p.key, p.x2])).to.deep.equal([["s:life", 500], ["s:1", null]]);
    expect(out.labels.map((l) => [l.key, l.line])).to.deep.equal([["s:1", 0]]);
  });

  // A small seeded generator (mulberry32), so a failure replays.
  function rng(seed: number) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const w = (s: string) => s.length * 6;
  const PLOT: [number, number] = [100, 700];

  /** A picked Lane of `n` marks, points and Spans, some outside the plot. */
  function genLane(r: () => number): Mark[] {
    const owner = doc("subject");
    const n = 1 + Math.floor(r() * 40);
    const out: Mark[] = [];
    for (let i = 0; i < n; i++) {
      const from = Math.floor(r() * 140) - 20;
      const span = r() < 0.25;
      const to = span ? from + 1 + Math.floor(r() * 40) : null;
      const label = "x".repeat(1 + Math.floor(r() * 18));
      const ev = r() < 0.6 ? doc(`e${i}`, "event") : owner;
      // The Subject's own Spans are lives, with a birth and a death Place.
      const key = span && ev === owner ? `m${i}:born-died` : `m${i}`;
      out.push(mark(ev, from, to, { key, label, type: ev.type }));
    }
    return out;
  }

  it("labels every lone point within the line cap, merging only points into Clusters; every Span stays a bar", () => {
    for (let seed = 1; seed <= 400; seed++) {
      const r = rng(seed);
      const marks = genLane(r);
      const scale = 2 + r() * 10;
      const px = (y: number) => 100 + y * scale;
      const maxLines = 1 + Math.floor(r() * 4);
      const placed = placeMarks(marks, px, PLOT[1]);
      const places = r() < 0.5 ? { born: doc("bethlehem", "place"), died: doc("jerusalem", "place") } : {};
      const out = layoutPickedLane(placed, places, PLOT, w, maxLines);
      const labelled = new Map(out.labels.map((l) => [l.key, l]));
      // Every Span is still drawn as its own bar, where `placeMarks` put it.
      for (const s of placed.filter((p) => p.x2 != null)) {
        const bar = out.placed.find((p) => p.key === s.key);
        expect(bar, `seed ${seed}: ${s.key} lost its bar`).toBeDefined();
        expect(bar!.x2, `seed ${seed}: ${s.key}`).to.equal(s.x2);
        expect(bar!.marks, `seed ${seed}: ${s.key}`).to.have.length(1);
      }
      // Only points make Clusters.
      for (const p of out.placed)
        if (p.marks.length > 1) {
          expect(p.x2, `seed ${seed}: ${p.key}`).toBeNull();
          for (const m of p.marks) expect(m.to == null && !m.runsOn, `seed ${seed}: ${p.key} holds ${m.key}`).to.equal(true);
        }
      for (const p of out.placed) {
        if (p.marks.length > 1 || p.x2 != null) continue;
        if (p.x < PLOT[0] || p.x > PLOT[1]) continue;
        const l = labelled.get(p.key);
        expect(l, `seed ${seed}: ${p.key} unlabelled`).toBeDefined();
        expect(l!.line, `seed ${seed}`).toBeLessThan(maxLines);
      }
      // Nothing is lost: every mark is still drawn, alone or in a Cluster.
      const keys = out.placed.flatMap((p) => p.marks.map((m) => m.key)).sort();
      expect(keys, `seed ${seed}`).to.deep.equal(marks.map((m) => m.key).sort());
      // And no two labels on a line overlap.
      for (const a of out.labels)
        for (const b of out.labels)
          if (a !== b && a.line === b.line && a.x <= b.x)
            expect(a.x + w(a.text) + LABEL_GAP, `seed ${seed}: ${a.key} / ${b.key}`).toBeLessThanOrEqual(b.x + 1e-9);
    }
  });
});

describe("spotEventFields", () => {
  // What the New Event window opens with after a double-click on an empty
  // spot (#446), read back as the front matter Create would write.
  const written = (fields: Record<string, string>) => FRONTMATTER.event!(fields);

  it("fills in only the Start Date off a picked Lane", () => {
    expect(written(spotEventFields("c. 1500 BCE", null, []))).toEqual({ start: "c. 1500 BCE" });
  });

  it("names the picked Character", () => {
    const paul = doc("Paul");
    const fields = spotEventFields("33 CE", lane(paul, []), [paul]);
    expect(written(fields)).toEqual({ start: "33 CE", characters: ["[[Paul]]"] });
  });

  it("names the picked Place", () => {
    const ephesus = doc("Ephesus", "place");
    const fields = spotEventFields("33 CE", lane(ephesus, []), [ephesus]);
    expect(written(fields)).toEqual({ start: "33 CE", place: "[[Ephesus]]" });
  });

  it("links the picked Place itself when another Place shares its title", () => {
    // Two Places called Antioch: the Lane's is the one in `places/syria/`.
    const pisidia = { ...doc("Antioch", "place"), id: "pisidia", path: "places/pisidia/Antioch.md" };
    const syria = { ...doc("Antioch", "place"), id: "syria", path: "places/syria/Antioch.md" };
    const fields = spotEventFields("33 CE", lane(syria, []), [pisidia, syria]);
    expect(fields.place).toBe("Antioch");
    // The dialog's Place picker leaves out the one filled in, by its id.
    expect(fields.place_id).toBe("syria");
    expect(written(fields)).toEqual({ start: "33 CE", place: "[[places/syria/Antioch|Antioch]]" });
    // Another Place typed in the dialog clears the link (Dialogs.tsx): the name typed wins.
    expect(written({ ...fields, place: "Ephesus", place_link: "" })).toEqual({
      start: "33 CE",
      place: "[[Ephesus]]",
    });
  });

  it("names no other kind of Subject", () => {
    const journey = doc("First journey", "journey");
    expect(written(spotEventFields("33 CE", lane(journey, []), [journey]))).toEqual({
      start: "33 CE",
    });
  });
});

describe("a Date that is a range on the picked Lane (ADR 0036)", () => {
  const jacob = doc("jacob");
  const bethel = doc("bethel", "place");
  const rangeRow = (name: string, y: number, last: number): DatedProperty => ({
    doc: jacob,
    name,
    text: "range",
    date: { year: y, month: null, day: null, certainty: "exact", last_year: last },
    precision: "year",
  });
  const px = (y: number) => y + 2000;

  it("keeps the Place of a Birth given as a range, at the bar's start", () => {
    const [lane] = buildLanes([rangeRow("born", -1899, -1850)], [], "Events", (n) => (n === "born" ? "Born" : n));
    const items = pickedLabelItems(placeMarks(lane.marks, px, 1000), { born: bethel }, [0, 1000]);
    expect(items.map((i) => [i.text, i.x, i.place ?? null])).to.deep.equal([
      ["Born", 101, null],
      ["bethel", 101, "bethel"],
    ]);
  });

  it("gives the Subject's years to the end of the range's last year", () => {
    const [lane] = buildLanes([rangeRow("born", -1899, -1850)], [], "Events");
    expect(laneYears(lane)).to.deep.equal([-1899, -1849]);
  });
});
