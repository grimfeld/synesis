import { describe, expect, it } from "vitest";
import { fr } from "../fr";

describe("the Map's strip naming a page's Places, in French", () => {
  it("elides 'de' before a vowel or an h, accents included", () => {
    expect(fr.map_places_of("Actes 19")).toBe("Lieux d’Actes 19");
    expect(fr.map_places_of("Éphésiens")).toBe("Lieux d’Éphésiens");
    expect(fr.map_places_of("Hébreux 11")).toBe("Lieux d’Hébreux 11");
    expect(fr.map_places_of("Paul in Ephesus")).toBe("Lieux de Paul in Ephesus");
  });
});
