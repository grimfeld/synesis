// The atlas build's height tiles (ADR 0030), written by scripts/atlas.mjs and
// read back by the app (`src/lib/heights.ts`): Terrarium pictures, a pixel's
// red, green and blue holding (r·256 + g + b/256) − 32768 metres, stored as
// lossless WebP. sharp, a development dependency, encodes them; the app
// decodes them with the browser.
import sharp from "sharp";

/** The tile size, in pixels. */
export const TILE = 256;

/** Heights in metres, row by row, as a Terrarium RGB tile in lossless WebP. */
export function heightsWebp(h) {
  const data = Buffer.alloc(TILE * TILE * 3);
  for (let i = 0; i < TILE * TILE; i++) {
    const u = h[i] + 32768;
    const whole = Math.floor(u);
    data[i * 3] = whole >> 8;
    data[i * 3 + 1] = whole & 255;
    data[i * 3 + 2] = Math.round((u - whole) * 256);
  }
  return sharp(data, { raw: { width: TILE, height: TILE, channels: 3 } })
    .webp({ lossless: true, exact: true, effort: 6 })
    .toBuffer();
}
