// A Composition's Board is called a Diagram (spec #582): "Diagram" in English,
// "Diagramme" in French, because "Tableau" is kept for the Dashboard (spec #614).
// No string a person reads, and no Tutorial, may use the old name, except the
// Dashboard's own French strings and Tutorial, and a line of another French
// Tutorial that links the Dashboard's Command (`command:doc.new_dashboard`),
// where "Tableau" is the Dashboard. Any other "tableau" still fails. The code,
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

/** The Dashboard's own strings and Tutorial, where the French "Tableau" names the Dashboard. */
function isDashboards(lang: string, where: string): boolean {
  return lang === "fr" && /(^|[./])dashboards?([./]|$)/.test(where);
}

/** A Tutorial's text without the Command ids and picture names in its links. */
function readable(md: string): string {
  return md.replace(/\]\((?:command|image):[^)]*\)/g, "]()");
}

/** A French Tutorial line that links the Dashboard's Command, where "Tableau" names the Dashboard. */
function namesDashboard(lang: keyof typeof OLD_NAME, line: string): boolean {
  return lang === "fr" && /\]\(command:doc\.new_dashboard\)/.test(line);
}

/** The lines of a Tutorial that still use the old name, numbered from 1. */
function staleLines(lang: keyof typeof OLD_NAME, md: string): string[] {
  return md.split("\n").flatMap((raw, i) => {
    // Tested on the raw line: `readable` strips the link that names the Dashboard.
    if (namesDashboard(lang, raw)) return [];
    return OLD_NAME[lang].test(readable(raw)) ? [`${i + 1}: ${raw}`] : [];
  });
}

describe("the old name of the Diagram", () => {
  it.each([
    ["en", en],
    ["fr", fr],
  ] as const)("is in no %s UI string", (lang, dict) => {
    const stale = values(dict).filter(([k, v]) => OLD_NAME[lang].test(v) && !isDashboards(lang, k));
    expect(stale).toEqual([]);
  });

  it("is in no Tutorial, in either language", () => {
    const stale: string[] = [];
    for (const [path, md] of Object.entries(bundled())) {
      const key = fileKey(path);
      if (!key || !(key.lang in OLD_NAME) || isDashboards(key.lang, path)) continue;
      stale.push(...staleLines(key.lang as keyof typeof OLD_NAME, md).map((l) => `${path}:${l}`));
    }
    expect(stale).toEqual([]);
  });

  it("is caught where a string still uses it", () => {
    expect(values({ a: "Fit to Board", b: { c: (n: number) => `${n} Boards` } }).filter(([, v]) => OLD_NAME.en.test(v)))
      .toHaveLength(2);
    expect(OLD_NAME.fr.test("Ajuster au tableau")).toBe(true);
    expect(isDashboards("fr", "types.dashboard")).toBe(true);
    expect(isDashboards("fr", "dashboard.list_empty")).toBe(true);
    expect(isDashboards("fr", "/docs/tutorials/dashboards.fr.md")).toBe(true);
    expect(isDashboards("fr", "board")).toBe(false);
    expect(isDashboards("fr", "/docs/tutorials/compositions.fr.md")).toBe(false);
    expect(isDashboards("en", "types.dashboard")).toBe(false);
    expect(OLD_NAME.en.test("Keyboard shortcuts")).toBe(false);
    expect(readable("[Diagram](command:doc.board) ![x](image:board)")).not.toMatch(OLD_NAME.en);
  });

  it("is caught on a Tutorial line, unless that line links the Dashboard's Command", () => {
    expect(staleLines("fr", "Ajustez le tableau avec [Diagramme](command:doc.board).")).toHaveLength(1);
    expect(staleLines("fr", "Ouvrez un tableau.\n[Nouveau Tableau sur cette page](command:doc.new_dashboard)")).toEqual([
      "1: Ouvrez un tableau.",
    ]);
    expect(
      staleLines("fr", "La ligne **Tableaux** : [Nouveau Tableau sur cette page](command:doc.new_dashboard), un tableau."),
    ).toEqual([]);
    // Only the Dashboard's Command: another link on the line exempts nothing.
    expect(staleLines("fr", "Un tableau : [Nouveau Tableau](command:create.note)")).toHaveLength(1);
    // The English check is untouched by it.
    expect(staleLines("en", "Fit to Board [New Dashboard about this page](command:doc.new_dashboard)")).toHaveLength(1);
  });
});
