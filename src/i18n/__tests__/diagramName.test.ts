// A Composition's Board is called a Diagram (spec #582): "Diagram" in English,
// "Diagramme" in French, because "Tableau" is kept for the coming Dashboard.
// No string a person reads, and no Tutorial, may use the old name. The code,
// the files, the Command ids (`command:doc.board`), the picture names
// (`image:board`) and the Commands' search words keep "board".
// Vitest: `npm run test:unit`.
import { describe, expect, it } from "vitest";
import { en } from "@/i18n/en";
import { fr } from "@/i18n/fr";
import { bundled, fileKey } from "@/lib/tutorials";

const OLD_NAME = {
  en: /\bboards?\b/i,
  fr: /\btableaux?\b/i,
} as const;

/** Every string value of a dictionary with its key path; a function's source holds its template. */
function values(dict: unknown, path = ""): [string, string][] {
  if (typeof dict === "string") return [[path, dict]];
  if (typeof dict === "function") return [[path, dict.toString()]];
  if (dict && typeof dict === "object")
    return Object.entries(dict).flatMap(([k, v]) => values(v, path ? `${path}.${k}` : k));
  return [];
}

/** A Tutorial's text without the Command ids and picture names in its links. */
function readable(md: string): string {
  return md.replace(/\]\((?:command|image):[^)]*\)/g, "]()");
}

describe("the old name of the Diagram", () => {
  it.each([
    ["en", en],
    ["fr", fr],
  ] as const)("is in no %s UI string", (lang, dict) => {
    const stale = values(dict).filter(([, v]) => OLD_NAME[lang].test(v));
    expect(stale).toEqual([]);
  });

  it("is in no Tutorial, in either language", () => {
    const stale: string[] = [];
    for (const [path, md] of Object.entries(bundled())) {
      const key = fileKey(path);
      if (!key || !(key.lang in OLD_NAME)) continue;
      const text = readable(md);
      text.split("\n").forEach((line, i) => {
        if (OLD_NAME[key.lang as keyof typeof OLD_NAME].test(line)) stale.push(`${path}:${i + 1}: ${line}`);
      });
    }
    expect(stale).toEqual([]);
  });

  it("is caught where a string still uses it", () => {
    expect(values({ a: "Fit to Board", b: { c: (n: number) => `${n} Boards` } }).filter(([, v]) => OLD_NAME.en.test(v)))
      .toHaveLength(2);
    expect(OLD_NAME.fr.test("Ajuster au tableau")).toBe(true);
    expect(OLD_NAME.en.test("Keyboard shortcuts")).toBe(false);
    expect(readable("[Diagram](command:doc.board) ![x](image:board)")).not.toMatch(OLD_NAME.en);
  });
});
