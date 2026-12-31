// The Map's height tiles at every zoom (`heightTiles.ts`): which bundled
// tiles a Map tile is drawn from, enlarged smoothly past their zoom, eased
// from one area into the next, and faded out at the widest heights' limit.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import type { AtlasData } from "../atlasStyle";
import { decodeHeights } from "../heights";
import {
  blendInside,
  enlarge,
  fadeAtLimit,
  fades,
  heightPixel,
  neededTiles,
  planTile,
  readHeight,
  smoothForContours,
  tileUrl,
  type AreaTile,
  type HeightIndex,
  type TileId,
} from "../heightTiles";

const index = (JSON.parse(readFileSync(resolve(__dirname, "../../../public/atlas/atlas.json"), "utf8")) as AtlasData).heights;

/** A source tile, `size` pixels square, of heights `f(global column, global row)`. */
const tileOf = (t: TileId, f: (gx: number, gy: number) => number, size = 8) => {
  const h = new Float32Array(size * size);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) h[j * size + i] = f(t.x * size + i, t.y * size + j);
  return h;
};

/**
 * An index where two areas hold zoom 8: `lands`, the Bible's lands at zoom 8
 * only, and `close`, Israel at zooms 8 to 10, listed coarse first.
 */
const overlapping: HeightIndex = {
  ...index,
  areas: {
    wide: index.areas.wide,
    lands: { minZoom: 8, maxZoom: 8, step: 1, bounds: [12, 22, 54, 42], tiles: { "8": [136, 95, 166, 111] } },
    close: {
      minZoom: 8,
      maxZoom: 10,
      step: 0.25,
      bounds: [34, 30, 36, 33.5],
      tiles: { "8": [152, 102, 153, 105], "9": [304, 205, 307, 211], "10": [608, 410, 614, 422] },
    },
  },
};

describe("tileUrl", () => {
  it("names a bundled tile's area, zoom, column and row, as lossless WebP", () => {
    expect(tileUrl(index, { area: "close", z: 11, x: 1224, y: 832 })).toBe("heights/close/11/1224/832.webp");
    expect(tileUrl(index, { area: "wide", z: 3, x: 4, y: 3 })).toBe("heights/wide/3/4/3.webp");
  });
});

describe("enlarge", () => {
  const src = { z: 5, x: 10, y: 12 };

  it("keeps flat ground flat", () => {
    const out = enlarge({ z: 7, x: 41, y: 49 }, src, () => tileOf(src, () => 312), 8);
    expect([...out].every((h) => Math.abs(h - 312) < 1e-3)).toBe(true);
  });

  it("keeps an even slope even, between the source's pixels", () => {
    // 3 m a pixel eastwards, 0 m at the source zoom's column 0. A target pixel's
    // centre at column i of tile x lies at source column (x·8 + i + 0.5)/4 − 0.5.
    const slope = (gx: number) => 3 * gx;
    const read = (t: TileId) => tileOf(t, slope);
    const out = enlarge({ z: 7, x: 41, y: 49 }, src, read, 8);
    for (let i = 0; i < 8; i++) expect(out[3 * 8 + i]).toBeCloseTo(3 * ((41 * 8 + i + 0.5) / 4 - 0.5), 3);
  });

  it("returns the original heights at the original points", () => {
    // One 100 m pixel on flat ground, enlarged 16 times: the target pixel
    // nearest its centre lies 1/32 of a source pixel off it, so it keeps
    // nearly all of the height instead of the spline's average of its neighbours.
    const spike = (gx: number, gy: number) => (gx === 10 * 8 + 4 && gy === 12 * 8 + 3 ? 100 : 0);
    const read = (t: TileId) => tileOf(t, spike);
    // Source pixel (84, 99) is centred between target pixels 1351 and 1352, and
    // 1591 and 1592, of zoom 9: tile (168, 198) holds pixel (1351, 1591).
    const out = enlarge({ z: 9, x: 168, y: 198 }, src, read, 8);
    expect(Math.max(...out)).toBeGreaterThan(99);
  });

  it("follows the ground between the source's points, not an average of them", () => {
    const hill = (gx: number, gy: number) => 500 + 400 * Math.sin(gx / 3) * Math.cos(gy / 4);
    const read = (t: TileId) => tileOf(t, hill);
    const target = { z: 7, x: 41, y: 49 };
    const out = enlarge(target, src, read, 8);
    for (let j = 0; j < 8; j++)
      for (let i = 0; i < 8; i++) {
        const [u, v] = [(target.x * 8 + i + 0.5) / 4 - 0.5, (target.y * 8 + j + 0.5) / 4 - 0.5];
        expect(Math.abs(out[j * 8 + i] - hill(u, v))).toBeLessThan(1);
      }
  });

  it("meets its neighbour with no step: both sides of the seam lie on the same ground", () => {
    const hill = (gx: number, gy: number) => 500 + 400 * Math.sin(gx / 3) * Math.cos(gy / 4);
    const read = (t: TileId) => tileOf(t, hill);
    const left = enlarge({ z: 7, x: 43, y: 49 }, src, read, 8);
    const right = enlarge({ z: 7, x: 44, y: 49 }, { z: 5, x: 11, y: 12 }, read, 8);
    for (let j = 0; j < 8; j++) {
      const v = (49 * 8 + j + 0.5) / 4 - 0.5;
      const [ua, ub] = [(43 * 8 + 7 + 0.5) / 4 - 0.5, (44 * 8 + 0.5) / 4 - 0.5];
      // The step across the seam is the ground's own, to a tenth of a metre.
      expect(Math.abs(right[j * 8] - left[j * 8 + 7] - (hill(ub, v) - hill(ua, v)))).toBeLessThan(0.1);
    }
  });

  it("reads only the source tiles neededTiles names", () => {
    const hill = (gx: number, gy: number) => 500 + 400 * Math.sin(gx / 3) * Math.cos(gy / 4);
    for (const [target, from] of [
      [{ z: 7, x: 43, y: 49 }, src],
      [{ z: 6, x: 21, y: 24 }, src],
      [{ z: 9, x: 168, y: 197 }, src],
    ] as [TileId, TileId][]) {
      const read: string[] = [];
      enlarge(target, from, (t) => (read.push(`${t.x}/${t.y}`), tileOf(t, hill)), 8);
      const named = neededTiles(target, from, 8).map((t) => `${t.x}/${t.y}`);
      expect(named).toContain(`${from.x}/${from.y}`);
      for (const r of read) expect(named).toContain(r);
    }
  });

  it("holds the edge where a neighbouring source tile is missing", () => {
    const read = (t: TileId) => (t.x === 10 ? tileOf(t, () => 80) : null);
    const out = enlarge({ z: 7, x: 43, y: 49 }, src, read, 8);
    expect([...out].every((h) => Math.abs(h - 80) < 1e-3)).toBe(true);
  });
});

describe("fadeAtLimit", () => {
  const wide = index.areas.wide.bounds;
  const flat = (h: number) => new Float32Array(256 * 256).fill(h);

  it("leaves heights well inside the limit as they are", () => {
    // Zoom 6 tile 38, 26: the Levant.
    expect(fades({ z: 6, x: 38, y: 26 }, wide)).toBe(false);
    const h = flat(900);
    fadeAtLimit(h, { z: 6, x: 38, y: 26 }, wide);
    expect([...h].every((v) => v === 900)).toBe(true);
  });

  it("lowers the ground to sea level past the limit", () => {
    // Zoom 6 tile 44, 26 reaches 73 E, past the limit at 70 E.
    const t = { z: 6, x: 44, y: 26 };
    expect(fades(t, wide)).toBe(true);
    const h = flat(1000);
    fadeAtLimit(h, t, wide);
    const row = Array.from(h.subarray(128 * 256, 129 * 256));
    // West of 68 E as it was, east of 70.9 E flat, and smoothly lower between.
    const col = (lon: number) => Math.floor(((lon + 180) / 360) * 64 * 256 - 44 * 256);
    expect(row[col(67.9)]).toBe(1000);
    expect(row[col(71)]).toBe(0);
    for (let i = 1; i < 256; i++) expect(row[i]).toBeLessThanOrEqual(row[i - 1]);
    for (let i = 1; i < 256; i++) expect(row[i - 1] - row[i]).toBeLessThan(60);
  });
});

describe("fadeAtLimit and the built-in Places", () => {
  const wide = index.areas.wide.bounds;
  // Every Place of the built-in list: [name, lat, lon].
  const places = readFileSync(resolve(__dirname, "../../../crates/engine/data/gazetteer.tsv"), "utf8")
    .split("\n")
    .filter((l) => l && !l.startsWith("#"))
    .map((l) => l.split("\t"))
    .map(([, name, lat, lon]) => [name, Number(lat), Number(lon)] as const)
    .filter(([, lat, lon]) => Number.isFinite(lat) && Number.isFinite(lon));

  it.each([3, 6])("keeps every built-in Place's heights whole at zoom %i", (z) => {
    expect(places.length).toBeGreaterThan(100);
    const n = 2 ** z * 256;
    const faded: string[] = [];
    const tiles = new Map<string, Float32Array>();
    for (const [name, lat, lon] of places) {
      const gx = Math.floor(((lon + 180) / 360) * n);
      const r = (lat * Math.PI) / 180;
      const gy = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
      const t = { z, x: Math.floor(gx / 256), y: Math.floor(gy / 256) };
      const key = `${t.x}/${t.y}`;
      let h = tiles.get(key);
      if (!h) {
        h = new Float32Array(256 * 256).fill(1000);
        fadeAtLimit(h, t, wide);
        tiles.set(key, h);
      }
      if (h[(gy % 256) * 256 + (gx % 256)] !== 1000) faded.push(name);
    }
    // Punt, 11.6° N, is the closest to the limit, at 10° N.
    expect(faded).toEqual([]);
  });
});

describe("planTile", () => {
  it("draws a tile well inside the close-up area from its own heights alone", () => {
    expect(planTile(index, { z: 11, x: 1224, y: 832 })).toEqual([{ src: { area: "close", z: 11, x: 1224, y: 832 } }]);
    expect(planTile(index, { z: 14, x: 1224 * 8, y: 832 * 8 })).toEqual([{ src: { area: "close", z: 12, x: 2448, y: 1664 } }]);
  });

  it("draws a tile past the close-up area's bounds from the core heights, though the close-up tiles reach it", () => {
    // Damascus, 36.3 E: the close-up area stops at 36 E, its zoom 9 and 10 tiles a little further.
    // Damascus's own close-up heights start at zoom 12.
    expect(planTile(index, { z: 11, x: 1230, y: 821 })).toEqual([{ src: { area: "core", z: 8, x: 153, y: 102 } }]);
    expect(planTile(index, { z: 11, x: 1229, y: 821 })).toEqual([{ src: { area: "core", z: 8, x: 153, y: 102 } }]);
  });

  it("blends a tile at the close-up area's edge from the core heights into its own", () => {
    // Zoom 11 column 1228 runs from 35.86 to 36.04 E, across the edge at 36 E.
    expect(planTile(index, { z: 11, x: 1228, y: 832 })).toEqual([
      { src: { area: "core", z: 8, x: 153, y: 104 } },
      { src: { area: "close", z: 11, x: 1228, y: 832 }, inside: [34, 30, 36, 33.5], band: 0.25 },
    ]);
  });

  it("draws a close-up place at zoom 12 over the core heights, eased into them at its bounds", () => {
    const ephesus = index.areas.ephesus;
    const [w, s, e, n] = ephesus.bounds;
    expect(ephesus.minZoom).toBe(12);
    // The zoom 12 tile on its west edge, halfway down.
    const x = Math.floor(((w + 180) / 360) * 4096);
    const r = (((s + n) / 2) * Math.PI) / 180;
    const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 4096);
    expect(planTile(index, { z: 12, x, y })).toEqual([
      { src: { area: "core", z: 8, x: x >> 4, y: y >> 4 } },
      { src: { area: "ephesus", z: 12, x, y }, inside: ephesus.bounds, band: Math.min(e - w, n - s) / 8 },
    ]);
    // Zoomed out past its zoom, the core heights alone.
    expect(planTile(index, { z: 11, x: x >> 1, y: y >> 1 })).toEqual([{ src: { area: "core", z: 8, x: x >> 4, y: y >> 4 } }]);
  });

  it("reuses the widest heights past the core area, and has nothing past them", () => {
    expect(planTile(index, { z: 7, x: 85, y: 53 })).toEqual([{ src: { area: "wide", z: 6, x: 42, y: 26 } }]);
    expect(planTile(index, { z: 6, x: 51, y: 26 })).toEqual([]);
  });

  it("draws where two areas hold the same zoom from the finest of them, the one with the closest zooms", () => {
    // `lands` and `close` both hold zoom 8 around Israel; only `close` goes closer,
    // so it is drawn over `lands`, eased into it at its bounds, however the index lists them.
    const t = { z: 8, x: 153, y: 104 };
    const plan = [
      { src: { area: "lands", ...t } },
      { src: { area: "close", ...t }, inside: [34, 30, 36, 33.5], band: 0.25 },
    ];
    expect(planTile(overlapping, t)).toEqual(plan);
    const { wide, lands, close } = overlapping.areas;
    expect(planTile({ ...overlapping, areas: { close, lands, wide } }, t)).toEqual(plan);
    // Closer in, well inside its bounds, `close` alone.
    expect(planTile(overlapping, { z: 10, x: 610, y: 416 })).toEqual([{ src: { area: "close", z: 10, x: 610, y: 416 } }]);
  });
});

describe("blendInside", () => {
  const fill = (h: number) => new Float32Array(256 * 256).fill(h);

  it("eases from the heights around an area into its own, inside its bounds", () => {
    const t = { z: 11, x: 1228, y: 832 };
    const h = fill(300);
    blendInside(h, fill(500), t, [34, 30, 36, 33.5], 0.25);
    const row = Array.from(h.subarray(100 * 256, 101 * 256));
    // Past 36 E the heights around; westwards, smoothly the area's own.
    const col = (lon: number) => Math.floor(((lon + 180) / 360) * 2048 * 256 - 1228 * 256);
    expect(row[col(36.01)]).toBe(300);
    expect(row[0]).toBeGreaterThan(400);
    for (let i = 1; i < 256; i++) expect(row[i]).toBeLessThanOrEqual(row[i - 1] + 1e-3);
    for (let i = 1; i < 256; i++) expect(row[i - 1] - row[i]).toBeLessThan(5);
  });
});

describe("smoothForContours", () => {
  const size = 16;
  const grid = (f: (i: number, j: number) => number) => {
    const h = new Float32Array(size * size);
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) h[j * size + i] = f(i, j);
    return h;
  };

  it("leaves an even slope as it is, edges included, so contours meet across tiles", () => {
    const slope = grid((i, j) => 100 + 7 * i - 3 * j);
    const out = smoothForContours(slope, size);
    for (let k = 0; k < out.length; k++) expect(out[k]).toBeCloseTo(slope[k], 3);
  });

  it("takes the roughness out of the ground, so contour lines bend gently enough to be labelled", () => {
    // A ridge of single-pixel spikes on flat land.
    const rough = grid((i, j) => ((i + j) % 2 ? 60 : 0));
    const out = smoothForContours(rough, size);
    const mid = out[8 * size + 8];
    expect(mid).toBeGreaterThan(20);
    expect(mid).toBeLessThan(40);
    expect(Math.abs(out[8 * size + 9] - mid)).toBeLessThan(10);
  });

  it("keeps the flat sea flat", () => {
    const flat = new Float32Array(size * size);
    expect([...smoothForContours(flat, size)].every((v) => v === 0)).toBe(true);
  });
});

describe("heightPixel", () => {
  it("finds a point near Jerusalem in the closest tiles, zoom 12", () => {
    const p = heightPixel(index, [31.7784, 35.2445]);
    expect(p?.tile.z).toBe(12);
    // Column and row of the 256-pixel tile, as in the Web Mercator grid.
    expect(p?.tile).toEqual({ area: "close", z: 12, x: 2449, y: 1666 });
    expect(p!.x).toBeGreaterThanOrEqual(0);
    expect(p!.x).toBeLessThan(256);
    expect(p!.y).toBeGreaterThanOrEqual(0);
    expect(p!.y).toBeLessThan(256);
  });

  it("falls back to a coarser area away from Israel", () => {
    // Mount Ararat: core's zoom 8 stops at 54° E but not at 42° N; Ararat is at 39.7° N.
    expect(heightPixel(index, [39.7016, 44.2983])?.tile).toMatchObject({ area: "core", z: 8 });
    // Tarshish (Spain) only in wide, zoom 6.
    expect(heightPixel(index, [37.3891, -5.9845])?.tile.z).toBe(6);
  });

  it("reads where two areas hold the same zoom from the finest of them", () => {
    // Jerusalem: `lands` and `close` both hold zoom 8 there, but `close` holds zoom 10.
    expect(heightPixel(overlapping, [31.7784, 35.2445])?.tile).toMatchObject({ area: "close", z: 10 });
    // Close up past its zoom 10 tiles' reach, but still in its zoom 8 ones, `close` is read before `lands`.
    const { wide, lands, close } = overlapping.areas;
    const near = { ...close, tiles: { "8": close.tiles["8"] } };
    for (const areas of [{ wide, lands, close: near }, { close: near, lands, wide }])
      expect(heightPixel({ ...overlapping, areas }, [31.7784, 35.2445])?.tile).toMatchObject({ area: "close", z: 8 });
  });

  it("has nothing past every area", () => {
    // Tokyo: far east of the widest area's tiles.
    expect(heightPixel(index, [35.68, 139.77])).toBeNull();
  });
});

describe("readHeight", () => {
  /** The committed tile, decoded, as the app's reader gives it. */
  const fromDisk = async (t: AreaTile) => {
    const file = resolve(__dirname, "../../../public/atlas", tileUrl(index, t));
    if (!existsSync(file)) return null;
    return decodeHeights((await sharp(readFileSync(file)).ensureAlpha().raw().toBuffer()) as Uint8Array);
  };

  it("reads Jerusalem about 750 m above the sea", async () => {
    const h = await readHeight(index, [31.7767, 35.2342], fromDisk);
    expect(h).toBeGreaterThan(700);
    expect(h).toBeLessThan(800);
  });

  it("reads Jericho below the sea", async () => {
    // Tell es-Sultan, in the Jordan valley.
    const h = await readHeight(index, [31.8711, 35.4436], fromDisk);
    expect(h).toBeLessThan(-150);
    expect(h).toBeGreaterThan(-300);
  });

  it("reads nothing where the bundle has no tile", async () => {
    expect(await readHeight(index, [35.68, 139.77], fromDisk)).toBeNull();
    expect(await readHeight(index, [31.7767, 35.2342], async () => null)).toBeNull();
  });
});
