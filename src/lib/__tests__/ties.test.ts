// A Hub's view of Character↔Place ties: one row per Character (on a Place's
// Hub) or per Place (on a Character's Hub), with when each tie holds.
import { describe, expect, it } from "vitest";
import type { DocSummary, DocType, NameEntry, PlaceTie } from "../api";
import { NameIndex } from "../names";
import {
  hubTieRemovable,
  hubTies,
  lifePlaceDates,
  lifePlacesInProperties,
  withLifePlace,
  withPlace,
  withoutPlace,
} from "../ties";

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
    artifact_kind: null,
  };
}

const david = doc("david", "David", "character");
const paul = doc("paul", "Paul", "character");
const bethlehem = doc("beth", "Bethlehem", "place");
const jerusalem = doc("jeru", "Jerusalem", "place");
const anointed = { ...doc("anoint", "David anointed king", "event"), start: "c. 1077 BCE" };
const visit = { ...doc("visit", "Paul in Jerusalem", "event"), start: "49 CE" };

function tie(character: DocSummary, place: DocSummary, event: DocSummary | null = null): PlaceTie {
  return { character, place, kind: event ? "event" : "places", event, date: null, start: null, end: null };
}

/** Born or died at `place`, at `date` as written. */
function life(character: DocSummary, place: DocSummary, kind: "born" | "died", date: string | null): PlaceTie {
  return { character, place, kind, event: null, date, start: null, end: null };
}

describe("hubTies", () => {
  const ties = [
    tie(david, bethlehem),
    tie(david, jerusalem),
    tie(david, bethlehem, anointed),
    tie(paul, jerusalem, visit),
  ];

  it("on a Place's Hub, lists each Character once with every way they are there", () => {
    const rows = hubTies(ties, "jeru");
    expect(rows.map((r) => r.other.title)).toEqual(["David", "Paul"]);
    expect(rows[0]).toMatchObject({ lifelong: true, events: [] });
    expect(rows[1].lifelong).toBe(false);
    expect(rows[1].events.map((e) => e.id)).toEqual(["visit"]);
  });

  it("on a Character's Hub, merges a Place named in `places` with an Event there", () => {
    const rows = hubTies(ties, "david");
    expect(rows.map((r) => r.other.title)).toEqual(["Bethlehem", "Jerusalem"]);
    expect(rows[0].lifelong).toBe(true);
    expect(rows[0].events.map((e) => e.id)).toEqual(["anoint"]);
    expect(rows[1]).toMatchObject({ lifelong: true, events: [] });
  });

  it("ignores ties that do not touch the page", () => {
    expect(hubTies(ties, "nobody")).toEqual([]);
  });
});

describe("hubTies, with the Places inside a region", () => {
  const judah = doc("judah", "Judah", "place");
  const ties = [
    tie(david, bethlehem),
    tie(david, jerusalem),
    tie(david, bethlehem, anointed),
    life(david, bethlehem, "born", "c. 1107 BCE"),
    tie(paul, judah),
    tie(paul, doc("corinth", "Corinth", "place")),
  ];

  it("takes their ties in, each way saying the Place it is at, and lists each way as the Hub does", () => {
    const rows = hubTies(ties, "judah", new Set(["beth", "jeru"]));
    expect(rows.map((r) => r.other.title)).toEqual(["David", "Paul"]);
    expect(rows[0].ways).toEqual([
      { kind: "lived", at: bethlehem },
      { kind: "lived", at: jerusalem },
      { kind: "born", date: "c. 1107 BCE", at: bethlehem },
      { kind: "event", event: anointed, at: bethlehem },
    ]);
    expect(rows[0]).toMatchObject({ lifelong: true, life: [{ kind: "born", date: "c. 1107 BCE" }] });
    expect(rows[1].ways).toEqual([{ kind: "lived", at: null }]);
  });
});

describe("hubTies, born or died there", () => {
  const ties = [
    tie(david, jerusalem),
    life(david, bethlehem, "born", "c. 1107 BCE"),
    life(david, jerusalem, "died", "1037 BCE"),
    tie(david, bethlehem, anointed),
    life(paul, jerusalem, "born", null),
  ];

  it("on a Character's Hub, says Born or Died with the Date as written", () => {
    const rows = hubTies(ties, "david");
    expect(rows.map((r) => r.other.title)).toEqual(["Jerusalem", "Bethlehem"]);
    expect(rows[1]).toMatchObject({ lifelong: false, life: [{ kind: "born", date: "c. 1107 BCE" }] });
    expect(rows[1].events.map((e) => e.id)).toEqual(["anoint"]);
  });

  it("merges a Place lived in and died in into one row that says each", () => {
    const [jeru] = hubTies(ties, "david");
    expect(jeru).toMatchObject({ lifelong: true, life: [{ kind: "died", date: "1037 BCE" }], events: [] });
  });

  it("on a Place's Hub, lists a Character born there with no Date", () => {
    const rows = hubTies(ties, "jeru");
    expect(rows.map((r) => r.other.title)).toEqual(["David", "Paul"]);
    expect(rows[1]).toMatchObject({ lifelong: false, life: [{ kind: "born", date: null }], events: [] });
  });

  it("gives no × to a row tied only by a birth or a death", () => {
    const removable = Object.fromEntries(hubTies(ties, "jeru").map((r) => [r.other.title, hubTieRemovable(r)]));
    expect(removable).toEqual({ David: true, Paul: false });
  });
});

describe("hubTieRemovable", () => {
  // × takes a tie out of the Character's `places`; a tie that only holds
  // through Events is taken out on those Events, never from here.
  const ties = [
    tie(david, bethlehem),
    tie(david, jerusalem),
    tie(david, bethlehem, anointed),
    tie(paul, jerusalem, visit),
  ];
  const byTitle = (id: string) =>
    Object.fromEntries(hubTies(ties, id).map((r) => [r.other.title, hubTieRemovable(r)]));

  it("gives a × to a row named in `places`, with or without Events beside it", () => {
    expect(byTitle("david")).toEqual({ Bethlehem: true, Jerusalem: true });
  });

  it("gives no × to a row tied only through Events", () => {
    expect(byTitle("jeru")).toEqual({ David: true, Paul: false });
  });
});

describe("a Character's `places`, written from a Hub", () => {
  const fm = (...lines: string[]) => `---\n${lines.join("\n")}\n---\n`;
  const anathoth = doc("anat", "Anathoth", "place");
  const docs = [david, paul, bethlehem, jerusalem, anathoth];
  const names = new NameIndex([
    ...docs.map((d) => ({ name: d.title, id: d.id, type: d.type, alias: false })),
    { name: "Salem", id: "jeru", type: "place", alias: true } satisfies NameEntry,
  ]);

  it("adds a Place as a list of one when the Character names none", () => {
    expect(withPlace(fm("type: character"), jerusalem, docs)).toBe(
      fm("type: character", 'places: ["[[Jerusalem]]"]'),
    );
  });

  it("adds a Place after the ones already named", () => {
    expect(withPlace(fm('places: ["[[Anathoth]]"]'), jerusalem, docs)).toBe(
      fm('places: ["[[Anathoth]]", "[[Jerusalem]]"]'),
    );
  });

  it("writes a path link when another page carries the Place's title", () => {
    const other = { ...doc("jeru2", "Jerusalem", "concept"), path: "Concepts/Jerusalem.md" };
    const place = { ...jerusalem, path: "Places/Jerusalem.md" };
    expect(withPlace(fm("type: character"), place, [...docs, other])).toBe(
      fm("type: character", 'places: ["[[Places/Jerusalem|Jerusalem]]"]'),
    );
  });

  it("removes every entry naming the Place, by title or Alias, and keeps the rest as written", () => {
    expect(
      withoutPlace(
        fm("places:", "  - '[[Jerusalem]]'", "  - Babylon", "  - '[[Anathoth]]'", "  - '[[Salem]]'"),
        "jeru",
        docs,
        names,
      ),
    ).toBe(fm("places:", "  - Babylon", '  - "[[Anathoth]]"'));
  });

  it("leaves the front matter as it is when the Place is not named", () => {
    const f = fm('places: ["[[Anathoth]]"]');
    expect(withoutPlace(f, "jeru", docs, names)).toBe(f);
  });

  it("writes nothing to a value it cannot read back", () => {
    const f = fm("places:", "  - '[[Jerusalem]]' # where he preached");
    expect(withPlace(f, anathoth, docs)).toBeNull();
    expect(withoutPlace(f, "jeru", docs, names)).toBeNull();
  });
});

describe("lifePlacesInProperties", () => {
  // `born_place` / `died_place` read as a Place are shown beside their Date,
  // never as raw rows too; anything else stays in Properties, with a hint.
  const fm = (...lines: string[]) => `---\n${lines.join("\n")}\n---\n`;
  const docs = [david, paul, bethlehem, jerusalem];
  const names = new NameIndex([
    ...docs.map((d) => ({ name: d.title, id: d.id, type: d.type, alias: false })),
    { name: "Ephrath", id: "beth", type: "place", alias: true } satisfies NameEntry,
  ]);
  const check = (f: string, saved = f) => lifePlacesInProperties(f, saved, docs, names);

  it("leaves out a link to a Place, by title or Alias", () => {
    expect(check(fm('born_place: "[[Bethlehem]]"', 'died_place: "[[Jerusalem]]"'))).toEqual({
      leftOut: ["born_place", "died_place"],
      hinted: [],
    });
    expect(check(fm('born_place: "[[Ephrath]]"'))).toEqual({ leftOut: ["born_place"], hinted: [] });
  });

  it("says nothing of a Property the page does not hold", () => {
    expect(check(fm("type: character"))).toEqual({ leftOut: [], hinted: [] });
  });

  it("keeps anything else, with a hint: plain text, another type, no page, several links", () => {
    expect(check(fm("born_place: Bethlehem", 'died_place: "[[Paul]]"'))).toEqual({
      leftOut: [],
      hinted: ["born_place", "died_place"],
    });
    expect(check(fm('born_place: "[[Nowhere]]"'))).toEqual({ leftOut: [], hinted: ["born_place"] });
    expect(check(fm('died_place: ["[[Jerusalem]]", "[[Bethlehem]]"]'))).toEqual({
      leftOut: [],
      hinted: ["died_place"],
    });
  });

  it("keeps a value that cannot be read back, in the page or in the saved file", () => {
    expect(check(fm('born_place: "[[Bethlehem]]" # or Nazareth'))).toEqual({ leftOut: [], hinted: ["born_place"] });
    const live = fm('born_place: "[[Bethlehem]]"');
    expect(check(live, fm('born_place: "[[Bethlehem]]" # or Nazareth'))).toEqual({
      leftOut: [],
      hinted: ["born_place"],
    });
  });
});

describe("a Born or Died Place, written from the Dates rows (spec #355)", () => {
  const fm = (...lines: string[]) => `---\n${lines.join("\n")}\n---\n`;
  const docs = [david, paul, bethlehem, jerusalem];

  it("sets the Place as one link beside the Date, the Date's text untouched", () => {
    expect(withLifePlace(fm("type: character", "born: c. 2 BCE (or 4)"), "born", bethlehem, docs)).toBe(
      fm("type: character", "born: c. 2 BCE (or 4)", 'born_place: "[[Bethlehem]]"'),
    );
  });

  it("changes the Place in place", () => {
    expect(withLifePlace(fm('died_place: "[[Bethlehem]]"', "died: 33 CE"), "died", jerusalem, docs)).toBe(
      fm('died_place: "[[Jerusalem]]"', "died: 33 CE"),
    );
  });

  it("clears the Place by removing the Property, never the Date", () => {
    expect(withLifePlace(fm("born: 2 BCE", 'born_place: "[[Bethlehem]]"', "tags: [x]"), "born", null, docs)).toBe(
      fm("born: 2 BCE", "tags: [x]"),
    );
  });

  it("puts a Place on its Date's row when it is a Place, offers none when it is shown as written", () => {
    expect(lifePlaceDates({ leftOut: ["died_place"], hinted: [] })).toEqual({
      placed: ["died"],
      editable: ["born", "died"],
    });
    expect(lifePlaceDates({ leftOut: [], hinted: ["born_place"] })).toEqual({
      placed: [],
      editable: ["died"],
    });
  });
});
