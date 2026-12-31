// The atlas build's height tiles (`scripts/atlas-heights.mjs`): Terrarium
// pictures stored as lossless WebP, which the app reads back (`heights.ts`)
// to exactly the heights the build wrote.
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { heightsWebp } from "../../../scripts/atlas-heights.mjs";
import { decodeHeights } from "../heights";

/** A WebP tile's pixels, as the app's canvas gives them: RGBA, row by row. */
async function pixelsOf(webp: Buffer) {
  const { data, info } = await sharp(webp).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, info };
}

describe("heightsWebp", () => {
  it("writes a WebP picture, 256 pixels square", async () => {
    const webp = await heightsWebp(new Float64Array(256 * 256));
    expect(webp.subarray(0, 4).toString("latin1")).toBe("RIFF");
    expect(webp.subarray(8, 12).toString("latin1")).toBe("WEBP");
    const { info } = await pixelsOf(webp);
    expect([info.width, info.height]).toEqual([256, 256]);
  });

  it("reads back to the heights written: whole metres, quarter metres, below the sea", async () => {
    const h = new Float64Array(256 * 256);
    // Mount Hermon, the Dead Sea's surface, the sea, and rough ground in quarter metres.
    for (let i = 0; i < h.length; i++) h[i] = [2814, -430.25, 0, ((i * 7919) % 40000) / 4 - 500][i % 4];
    const { data } = await pixelsOf(await heightsWebp(h));
    expect(Array.from(decodeHeights(data))).toEqual(Array.from(h));
  });
});
