import { describe, expect, it } from "vitest";
import { inputTypeFor, isNumberText } from "../propertyValue";

describe("isNumberText", () => {
  it("accepts exactly what a number input shows", () => {
    const candidates = [
      "0", "-5", "37.9", ".5", "-.5", "1e5", "1E-3", "007",
      "", " ", " 5", "5.", "+5", "0x10", "1e999", "Infinity", "NaN", "1,5", "c. 1050 BCE",
    ];
    const input = document.createElement("input");
    input.type = "number";
    for (const text of candidates) {
      input.value = text;
      expect(isNumberText(text), JSON.stringify(text)).toBe(input.value !== "");
    }
  });
});

describe("inputTypeFor", () => {
  it("gives a type its own field when the value fits or is empty", () => {
    expect(inputTypeFor("number", "37.9")).toBe("number");
    expect(inputTypeFor("number", "")).toBe("number");
    expect(inputTypeFor("checkbox", "true")).toBe("checkbox");
    expect(inputTypeFor("checkbox", "false")).toBe("checkbox");
    expect(inputTypeFor("checkbox", "")).toBe("checkbox");
  });

  it("falls back to text for a value the type cannot show", () => {
    expect(inputTypeFor("number", "c. 1050 BCE")).toBe("text");
    expect(inputTypeFor("checkbox", "c. 1050 BCE")).toBe("text");
    expect(inputTypeFor("checkbox", "yes")).toBe("text");
    expect(inputTypeFor("text", "5")).toBe("text");
  });
});
