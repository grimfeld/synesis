// The Map's bundled heights (ADR 0030): `public/atlas/heights/{area}/{z}/{x}/{y}.webp`
// (`tileUrl` in `heightTiles.ts`), built by `scripts/atlas.mjs` from Mapzen's
// Terrain Tiles and, close up, Copernicus GLO-30. Each is a Terrarium picture in
// lossless WebP (`scripts/atlas-heights.mjs`), 256 pixels square, holding a height
// in metres per pixel: (red·256 + green + blue/256) − 32768. Heights are whole
// metres at zooms 3 to 8 (the wide and core areas) and half metres in the
// close-up areas (Israel at zooms 8 to 12, fourteen places at zoom 12);
// `atlas.json`'s `heights` lists which tiles each area holds.

/** The height in metres a Terrarium pixel holds. */
export function terrariumHeight(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768;
}

/** The height at column `x`, row `y` of a tile's RGBA pixels, `width` pixels wide. */
export function heightAt(rgba: ArrayLike<number>, width: number, x: number, y: number): number {
  const i = (y * width + x) * 4;
  return terrariumHeight(rgba[i], rgba[i + 1], rgba[i + 2]);
}

/** A tile's RGBA pixels as heights in metres, row by row. */
export function decodeHeights(rgba: ArrayLike<number>): Float32Array {
  const out = new Float32Array(rgba.length / 4);
  for (let i = 0; i < out.length; i++) out[i] = terrariumHeight(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
  return out;
}

/** Heights in metres as opaque Terrarium RGBA pixels, rounded down to a 256th of a metre. */
export function encodeHeights(heights: Float32Array): Uint8ClampedArray<ArrayBuffer> {
  const px = new Uint8ClampedArray(heights.length * 4);
  for (let i = 0; i < heights.length; i++) {
    const v = Math.min(65535.996, Math.max(0, heights[i] + 32768));
    const whole = Math.floor(v);
    px[i * 4] = whole >> 8;
    px[i * 4 + 1] = whole & 255;
    px[i * 4 + 2] = Math.floor((v - whole) * 256);
    px[i * 4 + 3] = 255;
  }
  return px;
}
