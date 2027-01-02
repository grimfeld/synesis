import { describe, expect, it } from "vitest";
import { propertyLinks } from "../api";

describe("propertyLinks", () => {
  it("names one link, by the words it shows", () => {
    expect(propertyLinks("[[Peter]]", false)).toEqual([{ target: "Peter", shown: "Peter" }]);
    expect(propertyLinks(" [[Peter|Simon Peter]] ", false)).toEqual([{ target: "Peter", shown: "Simon Peter" }]);
    expect(propertyLinks("[[Acts#Chapter 9|Damascus]]", false)).toEqual([{ target: "Acts", shown: "Damascus" }]);
  });

  it("names each link of a list once, in order, and no other item", () => {
    expect(propertyLinks(["[[Paul]]", "a crowd", "[[Timothy]]", "[[Paul|Saul]]"], false)).toEqual([
      { target: "Paul", shown: "Paul" },
      { target: "Timothy", shown: "Timothy" },
    ]);
  });

  it("finds none in plain words, in a sentence holding a link, or in nothing", () => {
    for (const value of ["Peter", "with [[Peter]]", "", null, undefined, 3, []]) expect(propertyLinks(value, false)).toEqual([]);
  });

  it("takes a link Property's plain words as the page's name", () => {
    expect(propertyLinks("Peter", true)).toEqual([{ target: "Peter", shown: "Peter" }]);
    expect(propertyLinks("", true)).toEqual([]);
  });
});
