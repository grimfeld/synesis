// The credits the Map and Settings → About give its bundled data (ADR 0030,
// spec #498). The Copernicus GLO-30 licence, Article 6, asks for its notice
// word for word and for a sentence on the Copernicus organisations' liability
// in the app's legal notice; both languages must carry them.
import { describe, expect, it } from "vitest";
import { en } from "@/i18n/en";
import { fr } from "@/i18n/fr";
import { COPERNICUS_NOTICE } from "../dataCredits";

/** Article 6(b)'s notice for adapted data, as the spec quotes it. */
const NOTICE =
  "produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved";

describe("the Map's credits", () => {
  for (const [lang, t] of [["en", en], ["fr", fr]] as const) {
    it(`name Copernicus beside Mapzen and Natural Earth (${lang})`, () => {
      expect(t.map_credits).toContain("Copernicus");
      expect(t.map_credits).toContain("Mapzen Terrain Tiles");
      expect(t.map_credits).toContain("Natural Earth");
    });
  }
});

describe("Settings → About", () => {
  it("carries the Copernicus notice word for word, apart from either language's words", () => {
    // Shown as English in both languages (`lang="en"` in SettingsView), so the
    // French lead-in must not hold it (WCAG 3.1.2).
    expect(COPERNICUS_NOTICE).toBe(NOTICE);
    for (const t of [en, fr]) {
      expect(`${t.licence.data.copernicus}${t.licence.data.copernicus_end}`).not.toMatch(/WorldDEM|DLR|Airbus/);
    }
  });

  it("says the Copernicus organisations incur no liability", () => {
    expect(en.licence.data.copernicus_liability).toBe(
      "The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30.",
    );
    expect(fr.licence.data.copernicus_liability).toMatch(/Copernicus WorldDEM-30/);
    expect(fr.licence.data.copernicus_liability).toMatch(/responsabilité/);
  });

  it("claims no endorsement by Copernicus, ESA or Airbus", () => {
    for (const t of [en, fr]) {
      const all = `${t.licence.data.copernicus} ${COPERNICUS_NOTICE}${t.licence.data.copernicus_end} ${t.licence.data.copernicus_liability}`;
      expect(all).not.toMatch(/endorse|approv|official|partner|approuv|officiel|partenaire|soutenu/i);
    }
  });
});
