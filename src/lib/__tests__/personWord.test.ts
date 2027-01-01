// Spec #593: in English the app says Person and People, never Character(s), for this kind
// of Subject. This reads the words a person sees: the values of src/i18n/en.ts (not its
// keys or comments) and the English Tutorials (not code spans, which show what is stored,
// nor Command link targets). The capitalised word is the Subject kind; the ordinary,
// lower-case word ("a character the file would read as syntax") is let through.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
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

/**
 * The words a TypeScript strings file shows: its string literals and the text of its
 * templates, wherever they sit, but not the names of object properties.
 */
function stringValues(source: string): string[] {
  const out: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isPropertyAssignment(node)) {
      visit(node.initializer);
      return;
    }
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) {
      out.push(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile("strings.ts", source, ts.ScriptTarget.Latest));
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

  it("catches the Subject kind in a string value, not in keys or comments", () => {
    const source = [
      "export const en = {",
      "/** A Character's Hub. */",
      "// the Characters rows",
      '"Characters": "People",',
      "create: (character: string) => `Create Person “${character}” ${a.Character}`,",
      'bad: "Add Character",',
      "};",
    ].join("\n");
    expect(stringValues(source)).toEqual(["People", "Create Person “", "” ", "", "Add Character"]);
  });

  it("catches the Subject kind in a ternary inside `${…}`", () => {
    const inside = 'const en = { c: (n: number) => `${n} ${n === 1 ? "Character" : "Characters"}` };';
    expect(oldWords(stringValues(inside).join(" "))).toEqual(["Character", "Characters"]);
  });

  it("does not take a ternary's first branch for a key", () => {
    const bare = 'const en = { x: cond ? "Add Character" : "Add Place" };';
    expect(oldWords(stringValues(bare).join(" "))).toEqual(["Character"]);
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
