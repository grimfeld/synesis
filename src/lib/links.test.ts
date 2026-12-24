import { describe, expect, it } from "vitest";
import { en } from "@/i18n/en";
import { fr } from "@/i18n/fr";
import { LEGAL_PAGES as SITE_PAGES, legalPath } from "../../site/src/i18n/legal";
import { LEGAL_PAGES, legalUrl } from "./links";

describe("legalUrl", () => {
  it("points at the pages the site builds, in the app's language", () => {
    expect(LEGAL_PAGES).toEqual(SITE_PAGES);
    for (const page of LEGAL_PAGES) {
      expect(new URL(legalUrl(en.demo_site, page)).pathname).toBe(legalPath("en", page));
      expect(new URL(legalUrl(fr.demo_site, page)).pathname).toBe(legalPath("fr", page));
    }
  });
});
