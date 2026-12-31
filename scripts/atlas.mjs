#!/usr/bin/env node
// Builds the Map's bundled atlas (ADR 0030, PLAN §44) into public/atlas/:
//
//   heights/{area}/{z}/{x}/{y}.webp
//       terrain heights, as Terrarium pictures in lossless WebP (256 px, RGB:
//       a pixel holds (r·256 + g + b/256) − 32768 metres; written by
//       `atlas-heights.mjs`, read back by `src/lib/heights.ts`), each area
//       under its own name (AREAS): every Place of the built-in list,
//       Tarshish and Spain to India, at zooms 3–6; the Bible's lands at
//       zooms 7–8, in whole metres, from Mapzen's Terrain Tiles (AWS Open
//       Data: SRTM, GMTED2010, ETOPO1). Close up, Israel with the Jordan
//       valley at zooms 8–12 and fourteen places outside it (PLACES) at
//       zoom 12, in half metres, from Copernicus GLO-30 (AWS Open Data),
//       resampled to the Map's pixels (`copernicusTile`), and Mapzen's where
//       Copernicus has no square. The sea floor is flat at 0.
//       The app draws relief, height colours and contours from them.
//   atlas.json
//       land, lakes and rivers as [lon, lat] rings and lines, and `heights`,
//       the index of the tiles above (`heights.areas`: each one's zooms,
//       bounds and, by zoom, its tile range [x0, y0, x1, y1]). Land and rivers are Natural Earth's
//       (public domain). Lakes are Natural Earth's too, except:
//         - the Sea of Galilee and the Dead Sea are drawn from the heights, as
//           the connected land below their level; the Dead Sea is its deep
//           northern basin alone (its south is salt ponds today, behind a sill
//           at about 402 m below the sea);
//         - the coast of Israel is the heights' zero line;
//         - the Caspian Sea, a hole in Natural Earth's land, is water;
//         - reservoirs (Lake Nasser, Lake Assad, …) are left out, and the
//           rivers through them kept; no lake centre line is drawn over a lake.
//       Made ready for the Map's sea (`atlas-sea.mjs`), so the app only wraps
//       them: every land ring runs clockwise with no self-crossing, and the
//       first `seaHoles` of them are the holes the sea is drawn with (the
//       rest, islands, are drawn over it); a lake is a polygon, its shore
//       counter-clockwise and the land inside it (the Caspian's islands) its
//       holes.
//
//   NODE_USE_ENV_PROXY=1 node scripts/atlas.mjs   download (cached in target/atlas-cache) and build
//
// Needs network on first run only (about 2 GB, mostly Copernicus's squares);
// everything is cached. Takes a few minutes and about 2 GB of memory. The output is
// deterministic and committed, so neither the app build nor CI runs this.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fromArrayBuffer } from "geotiff";
import { PNG } from "pngjs";
import { heightsWebp } from "./atlas-heights.mjs";
import { lakesWithIslands, landForSea } from "./atlas-sea.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "public", "atlas");
const cache = path.join(root, "target", "atlas-cache");

/**
 * The areas with heights, from far to close. Each is written under its own
 * name, so two may hold the same zoom: there the app draws and reads the
 * finest, the one with the closest zooms (`src/lib/heightTiles.ts`), eased
 * into the coarser ground around it inside its bounds. Past an area's zooms
 * the app enlarges the nearest coarser tile.
 *   wide   every Place of `crates/engine/data/gazetteer.tsv`, Tarshish
 *          (−6.9°) to India (67.4°), Punt (11.6° N) to Scythia (44.9° N),
 *          with a margin the relief can fade out in; zooms 3–6, whole metres.
 *   core   the Bible's lands, Rome to Persepolis, Thebes to the Black Sea:
 *          zooms 7–8, whole metres. Zoom 9 would add about 50 MB.
 *   close  Israel with the Jordan valley, the coast to the plateau east of
 *          the Jordan, Kadesh-barnea and the Arava's north to Mount Hermon:
 *          zooms 8–12 from Copernicus, half metres.
 *   PLACES fourteen places outside it, about 40 km across: zoom 12 from
 *          Copernicus, half metres. Their zooms 9–11 would add 11.3 MB and
 *          take the bundle past its 92 MB; below 12 the app enlarges core's.
 * `source` is where an area's heights come from: Mapzen's Terrain Tiles, or
 * Copernicus GLO-30 (filled from Mapzen where it has no square).
 */
const WIDE = { name: "wide", west: -10, east: 70, south: 10, north: 48, minZoom: 3, maxZoom: 6, step: 1, source: "mapzen" };
const CORE = { name: "core", west: 12, east: 54, south: 22, north: 42, minZoom: 7, maxZoom: 8, step: 1, source: "mapzen" };
const CLOSE = { name: "close", west: 34, east: 36, south: 30, north: 33.5, minZoom: 8, maxZoom: 12, step: 0.5, source: "copernicus" };
/**
 * The shores are drawn from Mapzen's zoom 11 heights over the close-up area,
 * in quarter metres, as before Copernicus: it was flown years later, when the
 * Dead Sea was lower, and would move the shore.
 */
const SHORES = { west: CLOSE.west, east: CLOSE.east, south: CLOSE.south, north: CLOSE.north, step: 0.25, zoom: 11 };
/**
 * The fourteen places outside Israel with close-up heights: each area's name
 * and the built-in Places (gazetteer names) or [lat, lon] points it centres
 * on. Two Places share one area where they lie close together.
 */
const GIZA = [29.9792, 31.1342]; // the pyramids; no Place of the built-in list
const PLACES = [
  ["damascus", ["Damascus"]],
  ["antioch-syria", ["Antioch 1"]],
  ["antioch-pisidia", ["Antioch 2"]],
  ["ephesus", ["Ephesus"]],
  ["corinth", ["Corinth"]],
  ["athens", ["Athens"]],
  ["philippi", ["Philippi"]],
  ["thessalonica", ["Thessalonica", "Berea"]],
  ["rome", ["Rome"]],
  ["babylon", ["Babylon 1"]],
  ["nineveh", ["Nineveh"]],
  ["sinai", ["Mount Sinai"]],
  ["memphis", ["Memphis", GIZA]],
  ["rameses", ["Rameses"]],
];
/** How far a place's area reaches past its Places, in km: about 40 km across. */
const PLACE_REACH = 20;

/** The close-up areas of PLACES, from the built-in Places' coordinates. */
function placeAreas() {
  const gazetteer = new Map(
    fs
      .readFileSync(path.join(root, "crates", "engine", "data", "gazetteer.tsv"), "utf8")
      .split("\n")
      .filter((l) => l && !l.startsWith("#"))
      .map((l) => l.split("\t"))
      .map(([, name, lat, lon]) => [name, [Number(lat), Number(lon)]]),
  );
  return PLACES.map(([name, at]) => {
    const pts = at.map((p) => {
      if (typeof p !== "string") return p;
      const ll = gazetteer.get(p);
      if (!ll || !ll.every(Number.isFinite)) throw new Error(`no built-in Place ${p} with coordinates`);
      return ll;
    });
    const lats = pts.map((p) => p[0]);
    const lons = pts.map((p) => p[1]);
    const dLat = PLACE_REACH / 111.32;
    const dLon = PLACE_REACH / (111.32 * Math.cos((((Math.min(...lats) + Math.max(...lats)) / 2) * Math.PI) / 180));
    const out = (v, up) => (up ? Math.ceil(v * 100) : Math.floor(v * 100)) / 100;
    return {
      name,
      west: out(Math.min(...lons) - dLon, false),
      east: out(Math.max(...lons) + dLon, true),
      south: out(Math.min(...lats) - dLat, false),
      north: out(Math.max(...lats) + dLat, true),
      minZoom: 12,
      maxZoom: 12,
      step: 0.5,
      source: "copernicus",
    };
  });
}
const AREAS = [WIDE, CORE, CLOSE, ...placeAreas()];
/** Where the coast is the heights' zero line: Israel's, Rafah to Tyre. Its west edge is sea, its east edge land. */
const COAST = { west: 34, east: 35.4, south: 31.3, north: 33.3 };

const TILE = 256;
const TERRAIN = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium";
const COPERNICUS = "https://copernicus-dem-30m.s3.amazonaws.com";
const NE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson";

// ------------------------------------------------------------------ fetching

/** A download, cached; with `missingOk`, null where the server has no such file (404), remembered too. */
async function cached(url, file, { missingOk = false } = {}) {
  const p = path.join(cache, file);
  if (fs.existsSync(p)) return fs.readFileSync(p);
  if (missingOk && fs.existsSync(`${p}.missing`)) return null;
  fs.mkdirSync(path.dirname(p), { recursive: true });
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url);
      if (missingOk && res.status === 404) {
        fs.writeFileSync(`${p}.missing`, "");
        return null;
      }
      if (!res.ok) throw new Error(`${url}: ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      // Whole or not at all: an interrupted run leaves no truncated file to be read as cached.
      fs.writeFileSync(`${p}.part`, buf);
      fs.renameSync(`${p}.part`, p);
      return buf;
    } catch (e) {
      if (attempt >= 4) throw e;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    }
  }
}

async function pool(items, n, fn) {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (queue.length) await fn(queue.shift());
    }),
  );
}

// ---------------------------------------------------------------- projection

const lon2x = (lon, z) => ((lon + 180) / 360) * 2 ** z;
const lat2y = (lat, z) => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z;
};
const x2lon = (x, z) => (x / 2 ** z) * 360 - 180;
const y2lat = (y, z) => {
  const n = Math.PI - (2 * Math.PI * y) / 2 ** z;
  return (180 / Math.PI) * Math.atan(Math.sinh(n));
};

/** The tiles covering a box at zoom z, inclusive. */
function tileRange(b, z) {
  return {
    x0: Math.floor(lon2x(b.west, z)),
    x1: Math.floor(lon2x(b.east, z)),
    y0: Math.floor(lat2y(b.north, z)),
    y1: Math.floor(lat2y(b.south, z)),
  };
}

// ------------------------------------------------------------------ heights

/** A Terrain Tile's heights in metres, as Mapzen stores them (1/256 m). */
async function terrainTile(z, x, y) {
  const png = PNG.sync.read(await cached(`${TERRAIN}/${z}/${x}/${y}.png`, `terrarium/${z}/${x}/${y}.png`));
  const d = png.data;
  const h = new Float64Array(TILE * TILE);
  for (let i = 0; i < TILE * TILE; i++) h[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
  return h;
}

// --------------------------------------------------------------- Copernicus

/** The zoom Copernicus's heights are sampled at; coarser zooms average them. */
const COPERNICUS_ZOOM = 12;

/** The name of the Copernicus GLO-30 square whose south-west corner is at whole degrees lat, lon. */
function squareName(lat, lon) {
  const ns = `${lat < 0 ? "S" : "N"}${String(Math.abs(lat)).padStart(2, "0")}`;
  const ew = `${lon < 0 ? "W" : "E"}${String(Math.abs(lon)).padStart(3, "0")}`;
  return `Copernicus_DSM_COG_10_${ns}_00_${ew}_00_DEM`;
}

/**
 * The loaded squares, by (lat + 90) · 360 + lon + 180 of their south-west
 * corner: { w, data }, w points a row, 3600 rows north to south, a point at
 * every whole arc-second from the north-west corner (the files say
 * PixelIsPoint), in metres. Absent: not loaded, or no square (the sea).
 */
const squares = new Array(180 * 360).fill(null);
const squareAt = (lat, lon) => (lat + 90) * 360 + lon + 180;

/** Load the squares an area's heights read: those its bounds reach, and a quarter degree past. */
async function loadSquares(area) {
  const m = 0.25;
  const jobs = [];
  for (let lat = Math.floor(area.south - m); lat <= Math.floor(area.north + m); lat++)
    for (let lon = Math.floor(area.west - m); lon <= Math.floor(area.east + m); lon++) jobs.push([lat, lon]);
  let missing = 0;
  await pool(jobs, 4, async ([lat, lon]) => {
    const name = squareName(lat, lon);
    const buf = await cached(`${COPERNICUS}/${name}/${name}.tif`, `copernicus/${name}.tif`, { missingOk: true });
    if (!buf) return void missing++;
    const im = await (await fromArrayBuffer(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength))).getImage();
    const [ox, oy] = im.getOrigin();
    const w = im.getWidth();
    if (ox !== lon || oy !== lat + 1 || im.getHeight() !== 3600 || im.getGeoKeys().GTRasterTypeGeoKey !== 2)
      throw new Error(`${name}: expected 3600 rows of points from ${lon}, ${lat + 1}, has ${w}×${im.getHeight()} from ${ox}, ${oy}`);
    const [data] = await im.readRasters();
    squares[squareAt(lat, lon)] = { w, data };
  });
  console.log(`${area.name}: ${jobs.length - missing} Copernicus squares, ${missing} absent (sea)`);
}

const unloadSquares = () => squares.fill(null);

/** One Copernicus point, by global row (arc-seconds south of 90° N) and longitude: NaN where no square is loaded. */
function rowPoint(r, lon) {
  const lat = 89 - Math.floor(r / 3600);
  const L = Math.floor(lon);
  const sq = squares[squareAt(lat, L)];
  if (!sq) return NaN;
  const c = (lon - L) * sq.w;
  const c0 = Math.floor(c);
  const row = (r % 3600) * sq.w;
  const a = sq.data[row + c0];
  let b;
  if (c0 + 1 < sq.w) b = sq.data[row + c0 + 1];
  else {
    const next = squares[squareAt(lat, L + 1)];
    b = next ? next.data[(r % 3600) * next.w] : NaN;
  }
  return a + (b - a) * (c - c0);
}

/**
 * Copernicus's heights for tile z/x/y, in metres: sampled at the centre of
 * every zoom 12 pixel, bilinearly between its points (about 31 m apart; a
 * zoom 12 pixel is 26 to 34 m across here), and averaged over the zoom 12
 * pixels a coarser pixel holds, so no zoom aliases the ground. A pixel any
 * of whose samples falls outside the loaded squares is taken from Mapzen's
 * tile at the same zoom instead, so no tile has holes.
 */
async function copernicusTile(z, x, y) {
  const s = 2 ** (COPERNICUS_ZOOM - z);
  const n = TILE * s;
  const lons = new Float64Array(n);
  for (let i = 0; i < n; i++) lons[i] = x2lon(x * s + (i + 0.5) / TILE, COPERNICUS_ZOOM);
  const h = new Float64Array(TILE * TILE);
  let holes = 0;
  const sum = new Float64Array(TILE);
  for (let py = 0; py < TILE; py++) {
    sum.fill(0);
    for (let b = 0; b < s; b++) {
      const lat = y2lat(y * s + (py * s + b + 0.5) / TILE, COPERNICUS_ZOOM);
      const R = (90 - lat) * 3600;
      const r0 = Math.floor(R);
      const t = R - r0;
      for (let i = 0; i < n; i++) {
        const top = rowPoint(r0, lons[i]);
        sum[(i / s) | 0] += top + (rowPoint(r0 + 1, lons[i]) - top) * t;
      }
    }
    for (let px = 0; px < TILE; px++) {
      h[py * TILE + px] = sum[px] / (s * s);
      if (Number.isNaN(h[py * TILE + px])) holes++;
    }
  }
  if (holes) {
    const fill = await terrainTile(z, x, y);
    for (let i = 0; i < h.length; i++) if (Number.isNaN(h[i])) h[i] = fill[i];
  }
  return h;
}

const roundTo = (h, step) => h.map((v) => Math.round(v / step) * step);

/** Mapzen's heights over a box at zoom z, rounded to `step`, as one mosaic: the shores are drawn from them. */
async function mosaicOf(area, z) {
  const r = tileRange(area, z);
  const W = (r.x1 - r.x0 + 1) * TILE;
  const H = (r.y1 - r.y0 + 1) * TILE;
  const h = new Float64Array(W * H);
  const jobs = [];
  for (let x = r.x0; x <= r.x1; x++) for (let y = r.y0; y <= r.y1; y++) jobs.push([x, y]);
  await pool(jobs, 8, async ([x, y]) => {
    const t = roundTo(await terrainTile(z, x, y), area.step);
    for (let py = 0; py < TILE; py++) h.set(t.subarray(py * TILE, (py + 1) * TILE), ((y - r.y0) * TILE + py) * W + (x - r.x0) * TILE);
  });
  return { h, W, H, z, tx0: r.x0, ty0: r.y0 };
}

/** How many pixels past the land's shape heights are kept, so the land's edge has its slopes. */
const SHORE = 3;

/**
 * Which pixels of tile z/x/y are land, or within SHORE pixels of it: an
 * even-odd scanline fill of the land rings (which never overlap), widened.
 */
function landMask(z, x, y, land) {
  const N = TILE + 2 * SHORE;
  const lo = (v) => v * TILE - SHORE;
  const west = x2lon(x - SHORE / TILE, z), east = x2lon(x + 1 + SHORE / TILE, z);
  const north = y2lat(y - SHORE / TILE, z), south = y2lat(y + 1 + SHORE / TILE, z);
  const rows = Array.from({ length: N }, () => []);
  for (const { ring, b } of land) {
    if (b.east < west || b.west > east || b.north < south || b.south > north) continue;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const ay = lat2y(ring[j][1], z) * TILE - lo(y), by = lat2y(ring[i][1], z) * TILE - lo(y);
      if (ay === by) continue;
      const ax = lon2x(ring[j][0], z) * TILE - lo(x), bx = lon2x(ring[i][0], z) * TILE - lo(x);
      const r0 = Math.max(0, Math.ceil(Math.min(ay, by) - 0.5));
      const r1 = Math.min(N - 1, Math.floor(Math.max(ay, by) - 0.5));
      for (let row = r0; row <= r1; row++) rows[row].push(ax + ((row + 0.5 - ay) * (bx - ax)) / (by - ay));
    }
  }
  const m = new Uint8Array(N * N);
  rows.forEach((xs, row) => {
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const from = Math.max(0, Math.ceil(xs[k] - 0.5));
      const to = Math.min(N - 1, Math.floor(xs[k + 1] - 0.5));
      for (let c = from; c <= to; c++) m[row * N + c] = 1;
    }
  });
  // Widen by SHORE pixels, rows then columns, and keep the tile's own square.
  const across = new Uint8Array(N * N);
  for (let r = 0; r < N; r++)
    for (let c = 0; c < N; c++) {
      let v = 0;
      for (let d = -SHORE; d <= SHORE && !v; d++) v = m[r * N + Math.min(N - 1, Math.max(0, c + d))];
      across[r * N + c] = v;
    }
  const mask = new Uint8Array(TILE * TILE);
  for (let r = 0; r < TILE; r++)
    for (let c = 0; c < TILE; c++) {
      let v = 0;
      for (let d = -SHORE; d <= SHORE && !v; d++) v = across[(r + SHORE + d) * N + c + SHORE];
      mask[r * TILE + c] = v;
    }
  return mask;
}

/**
 * Write an area's height tiles, rounded to its step, with the sea floor flat
 * at 0: below 0 and off the land's shape (widened by SHORE). The sea is drawn
 * over it, and a flat sea packs to nothing; land Natural Earth's coarser
 * coasts miss keeps its heights, and land below the sea inside the shape
 * (the Jordan valley, the Caspian) keeps its own. Returns its index entry and
 * its size in bytes.
 */
async function writeHeights(area, landRings) {
  const land = landRings.map((ring) => ({ ring, b: bounds(ring) }));
  const tiles = {};
  let total = 0;
  let count = 0;
  if (area.source === "copernicus") await loadSquares(area);
  for (let z = area.minZoom; z <= area.maxZoom; z++) {
    const r = tileRange(area, z);
    tiles[z] = [r.x0, r.y0, r.x1, r.y1];
    const jobs = [];
    for (let x = r.x0; x <= r.x1; x++) for (let y = r.y0; y <= r.y1; y++) jobs.push([x, y]);
    let bytes = 0;
    await pool(jobs, 8, async ([x, y]) => {
      const h = roundTo(await (area.source === "copernicus" ? copernicusTile : terrainTile)(z, x, y), area.step);
      const mask = landMask(z, x, y, land);
      for (let i = 0; i < h.length; i++) if (!mask[i] && h[i] < 0) h[i] = 0;
      const buf = await heightsWebp(h);
      const p = path.join(out, "heights", area.name, String(z), String(x), `${y}.webp`);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, buf);
      bytes += buf.length;
    });
    console.log(`${area.name} z${z}: ${jobs.length} tiles, ${(bytes / 1e6).toFixed(2)} MB`);
    total += bytes;
    count += jobs.length;
  }
  if (area.source === "copernicus") unloadSquares();
  return {
    index: { minZoom: area.minZoom, maxZoom: area.maxZoom, step: area.step, bounds: [area.west, area.south, area.east, area.north], tiles },
    bytes: total,
    count,
  };
}

// ------------------------------------------------------------------ shapes

/** Clip a ring to the bbox (Sutherland–Hodgman), so a continent-sized ring stays small. */
function clipRing(ring, b) {
  const edges = [(p) => p[0] >= b.west, (p) => p[0] <= b.east, (p) => p[1] >= b.south, (p) => p[1] <= b.north];
  const cut = [
    (a, c) => [b.west, a[1] + ((c[1] - a[1]) * (b.west - a[0])) / (c[0] - a[0])],
    (a, c) => [b.east, a[1] + ((c[1] - a[1]) * (b.east - a[0])) / (c[0] - a[0])],
    (a, c) => [a[0] + ((c[0] - a[0]) * (b.south - a[1])) / (c[1] - a[1]), b.south],
    (a, c) => [a[0] + ((c[0] - a[0]) * (b.north - a[1])) / (c[1] - a[1]), b.north],
  ];
  let pts = ring;
  for (let e = 0; e < 4; e++) {
    const isIn = edges[e];
    const next = [];
    for (let i = 0; i < pts.length; i++) {
      const cur = pts[i];
      const prev = pts[(i + pts.length - 1) % pts.length];
      if (isIn(cur)) {
        if (!isIn(prev)) next.push(cut[e](prev, cur));
        next.push(cur);
      } else if (isIn(prev)) next.push(cut[e](prev, cur));
    }
    pts = next;
    if (!pts.length) break;
  }
  return pts;
}

/** Douglas–Peucker, in degrees. */
function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = pts[a];
    const [bx, by] = pts[b];
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    let far = -1;
    let best = tol;
    for (let i = a + 1; i < b; i++) {
      // A closed ring starts and ends on one point: measure from that point.
      const d =
        len < 1e-12
          ? Math.hypot(pts[i][0] - ax, pts[i][1] - ay)
          : Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / len;
      if (d > best) {
        best = d;
        far = i;
      }
    }
    if (far >= 0) {
      keep[far] = 1;
      stack.push([a, far], [far, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/** Whether a point lies in a box widened by `margin` degrees. */
const within = (b, margin = 0) => (p) =>
  p[0] >= b.west - margin && p[0] <= b.east + margin && p[1] >= b.south - margin && p[1] <= b.north + margin;

/**
 * Simplify finely inside the wide area and coarsely outside it, where the
 * land is only there so no view ends in a straight edge. The ring is cut into
 * runs of points inside and outside, each simplified on its own.
 */
function simplifyIn(ring, tol) {
  const isIn = within(WIDE, 3);
  const res = [];
  let run = [ring[0]];
  for (let i = 1; i < ring.length; i++) {
    if (isIn(ring[i]) !== isIn(run[run.length - 1]) || i === ring.length - 1) {
      run.push(ring[i]);
      const s = simplify(run, isIn(run[0]) ? tol : tol * 8);
      res.push(...(res.length ? s.slice(1) : s));
      run = [ring[i]];
    } else run.push(ring[i]);
  }
  return res;
}

const round4 = (p) => [Math.round(p[0] * 1e4) / 1e4, Math.round(p[1] * 1e4) / 1e4];
/** Shores drawn from the heights are rounded finer (about a metre): the Map zooms in to 15. */
const round5 = (p) => [Math.round(p[0] * 1e5) / 1e5, Math.round(p[1] * 1e5) / 1e5];

function polygons(geom) {
  if (geom.type === "Polygon") return [geom.coordinates];
  if (geom.type === "MultiPolygon") return geom.coordinates;
  return [];
}

function lines(geom) {
  if (geom.type === "LineString") return [geom.coordinates];
  if (geom.type === "MultiLineString") return geom.coordinates;
  return [];
}

/** Planar area in square degrees, unsigned. */
function area(r) {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]);
  return Math.abs(a / 2);
}

/** A ring's area on the Earth in km² (the spherical excess on WGS84's radius, as turf measures it). */
function areaKm2(ring) {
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

function pointInRing([x, y], ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

function bounds(ring) {
  let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
  for (const [x, y] of ring) {
    if (x < west) west = x;
    if (x > east) east = x;
    if (y < south) south = y;
    if (y > north) north = y;
  }
  return { west, south, east, north };
}

/** Points every `step` along a polyline (pixel coordinates); a closed one comes back round to its start. */
function resample(pts, step, closed) {
  const p = closed ? [...pts, pts[0]] : pts;
  const res = [p[0]];
  let carry = 0;
  for (let i = 0; i + 1 < p.length; i++) {
    const [ax, ay] = p[i];
    const [bx, by] = p[i + 1];
    const len = Math.hypot(bx - ax, by - ay);
    let t = step - carry;
    for (; t <= len; t += step) res.push([ax + ((bx - ax) * t) / len, ay + ((by - ay) * t) / len]);
    carry = len - (t - step);
  }
  if (closed) res.pop();
  else res.push(p[p.length - 1]);
  return res;
}

/**
 * Smooth a traced line: resampled every half pixel, then averaged over ±2
 * pixels three times (close to a Gaussian of 2 pixels, about 130 m close up),
 * which rounds off the pixel steps and a harbour's breakwater but keeps a
 * cape. An open line keeps its ends.
 */
function smoothLine(pts, closed) {
  let p = resample(pts, 0.5, closed);
  const k = 4;
  const n = p.length;
  for (let pass = 0; pass < 3; pass++) {
    const next = new Array(n);
    for (let i = 0; i < n; i++) {
      if (!closed && (i < k || i >= n - k)) {
        next[i] = p[i];
        continue;
      }
      let x = 0, y = 0;
      for (let d = -k; d <= k; d++) {
        const q = p[(i + d + n) % n];
        x += q[0];
        y += q[1];
      }
      next[i] = [x / (2 * k + 1), y / (2 * k + 1)];
    }
    p = next;
  }
  return p;
}

// ------------------------------------------------------- shores from heights

/**
 * Marching squares over a W×H field sampled at pixel centres: the lines where
 * it crosses 0, positive inside. Returns polylines in pixel coordinates,
 * open ones (ending on the field's edge) first; a closed one repeats no point.
 */
function contours(v, W, H) {
  // An edge crossing's key: horizontal edges (x,y)–(x+1,y) are even, vertical (x,y)–(x,y+1) odd.
  const hk = (x, y) => 2 * (y * W + x);
  const vk = (x, y) => 2 * (y * W + x) + 1;
  const point = (key) => {
    const i = key >> 1;
    const x = i % W;
    const y = (i - x) / W;
    const a = v[i];
    const b = key & 1 ? v[i + W] : v[i + 1];
    const t = a / (a - b);
    return key & 1 ? [x, y + t] : [x + t, y];
  };
  const links = new Map();
  const link = (a, b) => {
    for (const [p, q] of [[a, b], [b, a]]) {
      const l = links.get(p);
      if (l) l.push(q);
      else links.set(p, [q]);
    }
  };
  for (let y = 0; y + 1 < H; y++)
    for (let x = 0; x + 1 < W; x++) {
      const va = v[y * W + x], vb = v[y * W + x + 1], vc = v[(y + 1) * W + x + 1], vd = v[(y + 1) * W + x];
      const code = (va > 0 ? 8 : 0) | (vb > 0 ? 4 : 0) | (vc > 0 ? 2 : 0) | (vd > 0 ? 1 : 0);
      if (code === 0 || code === 15) continue;
      const T = hk(x, y), R = vk(x + 1, y), B = hk(x, y + 1), L = vk(x, y);
      const centre = va + vb + vc + vd > 0;
      switch (code) {
        case 8: case 7: link(T, L); break;
        case 4: case 11: link(T, R); break;
        case 2: case 13: link(R, B); break;
        case 1: case 14: link(B, L); break;
        case 12: case 3: link(L, R); break;
        case 6: case 9: link(T, B); break;
        case 10: // the top-left and bottom-right corners inside
          if (centre) { link(T, R); link(B, L); } else { link(T, L); link(R, B); }
          break;
        case 5: // the top-right and bottom-left corners inside
          if (centre) { link(T, L); link(R, B); } else { link(T, R); link(B, L); }
          break;
      }
    }
  const seen = new Set();
  const walk = (start) => {
    const keys = [start];
    seen.add(start);
    for (let cur = start; ; ) {
      const next = links.get(cur).find((k) => !seen.has(k));
      if (next === undefined) break;
      seen.add(next);
      keys.push(next);
      cur = next;
    }
    return keys.map(point);
  };
  const res = [];
  // Sorted keys, so the output does not depend on the Map's insertion order.
  const keys = [...links.keys()].sort((a, b) => a - b);
  for (const k of keys) if (!seen.has(k) && links.get(k).length === 1) res.push({ closed: false, pts: walk(k) });
  for (const k of keys) if (!seen.has(k)) res.push({ closed: true, pts: walk(k) });
  return res;
}

/** Pixel [x, y] of a mosaic → [lon, lat]. */
const toLonLat = (m) => ([x, y]) => [x2lon(m.tx0 + (x + 0.5) / TILE, m.z), y2lat(m.ty0 + (y + 0.5) / TILE, m.z)];
/** [lon, lat] → the mosaic pixel holding it. */
const toPixel = (m, lon, lat) => [Math.floor((lon2x(lon, m.z) - m.tx0) * TILE), Math.floor((lat2y(lat, m.z) - m.ty0) * TILE)];

/** The pixels connected (4-neighbours) to `seeds` whose height passes `test`, within a pixel window. */
function flood(m, seeds, test, win = { x0: 0, y0: 0, x1: m.W - 1, y1: m.H - 1 }) {
  const mask = new Uint8Array(m.W * m.H);
  const stack = [];
  for (const [x, y] of seeds) {
    const i = y * m.W + x;
    if (test(m.h[i]) && !mask[i]) {
      mask[i] = 1;
      stack.push(i);
    }
  }
  while (stack.length) {
    const i = stack.pop();
    const x = i % m.W;
    const y = (i - x) / m.W;
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (nx < win.x0 || ny < win.y0 || nx > win.x1 || ny > win.y1) continue;
      const j = ny * m.W + nx;
      if (!mask[j] && test(m.h[j])) {
        mask[j] = 1;
        stack.push(j);
      }
    }
  }
  return mask;
}

/** The median height in a (2r+1)² window around a point: a lake's surface, flat in the data. */
function surface(m, lon, lat, r = 6) {
  const [cx, cy] = toPixel(m, lon, lat);
  const vals = [];
  for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) vals.push(m.h[y * m.W + x]);
  vals.sort((a, b) => a - b);
  return vals[vals.length >> 1];
}

/** Smooth a traced shore (pixel coordinates) and simplify it to about 15 m, as [lon, lat]. */
function smoothShore(pts, m, closed) {
  const ll = smoothLine(pts, closed).map(toLonLat(m));
  const s = closed ? simplify([...ll, ll[0]], 0.00015) : simplify(ll, 0.00015);
  return s.map(round5);
}

/**
 * A lake from the heights: the land at or below `level` connected to the
 * lake's centre, its shore where the heights cross the level.
 */
function lakeFromHeights(m, name, [lon, lat], level) {
  const mask = flood(m, [toPixel(m, lon, lat)], (h) => h <= level);
  const field = new Float64Array(m.W * m.H);
  // Inside the lake, how far below the level; outside, how far above (never 0,
  // so that no pixel lies on the line).
  for (let i = 0; i < field.length; i++) field[i] = mask[i] ? Math.max(level - m.h[i], 0.01) : Math.min(level - m.h[i], -0.01);
  // The shore is the longest ring; any other would be an island's.
  const rings = contours(field, m.W, m.H).filter((c) => c.closed);
  rings.sort((a, b) => b.pts.length - a.pts.length);
  const ring = smoothShore(rings[0].pts, m, true);
  const km2 = areaKm2(ring);
  const b = bounds(ring);
  console.log(`${name}: level ${level} m, ${km2.toFixed(1)} km², ${ring.length} points, ${b.south.toFixed(3)}–${b.north.toFixed(3)}° N`);
  return { ring, km2, bounds: b };
}

/** The coast of Israel: the heights' zero line across COAST, from its south edge to its north, as [lon, lat]. */
function coastFromHeights(m) {
  const [x0, y1] = toPixel(m, COAST.west, COAST.south);
  const [x1, y0] = toPixel(m, COAST.east, COAST.north);
  const win = { x0, y0, x1, y1 };
  // The sea: at or below 0 and connected to the box's west edge, so land
  // below the sea inland, a pond, stays land.
  const seeds = [];
  for (let y = y0; y <= y1; y++) seeds.push([x0, y]);
  const sea = flood(m, seeds, (h) => h <= 0, win);
  const W = x1 - x0 + 1;
  const H = y1 - y0 + 1;
  const field = new Float64Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y + y0) * m.W + x + x0;
      field[y * W + x] = sea[i] ? Math.min(m.h[i], -0.01) : Math.max(m.h[i], 0.01);
    }
  const open = contours(field, W, H).filter((c) => !c.closed);
  open.sort((a, b) => b.pts.length - a.pts.length);
  const ll = smoothShore(open[0].pts.map(([x, y]) => [x + x0, y + y0]), m, false);
  if (ll[0][1] > ll[ll.length - 1][1]) ll.reverse();
  const [s, n] = [ll[0], ll[ll.length - 1]];
  if (Math.abs(s[1] - COAST.south) > 0.01 || Math.abs(n[1] - COAST.north) > 0.01)
    throw new Error(`the coast's zero line should cross the box from south to north, runs ${s} → ${n}`);
  console.log(`coast of Israel: ${ll.length} points, ${s} → ${n}`);
  return ll;
}

/**
 * Replace the part of `ring` inside COAST by `coast` (south to north). The
 * ring must cross the box once, in at one edge and out at the other.
 */
function spliceCoast(ring, coast) {
  const isIn = within(COAST);
  const n = ring.length;
  // Start the ring outside the box, so the run inside it does not wrap round.
  const start = ring.findIndex((p) => !isIn(p));
  const r = [...ring.slice(start), ...ring.slice(0, start)];
  const runs = [];
  for (let i = 1; i < n; i++) if (isIn(r[i]) && !isIn(r[i - 1])) runs.push(i);
  if (runs.length !== 1) throw new Error(`the land ring should cross the coast box once, crosses it ${runs.length} times`);
  const a = runs[0];
  let b = a;
  while (isIn(r[b + 1])) b++;
  // Walk the new coast the way the old one ran, so the land stays on the ring's same side.
  const fromSouth = Math.abs(r[a - 1][1] - COAST.south) < Math.abs(r[a - 1][1] - COAST.north);
  return [...r.slice(0, a), ...(fromSouth ? coast : [...coast].reverse()), ...r.slice(b + 1)];
}

// ------------------------------------------------------------------ vectors

const read = async (name) => JSON.parse((await cached(`${NE}/${name}.geojson`, `${name}.geojson`)).toString("utf8"));

/** Natural Earth's lakes that are drawn from the heights instead. */
const FROM_HEIGHTS = new Set(["Sea of Galilee", "Dead Sea"]);

async function vectors(close) {
  // Land runs well past the wide area, so no view ends in a straight
  // coastline; lakes only matter inside it.
  const wideLand = { west: -30, east: 110, south: -40, north: 72 };
  const pad = { west: WIDE.west - 2, east: WIDE.east + 2, south: WIDE.south - 2, north: WIDE.north + 2 };
  const isWide = within(WIDE);
  const coast = coastFromHeights(close);

  const land = [];
  const seas = [];
  for (const f of (await read("ne_10m_land")).features)
    for (const [outer, ...holes] of polygons(f.geometry)) {
      const clipped = clipRing(outer, wideLand);
      if (clipped.length < 4) continue;
      let r = simplifyIn(clipped, 0.01).map(round4);
      if (r.some(within(COAST))) r = spliceCoast(r, coast);
      if (r.length >= 4 && area(r) >= 0.0004) land.push(r);
      // A hole in the land is water: the Caspian Sea.
      for (const h of holes) if (h.some(isWide)) seas.push(simplify(h, 0.005).map(round4));
    }

  const lakes = [];
  for (const f of (await read("ne_10m_lakes")).features) {
    if (f.properties.featurecla === "Reservoir" || FROM_HEIGHTS.has(f.properties.name)) continue;
    for (const [outer] of polygons(f.geometry)) {
      const r = clipRing(outer, pad);
      if (r.length < 4) continue;
      const s = simplifyIn(r, 0.005).map(round4);
      if (s.length >= 4 && area(s) >= 0.0004) lakes.push(s);
    }
  }
  // A lake's level is 2 m over the flat surface the data recorded (SRTM,
  // February 2000, a low year): the Sea of Galilee's usual level, about
  // −211 m, which gives its 166 km²; the Dead Sea at −410 m stays under the
  // sill (−402 m) that would let it into its southern basin.
  const at = (p) => surface(close, ...p) + 2;
  const galileeAt = [35.585, 32.83];
  const deadSeaAt = [35.5, 31.55];
  const galilee = lakeFromHeights(close, "Sea of Galilee", galileeAt, at(galileeAt));
  const deadSea = lakeFromHeights(close, "Dead Sea", deadSeaAt, at(deadSeaAt));
  // The check the Map's shores rest on (`atlasShores.test.ts` checks the committed output too).
  if (galilee.km2 < 160 || galilee.km2 > 172) throw new Error(`the Sea of Galilee should be about 166 km², is ${galilee.km2}`);
  // The deep northern basin ends at the Lisan peninsula, near 31.2° N; the salt ponds lie south of it.
  if (deadSea.bounds.south < 31.1) throw new Error(`the Dead Sea reaches into its southern basin (${deadSea.bounds.south}° N)`);
  const water = [...seas, ...lakes, galilee.ring, deadSea.ring];

  // Rivers worth drawing at this scale: Natural Earth ranks them 0 (biggest)
  // up. A lake centre line runs on through a reservoir, which is not drawn;
  // every line is cut at the shore of a lake that is, so none is drawn over it.
  const boxes = water.map(bounds);
  const lakeOf = (p) =>
    water.findIndex((w, i) => p[0] >= boxes[i].west && p[0] <= boxes[i].east && p[1] >= boxes[i].south && p[1] <= boxes[i].north && pointInRing(p, w));
  /** Where the segment from `p`, outside, to `q`, in lake k, first meets that lake's shore. */
  const shore = (p, q, k) => {
    const w = water[k];
    let best = 1;
    for (let i = 0, j = w.length - 1; i < w.length; j = i++) {
      const [ax, ay] = w[j];
      const [bx, by] = w[i];
      const d = (q[0] - p[0]) * (by - ay) - (q[1] - p[1]) * (bx - ax);
      if (d === 0) continue;
      const t = ((ax - p[0]) * (by - ay) - (ay - p[1]) * (bx - ax)) / d;
      const u = ((ax - p[0]) * (q[1] - p[1]) - (ay - p[1]) * (q[0] - p[0])) / d;
      if (t >= 0 && t < best && u >= 0 && u <= 1) best = t;
    }
    return [p[0] + (q[0] - p[0]) * best, p[1] + (q[1] - p[1]) * best];
  };
  const rivers = [];
  for (const f of (await read("ne_10m_rivers_lake_centerlines")).features) {
    const rank = f.properties.scalerank ?? 10;
    if (rank > 7) continue;
    for (const l of lines(f.geometry)) {
      if (!l.some(isWide)) continue;
      // Runs of points outside the lakes, each reaching to the shore either side.
      const parts = [];
      let run = [];
      for (let i = 0; i < l.length; i++) {
        const k = lakeOf(l[i]);
        if (k >= 0) {
          if (run.length) parts.push([...run, shore(l[i - 1], l[i], k)]);
          run = [];
        } else {
          if (!run.length && i > 0) run.push(shore(l[i], l[i - 1], lakeOf(l[i - 1])));
          run.push(l[i]);
        }
      }
      parts.push(run);
      for (const part of parts) {
        const line = simplify(part, 0.005).map(round4);
        if (line.length >= 2) rivers.push({ rank, line });
      }
    }
  }
  return { land, lakes: water, rivers };
}

// ------------------------------------------------------------------ main

fs.mkdirSync(out, { recursive: true });
fs.rmSync(path.join(out, "relief"), { recursive: true, force: true });
fs.rmSync(path.join(out, "heights"), { recursive: true, force: true });
const vec = await vectors(await mosaicOf(SHORES, SHORES.zoom));
const written = [];
for (const a of AREAS) written.push({ area: a, ...(await writeHeights(a, vec.land)) });
// The land as the sea needs it: holes first, then islands.
const { holes, islands } = landForSea(vec.land);
const land = [...holes, ...islands];
const lakes = lakesWithIslands(vec.lakes, land);
const atlas = {
  bbox: { west: WIDE.west, east: WIDE.east, south: WIDE.south, north: WIDE.north },
  minZoom: AREAS[0].minZoom,
  maxZoom: Math.max(...AREAS.map((a) => a.maxZoom)),
  heights: {
    encoding: "terrarium",
    tileSize: TILE,
    url: "heights/{area}/{z}/{x}/{y}.webp",
    areas: Object.fromEntries(written.map((w) => [w.area.name, w.index])),
  },
  land,
  seaHoles: holes.length,
  lakes,
  rivers: vec.rivers,
};
fs.writeFileSync(path.join(out, "atlas.json"), JSON.stringify(atlas));
const mb = (b) => `${(b / 1e6).toFixed(2)} MB`;
console.log(`atlas.json: ${land.length} land rings (${holes.length} cut out of the sea, ${islands.length} over it), ${lakes.length} lakes with ${lakes.reduce((n, l) => n + l.length - 1, 0)} islands, ${vec.rivers.length} rivers, ${(fs.statSync(path.join(out, "atlas.json")).size / 1024).toFixed(0)} KB`);
console.log(`heights: ${written.map((w) => `${w.area.name} ${w.count} tiles ${mb(w.bytes)}`).join(", ")}, total ${written.reduce((t, w) => t + w.count, 0)} tiles ${mb(written.reduce((t, w) => t + w.bytes, 0))}`);
