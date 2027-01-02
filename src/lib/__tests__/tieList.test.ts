// The front matter list editor behind a Hub's tie sections (spec #362): an
// Event's Place and its Characters. Adding or removing never loses another
// value of the same Property.
import { describe, expect, it } from "vitest";
import type { DocSummary, DocType, NameEntry } from "../api";
import { NameIndex } from "../names";
import {
  HUB_TIES,
  addTie,
  readTies,
  removeTie,
  removeTiesTo,
  replaceTie,
  tieEntry,
  tieRows,
  tiesLeftOut,
} from "../tieList";

const doc = (id: string, title: string, type: DocType, path = `${title}.md`): DocSummary =>
  ({ id, title, label: title, type, path }) as DocSummary;
const jerusalem = doc("jeru", "Jerusalem", "place");
const david = doc("david", "David", "character");
const docs = [jerusalem, david];
const names = new NameIndex([
  ...docs.map((d) => ({ name: d.title, id: d.id, type: d.type, alias: false })),
  { name: "Salem", id: "jeru", type: "place", alias: true } satisfies NameEntry,
]);

const fm = (...lines: string[]) => `---\n${lines.join("\n")}\n---\n`;

describe("addTie", () => {
  it("writes a lone Place as one link on an Event that names none", () => {
    expect(addTie(fm("type: event"), "place", "[[Jerusalem]]")).toBe(
      fm("type: event", 'place: "[[Jerusalem]]"'),
    );
  });

  it("writes nothing when the entry is already there, so a second pick adds it once", () => {
    const once = addTie(fm("type: event"), "characters", "[[David]]", { list: true })!;
    expect(addTie(once, "characters", "[[David]]", { list: true })).toBe(once);
  });
});

describe("a hand-written list", () => {
  const written = fm(
    "type: event",
    "characters:",
    "  - '[[David]]'",
    "  - Jonathan",
    "  - \"[[Saul]]\"",
    "occasion: war",
  );

  it("keeps every entry, and the list a block list, when one is added", () => {
    expect(addTie(written, "characters", "[[Abner]]", { list: true })).toBe(
      fm(
        "type: event",
        "characters:",
        '  - "[[David]]"',
        "  - Jonathan",
        '  - "[[Saul]]"',
        '  - "[[Abner]]"',
        "occasion: war",
      ),
    );
  });

  it("removes the one entry and keeps the others", () => {
    expect(removeTie(written, "characters", 1, "Jonathan", { list: true })).toBe(
      fm("type: event", "characters:", '  - "[[David]]"', '  - "[[Saul]]"', "occasion: war"),
    );
  });
});

describe("a list carrying a comment", () => {
  // Rewriting the list would drop the user's comment: never rewrite their text.
  const cases = [
    fm("type: event", "characters:", "  - '[[David]]'   # the king", "  - Jonathan", "occasion: war"),
    fm("type: event", "characters:   # the cast", "  - '[[David]]'", "occasion: war"),
    fm("type: event", "characters:", "  # the cast", "  - '[[David]]'", "occasion: war"),
    fm("type: event", "characters:", "# the cast", "  - '[[David]]'", "occasion: war"),
    fm("type: event", 'characters: ["[[David]]"] # the king', "occasion: war"),
    fm("type: event", "characters: [[David]] #the king", "occasion: war"),
    fm("type: event", "characters:", "  - [[Rock 'n roll]] # the king", "occasion: war"),
    fm("type: event", "characters: [[Rock 'n roll]] # the king", "occasion: war"),
  ];

  it("is left as written, and says it can't be read back", () => {
    for (const c of cases) {
      expect(readTies(c, "characters")).toEqual({ readable: false });
      expect(addTie(c, "characters", "[[Abner]]", { list: true })).toBeNull();
      expect(removeTie(c, "characters", 0, "[[David]]", { list: true })).toBeNull();
      expect(replaceTie(c, "characters", 0, "[[David]]", "[[Abner]]", { list: true })).toBeNull();
    }
  });

  it("reads an unquoted link holding an apostrophe when no comment follows", () => {
    for (const c of [fm("characters:", "  - [[Rock 'n roll]]"), fm("characters: [[Rock 'n roll]]")]) {
      expect(readTies(c, "characters")).toEqual({ readable: true, entries: ["[[Rock 'n roll]]"] });
    }
  });

  it("sees a comment after an apostrophe inside a plain value", () => {
    for (const c of [
      fm("characters:", "  - Rock 'n roll # the king"),
      fm("place: Rock 'n roll # x"),
      fm("place: Rock, 'n roll # x"),
      fm("place: Rock - 'n roll # x"),
      fm("characters: [Rock 'n roll] # x"),
    ]) {
      const key = c.includes("place:") ? "place" : "characters";
      expect(readTies(c, key), c).toEqual({ readable: false });
      expect(addTie(c, key, "[[Abner]]"), c).toBeNull();
    }
  });

  it("keeps a plain value holding an apostrophe readable, and a # in a quoted one", () => {
    expect(readTies(fm("characters:", "  - Rock 'n roll"), "characters")).toEqual({
      readable: true,
      entries: ["Rock 'n roll"],
    });
    expect(
      readTies(fm(`characters: ["David #1", '[[Saul # king]]', '[[Rachel''s Tomb]]']`), "characters"),
    ).toEqual({ readable: true, entries: ["David #1", "[[Saul # king]]", "[[Rachel's Tomb]]"] });
  });

  it("counts only a real comment, not a # in quotes or inside a link", () => {
    expect(readTies(fm("characters:", '  - "David #1"', "  - '[[Saul # king]]'", "  - [[Page#Heading]]"), "characters")).toEqual({
      readable: true,
      entries: ["David #1", "[[Saul # king]]", "[[Page#Heading]]"],
    });
    expect(readTies(fm("place: [[Jerusalem#Temple]]", "# about the next one", "occasion: war"), "place")).toEqual({
      readable: true,
      entries: ["[[Jerusalem#Temple]]"],
    });
  });
});

describe("removeTie", () => {
  it("removes the Property with its last entry", () => {
    expect(removeTie(fm("type: event", 'place: "[[Jerusalem]]"'), "place", 0, "[[Jerusalem]]")).toBe(
      fm("type: event"),
    );
  });

  it("removes the entry as written when the list moved since it was shown", () => {
    const now = fm('characters: ["[[Abner]]", "[[David]]", "[[Saul]]"]');
    expect(removeTie(now, "characters", 0, "[[David]]", { list: true })).toBe(
      fm('characters: ["[[Abner]]", "[[Saul]]"]'),
    );
  });

  it("writes nothing when the entry is gone", () => {
    const now = fm('characters: ["[[Abner]]"]');
    expect(removeTie(now, "characters", 0, "[[David]]", { list: true })).toBe(now);
  });

  it("keeps a lone value one value", () => {
    expect(removeTie(fm('place: ["[[Nowhere]]", "[[Jerusalem]]"]'), "place", 0, "[[Nowhere]]")).toBe(
      fm('place: "[[Jerusalem]]"'),
    );
  });
});

describe("replaceTie", () => {
  it("changes the Place and keeps an entry naming no page beside it", () => {
    expect(replaceTie(fm('place: ["[[Nowhere]]", "[[Bethel]]"]'), "place", 1, "[[Bethel]]", "[[Jerusalem]]")).toBe(
      fm('place: ["[[Nowhere]]", "[[Jerusalem]]"]'),
    );
  });

  it("changes nothing more when the same change is made again after a failed save", () => {
    const once = replaceTie(fm('place: "[[Bethel]]"'), "place", 0, "[[Bethel]]", "[[Jerusalem]]")!;
    expect(replaceTie(once, "place", 0, "[[Bethel]]", "[[Jerusalem]]")).toBe(once);
  });

  it("adds when the entry to change is gone", () => {
    expect(replaceTie(fm('place: "[[Nowhere]]"'), "place", 1, "[[Bethel]]", "[[Jerusalem]]")).toBe(
      fm('place: ["[[Nowhere]]", "[[Jerusalem]]"]'),
    );
  });
});

describe("a value that can't be read back", () => {
  const cases = [
    fm("place:", "  name: Jerusalem"),
    fm("place: |", "  [[Jerusalem]]"),
    fm("place: [[[Jerusalem], Bethel]]"),
    fm("place: &here '[[Jerusalem]]'"),
    fm("place:", "  - name: Jerusalem"),
  ];
  it("is never rewritten", () => {
    for (const c of cases) {
      expect(readTies(c, "place")).toEqual({ readable: false });
      expect(addTie(c, "place", "[[Bethel]]")).toBeNull();
      expect(removeTie(c, "place", 0, "[[Jerusalem]]")).toBeNull();
      expect(replaceTie(c, "place", 0, "[[Jerusalem]]", "[[Bethel]]")).toBeNull();
    }
  });
});

describe("a list going on after a blank line", () => {
  const cases = [
    fm("characters:", '  - "[[David]]"', "", "  # c", '  - "[[Saul]]"', "occasion: war"),
    fm("characters:", '  - "[[David]]"', "", '- "[[Saul]]"'),
    fm("characters:", "", '  - "[[David]]"'),
    fm("characters:", '  - "[[David]]"', "", "# c", "", '  - "[[Saul]]"'),
  ];

  it("is left as written rather than read in part", () => {
    for (const c of cases) {
      expect(readTies(c, "characters")).toEqual({ readable: false });
      expect(addTie(c, "characters", "[[Abner]]", { list: true })).toBeNull();
      expect(removeTie(c, "characters", 0, "[[David]]", { list: true })).toBeNull();
      expect(replaceTie(c, "characters", 0, "[[David]]", "[[Abner]]", { list: true })).toBeNull();
    }
  });

  it("is read when only the next Property follows the blank line", () => {
    for (const next of [["occasion: war"], ["# about the next one", "occasion: war"], []]) {
      expect(readTies(fm("characters:", '  - "[[David]]"', "", ...next), "characters")).toEqual({
        readable: true,
        entries: ["[[David]]"],
      });
    }
  });
});

describe("unquoted links", () => {
  it("reads an unquoted [[A]] as the link it is to the engine", () => {
    expect(readTies(fm("place: [[Jerusalem]]"), "place")).toEqual({ readable: true, entries: ["[[Jerusalem]]"] });
    expect(readTies(fm("characters: [[[David]], [[Saul|the king]]]"), "characters")).toEqual({
      readable: true,
      entries: ["[[David]]", "[[Saul|the king]]"],
    });
    expect(readTies(fm("characters:", "  - [[David]]", '  - "[[Saul]]"'), "characters")).toEqual({
      readable: true,
      entries: ["[[David]]", "[[Saul]]"],
    });
  });

  it("keeps an unquoted [[A]] when adding beside it", () => {
    expect(addTie(fm("characters: [[David]]"), "characters", "[[Saul]]", { list: true })).toBe(
      fm('characters: ["[[David]]", "[[Saul]]"]'),
    );
  });

  it("leaves a link followed by more words unreadable rather than guess", () => {
    expect(readTies(fm("place: [[Jerusalem]] and Bethel"), "place")).toEqual({ readable: false });
  });
});

describe("readTies", () => {
  it("reads nothing as an empty list", () => {
    expect(readTies(fm("type: event"), "place")).toEqual({ readable: true, entries: [] });
  });
});

describe("tieRows", () => {
  it("finds the Place an Alias link names", () => {
    expect(tieRows(["[[Salem]]"], "place", docs, names)).toEqual([
      { entry: "[[Salem]]", index: 0, doc: jerusalem, problem: null },
    ]);
  });

  it("shows an entry naming no page, or a page of the wrong type, as written with why", () => {
    expect(tieRows(["[[Nowhere]]", "[[David|the king]]", "Jerusalem"], "place", docs, names)).toEqual([
      { entry: "[[Nowhere]]", index: 0, doc: null, problem: "no_page" },
      { entry: "[[David|the king]]", index: 1, doc: david, problem: "wrong_type" },
      // Not a link: the engine ties nothing by a bare name.
      { entry: "Jerusalem", index: 2, doc: null, problem: "not_a_link" },
    ]);
  });
});

describe("tieEntry", () => {
  it("links by title, or by path when another page shares the title", () => {
    expect(tieEntry(jerusalem, docs)).toBe("[[Jerusalem]]");
    const other = doc("jeru2", "Jerusalem", "note", "Notes/Jerusalem.md");
    expect(tieEntry(jerusalem, [...docs, other])).toBe("[[Jerusalem|Jerusalem]]");
    // The other page of the title is linked by its own path, never the first one's.
    expect(tieEntry(other, [...docs, other])).toBe("[[Notes/Jerusalem|Jerusalem]]");
  });

  it("counts a page just created, not yet in the list", () => {
    const fresh = doc("jeru2", "Jerusalem", "place", "Places/Jerusalem.md");
    expect(tieEntry(fresh, docs)).toBe("[[Places/Jerusalem|Jerusalem]]");
  });
});

describe("an Event's Characters", () => {
  const characters = HUB_TIES.event!.find((t) => t.key === "characters")!;
  const now = fm("type: event", 'characters: ["[[Nobody]]", "[[Jerusalem]]", "Jonathan", "[[David]]"]', 'place: "[[Jerusalem]]"');

  it("is always written as a list, even of one", () => {
    expect(addTie(fm("type: event"), "characters", "[[David]]", characters.shape)).toBe(
      fm("type: event", 'characters: ["[[David]]"]'),
    );
    expect(removeTie(fm('characters: ["[[David]]", "[[Saul]]"]'), "characters", 1, "[[Saul]]", characters.shape)).toBe(
      fm('characters: ["[[David]]"]'),
    );
  });

  it("adds after every entry already there, those naming no Character included", () => {
    expect(addTie(now, "characters", "[[Saul]]", characters.shape)).toBe(
      fm(
        "type: event",
        'characters: ["[[Nobody]]", "[[Jerusalem]]", Jonathan, "[[David]]", "[[Saul]]"]',
        'place: "[[Jerusalem]]"',
      ),
    );
  });

  it("removes one unknown entry and keeps the others and the Place", () => {
    expect(removeTie(now, "characters", 0, "[[Nobody]]", characters.shape)).toBe(
      fm("type: event", 'characters: ["[[Jerusalem]]", Jonathan, "[[David]]"]', 'place: "[[Jerusalem]]"'),
    );
    expect(removeTie(now, "characters", 3, "[[David]]", characters.shape)).toBe(
      fm("type: event", 'characters: ["[[Nobody]]", "[[Jerusalem]]", Jonathan]', 'place: "[[Jerusalem]]"'),
    );
  });

  it("shows each unknown entry as written with why, beside the Characters it ties", () => {
    const read = readTies(now, "characters");
    expect(read.readable && tieRows(read.entries, characters.type, docs, names)).toEqual([
      { entry: "[[Nobody]]", index: 0, doc: null, problem: "no_page" },
      { entry: "[[Jerusalem]]", index: 1, doc: jerusalem, problem: "wrong_type" },
      { entry: "Jonathan", index: 2, doc: null, problem: "not_a_link" },
      { entry: "[[David]]", index: 3, doc: david, problem: null },
    ]);
  });

  it("leaves a list of maps unwritten rather than flatten it", () => {
    const maps = fm("characters:", "  - name: David", "    role: king");
    expect(readTies(maps, "characters")).toEqual({ readable: false });
    expect(addTie(maps, "characters", "[[Saul]]", characters.shape)).toBeNull();
  });
});

describe("removeTiesTo: every entry naming one page, or nothing", () => {
  const characters = HUB_TIES.event!.find((t) => t.key === "characters")!;
  const places = { key: "places", type: "place" as const, shape: { list: true } };

  it("takes out every entry naming the page, by title or Alias, and keeps the rest as written", () => {
    const written = fm("places:", "  - '[[Jerusalem]]'", "  - Babylon", "  - '[[Salem]]'", "  - '[[Jerusalem|J]]'");
    expect(removeTiesTo(written, places, "jeru", docs, names)).toBe(fm("places:", "  - Babylon"));
  });

  it("removes the Property when nothing else is left", () => {
    expect(removeTiesTo(fm("type: event", 'characters: ["[[David]]"]'), characters, "david", docs, names)).toBe(
      fm("type: event"),
    );
  });

  it("leaves the front matter as it is when no entry names the page", () => {
    const written = fm('characters: ["[[Nobody]]", Jonathan]');
    expect(removeTiesTo(written, characters, "david", docs, names)).toBe(written);
  });

  it("writes nothing at all, rather than part of it, when the value cannot be read back", () => {
    const commented = fm('places: ["[[Jerusalem]]", "[[Salem]]"] # both');
    expect(removeTiesTo(commented, places, "jeru", docs, names)).toBeNull();
  });
});

describe("tiesLeftOut", () => {
  // The same text live and saved, as when nothing waits to be written.
  const leftOut = (type: DocType, f: string) => tiesLeftOut(type, f, f);

  it("leaves an Event's Place to its section when the section can show it", () => {
    expect(leftOut("event", fm('place: "[[Jerusalem]]"'))).toEqual(["place", "characters"]);
    expect(leftOut("event", fm("type: event"))).toEqual(["place", "characters"]);
  });

  it("keeps a Place it cannot read back in Properties, where it can be fixed", () => {
    expect(leftOut("event", fm("place:", "  name: Jerusalem"))).toEqual(["characters"]);
  });

  it("leaves an Event's Characters to their section when it can show them", () => {
    expect(leftOut("event", fm('characters: ["[[David]]", "[[Saul]]"]'))).toEqual(["place", "characters"]);
    expect(leftOut("event", fm("characters:", '  - "[[David]]"', "  - Jonathan"))).toEqual([
      "place",
      "characters",
    ]);
  });

  it("leaves a Translation's Made from to its section, unless it cannot read it back (spec #686)", () => {
    expect(leftOut("translation", fm('made_from: ["[[Septuagint]]"]'))).toEqual(["translators", "made_from"]);
    expect(leftOut("translation", fm("made_from:", "  - name: Septuagint"))).toEqual(["translators"]);
  });

  it("leaves a Translation's Translators to their section, unless it cannot read them back (spec #687)", () => {
    expect(leftOut("translation", fm('translators: ["[[Jerome]]", "72 translators, by tradition"]'))).toEqual([
      "translators",
      "made_from",
    ]);
    expect(leftOut("translation", fm("translators:", "  - name: Jerome"))).toEqual(["made_from"]);
  });

  it("keeps Characters it cannot read back in Properties, where they can be fixed", () => {
    expect(leftOut("event", fm("characters:", "  - name: David"))).toEqual(["place"]);
  });

  it("keeps Characters in Properties on every other type", () => {
    for (const type of ["character", "place", "journey", "note"] as const) {
      expect(leftOut(type, fm('characters: ["[[David]]"]'))).toEqual([]);
    }
  });

  it("keeps the Place in Properties on every other type", () => {
    for (const type of ["character", "place", "journey", "note"] as const) {
      expect(leftOut(type, fm('place: "[[Jerusalem]]"'))).toEqual([]);
    }
  });

  it("keeps a value in Properties until it reads back in the saved text too", () => {
    const live = fm('characters: ["[[David]]"]');
    const saved = fm("characters:", "  - name: David");
    expect(tiesLeftOut("event", live, saved)).toEqual(["place"]);
    expect(tiesLeftOut("event", saved, live)).toEqual(["place"]);
  });
});
