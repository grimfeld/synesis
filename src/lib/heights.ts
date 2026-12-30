// The Map's bundled heights (ADR 0030): `public/atlas/heights/{z}/{x}/{y}.png`,
// built by `scripts/atlas.mjs` from Mapzen's Terrain Tiles. Each is a lossless
// Terrarium picture, 256 pixels square, holding a height in metres per pixel:
// (red·256 + green + blue/256) − 32768. Heights are whole metres at zooms 3
// to 7 and quarter metres in the close-up zooms 8 to 11 (`atlas.json`'s
// `heights` lists which tiles exist).

/** The height in metres a Terrarium pixel holds. */
export function terrariumHeight(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768;
}

/** The height at column `x`, row `y` of a tile's RGBA pixels, `width` pixels wide. */
export function heightAt(rgba: ArrayLike<number>, width: number, x: number, y: number): number {
  const i = (y * width + x) * 4;
  return terrariumHeight(rgba[i], rgba[i + 1], rgba[i + 2]);
}
