// The Map's style (`atlasStyle.ts`): land and sea from the atlas shapes, and
// the relief drawn from the bundled heights in the look the owner approved
// (#427), recoloured by the Skin's Map atlas colours.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import earcut, { deviation, flatten } from "earcut";
import { describe, expect, it } from "vitest";
import { ATLAS_LOOK, atlasFeatures, unkink, atlasStyle, RELIEF_BEFORE, reliefLayers, reliefPaint, reliefSources, type AtlasColors, type AtlasData } from "../atlasStyle";

const light: AtlasColors = { land: "rgba(230, 223, 202, 1)", water: "rgba(156, 192, 207, 1)", coast: "#54808f", river: "#4f8ba3" };
const dark: AtlasColors = { land: "rgba(53, 50, 42, 1)", water: "rgba(15, 29, 36, 1)", coast: "#527480", river: "#4b8297" };

/** The tint's stops, as [height, colour] pairs. */
const stops = (paint: Record<string, unknown>) => {
  const e = paint["color-relief-color"] as unknown[];
  expect(e.slice(0, 3)).toEqual(["interpolate", ["linear"], ["elevation"]]);
  const out: [number, string][] = [];
  for (let i = 3; i < e.length; i += 2) out.push([e[i] as number, e[i + 1] as string]);
  return out;
};

describe("reliefPaint", () => {
  it("tints the default light land by height as the approved Atlas does", () => {
    const p = reliefPaint(ATLAS_LOOK, light);
    // -430 #cfd4ad, 0 #dcdcb9, 500 #e6dcb8, 1500 #d3b98d, 3000 #c4a884.
    expect(stops(p["atlas-tint"])).toEqual([
      [-430, "rgb(207, 212, 173)"],
      [0, "rgb(220, 220, 185)"],
      [500, "rgb(230, 220, 184)"],
      [1500, "rgb(211, 185, 141)"],
      [3000, "rgb(196, 168, 132)"],
    ]);
    expect(p["atlas-shade"]).toMatchObject({
      "hillshade-shadow-color": "#33241a",
      "hillshade-highlight-color": "#fff8e4",
      "hillshade-exaggeration": 0.85,
    });
  });

  it("takes the dark Atlas on dark land", () => {
    const p = reliefPaint(ATLAS_LOOK, dark);
    // -430 #28332a, 0 #30342a, 1500 #4a3f2e, 3000 #5b4c39.
    expect(stops(p["atlas-tint"])).toEqual([
      [-430, "rgb(40, 51, 42)"],
      [0, "rgb(48, 52, 42)"],
      [1500, "rgb(74, 63, 46)"],
      [3000, "rgb(91, 76, 57)"],
    ]);
    expect(p["atlas-shade"]).toMatchObject({ "hillshade-shadow-color": "#000000", "hillshade-exaggeration": 0.8 });
  });

  it("follows the Skin's land colour", () => {
    // Ten more red and ten less blue than the default land.
    const p = reliefPaint(ATLAS_LOOK, { ...light, land: "#f0dfc0" });
    expect(stops(p["atlas-tint"])[0]).toEqual([-430, "rgb(217, 212, 163)"]);
    expect(stops(p["atlas-tint"])[1]).toEqual([0, "rgb(230, 220, 175)"]);
  });
});

describe("the relief's sources and layers", () => {
  it("reads the bundled heights through the app's own protocol, at every zoom", () => {
    const s = reliefSources();
    expect(Object.keys(s)).toEqual(["atlas-heights-tint", "atlas-heights-shade"]);
    for (const src of Object.values(s)) {
      expect(src).toMatchObject({ type: "raster-dem", encoding: "terrarium", tileSize: 256, minzoom: 3, maxzoom: 14 });
      expect(src.tiles).toEqual(["heights://{z}/{x}/{y}"]);
    }
  });

  it("tints, then shades, with the light anchored to the map", () => {
    const [tint, shade] = reliefLayers(ATLAS_LOOK, light);
    expect(tint).toMatchObject({ id: "atlas-tint", type: "color-relief", source: "atlas-heights-tint" });
    expect(shade).toMatchObject({ id: "atlas-shade", type: "hillshade", source: "atlas-heights-shade" });
    expect((shade as { paint: Record<string, unknown> }).paint["hillshade-illumination-anchor"]).toBe("map");
  });

  it("goes over the land and under the sea, the coast and the rivers", () => {
    const ids = atlasStyle(light).layers.map((l) => l.id);
    expect(ids.indexOf("atlas-land")).toBeLessThan(ids.indexOf(RELIEF_BEFORE));
    expect(ids.indexOf(RELIEF_BEFORE)).toBeLessThan(ids.indexOf("atlas-coast"));
    expect(ids.indexOf(RELIEF_BEFORE)).toBeLessThan(ids.indexOf("atlas-rivers"));
  });

  it("draws no roads, borders or names", () => {
    const types = [...atlasStyle(light).layers, ...reliefLayers(ATLAS_LOOK, light)].map((l) => l.type);
    expect(types).not.toContain("symbol");
    expect(Object.values(atlasStyle(light).sources).every((s) => s.type === "geojson")).toBe(true);
  });
});

describe("atlasFeatures' sea", () => {
  /** Twice the signed area of a ring, positive counter-clockwise. */
  const area = (ring: number[][]) => ring.reduce((a, p, i) => { const q = ring[(i + 1) % ring.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0);
  const a = {
    land: [
      [[0, 0], [0, 10], [10, 10], [10, 0], [0, 0]], // clockwise
      [[20, 0], [30, 0], [30, 10], [20, 0]], // counter-clockwise
    ],
    lakes: [],
    rivers: [],
  } as unknown as AtlasData;

  it("is the world with the land cut out, so the relief shows on land only", () => {
    const [sea] = atlasFeatures(a).sea.features;
    const [outer, ...holes] = sea.geometry.coordinates;
    expect(holes).toHaveLength(2);
    // MapLibre tells holes from outer rings by their winding.
    expect(area(outer)).toBeGreaterThan(0);
    for (const h of holes) expect(area(h)).toBeLessThan(0);
    for (const [lon, lat] of outer) {
      expect(Math.abs(lon)).toBe(180);
      expect(Math.abs(lat)).toBe(85);
    }
    expect(atlasFeatures(a).islands.features).toHaveLength(0);
  });

  it("draws land that overlaps other land on top of the sea, so the sea is never torn", () => {
    const b = {
      ...a,
      land: [
        [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]],
        [[9, 4], [12, 4], [12, 6], [9, 6], [9, 4]], // crosses the coast of the first
        [[2, 2], [3, 2], [3, 3], [2, 3], [2, 2]], // inside the first
        [[20, 0], [21, 0], [21, 1], [20, 0]],
      ],
    } as unknown as AtlasData;
    const f = atlasFeatures(b);
    const [, ...holes] = f.sea.features[0].geometry.coordinates;
    expect(holes.map((h) => h[0][0]).sort((x, y) => x - y)).toEqual([0, 20]);
    expect(f.islands.features.map((i) => i.geometry.coordinates[0][0])).toEqual([[9, 4], [2, 2]]);
  });

  it("cuts the bundled land out of the sea soundly, and quickly", () => {
    const atlas = JSON.parse(readFileSync(resolve(__dirname, "../../../public/atlas/atlas.json"), "utf8")) as AtlasData;
    const t = performance.now();
    const sea = atlasFeatures(atlas).sea.features[0].geometry.coordinates;
    expect(performance.now() - t).toBeLessThan(1000);
    // What the map's tessellation does with it: triangles covering the sea's area, give or take nothing.
    const f = flatten(sea);
    expect(deviation(f.vertices, f.holes, 2, earcut(f.vertices, f.holes, 2))).toBeLessThan(1e-5);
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
    const ring: [number, number][] = [[0, 0], [10, 0], [10, 10], [6, 10], [4, 11], [4, 12], [5, 12], [5, 9], [0, 10], [0, 0]];
    expect(kinks(ring)).toBe(1);
    const out = unkink(ring);
    expect(kinks(out)).toBe(0);
    expect(out[0]).toEqual(out[out.length - 1]);
    // What is left is the square, give or take the loop's foot.
    const area = Math.abs(out.reduce((a, p, i) => (i + 1 < out.length ? a + p[0] * out[i + 1][1] - out[i + 1][0] * p[1] : a), 0) / 2);
    expect(area).toBeGreaterThan(95);
    expect(area).toBeLessThan(105);
  });

  it("leaves a sound ring as it is", () => {
    const ring: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]];
    expect(unkink(ring)).toEqual(ring);
  });
});
