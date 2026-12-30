// The atlas build's land for the sea (`scripts/atlas-sea.mjs`): kinks undone,
// the rings the sea can be cut with sorted from the islands drawn over it, and
// lakes given their islands as holes.
import { describe, expect, it } from "vitest";
import { lakesWithIslands, landForSea, unkink, windingOf } from "../../../scripts/atlas-sea.mjs";

type Ring = [number, number][];

describe("landForSea", () => {
  it("cuts every land ring out of the sea, running clockwise", () => {
    const land: Ring[] = [
      [[0, 0], [0, 10], [10, 10], [10, 0], [0, 0]], // clockwise
      [[20, 0], [30, 0], [30, 10], [20, 0]], // counter-clockwise
    ];
    const { holes, islands } = landForSea(land);
    expect(holes).toHaveLength(2);
    for (const h of holes) expect(windingOf(h)).toBeLessThan(0);
    expect(islands).toHaveLength(0);
  });

  it("draws land that overlaps other land on top of the sea, so the sea is never torn", () => {
    const { holes, islands } = landForSea([
      [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]],
      [[9, 4], [12, 4], [12, 6], [9, 6], [9, 4]], // crosses the coast of the first
      [[2, 2], [3, 2], [3, 3], [2, 3], [2, 2]], // inside the first
      [[20, 0], [21, 0], [21, 1], [20, 0]],
    ]);
    expect(holes.map((h) => h[0][0]).sort((x, y) => x - y)).toEqual([0, 20]);
    // Bigger first, each clockwise.
    expect(islands.map((r) => [...r].sort((p, q) => p[0] - q[0] || p[1] - q[1])[0])).toEqual([[9, 4], [2, 2]]);
    for (const r of islands) expect(windingOf(r)).toBeLessThan(0);
  });
});

describe("lakesWithIslands", () => {
  it("gives a lake the land wholly inside it as holes, and no other", () => {
    const lake: Ring = [[0, 0], [0, 10], [10, 10], [10, 0], [0, 0]]; // clockwise
    const island: Ring = [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]];
    const shore: Ring = [[9, 4], [12, 4], [12, 6], [9, 6], [9, 4]]; // reaches out of the lake
    const [[outer, ...holes]] = lakesWithIslands([lake], [island, shore]);
    expect(windingOf(outer)).toBeGreaterThan(0);
    expect(holes).toHaveLength(1);
    expect(windingOf(holes[0])).toBeLessThan(0);
    expect([...holes[0]].sort((p, q) => p[0] - q[0] || p[1] - q[1])[0]).toEqual([4, 4]);
  });
});

describe("unkink", () => {
  /** Whether two segments cross. */
  const crosses = (a: number[], b: number[], c: number[], d: number[]) => {
    const x = (p: number[], q: number[], r: number[]) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    return x(c, d, a) * x(c, d, b) < 0 && x(a, b, c) * x(a, b, d) < 0;
  };
  const kinks = (r: number[][]) => {
    let n = 0;
    for (let i = 0; i + 1 < r.length; i++) for (let j = i + 2; j + 1 < r.length; j++) if (crosses(r[i], r[i + 1], r[j], r[j + 1])) n++;
    return n;
  };

  it("cuts a small loop off a coast, keeping the land", () => {
    // A 10 × 10 square whose top edge makes a little twisted loop above it.
    const ring: Ring = [[0, 0], [10, 0], [10, 10], [6, 10], [4, 11], [4, 12], [5, 12], [5, 9], [0, 10], [0, 0]];
    expect(kinks(ring)).toBe(1);
    const out = unkink(ring);
    expect(kinks(out)).toBe(0);
    expect(out[0]).toEqual(out[out.length - 1]);
    // What is left is the square, give or take the loop's foot.
    const area = Math.abs(windingOf(out) / 2);
    expect(area).toBeGreaterThan(95);
    expect(area).toBeLessThan(105);
  });

  it("leaves a sound ring as it is", () => {
    const ring: Ring = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]];
    expect(unkink(ring)).toEqual(ring);
  });
});
