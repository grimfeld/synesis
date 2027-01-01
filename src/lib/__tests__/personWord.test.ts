// Spec #593: in English the app says Person and People, never Character(s), for this kind
// of Subject. This reads the words a person sees: the values of src/i18n/en.ts (not its
// keys or comments) and the English Tutorials (not code spans, which show what is stored,
// nor Command link targets). The capitalised word is the Subject kind; the ordinary,
// lower-case word ("a character the file would read as syntax") is let through.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { bundled, fileKey } from "../tutorials";

const OLD_WORD = /\bCharacters?\b/g;

/** The words a Tutorial shows: without code, HTML comments and link targets. */
function tutorialWords(md: string): string {
  return md
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`\n]*`/g, " ")
    .replace(/\]\([^)\s]*\)/g, "]");
}

/** The words a TypeScript strings file shows: its string literals that are not keys, with no `${…}`. */
function stringValues(ts: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < ts.length) {
    const c = ts[i];
    if (c === "/" && ts[i + 1] === "/") {
      i = ts.indexOf("\n", i);
      if (i < 0) break;
    } else if (c === "/" && ts[i + 1] === "*") {
      i = ts.indexOf("*/", i + 2) + 2;
      if (i < 2) break;
    } else if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      let text = "";
      let depth = 0;
      while (j < ts.length) {
        const d = ts[j];
        if (d === "\\") {
          if (depth === 0) text += ts[j + 1];
          j += 2;
          continue;
        }
        if (c === "`" && depth === 0 && d === "$" && ts[j + 1] === "{") {
          depth = 1;
          text += " ";
          j += 2;
          continue;
        }
        if (depth > 0) {
          if (d === "{") depth++;
          else if (d === "}") depth--;
          j++;
          continue;
        }
        if (d === c) break;
        text += d;
        j++;
      }
      const isKey = /^\s*:/.test(ts.slice(j + 1)) && c !== "`";
      if (!isKey) out.push(text);
      i = j + 1;
    } else {
      i++;
    }
  }
  return out;
}

function oldWords(text: string): string[] {
  return text.match(OLD_WORD) ?? [];
}

describe("the words shown, as this check reads them", () => {
  it("lets the ordinary word through", () => {
    expect(oldWords(tutorialWords("A name holding a character the file would read as syntax."))).toEqual([]);
    expect(oldWords(stringValues('x: "Two characters are not allowed here",').join(" "))).toEqual([]);
  });

  it("catches the Subject kind in a Tutorial's words and link text, not in code or link targets", () => {
    expect(oldWords(tutorialWords("Open a Character's Hub."))).toEqual(["Character"]);
    expect(oldWords(tutorialWords("Make one with [New Character](command:create.character)."))).toEqual(["Character"]);
    expect(oldWords(tutorialWords("Make one with [New Person](command:create.character), saved in `Characters/` as `type: character`."))).toEqual([]);
  });

  it("catches the Subject kind in a string value, not in keys, comments or `${…}`", () => {
    const ts = [
      "/** A Character's Hub. */",
      "// the Characters rows",
      '"Characters": "People",',
      "create: (character: string) => `Create Person “${character}” ${a.Character}`,",
      'bad: "Add Character",',
    ].join("\n");
    expect(stringValues(ts)).toEqual(["People", "Create Person “ ”  ", "Add Character"]);
  });
});

describe("English says Person and People", () => {
  it("in every UI string", () => {
    const en = readFileSync(resolve(__dirname, "../../i18n/en.ts"), "utf8");
    const found = stringValues(en).filter((s) => oldWords(s).length > 0);
    expect(found).toEqual([]);
  });

  const english = Object.entries(bundled()).filter(([path]) => fileKey(path)?.lang === "en");

  it("finds the English Tutorials", () => {
    expect(english.length).toBeGreaterThan(10);
  });

  it.each(english.map(([path, md]) => [fileKey(path)!.id, md]))("in the %s Tutorial", (_, md) => {
    const found = tutorialWords(md)
      .split("\n")
      .filter((line) => oldWords(line).length > 0);
    expect(found).toEqual([]);
  });
});
