import { describe, expect, it } from "vitest";
import { fr } from "../fr";

describe("what the measure joins, in French", () => {
  it("elides 'De' before a vowel or an h, capitalised", () => {
    expect(fr.map_measure_between("Jérusalem", "Rome")).toBe("De Jérusalem à Rome");
    expect(fr.map_measure_between("Antioche", "Rome")).toBe("D’Antioche à Rome");
    expect(fr.map_measure_between("Hébron", null)).toBe("D’Hébron au point choisi");
    expect(fr.map_measure_between("Bethléem", null)).toBe("De Bethléem au point choisi");
  });
});
