import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { LEGAL_PAGES, legal, legalPath } from "./legal.ts";
import { html } from "../lib/publisher.ts";

const lines = (lang: "en" | "fr") => LEGAL_PAGES.flatMap((id) => legal[lang].pages[id].sections.flatMap((s) => s.body.flat().map((l) => ({ id, section: s.id, l }))));

describe("legal pages", () => {
  it("say the same things in both languages: same sections, same number of points", () => {
    for (const id of LEGAL_PAGES) {
      const shape = (lang: "en" | "fr") => legal[lang].pages[id].sections.map((s) => [s.id, s.body.map((b) => (Array.isArray(b) ? b.length : 0))]);
      assert.deepEqual(shape("fr"), shape("en"), id);
    }
  });

  it("leave no markup unrendered, and link only to pages and sections that exist", () => {
    for (const lang of ["en", "fr"] as const) {
      const paths = LEGAL_PAGES.map((id) => legalPath(lang, id));
      for (const { l } of lines(lang)) {
        const out = html(l);
        assert.doesNotMatch(out, /\]\(|\*\*|\u2047/, l);
        for (const [, href] of out.matchAll(/href="(\/[^"]*)"/g)) {
          const [path, hash] = href!.split("#");
          assert.ok(paths.includes(path!), `${lang} links to ${href}`);
          if (hash) assert.ok(legal[lang].pages[LEGAL_PAGES[paths.indexOf(path!)]!].sections.some((s) => s.id === hash), href);
        }
      }
    }
  });
});
