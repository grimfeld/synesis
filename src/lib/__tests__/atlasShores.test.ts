// The committed atlas shapes (`public/atlas/atlas.json`, built by
// `scripts/atlas.mjs`): the shores drawn from the heights, the Caspian Sea as
// water, and no modern reservoirs.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { AtlasData } from "../atlasStyle";

const atlas = JSON.parse(readFileSync(resolve(__dirname, "../../../public/atlas/atlas.json"), "utf8")) as AtlasData;

type Ring = [number, number][];

function contains(ring: Ring, [x, y]: [number, number]): boolean {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** A ring's area on the Earth in km² (spherical, WGS84's equatorial radius). */
function km2(ring: Ring): number {
  const R = 6378137;
  const rad = Math.PI / 180;
  let s = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % ring.length];
    s += (x2 - x1) * rad * (2 + Math.sin(y1 * rad) + Math.sin(y2 * rad));
  }
  return Math.abs((s * R * R) / 2) / 1e6;
}

const lakesAt = (p: [number, number]) => atlas.lakes.filter((r) => contains(r, p));

describe("the atlas shores", () => {
  it("draws the Sea of Galilee enclosing about 166 km²", () => {
    const [galilee] = lakesAt([35.585, 32.83]);
    expect(galilee).toBeDefined();
    expect(km2(galilee)).toBeGreaterThan(160);
    expect(km2(galilee)).toBeLessThan(172);
  });

  it("draws the Dead Sea as its deep northern basin alone", () => {
    const [deadSea] = lakesAt([35.5, 31.55]);
    expect(deadSea).toBeDefined();
    expect(Math.min(...deadSea.map(([, lat]) => lat))).toBeGreaterThan(31.1);
    // The southern basin, salt ponds today.
    expect(lakesAt([35.507, 31.169])).toHaveLength(0);
  });

  it("draws the Caspian Sea as water", () => {
    expect(lakesAt([50.5, 42])).toHaveLength(1);
  });

  it("leaves out reservoirs and keeps the rivers through them", () => {
    // Lake Nasser, and the Nile through it.
    expect(lakesAt([31.886, 22.427])).toHaveLength(0);
    // Lake Assad, and the Euphrates through it.
    expect(lakesAt([38.559, 35.871])).toHaveLength(0);
    const near = (lon: number, lat: number) =>
      atlas.rivers.some((r) => r.line.some(([x, y]) => Math.abs(x - lon) < 0.3 && Math.abs(y - lat) < 0.3));
    expect(near(31.886, 22.427)).toBe(true);
    expect(near(38.559, 35.871)).toBe(true);
  });

  it("draws no lake centre line over the Sea of Galilee", () => {
    const [galilee] = lakesAt([35.585, 32.83]);
    const inside = atlas.rivers.flatMap((r) => r.line).filter((p) => contains(galilee, p));
    expect(inside).toHaveLength(0);
  });
});
