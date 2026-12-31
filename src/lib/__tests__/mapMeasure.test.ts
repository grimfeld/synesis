// Measuring on the Map (spec #562): the straight line from a Place to any
// point, its length in the unit Settings chose and the difference in height.
import { describe, expect, it } from "vitest";
import { measureBetween } from "../mapMeasure";

const JERUSALEM: [number, number] = [31.7683, 35.2137];
const JERICHO: [number, number] = [31.8667, 35.45];
const LONDON: [number, number] = [51.5074, -0.1278];
const PARIS: [number, number] = [48.8566, 2.3522];

describe("measureBetween", () => {
  it("measures the great circle, in whole kilometres from 10 km", () => {
    const m = measureBetween(LONDON, PARIS, [null, null], "kilometres");
    expect(m.amount).toBe(344);
    expect(m.unit).toBe("kilometres");
  });

  it("says a short distance to a tenth", () => {
    // Jerusalem to Jericho, about 25 km, in whole kilometres; 3.3 km to a tenth.
    expect(measureBetween(JERUSALEM, JERICHO, [null, null], "kilometres").amount).toBe(25);
    expect(measureBetween([10, 20], [10.03, 20], [null, null], "kilometres").amount).toBe(3.3);
  });

  it("counts in miles when Settings says so", () => {
    const m = measureBetween(LONDON, PARIS, [null, null], "miles");
    expect(m.amount).toBe(213);
    expect(m.unit).toBe("miles");
    expect(measureBetween([10, 20], [10.03, 20], [null, null], "miles").amount).toBe(2.1);
  });

  it("says nothing of a height when either is unknown", () => {
    expect(measureBetween(JERUSALEM, JERICHO, [750, null], "kilometres").height).toBeNull();
    expect(measureBetween(JERUSALEM, JERICHO, [null, -250], "kilometres").height).toBeNull();
  });

  it("gives the difference in height from the first point, rounded as the card rounds it", () => {
    // Jerusalem, about 754 m up, to Jericho, about 258 m below the sea.
    expect(measureBetween(JERUSALEM, JERICHO, [754, -258], "kilometres").height).toEqual({ way: "lower", metres: 1010 });
    expect(measureBetween(JERICHO, JERUSALEM, [-258, 754], "kilometres").height).toEqual({ way: "higher", metres: 1010 });
    // On low ground, to the metre.
    expect(measureBetween(JERICHO, JERUSALEM, [12, 54.4], "kilometres").height).toEqual({ way: "higher", metres: 42 });
  });

  it("says level when the heights round to the same", () => {
    expect(measureBetween(JERUSALEM, JERICHO, [300, 300.2], "kilometres").height).toEqual({ way: "level", metres: 0 });
  });

  it("measures nothing between a point and itself", () => {
    expect(measureBetween(JERUSALEM, JERUSALEM, [1, 1], "kilometres").amount).toBe(0);
  });
});
