// What a filled-in New dialog becomes, per document type. These rules used to
// live inside an async submit handler beside four engine calls, so the only
// way to check them was to drive the app.
import { describe, expect, it } from "vitest";
import {
  FRONTMATTER,
  RUNS_ON,
  SPAN,
  dateAdds,
  dateRows,
  eventPlaceFields,
  withPlaceLink,
  pickTie,
  pickedTies,
  propertiesLeftOut,
  titleFor,
  unpickTie,
} from "../docTypes";
import type { DocSummary, DocType } from "../api";

const stamp = () => "2026-09-17 14.30";
const UNTITLED = "Untitled";

describe("titleFor", () => {
  it("gives a Clipping no title at all", () => {
    // ADR 0013: the engine names the file from the Citation, and a
    // machine-made title is still a title.
    expect(titleFor("clipping", "", stamp, UNTITLED)).toBe("");
    expect(titleFor("clipping", "something typed", stamp, UNTITLED)).toBe("");
  });

  it("stamps a blank Note with the moment it was captured", () => {
    expect(titleFor("note", "", stamp, UNTITLED)).toBe("2026-09-17 14.30");
    expect(titleFor("note", "  ", stamp, UNTITLED)).toBe("2026-09-17 14.30");
  });

  it("falls back to a placeholder for every other type", () => {
    for (const t of ["source", "place", "event", "composition"] as DocType[]) {
      expect(titleFor(t, "", stamp, UNTITLED)).toBe(UNTITLED);
    }
  });

  it("keeps what the user typed, trimmed", () => {
    expect(titleFor("place", "  Antioch  ", stamp, UNTITLED)).toBe("Antioch");
    expect(titleFor("note", " a thought ", stamp, UNTITLED)).toBe("a thought");
  });
});

describe("FRONTMATTER", () => {
  it("gives a Source its kind, defaulting to article", () => {
    expect(FRONTMATTER.source!({})).toEqual({ kind: "article" });
    expect(FRONTMATTER.source!({ kind: "video" })).toEqual({ kind: "video" });
  });

  it("writes a Source's parent as a link, never a bare title", () => {
    const fm = FRONTMATTER.source!({ parent: "The Watchtower" });
    expect(fm.parent).toBe("[[The Watchtower]]");
  });

  it("writes a Source's picked parent as the link the picker chose", () => {
    // Part of a book whose title is shared: a path link (#323, spec #324).
    const fm = FRONTMATTER.source!({
      parent: "Introduction",
      parent_link: "[[Sources/introduction 2|Introduction]]",
    });
    expect(fm.parent).toBe("[[Sources/introduction 2|Introduction]]");
  });

  it("leaves out what the user did not fill in", () => {
    // An empty string is absence, not a value: a blank url must not write
    // `url: ""` into the file the user opens in Obsidian.
    expect(FRONTMATTER.source!({ url: "", date: "", cover: "" })).toEqual({
      kind: "article",
    });
    expect(FRONTMATTER.event!({ start: "", end: "", place: "" })).toEqual({});
    expect(FRONTMATTER.composition!({ occasion: "", date: "" })).toEqual({});
  });

  it("reads a Place's coordinates as numbers", () => {
    // Written as text in the form; `lat` is a number Property (ADR 0006).
    const fm = FRONTMATTER.place!({ lat: "36.2", lon: "-5.35" });
    expect(fm.lat).toBe(36.2);
    expect(fm.lon).toBe(-5.35);
  });

  it("gives a Place the kind picked for it, never a Source's kind (PLAN §27.12)", () => {
    // The dialog's fields are shared across types, and start with a Source's
    // `kind: article`; a Place's own pick travels as `place_kind`.
    expect(FRONTMATTER.place!({ kind: "article" })).toEqual({});
    expect(FRONTMATTER.place!({ kind: "article", place_kind: "mountain" })).toEqual({ kind: "mountain" });
  });

  it("gives a picked Place its bible_place ID and the Aliases left in the dialog (PLAN §43)", () => {
    const fm = FRONTMATTER.place!({
      lat: "38.3061",
      lon: "31.1892",
      bible_place: "a6c704a",
      aliases: JSON.stringify(["Antioch", " Antioche ", "", "Antioch"]),
    });
    expect(fm).toEqual({ lat: 38.3061, lon: 31.1892, bible_place: "a6c704a", aliases: ["Antioch", "Antioche"] });
    // Every Alias removed, or none: no `aliases:` line.
    expect(FRONTMATTER.place!({ aliases: "[]", bible_place: "" })).toEqual({});
    expect(FRONTMATTER.place!({ aliases: JSON.stringify(["  "]) })).toEqual({});
  });

  it("keeps an Event's Dates as the reader wrote them", () => {
    // ADR 0005: a Date is human text; the engine parses it, nothing rewrites it.
    const fm = FRONTMATTER.event!({ start: "c. 1513 BCE", end: "52 CE" });
    expect(fm.start).toBe("c. 1513 BCE");
    expect(fm.end).toBe("52 CE");
  });

  it("writes an Event's Place and a Note's Source as links", () => {
    expect(FRONTMATTER.event!({ place: "Antioch" }).place).toBe("[[Antioch]]");
    expect(FRONTMATTER.note!({ source: "Keep Enduring" }).source).toBe(
      "[[Keep Enduring]]",
    );
  });

  describe("an Event's Place (spec #455)", () => {
    const place = (id: string, path: string) =>
      ({ id, title: "Ephesus", label: "Ephesus", type: "place", path }) as DocSummary;
    const first = place("p-eph", "Places/Ephesus.md");
    const second = place("p-eph2", "Places/Ephesus (Asia).md");
    const docs = [first, second];

    // What Create writes: the fields set at the pick, linked against the Vault's
    // pages as they are then.
    const created = (picked: DocSummary | undefined, at: DocSummary[]) =>
      FRONTMATTER.event!(withPlaceLink(eventPlaceFields(picked), at));

    it("links the very Place picked when another Place shares its title", () => {
      expect(created(second, docs).place).toBe("[[Places/Ephesus (Asia)|Ephesus]]");
      expect(created(first, docs).place).toBe("[[Places/Ephesus|Ephesus]]");
    });

    it("links a Place whose title is its own by that title", () => {
      expect(created(first, [first]).place).toBe("[[Ephesus]]");
    });

    it("links as the Vault is at Create, not as it was at the pick", () => {
      // A second Ephesus arrived, then the picked one moved, after the pick.
      const fields = eventPlaceFields(first);
      expect(FRONTMATTER.event!(withPlaceLink(fields, docs)).place).toBe("[[Places/Ephesus|Ephesus]]");
      const moved = { ...first, path: "Asia/Ephesus.md" };
      expect(FRONTMATTER.event!(withPlaceLink(fields, [moved, second])).place).toBe("[[Asia/Ephesus|Ephesus]]");
    });

    it("writes no Place once the pick is cleared", () => {
      expect(created(undefined, docs)).toEqual({});
    });
  });

  describe("an Event's Characters (spec #362)", () => {
    const david = { id: "c-david", title: "David", entry: "[[David]]" };
    const jonathan = { id: "c-jon", title: "Jonathan", entry: "[[Jonathan]]" };
    const sharedTitle = { id: "c-mary2", title: "Mary", entry: "[[People/Mary 2|Mary]]" };

    it("writes the Characters picked as a list of links, in the order picked", () => {
      let chars = pickTie("", david);
      chars = pickTie(chars, jonathan);
      expect(FRONTMATTER.event!({ characters: chars }).characters).toEqual([
        "[[David]]",
        "[[Jonathan]]",
      ]);
    });

    it("writes one Character as a list too, the shape an Event's characters keeps", () => {
      expect(FRONTMATTER.event!({ characters: pickTie("", david) }).characters).toEqual(["[[David]]"]);
    });

    it("writes each link as the picker made it, a path link for a shared title", () => {
      expect(FRONTMATTER.event!({ characters: pickTie("", sharedTitle) }).characters).toEqual([
        "[[People/Mary 2|Mary]]",
      ]);
    });

    it("never picks the same Character twice", () => {
      const chars = pickTie(pickTie("", david), david);
      expect(pickedTies(chars)).toEqual([david]);
    });

    it("drops a Character removed before the dialog is sent, keeping the others", () => {
      const chars = unpickTie(pickTie(pickTie("", david), jonathan), "c-david");
      expect(pickedTies(chars)).toEqual([jonathan]);
      expect(FRONTMATTER.event!({ characters: chars }).characters).toEqual(["[[Jonathan]]"]);
    });

    it("writes no characters when none was picked, or the last was removed", () => {
      expect(FRONTMATTER.event!({}).characters).toBeUndefined();
      expect(FRONTMATTER.event!({ characters: unpickTie(pickTie("", david), "c-david") })).toEqual({});
    });

    it("reads anything else the field holds as nothing picked", () => {
      // The dialog's fields can be seeded by its caller; a stray value must
      // not become a link in the file.
      expect(pickedTies("David")).toEqual([]);
      expect(pickedTies('{"id":1}')).toEqual([]);
      expect(FRONTMATTER.event!({ characters: "David" })).toEqual({});
    });
  });

  it("writes a Note's picked Source as the link the picker chose", () => {
    // A title shared with another document is written as a path (#323).
    const fm = FRONTMATTER.note!({
      source: "Introduction",
      source_link: "[[Sources/introduction 2|Introduction]]",
    });
    expect(fm.source).toBe("[[Sources/introduction 2|Introduction]]");
    expect(FRONTMATTER.note!({ source: "", source_link: "" })).toEqual({});
  });

  it("has no builder for the types whose New dialog adds no fields", () => {
    // Said with null rather than left out, so adding a type to DocType without
    // deciding this is a compile error. Character and Journey left this list
    // when they gained their Span.
    for (const t of ["concept", "book", "chapter", "verse"] as DocType[]) {
      expect(FRONTMATTER[t]).toBeNull();
    }
  });

  it("writes the Span a type suggests, and only the halves filled in", () => {
    // A Character is `born`/`died`, an Event and a Journey `start`/`end` — one
    // concept, different Property names (CONTEXT.md).
    expect(FRONTMATTER.character!({ born: "c. 1107 BCE", died: "1037 BCE" })).toEqual({
      born: "c. 1107 BCE",
      died: "1037 BCE",
    });
    expect(FRONTMATTER.journey!({ start: "47 CE", end: "48 CE" })).toEqual({
      start: "47 CE",
      end: "48 CE",
    });
    // A Translation's start and end, each of which may be a range.
    expect(FRONTMATTER.translation!({ start: "382–405 CE", end: "" })).toEqual({
      start: "382–405 CE",
    });
    // Half a Span is the common case: the demo vault has Characters with a
    // death and no birth.
    expect(FRONTMATTER.character!({ died: "1037 BCE" })).toEqual({
      died: "1037 BCE",
    });
    // Blank and whitespace-only are not Dates, and never reach the file.
    expect(FRONTMATTER.character!({ born: "   ", died: "" })).toEqual({});
    // A type with no suggested Span writes none, whatever the form holds.
    expect(FRONTMATTER.concept).toBeNull();
  });

  it("does not write one type's Span Properties onto another", () => {
    // A Character filled in through some other path must not gain `start`.
    expect(FRONTMATTER.character!({ start: "47 CE" })).toEqual({});
    expect(FRONTMATTER.journey!({ born: "c. 1107 BCE" })).toEqual({});
  });

  it("has no builder for a Clipping, whose Source may not exist yet", () => {
    // Creating the Source it cites is not a pure decision, so that stays in
    // the dialog; only the title rule is here.
    expect(FRONTMATTER.clipping).toBeNull();
  });
});

describe("SPAN", () => {
  it("suggests the pair each type conventionally uses", () => {
    expect(SPAN.character).toEqual(["born", "died"]);
    expect(SPAN.event).toEqual(["start", "end"]);
    expect(SPAN.journey).toEqual(["start", "end"]);
    expect(SPAN.translation).toEqual(["start", "end"]);
    // When a city or a kingdom existed (CONTEXT.md, Place).
    expect(SPAN.place).toEqual(["start", "end"]);
  });

  it("suggests none where the vault has no date convention", () => {
    expect(SPAN.concept).toBeNull();
  });

  it("suggests none for a writing, which has no Hub of its own", () => {
    for (const t of ["note", "clipping", "composition"] as DocType[]) {
      expect(SPAN[t]).toBeNull();
    }
  });

  it("names two Date Properties wherever it names any", () => {
    // A Span is a *pair*; one Date is not a Span (CONTEXT.md).
    for (const pair of Object.values(SPAN)) {
      if (pair) expect(pair).toHaveLength(2);
    }
  });
});

describe("RUNS_ON", () => {
  it("lets only a Place's Span run on with its start alone", () => {
    // A city still standing (CONTEXT.md, Place). A Character with `born`
    // alone is not known to be alive; an Event's lone `start` is its moment.
    const open = (Object.keys(RUNS_ON) as DocType[]).filter((t) => RUNS_ON[t]);
    expect(open).toEqual(["place"]);
  });

  it("only lets a type run on that suggests a Span", () => {
    for (const t of Object.keys(RUNS_ON) as DocType[]) {
      if (RUNS_ON[t]) expect(SPAN[t]).not.toBeNull();
    }
  });
});

describe("dateAdds", () => {
  it("offers a Character its lifespan, then a free-named Date", () => {
    expect(dateAdds("character", [])).toEqual([
      { kind: "pair", names: ["born", "died"], label: "lifespan" },
      { kind: "named" },
    ]);
  });

  it("offers an Event, a Journey, a Translation and a Place a Span", () => {
    for (const t of ["event", "journey", "translation", "place"] as DocType[]) {
      expect(dateAdds(t, [])[0]).toEqual({
        kind: "pair",
        names: ["start", "end"],
        label: "span",
      });
    }
  });

  it("offers only the missing half when one half exists", () => {
    expect(dateAdds("character", ["born"])[0]).toEqual({
      kind: "half",
      name: "died",
    });
    expect(dateAdds("place", ["end", "founded"])[0]).toEqual({
      kind: "half",
      name: "start",
    });
  });

  it("drops the pair once both halves exist", () => {
    expect(dateAdds("event", ["end", "start"])).toEqual([{ kind: "named" }]);
  });

  it("offers a Concept only a free-named Date", () => {
    // Out of scope: Spans on Concepts.
    expect(dateAdds("concept", [])).toEqual([{ kind: "named" }]);
  });
});

describe("dateRows", () => {
  const row = (name: string, text = "33 CE") => ({ name, text });
  const types = {
    born: "date",
    died: "date",
    start: "date",
    end: "date",
    anointed: "date",
    reign_start: "date",
    founded: "date",
    kind: "date",
    note: "text",
  } as const;
  const rows = (
    type: Parameters<typeof dateRows>[0]["type"],
    frontmatter: Record<string, unknown>,
    added: string[] = [],
    dates: { name: string; text: string }[] = [],
    owned: string[] = [],
  ) => dateRows({ type, frontmatter, types, owned, dates, added });

  it("shows no Span field until one half is there or was just added", () => {
    const r = rows("character", { type: "character" });
    expect(r.rows).toEqual([]);
    expect(r.present).toEqual([]);
  });

  it("puts a Span added through Add Date first, empty, in the Span's order", () => {
    const r = rows("character", {}, ["died", "born"]);
    expect(r.rows).toEqual([
      { name: "born", value: "", row: null },
      { name: "died", value: "", row: null },
    ]);
  });

  it("edits the Span first, then every other Date in the file's order", () => {
    const born = row("born", "c. 1037 BCE");
    const reign = row("reign_start", "1077 BCE");
    const r = rows(
      "character",
      {
        type: "character",
        reign_start: "1077 BCE",
        note: "a text",
        died: 970,
        anointed: "c. 1077 BCE",
        born: "c. 1037 BCE",
      },
      [],
      [reign, born],
    );
    expect(r.rows).toEqual([
      { name: "born", value: "c. 1037 BCE", row: born },
      { name: "died", value: "970", row: null },
      { name: "reign_start", value: "1077 BCE", row: reign },
      { name: "anointed", value: "c. 1077 BCE", row: null },
    ]);
    expect(r.present).toEqual(["born", "died", "reign_start", "anointed"]);
  });

  it("keeps a just-named Date editable before and after it is written", () => {
    expect(rows("concept", {}, ["founded"]).rows).toEqual([
      { name: "founded", value: "", row: null },
    ]);
    const founded = row("founded");
    const r = rows("concept", { founded: "33 CE" }, ["founded"], [founded]);
    expect(r.rows).toEqual([{ name: "founded", value: "33 CE", row: founded }]);
  });

  it("puts Dates just added after those in the file", () => {
    const r = rows("concept", { founded: "33 CE" }, ["anointed"]);
    expect(r.rows.map((x) => x.name)).toEqual(["founded", "anointed"]);
  });

  it("shows a Date with no value as an empty field", () => {
    const r = rows("place", { founded: null, end: "" });
    expect(r.rows).toEqual([
      { name: "end", value: "", row: null },
      { name: "founded", value: "", row: null },
    ]);
    expect(r.present).toEqual(["end", "founded"]);
  });

  it("shows Born or Died with an empty Date when only its Place is set (spec #355)", () => {
    const r = dateRows({
      type: "character",
      frontmatter: { born_place: "[[Bethlehem]]", anointed: "c. 1077 BCE" },
      types,
      owned: [],
      dates: [],
      added: [],
      placed: ["born"],
    });
    expect(r.rows).toEqual([
      { name: "born", value: "", row: null },
      { name: "anointed", value: "c. 1077 BCE", row: null },
    ]);
    expect(r.present).toEqual(["born", "anointed"]);
  });

  it("keeps a Born with a Place and a Date one row, its Date as written", () => {
    const born = row("born", "2 BCE");
    const r = dateRows({
      type: "character",
      frontmatter: { born: "2 BCE", died_place: "[[Jerusalem]]" },
      types,
      owned: [],
      dates: [born],
      added: ["born"],
      placed: ["born", "died"],
    });
    expect(r.rows).toEqual([
      { name: "born", value: "2 BCE", row: born },
      { name: "died", value: "", row: null },
    ]);
  });

  it("never shows a placed row for a Born the Vault types otherwise", () => {
    const r = dateRows({
      type: "character",
      frontmatter: {},
      types: { ...types, born: "text" },
      owned: [],
      dates: [],
      added: [],
      placed: ["born"],
    });
    expect(r.rows).toEqual([]);
  });

  it("leaves a list value and a Span half no longer typed Date to Properties", () => {
    const r = dateRows({
      type: "character",
      frontmatter: { born: "c. 1037 BCE", anointed: ["1077 BCE", "1070 BCE"] },
      types: { ...types, born: "text" },
      owned: [],
      dates: [],
      added: [],
    });
    expect(r.rows).toEqual([]);
    expect(r.present).toEqual([]);
  });

  it("leaves a Property the page edits with its own control to that control", () => {
    const r = rows("place", { kind: "1000 BCE", start: "1000 BCE" }, [], [], ["kind"]);
    expect(r.rows.map((x) => x.name)).toEqual(["start"]);
  });

  it("forgets a just-added Date once written and retyped, or retyped before", () => {
    const retyped = { ...types, founded: "text", born: "text" } as const;
    for (const frontmatter of [{ founded: "33 CE", born: "1000 BCE" }, {}]) {
      const r = dateRows({
        type: "character",
        frontmatter,
        types: retyped,
        owned: [],
        dates: [],
        added: ["born", "founded"],
      });
      expect(r.rows).toEqual([]);
      expect(r.present).toEqual([]);
    }
  });

  it("keeps a just-added Date whose name the Vault does not type yet", () => {
    expect(rows("concept", {}, ["rebuilt"]).rows).toEqual([
      { name: "rebuilt", value: "", row: null },
    ]);
  });

  it("names each Date once, written or just added", () => {
    const r = rows("place", { start: "33 CE" }, ["start", "end"]);
    expect(r.present).toEqual(["start", "end"]);
    expect(r.rows.map((e) => e.name)).toEqual(["start", "end"]);
  });
});

describe("propertiesLeftOut", () => {
  const types = { born: "date", anointed: "date", founded: "date", note: "text" } as const;

  it("leaves out exactly the Dates a Hub's Dates section shows, and what the page owns", () => {
    const frontmatter = {
      born: "c. 1037 BCE",
      anointed: "c. 1077 BCE",
      founded: ["33 CE"],
      note: "a text",
    };
    expect(
      propertiesLeftOut({ type: "character", frontmatter, types, owned: ["aliases"] }).sort(),
    ).toEqual(["aliases", "anointed", "born"]);
  });

  it("leaves a Date with no value out too, since Dates shows it", () => {
    expect(
      propertiesLeftOut({ type: "concept", frontmatter: { founded: null }, types, owned: [] }),
    ).toEqual(["founded"]);
  });

  it("keeps every Date in Properties on a Hub with no Dates section", () => {
    expect(
      propertiesLeftOut({
        type: "source",
        frontmatter: { founded: "33 CE" },
        types,
        owned: ["kind"],
      }),
    ).toEqual(["kind"]);
  });
});
