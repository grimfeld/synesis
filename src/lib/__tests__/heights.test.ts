// Reading a height back from the Map's bundled height tiles
// (`public/atlas/heights`, built by `scripts/atlas.mjs`): Terrarium pictures
// in lossless WebP, where a pixel's red, green and blue hold
// (r·256 + g + b/256) − 32768 metres.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import type { AtlasData } from "../atlasStyle";
import { decodeHeights, encodeHeights, heightAt, terrariumHeight } from "../heights";
import { heightPixel, tileUrl } from "../heightTiles";

const index = (JSON.parse(readFileSync(resolve(__dirname, "../../../public/atlas/atlas.json"), "utf8")) as AtlasData).heights;

describe("terrariumHeight", () => {
  it("reads sea level as 128, 0, 0", () => {
    expect(terrariumHeight(128, 0, 0)).toBe(0);
  });

  it("reads whole metres from red and green", () => {
    // Mount Hermon, 2814 m: 32768 + 2814 = 35582 = 138·256 + 254.
    expect(terrariumHeight(138, 254, 0)).toBe(2814);
  });

  it("reads quarter metres from blue", () => {
    // 32768 − 212.75 = 32555.25 = 127·256 + 43, and a quarter is 64/256.
    expect(terrariumHeight(127, 43, 64)).toBe(-212.75);
  });
});

describe("heightAt", () => {
  it("reads the pixel at a column and row of an RGBA tile", () => {
    // A 2×2 tile: 0 m, 1 m / −430 m, 2814 m.
    const px = new Uint8ClampedArray([128, 0, 0, 255, 128, 1, 0, 255, 126, 82, 0, 255, 138, 254, 0, 255]);
    expect(heightAt(px, 2, 0, 0)).toBe(0);
    expect(heightAt(px, 2, 1, 0)).toBe(1);
    expect(heightAt(px, 2, 0, 1)).toBe(-430);
    expect(heightAt(px, 2, 1, 1)).toBe(2814);
  });
});

describe("encodeHeights", () => {
  it("writes heights as Terrarium pixels, opaque", () => {
    const px = encodeHeights(new Float32Array([0, 2814, -212.75, -430]));
    expect([...px.subarray(0, 4)]).toEqual([128, 0, 0, 255]);
    expect([...px.subarray(4, 8)]).toEqual([138, 254, 0, 255]);
    expect([...px.subarray(8, 12)]).toEqual([127, 43, 64, 255]);
    expect(heightAt(px, 4, 3, 0)).toBe(-430);
  });

  it("reads back what it wrote, to the 256th of a metre", () => {
    const h = new Float32Array([0.3, 1234.5678, -0.001, 8848.86]);
    const back = decodeHeights(encodeHeights(h));
    for (let i = 0; i < h.length; i++) expect(Math.abs(back[i] - h[i])).toBeLessThanOrEqual(1 / 256);
  });
});

describe("the bundled height tiles", () => {
  /** The height the committed tiles give at a point, from the closest tile there, which must be at zoom z. */
  const bundled = async (lon: number, lat: number, z: number) => {
    const p = heightPixel(index, [lat, lon])!;
    expect(p.tile.z).toBe(z);
    const file = resolve(__dirname, "../../../public/atlas", tileUrl(index, p.tile));
    const { data, info } = await sharp(readFileSync(file)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return heightAt(data, info.width, p.x, p.y);
  };

  it("reads the Mount of Olives at about 800 m close up", async () => {
    const h = await bundled(35.2445, 31.7784, 12);
    expect(h).toBeGreaterThan(760);
    expect(h).toBeLessThan(840);
  });

  it("reads the Dead Sea's surface about 427 m below the sea, in half metres", async () => {
    // Copernicus GLO-30 was flown in 2011–2015, when the Dead Sea stood lower
    // than in the SRTM survey (2000, about −412 m) the shores are drawn from.
    const h = await bundled(35.5, 31.55, 12);
    expect(h).toBeGreaterThan(-432);
    expect(h).toBeLessThan(-422);
    expect(h * 2).toBe(Math.round(h * 2));
  });

  it("reads Mount Ararat high and in whole metres far out", async () => {
    // In the Bible's lands, zoom 8, outside every close-up area.
    const h = await bundled(44.2983, 39.7016, 8);
    expect(h).toBeGreaterThan(3500);
    expect(h).toBe(Math.round(h));
  });

  it("reads the open sea as 0", async () => {
    expect(await bundled(33.5, 33.5, 8)).toBe(0);
  });
});
