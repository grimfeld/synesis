// Timeline geometry (spec #384): Subjects packed into shared rows, in sections by kind.
import { describe, expect, it } from "vitest";
import type {
  DatedProperty,
  DocSummary,
  DocType,
  EventCharacters,
  EventLink,
} from "../api";
import { buildLanes, panView, type Mark } from "../timeline";
import {
  cutName,
  footprintYears,
  foldSections,
  NAME_STOP,
  nameAtRight,
  nameX,
  packRows,
  placeRow,
  placeSubject,
  rowsInView,
  rowsLayout,
  rowStops,
  rowsWindow,
  rowMarks,
  rowSubjects,
  stepStop,
  subjectBar,
  subjectStops,
  yearsPerPx,
  type PackItem,
} from "../timelineRows";

function doc(
  id: string,
  title: string,
  type: DocType = "character",
): DocSummary {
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

function dated(d: DocSummary, name: string, year: number): DatedProperty {
  return {
    doc: d,
    name,
    text: `${Math.abs(year)}`,
    date: { year, month: null, day: null, certainty: "exact", last_year: null },
    precision: "year",
  };
}

/** The Subject Lanes `rows` make, by id. */
const lanesOf = (
  rows: DatedProperty[],
  links: EventLink[] = [],
  rule?: { characters: EventCharacters[]; docs: DocSummary[] },
) =>
  new Map(
    buildLanes(rows, links, "Events", (n) => n, rule).map((l) => [l.id, l]),
  );

const item = (
  id: string,
  from: number,
  to: number | null,
  nameW = 40,
  type: DocType = "character",
  runsOn = false,
): PackItem => ({ id, type, from, to, nameW, runsOn });

/** Each row's Subject ids, in order. */
const ids = (rows: PackItem[][]) => rows.map((r) => r.map((i) => i.id));

describe("packRows", () => {
  it("puts two Subjects in one row only when neither their bars nor their names overlap", () => {
    // One year per pixel. A runs 0–100 with its 40px name above its start:
    // B, starting at 50, overlaps the bar; C, at 200, is clear of both.
    const [s] = packRows(
      [item("a", 0, 100), item("b", 50, 150), item("c", 200, 300)],
      1,
    );
    expect(ids(s.rows)).to.deep.equal([["a", "c"], ["b"]]);
  });

  it("counts a name wider than its bar: what follows waits for the name's end", () => {
    // A's bar is 10px, its name 80px: D at 50 would sit under the name.
    const [s] = packRows(
      [item("a", 0, 10, 80), item("d", 50, 60), item("e", 120, 130)],
      1,
    );
    expect(ids(s.rows)).to.deep.equal([["a", "e"], ["d"]]);
  });
});

describe("packRows sections", () => {
  it("fills each row from the earliest, the first row first", () => {
    // Given late first, the earliest still leads the first row.
    const [s] = packRows(
      [item("late", 500, 600), item("mid", 300, 400), item("early", 0, 100)],
      1,
    );
    expect(ids(s.rows)).to.deep.equal([["early", "mid", "late"]]);
  });

  it("groups rows in sections: Characters, Places, Journeys, Concepts; an empty kind has none", () => {
    const sections = packRows(
      [
        item("concept", 0, 10, 40, "concept"),
        item("place", 0, 10, 40, "place"),
        item("david", 0, 10, 40, "character"),
        item("moses", 0, 10, 40, "character"),
      ],
      1,
    );
    expect(sections.map((s) => s.kind)).to.deep.equal([
      "character",
      "place",
      "concept",
    ]);
    expect(ids(sections[0].rows)).to.deep.equal([["david"], ["moses"]]);
  });

  it("puts the Translations in their own section, below every other kind", () => {
    // A kind outside the named order still comes before them, whatever its name.
    const sections = packRows(
      [
        item("vulgate", 0, 10, 40, "translation"),
        item("john-3-16", 0, 10, 40, "verse"),
        item("concept", 0, 10, 40, "concept"),
        item("septuagint", 0, 10, 40, "translation"),
        item("david", 0, 10, 40, "character"),
      ],
      1,
    );
    expect(sections.map((s) => s.kind)).to.deep.equal([
      "character",
      "concept",
      "verse",
      "translation",
    ]);
    expect(ids(sections[3].rows)).to.deep.equal([["septuagint"], ["vulgate"]]);
  });

  it("puts the Artifacts in their own section, below the Translations", () => {
    const sections = packRows(
      [
        item("isaiah-scroll", 0, 10, 40, "artifact"),
        item("vulgate", 0, 10, 40, "translation"),
        item("david", 0, 10, 40, "character"),
        item("john-3-16", 0, 10, 40, "verse"),
      ],
      1,
    );
    expect(sections.map((s) => s.kind)).to.deep.equal(["character", "verse", "translation", "artifact"]);
    expect(ids(sections[3].rows)).to.deep.equal([["isaiah-scroll"]]);
  });
});

describe("yearsPerPx", () => {
  it("gives the same packing for any view at the same zoom: moving changes no row", () => {
    const items = [
      item("a", -1000.3, -950.1, 90),
      item("b", -960, -900, 120),
      item("c", -930.7, null, 60),
      item("d", -890, -700, 50),
      item("e", -1200, null, 200, "character", true),
    ];
    const view: [number, number] = [-1234.567, -654.321];
    const pack = (v: readonly [number, number]) =>
      packRows(items, yearsPerPx(v, 700));
    const before = ids(pack(view)[0].rows);
    for (const years of [0.1, 3.7, 123.456, -987.65]) {
      expect(ids(pack(panView(view, years))[0].rows)).to.deep.equal(before);
    }
  });

  it("follows the zoom: names take more years when zoomed out", () => {
    expect(yearsPerPx([0, 700], 700)).to.equal(1);
    expect(yearsPerPx([0, 1400], 700)).to.equal(2);
  });
});

describe("subjectBar", () => {
  it("is the Subject's Span, its other Dates left to its Lane", () => {
    const david = doc("david", "David");
    const lane = lanesOf([
      dated(david, "anointed", -1025),
      dated(david, "born", -1040),
      dated(david, "died", -970),
    ]).get("david")!;
    const bar = subjectBar(lane)!;
    expect([bar.from, bar.to]).to.deep.equal([-1040, -970]);
    expect(bar.doc.id).to.equal("david");
    expect(bar.label).to.equal("David");
  });

  it("is its first Date when it has no Span", () => {
    const babel = doc("babel", "Babel", "place");
    const lane = lanesOf([
      dated(babel, "destroyed", -2000),
      dated(babel, "founded", -2200),
    ]).get("babel")!;
    const bar = subjectBar(lane)!;
    expect([bar.from, bar.to]).to.deep.equal([-2200, null]);
    expect(bar.label).to.equal("Babel");
  });

  it("places a Subject known only by its Events at its first Event, as the Subject", () => {
    const zilpah = doc("zilpah", "Zilpah");
    const late = doc("late", "Gad born", "event");
    const early = doc("early", "Given to Leah", "event");
    const rows = [dated(late, "start", -1850), dated(early, "start", -1900)];
    const one = (event: string): EventCharacters => ({
      event,
      count: 1,
      characters: ["zilpah"],
      on_all_timelines: null,
    });
    const lane = lanesOf(
      rows,
      [
        { event: "late", subject: "zilpah", tie: "character" },
        { event: "early", subject: "zilpah", tie: "character" },
      ],
      { characters: [one("late"), one("early")], docs: [zilpah] },
    ).get("zilpah")!;
    const bar = subjectBar(lane)!;
    expect([bar.from, bar.to]).to.deep.equal([-1900, null]);
    expect(bar.doc.id).to.equal("zilpah");
    expect(bar.type).to.equal("character");
    expect(bar.label).to.equal("Zilpah");
  });
});

/** An Event's Character count: `count` named, and the overrule. */
const named = (
  event: string,
  characters: string[],
  on_all_timelines: boolean | null = null,
): EventCharacters => ({ event, count: characters.length, characters, on_all_timelines });

/** A lasting Event from `from` to `to`, or at one Date when `to` is null. */
const eventRows = (e: DocSummary, from: number, to: number | null = null) =>
  to == null ? [dated(e, "start", from)] : [dated(e, "start", from), dated(e, "end", to)];

/** A mark as a test says it: an Event by its id, a Subject's own Date by its key. */
const said = (m: { key: string; doc: DocSummary }) => (m.doc.type === "event" ? m.doc.id : m.key);

describe("rowMarks (what a Subject's row draws)", () => {
  const ahab = doc("ahab", "Ahab");
  const reign = doc("reign", "Reign of Ahab", "event");
  const vineyard = doc("vineyard", "Naboth's vineyard", "event");
  const carmel = doc("carmel", "Mount Carmel", "event");
  const war = doc("war", "War with Aram", "event");
  const kept = doc("kept", "Ahab's treaty", "event");
  const spread = doc("spread", "Ahab and Elijah", "event");
  const elijah = doc("elijah", "Elijah");
  const rows = [
    dated(ahab, "died", -853),
    dated(ahab, "anointed", -874),
    ...eventRows(reign, -874, -853),
    ...eventRows(vineyard, -857),
    ...eventRows(carmel, -860),
    ...eventRows(war, -855),
    ...eventRows(kept, -870),
    ...eventRows(spread, -865),
    dated(elijah, "born", -900),
  ];
  const tie = (event: string, subject: string): EventLink => ({ event, subject, tie: "character" });
  const links = [
    tie("reign", "ahab"),
    tie("vineyard", "ahab"),
    tie("carmel", "ahab"),
    tie("carmel", "elijah"),
    tie("war", "ahab"),
    tie("kept", "ahab"),
    tie("spread", "ahab"),
    tie("spread", "elijah"),
  ];
  const characters = [
    named("reign", ["ahab"]),
    named("vineyard", ["ahab"]),
    // Two named: on everyone's Timeline.
    named("carmel", ["ahab", "elijah"]),
    // One named, but on everyone's Timeline by choice.
    named("war", ["ahab"], true),
    // Kept off it by choice, though two are named: on each one's row.
    named("spread", ["ahab", "elijah"], false),
    named("kept", ["ahab"]),
  ];
  const lanes = lanesOf(rows, links, { characters, docs: [ahab, elijah] });
  const keys = (id: string) => rowMarks(lanes.get(id)!).map(said);

  it("draws a Character's own bar first, then its other Dates and the Events shown only on its Lane, by Date", () => {
    expect(keys("ahab")).to.deep.equal([
      // Its own first Date, the one mark it showed alone before.
      "ahab:anointed",
      "reign",
      "kept",
      "spread",
      "vineyard",
      "ahab:died",
    ]);
    const [own, lasting] = rowMarks(lanes.get("ahab")!);
    expect(own.label).to.equal("Ahab");
    expect(own.type).to.equal("character");
    expect([lasting.from, lasting.to, lasting.type, lasting.doc.id]).to.deep.equal([-874, -853, "event", "reign"]);
  });

  it("leaves out an Event on everyone's Timeline: naming two, or kept on it by choice", () => {
    expect(keys("ahab")).not.to.include("carmel");
    expect(keys("ahab")).not.to.include("war");
    expect(keys("elijah")).to.deep.equal(["elijah:born", "spread"]);
  });

  it("draws a Character known only by Events as those Events, with no point of its own", () => {
    const zilpah = doc("zilpah", "Zilpah");
    const given = doc("given", "Given to Leah", "event");
    const gad = doc("gad", "Gad born", "event");
    const lane = lanesOf(
      [...eventRows(gad, -1850), ...eventRows(given, -1900)],
      [tie("gad", "zilpah"), tie("given", "zilpah")],
      { characters: [named("gad", ["zilpah"]), named("given", ["zilpah"])], docs: [zilpah] },
    ).get("zilpah")!;
    expect(rowMarks(lane).map((m) => [said(m), m.type])).to.deep.equal([
      ["given", "event"],
      ["gad", "event"],
    ]);
  });

  it("draws one mark for a Place, a Journey or a Concept, as before", () => {
    const samaria = doc("samaria", "Samaria", "place");
    const siege = doc("siege", "Siege of Samaria", "event");
    const lane = lanesOf(
      [dated(samaria, "founded", -880), dated(samaria, "fell", -722), ...eventRows(siege, -725, -722)],
      [{ event: "siege", subject: "samaria", tie: "place" }],
      { characters: [named("siege", [])], docs: [] },
    ).get("samaria")!;
    expect(rowMarks(lane).map((m) => m.key)).to.deep.equal(["samaria:founded"]);
  });
});

describe("footprintYears", () => {
  it("runs from the earliest mark to the latest, or to the end of the name", () => {
    // One year per pixel: a bar 0–100, a point at 300, a name 40 wide.
    const it = { ...item("a", 0, 100), more: [{ from: 300, to: null }] };
    expect(footprintYears(it, 1)).to.deep.equal([0, 306]);
    // A point before the bar, and a name longer than everything.
    const early = { ...item("b", 0, 100, 500), more: [{ from: -50, to: null }] };
    expect(footprintYears(early, 1)).to.deep.equal([-56, 444]);
    // A mark that runs on runs to the end.
    const on = { ...item("c", 0, 10), more: [{ from: 50, to: null, runsOn: true }] };
    expect(footprintYears(on, 1)[1]).to.equal(Infinity);
  });
});

describe("rowSubjects", () => {
  it("packs a Character by everything its row draws: two share a row only when nothing of theirs overlaps", () => {
    const omri = doc("omri", "Omri");
    const ahab = doc("ahab", "Ahab");
    const reign = doc("reign", "Reign of Omri", "event");
    const lanes = buildLanes(
      [dated(omri, "died", -874), ...eventRows(reign, -885, -874), dated(ahab, "died", -853)],
      [{ event: "reign", subject: "omri", tie: "character" }],
      "Events",
      (n) => n,
      { characters: [named("reign", ["omri"])], docs: [omri, ahab] },
    );
    const items = rowSubjects(lanes, (t) => t.length * 6);
    const omriItem = items.find((i) => i.id === "omri")!;
    expect(omriItem.marks.map(said)).to.deep.equal(["omri:died", "reign"]);
    expect(omriItem.bar?.key).to.equal("omri:died");
    // Half a year a pixel: Omri takes 885 to 871 (his death's point, 3
    // years wide), and the gap after, to 865; Ahab's death at 853 is clear.
    expect(ids(packRows(items, 0.5)[0].rows)).to.deep.equal([["omri", "ahab"]]);
    // Ahab dying in 880, in Omri's reign, needs a row of his own, though
    // Omri's own mark, his death, is six years later.
    const inReign = items.map((i) => (i.id === "ahab" ? { ...i, from: -880 } : i));
    expect(ids(packRows(inReign, 0.5)[0].rows)).to.deep.equal([["omri"], ["ahab"]]);
  });
});

describe("rowsInView", () => {
  it("leaves out the rows with nothing in the years on screen, moving nothing to another row", () => {
    const sections = packRows(
      [
        item("a", 0, 100),
        item("b", 50, 150),
        item("c", 200, 300),
        item("d", 900, 950),
        item("p", 0, null, 40, "place"),
        item("q", 500, null, 40, "place", true),
      ],
      1,
    );
    expect(ids(sections[0].rows)).to.deep.equal([["a", "c", "d"], ["b"]]);
    // 120–180: b alone has years on screen.
    const shown = rowsInView(sections, 120, 180);
    expect(shown.map((s) => s.kind)).to.deep.equal(["character"]);
    expect(ids(shown[0].rows)).to.deep.equal([["b"]]);
    // 920–2000: the first row stays whole, a and c with it; q runs on into it.
    const later = rowsInView(sections, 920, 2000);
    expect(ids(later[0].rows)).to.deep.equal([["a", "c", "d"]]);
    expect(later.map((s) => s.kind)).to.deep.equal(["character", "place"]);
    expect(ids(later[1].rows)).to.deep.equal([["p", "q"]]);
  });
});

describe("rowsInView with a Character's own Events", () => {
  it("keeps a row when any mark of it is on screen: Paul's conversion around 34, his death 65", () => {
    const paul = { ...item("paul", 65, null), more: [{ from: 34, to: null }] };
    const sections = packRows([paul], 1);
    expect(ids(rowsInView(sections, 30, 40)[0].rows)).to.deep.equal([["paul"]]);
    // Nothing of his between 40 and 60.
    expect(rowsInView(sections, 40, 60)).to.deep.equal([]);
  });
});

describe("nameX", () => {
  it("starts a name at its bar's start, or at the plot's left edge when the bar starts before it", () => {
    // A bar 100–400 with an 80px name, the plot from 8.
    expect(nameX(100, 400, 8)).to.deep.equal({ x: 100, room: 300 });
    expect(nameX(-300, 400, 8)).to.deep.equal({ x: 8, room: 392 });
  });

  it("keeps the name at the edge near its end, shortened to the room left before a neighbour, or dropped", () => {
    // The bar ends at 50: 42px left from the edge, the name never starts off the plot.
    const w = (s: string) => s.length * 6;
    const at = nameX(-300, 50, 8);
    expect(at).to.deep.equal({ x: 8, room: 42 });
    expect(nameAtRight("Jehoshaphat", at.x, at.x + at.room, w)).to.equal("Jehosh…");
    // 4px left: not even a letter fits, so no name.
    const gone = nameX(-300, 12, 8);
    expect(nameAtRight("Jehoshaphat", gone.x, gone.x + gone.room, w)).to.equal("");
  });
});

describe("cutName", () => {
  const w = (s: string) => s.length * 6;
  it("keeps a name that fits", () => {
    expect(cutName("David", 100, w)).to.equal("David");
  });
  it("cuts a long title with an ellipsis within the room", () => {
    const cut = cutName("Nebuchadnezzar the Second, King of Babylon", 60, w);
    expect(cut.endsWith("…")).to.equal(true);
    expect(w(cut)).to.be.at.most(60);
    expect(cut).to.equal("Nebuchadn…");
  });
});

describe("rowSubjects", () => {
  it("makes one item per Subject from its bar, the Events Lane left out, its name cut to fit", () => {
    const david = doc("david", "David");
    const long = doc(
      "neb",
      "Nebuchadnezzar the Second, King of Babylon and Conqueror of Jerusalem",
    );
    const flood = doc("flood", "Flood", "event");
    const lanes = buildLanes(
      [
        dated(david, "born", -1040),
        dated(david, "died", -970),
        dated(long, "born", -630),
        dated(flood, "start", -2370),
      ],
      [],
      "Events",
    );
    const items = rowSubjects(lanes, (t) => t.length * 6);
    expect(items.map((i) => i.id)).to.deep.equal(["david", "neb"]);
    const [d, n] = items;
    expect([d.from, d.to, d.type, d.name, d.nameW]).to.deep.equal([
      -1040,
      -970,
      "character",
      "David",
      30,
    ]);
    expect(n.to).to.equal(null);
    expect(n.name.endsWith("…")).to.equal(true);
    expect(n.nameW).to.be.at.most(180);
    expect(n.lane.id).to.equal("neb");
  });
});

describe("rowsLayout", () => {
  it("stacks each section's title over its rows, top to bottom", () => {
    const sections = packRows(
      [item("a", 0, 100), item("b", 50, 150), item("p", 0, 10, 40, "place")],
      1,
    );
    const out = rowsLayout(sections, { title: 24, row: 32 });
    expect(
      out.sections.map((s) => [s.kind, s.top, s.rows.map((r) => r.top)]),
    ).to.deep.equal([
      ["character", 0, [24, 56]],
      ["place", 88, [112]],
    ]);
    expect(out.height).to.equal(144);
    expect(out.rows).to.equal(3);
  });
});

describe("foldSections", () => {
  const all = packRows(
    [
      item("a", 0, 100),
      item("b", 50, 150),
      item("c", 900, 950),
      item("p", 0, 10, 40, "place"),
      item("q", 500, 510, 40, "place"),
      item("r", 600, 610, 40, "place"),
    ],
    1,
  );

  it("keeps a folded section as its title only, with the count of its Subjects", () => {
    const out = foldSections(all, all, new Set(["place"]));
    expect(out.map((s) => s.kind)).to.deep.equal(["character", "place"]);
    expect(ids(out[0].rows)).to.deep.equal(ids(all[0].rows));
    expect(out[0].folded).to.equal(undefined);
    expect(out[1].rows).to.deep.equal([]);
    expect(out[1].folded).to.deep.equal({ count: 3 });
    const layout = rowsLayout(out, { title: 24, row: 32 });
    expect(layout.sections.map((s) => [s.kind, s.top, s.rows.length, s.folded])).to.deep.equal([
      ["character", 0, 2, undefined],
      ["place", 88, 0, { count: 3 }],
    ]);
    expect(layout.height).to.equal(112);
    expect(layout.rows).to.equal(2);
  });

  it("counts every Subject the filters leave, the ones off screen too, and folds only a section shown", () => {
    // 120–180: only b's row is on screen, and no place.
    const shown = rowsInView(all, 120, 180);
    const out = foldSections(shown, all, new Set(["character", "place"]));
    expect(out.map((s) => [s.kind, s.folded])).to.deep.equal([["character", { count: 3 }]]);
  });

  it("folds nothing when nothing is folded", () => {
    expect(foldSections(all, all, new Set())).to.deep.equal(all);
  });
});

describe("nameAtRight", () => {
  const w = (s: string) => s.length * 6;
  it("keeps a name that ends inside the plot", () => {
    expect(nameAtRight("David", 100, 400, w)).to.equal("David");
  });
  it("cuts a name at the plot's right edge, and drops it when not even a letter fits", () => {
    expect(
      nameAtRight("Paul's second missionary journey", 340, 400, w),
    ).to.equal("Paul's se…");
    expect(
      nameAtRight("Paul's second missionary journey", 395, 400, w),
    ).to.equal("");
  });
});

describe("rowsWindow", () => {
  // 2,000 dated Subjects, two hundred or so alive at any time: many rows.
  const many = Array.from({ length: 2000 }, (_, i) =>
    item(`s${i}`, -2000 + i * 2, -2000 + i * 2 + 400 + (i % 7) * 30, 50, i % 5 === 0 ? "place" : "character"),
  );
  const layout = rowsLayout(packRows(many, 0.5), { title: 24, row: 32 });
  const drawn = (l: typeof layout) => l.sections.flatMap((s) => s.rows);

  it("keeps only the rows in the scrolled viewport, plus the margin, of 2,000 Subjects", () => {
    expect(layout.rows, "many rows to scroll").to.be.greaterThan(200);
    const w = rowsWindow(layout, [0, 600], 200, new Set());
    const rows = drawn(w);
    // 0–800 px holds 25 rows of 32 px at most, section titles aside.
    expect(rows.length).to.be.greaterThan(0).and.at.most(26);
    for (const r of rows) {
      expect(r.top + 32, "reaches the window").to.be.greaterThan(-200);
      expect(r.top, "starts before its end").to.be.lessThan(800);
    }
    expect(rows.flatMap((r) => r.items).length).to.be.lessThan(many.length / 5);
    // The height, the rows' places and their numbers stay as laid out.
    expect(w.height).to.equal(layout.height);
    expect(w.rows).to.equal(layout.rows);
  });

  it("follows the scroll, each row in its place with its number in its section", () => {
    const mid = layout.height / 2;
    const w = rowsWindow(layout, [mid, mid + 400], 200, new Set());
    const whole = new Map(
      layout.sections.flatMap((s) => s.rows.map((r) => [r.items[0].id, [s.kind, r.top, r.index]])),
    );
    const rows = w.sections.flatMap((s) => s.rows.map((r) => [s.kind, r] as const));
    expect(rows.length).to.be.greaterThan(0).and.at.most(26);
    for (const [kind, r] of rows) {
      expect(r.top).to.be.within(mid - 232, mid + 600);
      expect(whole.get(r.items[0].id)).to.deep.equal([kind, r.top, r.index]);
    }
  });

  it("keeps the row of a Subject to keep, the focused one, however far", () => {
    const last = layout.sections.at(-1)!.rows.at(-1)!.items[0].id;
    const w = rowsWindow(layout, [0, 600], 200, new Set([last]));
    expect(drawn(w).some((r) => r.items.some((it) => it.id === last))).to.equal(true);
  });

  it("keeps every section and its title, folded or not", () => {
    const w = rowsWindow(layout, [0, 600], 200, new Set());
    expect(w.sections.map((s) => [s.kind, s.top])).to.deep.equal(
      layout.sections.map((s) => [s.kind, s.top]),
    );
  });
});

describe("rowStops and stepStop (Tab order)", () => {
  // Overlapping lives, so the rows run on far below any window.
  const many = Array.from({ length: 300 }, (_, i) =>
    item(`s${i}`, -2000 + ((i * 37) % 300) * 3, -2000 + ((i * 37) % 300) * 3 + 200 + (i % 5) * 40, 50, i % 4 === 0 ? "place" : "character"),
  );
  const layout = rowsLayout(packRows(many, 0.5), { title: 24, row: 32 });
  /** Each Subject's one mark, keyed by its id. */
  const all = (it: PackItem) => [`${it.id}:bar`];
  const key = (s: ReturnType<typeof rowStops>[number]) => (s.kind === "section" ? `#${s.section}` : s.mark);

  it("goes section by section, its title first, then its Subjects row by row, by start in a row", () => {
    const stops = rowStops(layout, all);
    const want = layout.sections.flatMap((s) => [
      `#${s.kind}`,
      ...s.rows.flatMap((r) =>
        [...r.items].sort((a, b) => a.from - b.from || (a.id < b.id ? -1 : 1)).map((it) => `${it.id}:bar`),
      ),
    ]);
    expect(stops.map(key)).to.deep.equal(want);
    expect(new Set(stops.map(key)).size, "each once").to.equal(many.length + layout.sections.length);
  });

  it("reaches every Subject once forward, and back the same way, from the first to the last", () => {
    const stops = rowStops(layout, all);
    const walk = (from: (typeof stops)[number], back: boolean) => {
      const seen = [key(from)];
      for (let at = stepStop(stops, from, back); at; at = stepStop(stops, at, back)) seen.push(key(at));
      return seen;
    };
    const forward = walk(stops[0], false);
    expect(forward).to.deep.equal(stops.map(key));
    expect(walk(stops.at(-1)!, true)).to.deep.equal([...forward].reverse());
  });

  it("is null past the first and the last stop, and for a stop it does not hold", () => {
    const stops = rowStops(layout, all);
    expect(stepStop(stops, stops[0], true)).to.equal(null);
    expect(stepStop(stops, stops.at(-1)!, false)).to.equal(null);
    expect(stepStop(stops, { kind: "mark", id: "nowhere", mark: "nowhere:bar" }, false)).to.equal(null);
  });

  it("leaves out the Subjects not shown, and a folded section's, keeping its title", () => {
    const folded = rowsLayout(foldSections(packRows(many, 0.5), packRows(many, 0.5), new Set(["place" as DocType])), {
      title: 24,
      row: 32,
    });
    const stops = rowStops(folded, (it) => (it.from >= -1500 ? all(it) : []));
    expect(stops.filter((s) => s.kind === "section").map(key)).to.deep.equal(["#character", "#place"]);
    const subjects = stops.flatMap((s) => (s.kind === "mark" ? [s.id] : []));
    expect(subjects.length).to.be.greaterThan(0);
    for (const id of subjects) {
      const it = many.find((m) => m.id === id)!;
      expect(it.type).to.equal("character");
      expect(it.from).to.be.at.least(-1500);
    }
  });

  it("reaches each mark of a row in order: a Subject's marks as it gives them, then the next Subject's", () => {
    // Saul's bar and two Events; David after him in the same row.
    const saul = { ...item("saul", 0, 40, 20), more: [{ from: 10, to: 30 }, { from: 45, to: null }] };
    const david = item("david", 100, 140, 20);
    const one = rowsLayout(packRows([david, saul], 1), { title: 24, row: 32 });
    const marks = (it: PackItem) => (it.id === "saul" ? ["saul:bar", "saul:reign", "saul:gilboa"] : ["david:bar"]);
    expect(rowStops(one, marks).map(key)).to.deep.equal(["#character", "saul:bar", "saul:reign", "saul:gilboa", "david:bar"]);
    expect(rowStops(one, marks).find((s) => s.kind === "mark" && s.mark === "saul:reign")).to.deep.equal({
      kind: "mark",
      id: "saul",
      mark: "saul:reign",
    });
  });
});

describe("row numbers with Only what's on screen (property)", () => {
  /** A small seeded generator (mulberry32), so a failure replays. */
  const rng = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const KINDS: DocType[] = ["character", "place", "journey", "concept"];

  it("numbers every Subject's row as the full packing does, for any view at one zoom", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const r = rng(seed);
      const n = 1 + Math.floor(r() * 60);
      const items = Array.from({ length: n }, (_, i) => {
        const from = Math.round(-2000 + r() * 3000);
        const shape = r();
        const to = shape < 0.3 ? null : from + Math.round(r() * 400);
        return item(`s${i}`, from, to, 20 + Math.round(r() * 120), KINDS[Math.floor(r() * 4)], shape > 0.95);
      });
      const ypp = 0.5 + r() * 4;
      const sections = packRows(items, ypp);
      const h = { title: 24, row: 32 };
      const numbers = (l: ReturnType<typeof rowsLayout>) =>
        new Map(l.sections.flatMap((s) => s.rows.flatMap((row) => row.items.map((it) => [it.id, row.index] as const))));
      const full = numbers(rowsLayout(sections, h));
      for (let v = 0; v < 5; v++) {
        const from = -2500 + r() * 3500;
        const to = from + 10 + r() * 800;
        const shown = rowsLayout(rowsInView(sections, from, to), h);
        for (const [id, index] of numbers(shown))
          expect(index, `seed ${seed}, view ${Math.round(from)}–${Math.round(to)}, ${id}`).to.equal(full.get(id));
        // What remains still stacks top to bottom, one row after another.
        let y = 0;
        for (const s of shown.sections) {
          expect(s.top).to.equal(y);
          y += h.title;
          for (const row of s.rows) {
            expect(row.top).to.equal(y);
            y += h.row;
          }
        }
        expect(shown.height).to.equal(y);
      }
    }
  });
});

describe("placeRow (how a Character's row draws its marks)", () => {
  const jehu = doc("jehu", "Jehu");
  /** A mark of Jehu's row: his own Date or bar, or an Event's. */
  const m = (key: string, from: number, to: number | null = null, event = false): Mark => ({
    key,
    doc: event ? doc(key, key, "event") : jehu,
    label: key,
    text: String(from),
    from,
    to,
    fromCertainty: "exact",
    toCertainty: "exact",
    type: event ? "event" : "character",
  });
  // One pixel a year, from year 0.
  const x = (y: number) => y;
  const right = 1000;
  const own = m("jehu:born-died", 0, 80);

  it("makes a Cluster of points too close to draw apart; a bar never joins one", () => {
    const reign = m("reign", 30, 32, true);
    const { placed } = placeRow([own, reign, m("jehu:anointed", 40), m("call", 45, null, true)], own, x, right);
    expect(placed.map((p) => p.key)).to.deep.equal(["jehu:born-died", "reign", "cluster:jehu:anointed"]);
    expect(placed[2].marks.map((k) => k.key)).to.deep.equal(["jehu:anointed", "call"]);
  });

  it("draws an Event's bar over the Character's own bar thinner, so the own bar shows under it, even a longer one", () => {
    const reign = m("reign", 20, 50, true);
    const war = m("war", -10, 120, true);
    const { placed } = placeRow([own, war, reign], own, x, right);
    // The own bar first, at full height; then the longer Event, then the shorter, each thinner.
    expect(placed.map((p) => [p.key, p.barH ?? null])).to.deep.equal([
      ["jehu:born-died", null],
      ["war", 8],
      ["reign", 4],
    ]);
  });

  it("draws the shorter of two overlapping lasting Events thinner, over the longer", () => {
    const short = m("siege", 210, 220, true);
    const long = m("reign", 200, 260, true);
    const { placed } = placeRow([own, short, long], own, x, right);
    expect(placed.map((p) => [p.key, p.barH ?? null])).to.deep.equal([
      ["jehu:born-died", null],
      ["reign", null],
      ["siege", 8],
    ]);
  });

  it("keeps the own bar at full height under its marks however far out, a point riding above it", () => {
    // A thousand years a pixel: the whole life is one minimum-width bar.
    const far = (y: number) => y / 1000;
    const reign = m("reign", 20, 50, true);
    const { placed } = placeRow([own, reign, m("jehu:anointed", 40), m("call", 45, null, true)], own, far, right);
    expect(placed[0].key).to.equal("jehu:born-died");
    expect(placed[0].barH).to.equal(undefined);
    expect(placed[0].x2! - placed[0].x).to.equal(3);
    expect(placed[1].barH).to.equal(8);
    expect(placed[2].key).to.equal("cluster:jehu:anointed");
    expect(placed[2].overSpan).to.equal(true);
  });

  it("shows a lasting Event rather than the point of a Date at its end when both do not fit", () => {
    const reign = m("reign", 300, 310, true);
    const died = m("jehu:died", 310);
    // Ten pixels: the Event's bar is too short to show beside the point.
    expect(placeRow([own, reign, died], own, x, right).placed.map((p) => p.key)).to.deep.equal([
      "jehu:born-died",
      "reign",
    ]);
    // Wide enough, both show.
    const wide = (y: number) => y * 3;
    expect(placeRow([own, reign, died], own, wide, right).placed.map((p) => p.key)).to.deep.equal([
      "jehu:born-died",
      "reign",
      "jehu:died",
    ]);
    // The Character's own first mark always stays: the keyboard picks the Character there.
    const anointed = m("jehu:anointed", 300);
    expect(placeRow([anointed, reign], anointed, x, right).placed.map((p) => p.key)).to.deep.equal([
      "reign",
      "jehu:anointed",
    ]);
  });

  it("keeps a range of the Character's own that starts in a short lasting Event's year: it is drawn as a bar", () => {
    const reign = m("reign", 300, 310, true);
    const ruled = { ...m("jehu:ruled", 300), rangeEnd: 330 };
    expect(placeRow([own, reign, ruled], own, x, right).placed.map((p) => p.key)).to.deep.equal([
      "jehu:born-died",
      "jehu:ruled",
      "reign",
    ]);
    const after = { ...m("jehu:after", 310), rangeEnd: 330 };
    expect(placeRow([own, reign, after], own, x, right).placed.map((p) => p.key)).to.include("jehu:after");
  });

  it("keeps an Event's point at a short lasting Event's end: only the Character's own Dates give way", () => {
    const reign = m("reign", 300, 310, true);
    const call = m("call", 310, null, true);
    expect(placeRow([own, reign, call], own, x, right).placed.map((p) => p.key)).to.deep.equal([
      "jehu:born-died",
      "reign",
      "call",
    ]);
  });

  it("joins a Character's separate marks with a line, not where its own bar already joins them", () => {
    const reign = m("reign", 20, 50, true);
    const { joins } = placeRow([own, reign, m("jehu:anointed", 40), m("jehu:died", 200), m("call", 300, null, true)], own, x, right);
    expect(joins).to.deep.equal([[80, 300]]);
    // Before the own bar too.
    const early = placeRow([own, m("call", -100, null, true)], own, x, right);
    expect(early.joins).to.deep.equal([[-100, 0]]);
    // One mark, or marks all on the own bar: nothing to join.
    expect(placeRow([own], own, x, right).joins).to.deep.equal([]);
    expect(placeRow([own, reign], own, x, right).joins).to.deep.equal([]);
    // Known only by Events: the line runs between them.
    const a = m("a", 10, null, true);
    const b = m("b", 100, 120, true);
    expect(placeRow([a, b], null, x, right).joins).to.deep.equal([[10, 100]]);
  });

  it("counts the joining line in the footprint: nothing shares the row in the gap between two marks", () => {
    const gap = { ...item("jehu", 0, null), more: [{ from: 300, to: null }] };
    const inGap = item("joram", 150, null, 10);
    expect(ids(packRows([gap, inGap], 1)[0].rows)).to.deep.equal([["jehu"], ["joram"]]);
  });
});

describe("placeSubject and subjectStops (a Subject's Tab stops)", () => {
  const saul = doc("saul", "Saul");
  const methuselah = doc("methuselah", "Methuselah the Elder");
  const cy = doc("cy", "Cy");
  const anointed = doc("anointed", "Saul anointed", "event");
  const war = doc("war", "War with the Philistines", "event");
  const c1 = doc("c1", "Cy's call", "event");
  const c2 = doc("c2", "Cy's flight", "event");
  const tie = (event: string, subject: string): EventLink => ({ event, subject, tie: "character" });
  const lanes = buildLanes(
    [
      dated(saul, "born", -1080),
      dated(saul, "died", -1010),
      ...eventRows(anointed, -1050),
      ...eventRows(war, -1030),
      dated(methuselah, "born", -1090),
      ...eventRows(c1, -1060),
      ...eventRows(c2, -1020),
    ],
    [tie("anointed", "saul"), tie("war", "saul"), tie("c1", "cy"), tie("c2", "cy")],
    "Events",
    (n) => n,
    {
      characters: [named("anointed", ["saul"]), named("war", ["saul"]), named("c1", ["cy"]), named("c2", ["cy"])],
      docs: [saul, methuselah, cy],
    },
  );
  const items = rowSubjects(lanes, (t) => t.length * 6);
  const subject = (id: string) => items.find((i) => i.id === id)!;
  // One pixel a year: 1080 BCE at x 20, the own bar to 90; anointed at 50, the war at 70.
  const x = (y: number) => y + 1100;
  /** The stops as a test says them: the own mark as "own", an Event by its id. */
  const stops = (id: string, plot: [number, number], kept = false, focused: string | null = null) => {
    const it = subject(id);
    return subjectStops(it, x, plot, 1, kept, focused).map((k) =>
      k === NAME_STOP ? "name" : k === it.bar?.key ? "own" : said(it.marks.find((m) => m.key === k)!),
    );
  };

  it("places a Subject's marks and tells whether any of it reaches the plot", () => {
    const at = placeSubject(subject("saul"), x, [0, 200], 1);
    expect(at.placed.map((p) => p.x)).to.deep.equal([20, 50, 70]);
    expect(at.reaches).to.equal(true);
    expect(placeSubject(subject("saul"), x, [300, 500], 1).reaches).to.equal(false);
  });

  it("lists the marks on screen, left to right, and leaves out those off screen", () => {
    expect(stops("saul", [0, 200])).to.deep.equal(["own", "anointed", "war"]);
    // Anointed (its point reaching 6px either side of 50) is left of the plot.
    expect(stops("saul", [60, 200])).to.deep.equal(["own", "war"]);
    expect(stops("saul", [300, 500])).to.deep.equal([]);
  });

  it("gives a kept Subject only its marks on screen and the focused one, and one mark when none is on screen", () => {
    expect(stops("saul", [60, 200], true)).to.deep.equal(["own", "war"]);
    const focused = subject("saul").marks.find((m) => m.doc.id === "anointed")!.key;
    expect(stops("saul", [60, 200], true, focused)).to.deep.equal(["own", "anointed", "war"]);
    expect(stops("saul", [300, 500], true)).to.deep.equal(["own"]);
    expect(stops("saul", [300, 500], true, focused)).to.deep.equal(["anointed"]);
  });

  it("gives a Subject reaching the plot with no mark on screen one stop: its own mark, or its name", () => {
    // Methuselah's point is at 10, his long name runs on into the plot.
    expect(placeSubject(subject("methuselah"), x, [40, 300], 1).reaches).to.equal(true);
    expect(stops("methuselah", [40, 300])).to.deep.equal(["own"]);
    // Cy is known only by Events at 40 and 80: only the line joining them is on screen.
    expect(stops("cy", [50, 70])).to.deep.equal(["name"]);
  });

  it("makes the name of a Character known only by Events its first stop, before its Events", () => {
    expect(subject("cy").bar).to.equal(null);
    expect(stops("cy", [0, 300])).to.deep.equal(["name", "c1", "c2"]);
    expect(stops("cy", [60, 300])).to.deep.equal(["name", "c2"]);
  });
});

describe("a Date that is a range in the rows (ADR 0036)", () => {
  const coin = doc("coin", "Coin", "concept");
  const rangeRow = (d: DocSummary, name: string, year: number, last: number): DatedProperty => ({
    doc: d,
    name,
    text: "range",
    date: { year, month: null, day: null, certainty: "exact", last_year: last },
    precision: "year",
  });

  it("takes its whole width, to the end of its last year", () => {
    // One year per pixel, a short name: the bar from 0 to 81 is what counts.
    const it = { ...item("r", 0, null, 10), rangeEnd: 81 };
    expect(footprintYears(it, 1)).to.deep.equal([0, 81]);
  });

  it("takes at least its minimum width when zoomed out", () => {
    const it = { ...item("r", 0, null, 0), rangeEnd: 1 };
    const [a, b] = footprintYears(it, 10);
    expect(a).to.equal(0);
    expect(b).to.be.at.least(100);
  });

  it("packs a later Subject beside it only past its last year", () => {
    const a = { ...item("a", 0, null, 10), rangeEnd: 101 };
    const b = item("b", 50, null, 10);
    const c = item("c", 200, null, 10);
    const [s] = packRows([a, b, c], 1);
    expect(ids(s.rows)).to.deep.equal([["a", "c"], ["b"]]);
  });

  it("keeps its row in view while any of its years is on screen", () => {
    const sections = packRows([{ ...item("a", 0, null, 10), rangeEnd: 101 }], 1);
    expect(ids(rowsInView(sections, 90, 95)[0].rows)).to.deep.equal([["a"]]);
  });

  it("carries the range end from the Lane into the row", () => {
    const lanes = lanesOf([rangeRow(coin, "minted", -179, -99)]);
    const [s] = rowSubjects([lanes.get("coin")!], () => 10);
    expect(s.from).to.equal(-179);
    expect(s.to).to.equal(null);
    expect(s.rangeEnd).to.equal(-98);
    expect(s.bar?.rangeEnd).to.equal(-98);
  });

  it("carries a range among a Character's other marks", () => {
    const jacob = doc("jacob", "Jacob");
    const lanes = lanesOf([dated(jacob, "born", -1836), rangeRow(jacob, "moved", -1800, -1790)]);
    const [s] = rowSubjects([lanes.get("jacob")!], () => 10);
    expect(s.more).to.deep.equal([{ from: -1800, to: null, runsOn: undefined, rangeEnd: -1789 }]);
  });
});
