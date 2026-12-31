// The Map's height tiles at every zoom (ADR 0030): what the Map's relief
// draws from. The bundle (`public/atlas/heights`, indexed in `atlas.json`)
// holds areas, each at its own zooms, under its own path (`tileUrl`); two
// may hold the same zoom, and there the finest is drawn (`finestFirst`,
// `planTile`) and read (`heightPixel`). A tile it lacks is made here from the
// nearest coarser tile it has, enlarged smoothly and through its heights
// (`enlarge`), so the ground grows soft rather than blank. A closer area eases
// into the coarser heights around it (`blendInside`). Past the widest area the
// land is flat, and the heights fade out towards its limit (`fadeAtLimit`).
//
// Pure: `maplibre.ts` fetches and decodes the pictures and hands them here.
import type { AtlasData } from "./atlasStyle";

export type HeightIndex = AtlasData["heights"];

/** A tile of the Web Mercator grid: zoom, column, row. */
export interface TileId {
  z: number;
  x: number;
  y: number;
}

/** A tile of the bundle: one area's tile. */
export interface AreaTile extends TileId {
  /** The area's name, a key of the index's `areas`. */
  area: string;
}

/** Whether `area` has tile `t`. */
function holds(area: HeightIndex["areas"][string] | undefined, t: TileId): boolean {
  const r = area?.tiles[String(t.z)];
  return !!r && t.x >= r[0] && t.x <= r[2] && t.y >= r[1] && t.y <= r[3];
}

/** Whether the bundle has this tile: in its own area, or in any area when `t` names none. */
export function hasTile(index: HeightIndex, t: TileId | AreaTile): boolean {
  if ("area" in t) return holds(index.areas[t.area], t);
  return Object.values(index.areas).some((a) => holds(a, t));
}

/** Where a bundled tile is, relative to ATLAS_BASE: the index's URL template, filled in. */
export function tileUrl(index: HeightIndex, t: AreaTile): string {
  return index.url.replace("{area}", t.area).replace("{z}", String(t.z)).replace("{x}", String(t.x)).replace("{y}", String(t.y));
}

/**
 * The bundle's areas, finest first: the one with the closest zooms, then by
 * its furthest zoom. Where two hold the same zoom, the first is drawn and read.
 */
export function finestFirst(index: HeightIndex): (HeightIndex["areas"][string] & { name: string })[] {
  return Object.entries(index.areas)
    .map(([name, a]) => ({ ...a, name }))
    .sort((a, b) => b.maxZoom - a.maxZoom || b.minZoom - a.minZoom);
}

/** The tile size of the bundle, in pixels. */
export const TILE_SIZE = 256;

/** Cubic B-spline weights for the four pixels around a point `t` (0–1) past the second. */
function bspline(t: number): [number, number, number, number] {
  const t2 = t * t;
  const t3 = t2 * t;
  return [(1 - t) ** 3 / 6, (3 * t3 - 6 * t2 + 4) / 6, (-3 * t3 + 3 * t2 + 3 * t + 1) / 6, t3 / 6];
}

/**
 * How many source pixels `enlarge` gathers past the spline's four, on every
 * side, for its prefilter: the filter's start-up error shrinks by
 * `PREFILTER_POLE` each pixel, so 10 leave it under a millionth.
 */
export const PREFILTER_MARGIN = 10;
/** The cubic B-spline prefilter's pole, √3 − 2. */
const PREFILTER_POLE = Math.sqrt(3) - 2;

/**
 * Turn `n` heights, `step` apart from `start` in `c`, into cubic B-spline
 * coefficients, in place: the curve through them then passes through every
 * height rather than near it (Unser's recursive filter, mirrored ends).
 */
function prefilter(c: Float64Array, start: number, n: number, step: number) {
  const z = PREFILTER_POLE;
  const at = (k: number) => start + k * step;
  if (n < 2) return;
  for (let k = 0; k < n; k++) c[at(k)] *= 6;
  // Causal: started from the sum the mirrored line would give, cut where z^k is negligible.
  let sum = c[at(0)];
  let zk = z;
  for (let k = 1; k < n && Math.abs(zk) > 1e-9; k++, zk *= z) sum += zk * c[at(k)];
  c[at(0)] = sum;
  for (let k = 1; k < n; k++) c[at(k)] += z * c[at(k - 1)];
  // Anticausal.
  c[at(n - 1)] = (z / (z * z - 1)) * (c[at(n - 1)] + z * c[at(n - 2)]);
  for (let k = n - 2; k >= 0; k--) c[at(k)] = z * (c[at(k + 1)] - c[at(k)]);
}

/** Where a target pixel's centre falls on the source zoom's pixel grid, along one axis. */
function sourceAt(tile: number, i: number, scale: number, size: number): number {
  return (tile * size + i + 0.5) / scale - 0.5;
}

/** The source pixels, first and last along one axis, that `enlarge` gathers for target tile `tile`. */
function gathered(tile: number, scale: number, size: number): [number, number] {
  return [
    Math.floor(sourceAt(tile, 0, scale, size)) - 1 - PREFILTER_MARGIN,
    Math.floor(sourceAt(tile, size - 1, scale, size)) + 2 + PREFILTER_MARGIN,
  ];
}

/**
 * The source tiles `enlarge` reads for `target`: `src` and those of its
 * neighbours the smoothing and its prefilter reach into.
 */
export function neededTiles(target: TileId, src: TileId, size = TILE_SIZE): TileId[] {
  const s = 2 ** (target.z - src.z);
  const span = (t: number) => gathered(t, s, size).map((p) => Math.floor(p / size));
  const [x0, x1] = span(target.x);
  const [y0, y1] = span(target.y);
  const out: TileId[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push({ z: src.z, x, y });
  return out;
}

/**
 * The heights of `target`, a tile at a closer zoom than `src`, enlarged from
 * `src` with a cubic B-spline through the source's heights: exact at the
 * source's points, smooth between them, with no steps between pixels or where
 * two source tiles meet. The heights are prefiltered into the spline's
 * coefficients first, over a margin read from the neighbouring tiles
 * (`PREFILTER_MARGIN`). `read` gives a source-zoom tile's heights, row by
 * row, or null where the bundle has none; there the edge of `src` is held.
 */
export function enlarge(
  target: TileId,
  src: TileId,
  read: (t: TileId) => Float32Array | null,
  size = TILE_SIZE,
): Float32Array {
  const s = 2 ** (target.z - src.z);
  const home = read(src);
  // The block of source pixels the target's smoothing and prefilter read, gathered once.
  const [bx, xEnd] = gathered(target.x, s, size);
  const [by, yEnd] = gathered(target.y, s, size);
  const bw = xEnd + 1 - bx;
  const bh = yEnd + 1 - by;
  const block = new Float64Array(bw * bh);
  const tiles = new Map<string, Float32Array | null>();
  const [ox, oy] = [src.x * size, src.y * size];
  for (let j = 0; j < bh; j++)
    for (let i = 0; i < bw; i++) {
      let [gx, gy] = [bx + i, by + j];
      let [tx, ty] = [Math.floor(gx / size), Math.floor(gy / size)];
      const key = `${tx}/${ty}`;
      if (!tiles.has(key)) tiles.set(key, tx === src.x && ty === src.y ? home : read({ z: src.z, x: tx, y: ty }));
      let t = tiles.get(key) ?? null;
      if (!t) {
        // Hold the source tile's edge.
        gx = Math.min(ox + size - 1, Math.max(ox, gx));
        gy = Math.min(oy + size - 1, Math.max(oy, gy));
        [tx, ty, t] = [src.x, src.y, home];
      }
      block[j * bw + i] = t ? t[(gy - ty * size) * size + (gx - tx * size)] : 0;
    }
  for (let j = 0; j < bh; j++) prefilter(block, j * bw, bw, 1);
  for (let i = 0; i < bw; i++) prefilter(block, i, bh, bw);
  const out = new Float32Array(size * size);
  const cols = Array.from({ length: size }, (_, i) => {
    const u = sourceAt(target.x, i, s, size);
    const u0 = Math.floor(u);
    return { at: u0 - 1 - bx, w: bspline(u - u0) };
  });
  for (let j = 0; j < size; j++) {
    const v = sourceAt(target.y, j, s, size);
    const v0 = Math.floor(v);
    const wy = bspline(v - v0);
    const top = v0 - 1 - by;
    for (let i = 0; i < size; i++) {
      const { at, w: wx } = cols[i];
      let h = 0;
      for (let b = 0; b < 4; b++) {
        const r = (top + b) * bw + at;
        h += wy[b] * (wx[0] * block[r] + wx[1] * block[r + 1] + wx[2] * block[r + 2] + wx[3] * block[r + 3]);
      }
      out[j * size + i] = h;
    }
  }
  return out;
}

/**
 * How far inside the widest heights' limit their fade starts, in degrees, on
 * its west, south, east and north sides: wide enough to read as a fade at far
 * zooms, and clear of every Place of the built-in list. The south side is
 * narrower, since Punt (11.6° N) lies 1.6° inside the limit at 10° N; India
 * (67.4° E) is the next closest, 2.6° inside the east one.
 */
export const FADE_IN: [number, number, number, number] = [2, 1, 2, 2];
/** How far past the limit the ground is down to sea level, in degrees: within every zoom's tiles. */
export const FADE_OUT = 0.9;

const lonOf = (z: number, gx: number, size: number) => (gx / (size * 2 ** z)) * 360 - 180;
const latOf = (z: number, gy: number, size: number) =>
  (Math.atan(Math.sinh(Math.PI * (1 - (2 * gy) / (size * 2 ** z)))) * 180) / Math.PI;

/** How much of a height stays at `lon`, `lat`: 1 well inside `bounds`, 0 past the fade. */
function keep(lon: number, lat: number, [w, s, e, n]: [number, number, number, number]): number {
  const [fw, fs, fe, fn] = FADE_IN;
  // How far past the line where the fade starts, as a share of the fade on that side.
  const dx = Math.max((w + fw - lon) / (fw + FADE_OUT), (lon - (e - fe)) / (fe + FADE_OUT), 0);
  const dy = Math.max((s + fs - lat) / (fs + FADE_OUT), (lat - (n - fn)) / (fn + FADE_OUT), 0);
  const t = Math.min(1, Math.hypot(dx, dy));
  // Squared, so the shade, which saturates on tall ground, fades evenly to the eye.
  return (1 - t * t * (3 - 2 * t)) ** 2;
}

/** Whether any of a tile lies in or past the fade at the limit `bounds` (west, south, east, north). */
export function fades(t: TileId, bounds: [number, number, number, number], size = TILE_SIZE): boolean {
  const [w, s, e, n] = bounds;
  const west = lonOf(t.z, t.x * size, size);
  const east = lonOf(t.z, (t.x + 1) * size, size);
  const north = latOf(t.z, t.y * size, size);
  const south = latOf(t.z, (t.y + 1) * size, size);
  const [fw, fs, fe, fn] = FADE_IN;
  return west < w + fw || east > e - fe || south < s + fs || north > n - fn;
}

/**
 * Lower a tile's heights towards sea level near and past the widest heights'
 * limit, `bounds`, so the relief fades out there instead of ending at the
 * edge of the bundled tiles. In place.
 */
export function fadeAtLimit(heights: Float32Array, t: TileId, bounds: [number, number, number, number], size = TILE_SIZE) {
  if (!fades(t, bounds, size)) return;
  const lons = Array.from({ length: size }, (_, i) => lonOf(t.z, t.x * size + i + 0.5, size));
  for (let j = 0; j < size; j++) {
    const lat = latOf(t.z, t.y * size + j + 0.5, size);
    for (let i = 0; i < size; i++) {
      const k = keep(lons[i], lat, bounds);
      if (k < 1) heights[j * size + i] *= k;
    }
  }
}

/** A tile's west, south, east and north edges, in degrees. */
function tileBox(t: TileId, size = TILE_SIZE): Box {
  return [lonOf(t.z, t.x * size, size), latOf(t.z, (t.y + 1) * size, size), lonOf(t.z, (t.x + 1) * size, size), latOf(t.z, t.y * size, size)];
}

type Box = [number, number, number, number];

/** One layer of a tile's heights: a bundled tile, kept `inside` an area's bounds and eased out over `band` degrees. */
export interface TileStep {
  src: AreaTile;
  /** West, south, east, north; absent where the step covers the whole tile. */
  inside?: Box;
  band?: number;
}

/**
 * How tile `t`'s heights are drawn, coarse first: each step's heights go
 * over the last's, inside its area's bounds. An area's tiles reach past its
 * bounds, by a different amount at each zoom; holding each area to its
 * bounds, and easing it into the coarser heights around it over an eighth of
 * its narrower side, draws the same ground at every zoom with no seam where
 * the close-up detail ends. Empty past the widest heights: flat land.
 */
export function planTile(index: HeightIndex, t: TileId, size = TILE_SIZE): TileStep[] {
  const areas = finestFirst(index);
  const [w, s, e, n] = tileBox(t, size);
  const steps: TileStep[] = [];
  for (const [i, area] of areas.entries()) {
    if (t.z < area.minZoom) continue;
    const zs = Math.min(t.z, area.maxZoom);
    const k = t.z - zs;
    const src = { area: area.name, z: zs, x: Math.floor(t.x / 2 ** k), y: Math.floor(t.y / 2 ** k) };
    if (!holds(area, src)) continue;
    // The widest area is the ground under all; its limit fades instead (`fadeAtLimit`).
    if (i === areas.length - 1) {
      steps.unshift({ src });
      break;
    }
    const [bw, bs, be, bn] = area.bounds;
    if (e <= bw || w >= be || n <= bs || s >= bn) continue;
    const band = Math.min(be - bw, bn - bs) / 8;
    if (w >= bw + band && e <= be - band && s >= bs + band && n <= bn - band) {
      // Wholly inside, past the band: nothing coarser shows.
      steps.unshift({ src });
      break;
    }
    steps.unshift({ src, inside: area.bounds, band });
  }
  return steps;
}

/** How much of an area's own height shows at `lon`, `lat`: none at its bounds and past them, all a band inside. */
function inner(lon: number, lat: number, [w, s, e, n]: Box, band: number): number {
  const d = Math.max(0, Math.min(lon - w, e - lon, lat - s, n - lat));
  const t = Math.min(1, d / band);
  return t * t * (3 - 2 * t);
}

/**
 * Lay an area's heights for tile `t`, `fine`, over `heights`, those of the
 * ground around it: wholly a band inside the area's bounds, eased out to
 * none at them (`planTile`). In place, on `heights`.
 */
export function blendInside(heights: Float32Array, fine: Float32Array, t: TileId, inside: Box, band: number, size = TILE_SIZE) {
  const lons = Array.from({ length: size }, (_, i) => lonOf(t.z, t.x * size + i + 0.5, size));
  for (let j = 0; j < size; j++) {
    const lat = latOf(t.z, t.y * size + j + 0.5, size);
    for (let i = 0; i < size; i++) {
      const k = inner(lons[i], lat, inside, band);
      const p = j * size + i;
      if (k > 0) heights[p] += (fine[p] - heights[p]) * k;
    }
  }
}

/**
 * Heights smoothed for Topographic's contours, not for the relief: three
 * passes of a 3-pixel average across and down, close to a Gaussian of 1.4
 * pixels. Lines traced on the raw heights zigzag from pixel to pixel, and
 * MapLibre places no label on a line that turns that sharply. Past the edge
 * the ground is taken to go on at the same slope, so an even slope is left
 * exactly as it is and the contours of two tiles still meet.
 */
export function smoothForContours(heights: Float32Array, size = TILE_SIZE, passes = 3): Float32Array {
  let a = heights.slice();
  let b = new Float32Array(a.length);
  const line = new Float32Array(size);
  for (let pass = 0; pass < passes; pass++)
    for (const across of [true, false]) {
      for (let r = 0; r < size; r++) {
        const at = (k: number) => (across ? r * size + k : k * size + r);
        for (let k = 0; k < size; k++) line[k] = a[at(k)];
        for (let k = 0; k < size; k++) {
          const before = k > 0 ? line[k - 1] : 2 * line[0] - line[1];
          const after = k < size - 1 ? line[k + 1] : 2 * line[size - 1] - line[size - 2];
          b[at(k)] = (before + line[k] + after) / 3;
        }
      }
      [a, b] = [b, a];
    }
  return a;
}

/** A point's pixel in a bundled tile: column `x` and row `y` of `tile`. */
export interface HeightPixel {
  tile: AreaTile;
  x: number;
  y: number;
}

/**
 * Where the bundle holds the height at `at` (latitude, longitude): the pixel
 * of the closest-zoom tile it has there, of the finest area holding that
 * zoom (`finestFirst`), or null past every area's tiles.
 */
export function heightPixel(index: HeightIndex, [lat, lon]: [number, number], size = TILE_SIZE): HeightPixel | null {
  const areas = finestFirst(index);
  const zooms = [...new Set(areas.flatMap((a) => Object.keys(a.tiles).map(Number)))].sort((a, b) => b - a);
  const r = (lat * Math.PI) / 180;
  for (const z of zooms) {
    const n = 2 ** z * size;
    const gx = ((lon + 180) / 360) * n;
    const gy = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
    const at = { z, x: Math.floor(gx / size), y: Math.floor(gy / size) };
    const area = areas.find((a) => holds(a, at));
    if (area) return { tile: { area: area.name, ...at }, x: Math.floor(gx) - at.x * size, y: Math.floor(gy) - at.y * size };
  }
  return null;
}

/**
 * The height in metres the bundle gives at `at`, read from the one pixel
 * `heightPixel` names; null where it has no tile, or `read` (a tile's
 * heights, row by row) cannot give it. As the tiles hold it: 0 for the sea.
 */
export async function readHeight(
  index: HeightIndex,
  at: [number, number],
  read: (t: AreaTile) => Promise<Float32Array | null>,
  size = TILE_SIZE,
): Promise<number | null> {
  const p = heightPixel(index, at, size);
  if (!p) return null;
  const heights = await read(p.tile);
  return heights ? heights[p.y * size + p.x] : null;
}
