import { describe, expect, it } from "vitest";
import { fr } from "../fr";

describe("where an Event shows, in French", () => {
  it("elides 'de' before a vowel or an h, accents included", () => {
    expect(fr.event_shows_only(["David"])).toBe("Affiché dans la chronologie de David uniquement");
    expect(fr.event_shows_only(["Abraham"])).toBe("Affiché dans la chronologie d’Abraham uniquement");
    expect(fr.event_shows_only(["Élie"])).toBe("Affiché dans la chronologie d’Élie uniquement");
    expect(fr.event_shows_only(["Hénoch"])).toBe("Affiché dans la chronologie d’Hénoch uniquement");
  });

  it("elides before the first of several names", () => {
    expect(fr.event_shows_only(["Isaac", "Jacob"])).toBe("Affiché dans les chronologies d’Isaac et Jacob uniquement");
    expect(fr.event_shows_only(["Paul", "Timothée"])).toBe("Affiché dans les chronologies de Paul et Timothée uniquement");
  });
});
