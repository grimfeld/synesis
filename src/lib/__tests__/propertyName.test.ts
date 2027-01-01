// Naming a new Property (ADR 0006): one name, one type, vault-wide.
import { describe, expect, it } from "vitest";
import { checkNewProperty, nameProblem, nameTyped, panelShows } from "../propertyName";
import { en } from "@/i18n/en";
import { fr } from "@/i18n/fr";
import type { PropertyType } from "../api";

const types: Record<string, PropertyType> = {
  born: "date",
  anointed: "date",
  kind: "text",
  "entrée à Jérusalem": "date",
};

describe("checkNewProperty", () => {
  it("keeps the name as typed, trimmed, with its spaces, accents and case", () => {
    expect(checkNewProperty("  anointed king ", types)).toEqual({
      ok: true,
      name: "anointed king",
      known: undefined,
    });
    expect(checkNewProperty("Traversée du Jourdain", types)).toEqual({
      ok: true,
      name: "Traversée du Jourdain",
      known: undefined,
    });
    expect(checkNewProperty("crossed_euphrates!", types)).toEqual({
      ok: true,
      name: "crossed_euphrates!",
      known: undefined,
    });
  });

  it("refuses a name holding a character YAML reads as syntax, naming it", () => {
    for (const [raw, char] of [
      ["anointed: king", ":"],
      ["king #2", "#"],
      ['the "king"', '"'],
      ["king's", "'"],
      ["a[b", "["],
      ["a]b", "]"],
      ["a{b", "{"],
      ["a}b", "}"],
      ["one, two", ","],
      ["a\tb", "\t"],
      ["a\nb", "\n"],
      ["a\r\nb", "\r"],
      ["a\u0001b", "\u0001"],
      ["a\u007fb", "\u007f"],
      ["a\u0085b", "\u0085"],
      ["a\u2028b", "\u2028"],
      ["a\u2029b", "\u2029"],
      ["a\ufeffb", "\ufeff"],
    ]) {
      expect(checkNewProperty(raw, types)).toEqual({
        ok: false,
        reason: "character",
        name: raw.trim(),
        char,
      });
    }
  });

  it("names the first such character", () => {
    expect(checkNewProperty("a, b: c", types)).toMatchObject({ reason: "character", char: "," });
  });

  it("refuses a name starting with a YAML indicator, naming it", () => {
    for (const char of ["-", "?", "&", "*", "!", "|", ">", "%", "@", "`"]) {
      expect(checkNewProperty(` ${char}king`, types)).toEqual({
        ok: false,
        reason: "start",
        name: `${char}king`,
        char,
      });
    }
  });

  it("accepts those indicators inside a name", () => {
    expect(checkNewProperty("king-elect?", types)).toMatchObject({ ok: true, name: "king-elect?" });
    expect(checkNewProperty("rock & roll", types)).toMatchObject({ ok: true });
  });

  it("refuses a name that reads as a value", () => {
    for (const raw of [
      "true", "False", "NULL", "~", "12", "1.5", "+3", ".5", "1e3", "0x1F", "0o17", "1_000",
      ".inf", ".NaN",
    ]) {
      expect(checkNewProperty(raw, types)).toEqual({ ok: false, reason: "value", name: raw });
    }
  });

  it("accepts a name that only begins like a value", () => {
    for (const raw of ["truely", "null hypothesis", "12 tribes", "1st", "Infinity"]) {
      expect(checkNewProperty(raw, types)).toMatchObject({ ok: true, name: raw });
    }
  });

  it("refuses an empty name and a reserved one", () => {
    expect(checkNewProperty("  ", types)).toEqual({ ok: false, reason: "empty" });
    expect(checkNewProperty("title", types)).toEqual({
      ok: false,
      reason: "reserved",
      name: "title",
    });
  });

  it("reports a name the vault already types", () => {
    expect(checkNewProperty("kind", types)).toEqual({
      ok: true,
      name: "kind",
      known: "text",
    });
  });

  it("accepts a name already typed as the type asked for", () => {
    expect(checkNewProperty("anointed", types, "date")).toEqual({
      ok: true,
      name: "anointed",
      known: "date",
    });
  });

  it("refuses a name already typed otherwise when the type is fixed", () => {
    expect(checkNewProperty("kind", types, "date")).toEqual({
      ok: false,
      reason: "taken",
      name: "kind",
      type: "text",
    });
  });
});

describe("a name the Vault already knows apart from case or accents", () => {
  it("is the built-in name", () => {
    expect(checkNewProperty("Born", types, "date")).toEqual({
      ok: true,
      name: "born",
      known: "date",
    });
  });

  it("is the schema's name, spelt as the Vault has it", () => {
    expect(checkNewProperty("Anointed", types, "date")).toMatchObject({ ok: true, name: "anointed" });
    expect(checkNewProperty("ENTREE A JERUSALEM", types, "date")).toMatchObject({
      ok: true,
      name: "entrée à Jérusalem",
      known: "date",
    });
  });

  it("is taken when the existing name has another type", () => {
    expect(checkNewProperty("Kínd", types, "date")).toEqual({
      ok: false,
      reason: "taken",
      name: "kind",
      type: "text",
    });
  });

  it("is reserved when it folds to a reserved name", () => {
    expect(checkNewProperty("Title", types)).toEqual({
      ok: false,
      reason: "reserved",
      name: "title",
    });
  });

  it("prefers the exact spelling when two exist", () => {
    const both: Record<string, PropertyType> = { Anointed: "text", anointed: "date" };
    expect(checkNewProperty("anointed", both)).toMatchObject({ name: "anointed", known: "date" });
  });
});

describe("People, the word the user reads for `characters` (#593)", () => {
  const vault: Record<string, PropertyType> = { ...types, characters: "list" };

  it("is the built-in `characters`, in any case", () => {
    for (const raw of ["People", "people", "PEOPLE", " pEoPle "]) {
      expect(checkNewProperty(raw, vault)).toEqual({ ok: true, name: "characters", known: "list" });
    }
  });

  it("is the Vault's own `people` Property when it has one", () => {
    const own: Record<string, PropertyType> = { ...vault, people: "text" };
    expect(checkNewProperty("People", own)).toEqual({ ok: true, name: "people", known: "text" });
  });

  it("reads no other word as a built-in", () => {
    for (const raw of ["constructor", "toString", "__proto__", "Person"]) {
      expect(checkNewProperty(raw, vault)).toEqual({ ok: true, name: raw, known: undefined });
    }
  });

  it("leaves Characters as it was", () => {
    expect(checkNewProperty("Characters", vault)).toEqual({
      ok: true,
      name: "characters",
      known: "list",
    });
  });

  it("is refused as a Date, as `characters` is", () => {
    expect(checkNewProperty("People", vault, "date")).toEqual({
      ok: false,
      reason: "taken",
      name: "characters",
      type: "list",
      typed: "People",
    });
  });

  it("is named as the user typed it when refused, not as `characters`", () => {
    const message = nameProblem(checkNewProperty(" people ", vault, "date"), en);
    expect(message).toContain("“people”");
    expect(message).not.toContain("characters");
  });
});

describe("nameTyped", () => {
  const types: Record<string, PropertyType> = { kind: "text" };
  it("is the trimmed name, whether or not it can be added", () => {
    expect(nameTyped(checkNewProperty(" anointed king ", types))).toBe("anointed king");
    expect(nameTyped(checkNewProperty("title", types))).toBe("title");
    expect(nameTyped(checkNewProperty("kind", types, "date"))).toBe("kind");
  });
  it("is empty when the name cannot be a key at all", () => {
    expect(nameTyped(checkNewProperty("a: b", types))).toBe("");
    expect(nameTyped(checkNewProperty("-a", types))).toBe("");
    expect(nameTyped(checkNewProperty("null", types))).toBe("");
  });
  it("is empty when nothing usable was typed", () => {
    expect(nameTyped(checkNewProperty("  ", types))).toBe("");
  });
});

describe("nameProblem", () => {
  const problem = (raw: string, t = en, fixed?: PropertyType) =>
    nameProblem(checkNewProperty(raw, types, fixed), t);

  it("is nothing for a name that can be added, or for an empty field", () => {
    expect(problem("anointed king")).toBeNull();
    expect(problem("  ")).toBeNull();
  });

  it("names the offending character, in en and fr", () => {
    expect(problem("a: b")).toBe(
      "A Property name can’t contain “:”: it would break the document’s properties.",
    );
    expect(problem("a: b", fr)).toBe(
      "Un nom de Propriété ne peut pas contenir « : » : cela casserait les propriétés du document.",
    );
    expect(problem("a\tb")).toContain("can’t contain a tab");
    expect(problem("a\nb", fr)).toContain("ne peut pas contenir de saut de ligne");
  });

  it("calls a Unicode line separator a line break, and shows any other invisible character by its code point", () => {
    expect(problem("a\u2028b")).toContain("can’t contain a line break");
    expect(problem("a\u0085b", fr)).toContain("ne peut pas contenir de saut de ligne");
    expect(problem("a\u0001b")).toBe(
      "A Property name can’t contain “U+0001”: it would break the document’s properties.",
    );
    expect(problem("a\ufeffb", fr)).toContain("« U+FEFF »");
  });

  it("names the indicator a name starts with", () => {
    expect(problem("@home")).toBe(
      "A Property name can’t start with “@”: it would break the document’s properties.",
    );
    expect(problem("*star", fr)).toContain("ne peut pas commencer par « * »");
  });

  it("says a value word reads as a value", () => {
    expect(problem("Null")).toBe("“Null” reads as a value, not a name. Choose another.");
    expect(problem("42", fr)).toBe(
      "« 42 » se lit comme une valeur, pas comme un nom. Choisissez-en un autre.",
    );
  });

  it("keeps the reserved and taken messages", () => {
    expect(problem("Title")).toBe("“title” is reserved and cannot be a Property.");
    expect(problem("Kind", en, "date")).toBe(
      "“kind” is already a Text Property in this vault. A name has one type everywhere; choose another.",
    );
  });
});

describe("panelShows (what the Properties panel lists)", () => {
  it("leaves out a Place's bible_place ID, of no use to read (ADR 0029)", () => {
    expect(panelShows("place", "bible_place")).toBe(false);
    expect(panelShows("place", "modern_name")).toBe(true);
    expect(panelShows("place", "aliases")).toBe(true);
  });

  it("shows bible_place on any other type, where it is an ordinary Property", () => {
    expect(panelShows("note", "bible_place")).toBe(true);
  });

  it("leaves out the names the app owns", () => {
    for (const name of ["id", "title", "tags"]) expect(panelShows("note", name)).toBe(false);
    expect(panelShows("note", "type")).toBe(true);
  });
});
