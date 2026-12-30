// The view of a Period and the Period of a view (`src/lib/timelinePeriod.ts`,
// PLAN §53). Years are astronomical: 1100 BCE is -1099.
import { describe, expect, it } from "vitest";
import { writtenRange } from "../overviewStrip";
import { formatPeriod } from "../period";
import type { View } from "../timeline";
import { periodOfView, periodView, samePeriod } from "../timelinePeriod";

const EXTENT: View = [-4200, 200];
const ERAS = { bce: "BCE", ce: "CE" };

describe("periodView", () => {
  it("shows the Period with a twentieth of it on each side", () => {
    expect(periodView({ from: -1999, to: -999 }, EXTENT)).toEqual([-2049, -949]);
  });

  it("takes the later year first as the same Period", () => {
    expect(periodView({ from: -999, to: -1999 }, EXTENT)).toEqual([-2049, -949]);
  });

  it("leaves a few years around a short Period", () => {
    expect(periodView({ from: 33, to: 33 }, EXTENT)).toEqual([28, 38]);
  });

  it("goes on to the end of the strip at an open end", () => {
    expect(periodView({ from: -1800, to: null }, EXTENT)).toEqual([-1900, 200]);
    expect(periodView({ from: null, to: -2200 }, EXTENT)).toEqual([-4200, -2100]);
  });

  it("stays on the year given when the strip ends before it", () => {
    expect(periodView({ from: 1500, to: null }, EXTENT)).toEqual([1495, 1505]);
    expect(periodView({ from: null, to: -4500 }, EXTENT)).toEqual([-4505, -4495]);
  });

  it("goes to a Period past the Vault's years", () => {
    expect(periodView({ from: 1000, to: 1200 }, EXTENT)).toEqual([990, 1210]);
  });

  it("stops at a drawing limit, showing only what of the Period lies inside", () => {
    expect(periodView({ from: -5999, to: -3999 }, EXTENT)).toEqual([-4999, -3949]);
    expect(periodView({ from: 2000, to: 9000 }, EXTENT)).toEqual([1975, 2500]);
    expect(periodView({ from: -8999, to: 9000 }, EXTENT)).toEqual([-4999, 2500]);
  });

  it("rests against the limit for a Period wholly past it", () => {
    expect(periodView({ from: -7999, to: -5999 }, EXTENT)).toEqual([-4999, -4994]);
    expect(periodView({ from: 3000, to: null }, EXTENT)).toEqual([2495, 2500]);
  });
});

describe("periodOfView", () => {
  it.each<[View, string, string]>([
    [[-1104.4, -994.2], "1105–995 BCE", "1105 BCE – 995 BCE"],
    [[-0.4, 0.4], "1 BCE", "1 BCE – 1 BCE"],
    [[-0.4, 0.6], "1 BCE – 1 CE", "1 BCE – 1 CE"],
    [[0.5, 33.5], "1–34 CE", "1 CE – 34 CE"],
    [[-4999, 2500], "5000 BCE – 2500 CE", "5000 BCE – 2500 CE"],
  ])("holds the years written above the strip for %j", (view, period, range) => {
    expect(formatPeriod(periodOfView(view), ERAS)).toBe(period);
    const words = { ...ERAS, number: String, years: (n: string) => n };
    expect(writtenRange(view, words).split(" · ")[0]).toBe(range);
  });

  it("gives plain whole years, 1 BCE as 0", () => {
    expect(periodOfView([-0.4, 12.1])).toStrictEqual({ from: 0, to: 12 });
  });
});

describe("samePeriod", () => {
  it("compares the ends whichever was typed first, and no Period with none", () => {
    expect(samePeriod({ from: 1, to: 5 }, { from: 5, to: 1 })).toBe(true);
    expect(samePeriod({ from: 1, to: null }, { from: null, to: 1 })).toBe(false);
    expect(samePeriod(null, { from: null, to: null })).toBe(true);
    expect(samePeriod(null, { from: 1, to: null })).toBe(false);
  });
});
