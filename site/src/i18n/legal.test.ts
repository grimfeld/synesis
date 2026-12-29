import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { LEGAL_PAGES, legal, legalFor, legalPath } from "./legal.ts";
import { html } from "../lib/publisher.ts";
// The app's side, free of imports: this runs without the app's packages.
import { en } from "../../../src/i18n/en.ts";
import { fr } from "../../../src/i18n/fr.ts";
import { LEGAL_PAGES as APP_PAGES, legalUrl } from "../../../src/lib/legalPages.ts";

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

  it("show the address and phone when given, and say the host holds the address when not", () => {
    const who = { name: "Name N", status: { en: "s", fr: "s" }, country: { en: "Land", fr: "Pays-X" }, email: "e@example.com" };
    const shown = legalFor({ ...who, address: "1 Street", phone: "555" });
    const kept = legalFor({ ...who, address: "", phone: "" });
    for (const lang of ["en", "fr"] as const) {
      const notice = (l: typeof shown) => l[lang].pages.legal.sections[0]!.body;
      const country = who.country[lang];
      assert.match(JSON.stringify(notice(shown)), new RegExp(`1 Street, ${country}.*555`));
      assert.equal(notice(shown).length, 1);
      assert.match(notice(kept)[1] as string, lang === "en" ? /host/ : /hébergeur/);
      // Named once as publisher, once as the person responsible for publication.
      assert.equal(JSON.stringify(notice(kept)).split("Name N").length - 1, 2);
      assert.match(kept[lang].pages.privacy.sections[0]!.body[0] as string, new RegExp(`\\(s\\), ${country}\\.`));
      assert.doesNotMatch(JSON.stringify(kept[lang]), /\*\*(Phone|Téléphone|Address|Adresse)|, ,|undefined/);
    }
  });

  it("are where the app's Settings → About links to, in the app's language", () => {
    assert.deepEqual(APP_PAGES, LEGAL_PAGES);
    for (const page of APP_PAGES) {
      assert.equal(new URL(legalUrl(en.demo_site, page)).pathname, legalPath("en", page));
      assert.equal(new URL(legalUrl(fr.demo_site, page)).pathname, legalPath("fr", page));
    }
  });
});
