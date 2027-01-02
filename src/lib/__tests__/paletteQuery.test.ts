// The Command Palette's query: ">" for Commands, `type:` to narrow the
// document search (PLAN §10, §12.4).
import { describe, expect, it } from "vitest";
import { en } from "@/i18n/en";
import { fr as frDict } from "@/i18n/fr";
import { paletteTypeNames, parsePaletteQuery, toggleTypeFilter } from "../paletteQuery";

const fr = { note: "note", notes: "note", extrait: "clipping", extraits: "clipping", "écriture": "scripture", événements: "event" };

describe("parsePaletteQuery", () => {
  it("reads plain words as a search over every type", () => {
    expect(parsePaletteQuery("  endurance  joy ")).toEqual({
      commands: false,
      text: "endurance joy",
      filters: [],
      types: [],
    });
  });

  it("reads a leading > as Command mode and ignores type: there", () => {
    const q = parsePaletteQuery(">type:note new");
    expect(q.commands).toBe(true);
    expect(q.text).toBe("type:note new");
    expect(q.types).toEqual([]);
  });

  it("takes type: tokens out of the text, wherever they are", () => {
    const q = parsePaletteQuery("endurance type:note joy TYPE:Composition");
    expect(q.text).toBe("endurance joy");
    expect(q.filters).toEqual(["note", "composition"]);
    expect(q.types).toEqual(["note", "composition"]);
  });

  it("widens Scripture to Book, Chapter and Verse pages", () => {
    expect(parsePaletteQuery("type:scripture john").types).toEqual(["book", "chapter", "verse"]);
  });

  it("accepts the app language's names, accents or not", () => {
    expect(parsePaletteQuery("type:extraits joie", fr).filters).toEqual(["clipping"]);
    expect(parsePaletteQuery("type:evenements", fr).filters).toEqual(["event"]);
    expect(parsePaletteQuery("type:Écriture", fr).filters).toEqual(["scripture"]);
  });

  it("narrows to Artifacts, in English and in French", () => {
    expect(parsePaletteQuery("type:artifact scroll").types).toEqual(["artifact"]);
    const names = paletteTypeNames(frDict);
    expect(parsePaletteQuery("type:artefacts", names).filters).toEqual(["artifact"]);
  });

  it("keeps an unknown type: in the text instead of filtering to nothing", () => {
    const q = parsePaletteQuery("type:banana split");
    expect(q.filters).toEqual([]);
    expect(q.text).toBe("type:banana split");
  });

  it("treats a bare type: as a filter still being typed", () => {
    expect(parsePaletteQuery("joy type:")).toMatchObject({ text: "joy", filters: [] });
  });

  it("names a filter once however often it is typed", () => {
    expect(parsePaletteQuery("type:note type:notes", fr).filters).toEqual(["note"]);
  });
});

describe("paletteTypeNames", () => {
  // In English the kind stored as `type: character` reads Person / People
  // (spec #593); the stored name and its plural still filter, in any language.
  it.each(["character", "characters", "person", "people", "People"])(
    "narrows to Person pages on type:%s in English",
    (name) => {
      const q = parsePaletteQuery(`type:${name} paul`, paletteTypeNames(en));
      expect(q.filters).toEqual(["character"]);
      expect(q.types).toEqual(["character"]);
      expect(q.text).toBe("paul");
    },
  );

  it("keeps the stored names in French, beside Personnage(s)", () => {
    for (const name of ["character", "characters", "personnage", "personnages"])
      expect(parsePaletteQuery(`type:${name}`, paletteTypeNames(frDict)).filters).toEqual(["character"]);
  });

  it("narrows to Translations on type:translation(s), and on Traduction(s) in French", () => {
    for (const name of ["translation", "Translations"])
      expect(parsePaletteQuery(`type:${name}`, paletteTypeNames(en)).types).toEqual(["translation"]);
    for (const name of ["traduction", "traductions"])
      expect(parsePaletteQuery(`type:${name}`, paletteTypeNames(frDict)).filters).toEqual(["translation"]);
  });

  it("names Scripture in the app language", () => {
    expect(parsePaletteQuery("type:scripture", paletteTypeNames(en)).filters).toEqual(["scripture"]);
  });
});

describe("toggleTypeFilter", () => {
  it("adds the token in front of the words", () => {
    expect(toggleTypeFilter("endurance", "note")).toBe("type:note endurance ");
    expect(toggleTypeFilter("", "note")).toBe("type:note ");
  });

  it("keeps filters together, before the words", () => {
    expect(toggleTypeFilter("type:note endurance", "clipping")).toBe(
      "type:note type:clipping endurance ",
    );
  });

  it("removes the filter under whatever spelling it was typed", () => {
    expect(toggleTypeFilter("joie type:extraits", "clipping", fr)).toBe("joie ");
    expect(toggleTypeFilter("type:note", "note")).toBe("");
  });

  it("round-trips: toggling twice gives the same search", () => {
    const once = toggleTypeFilter("endurance", "event");
    const twice = toggleTypeFilter(once, "event");
    expect(parsePaletteQuery(twice)).toEqual(parsePaletteQuery("endurance"));
  });
});
