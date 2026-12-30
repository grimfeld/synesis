// The Map's base layer on MapLibre (ADR 0030, PLAN §27.9): the bundled atlas,
// drawn as a MapLibre style. Land, lakes and rivers are the shapes of
// `public/atlas/atlas.json` (Natural Earth's, with shores drawn from the
// heights), filled with the Skin's Map atlas colours. Over the land, under the
// sea, the relief: the bundled heights, `public/atlas/heights`, read through
// the app's `heights://` protocol (`maplibre.ts`, `heightTiles.ts`), tinted by
// height and shaded by MapLibre in the map's look (#427). Nothing is fetched
// from outside the app.
//
// The small maps (a Place's page, Set location) still draw the same atlas on
// Leaflet, in `atlas.ts`, until #412's part 3.
import type {
  GeoJSONSourceSpecification,
  LayerSpecification,
  RasterDEMSourceSpecification,
  StyleSpecification,
} from "maplibre-gl";
import type { FeatureCollection, LineString, Polygon } from "geojson";
import { cssVar } from "./utils";

/** Where the bundled atlas is served from, beside the app. */
export const ATLAS_BASE = `${import.meta.env.BASE_URL ?? "/"}atlas/`;

/** One area of the bundled heights: its zooms, its step in metres, and by zoom its tiles [x0, y0, x1, y1]. */
export interface HeightArea {
  minZoom: number;
  maxZoom: number;
  step: number;
  /** West, south, east, north. */
  bounds: [number, number, number, number];
  tiles: Record<string, [number, number, number, number]>;
}

export interface AtlasData {
  /** The heights' widest area. */
  bbox: { west: number; east: number; south: number; north: number };
  /** The heights' zooms, far to close. */
  minZoom: number;
  maxZoom: number;
  /** The index of `public/atlas/heights` (`scripts/atlas.mjs`). */
  heights: {
    encoding: "terrarium";
    tileSize: number;
    /** Relative to ATLAS_BASE. */
    url: string;
    /** `wide` (zooms 3–6), `core` (7), `close` (8–11). */
    areas: Record<string, HeightArea>;
  };
  land: [number, number][][];
  lakes: [number, number][][];
  rivers: { rank: number; line: [number, number][] }[];
}

let data: Promise<AtlasData | null> | null = null;

/** The atlas shapes, fetched once per session; null if the bundle is missing. */
export function loadAtlas(): Promise<AtlasData | null> {
  data ??= fetch(`${ATLAS_BASE}atlas.json`)
    .then((r) => (r.ok ? (r.json() as Promise<AtlasData>) : null))
    .catch(() => null);
  return data;
}

/** The Skin's Map atlas colours, resolved to colours MapLibre can parse. */
export interface AtlasColors {
  land: string;
  water: string;
  coast: string;
  river: string;
}

let probe: CanvasRenderingContext2D | null = null;

/**
 * A CSS colour as `rgba(…)`. A Skin may write `oklch()` or `color-mix()`,
 * which a canvas understands and MapLibre's parser does not.
 */
export function rgbOf(css: string, fallback: string): string {
  probe ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!probe) return fallback;
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = fallback;
  probe.fillStyle = css;
  probe.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
  return `rgba(${r}, ${g}, ${b}, ${Math.round((a / 255) * 1000) / 1000})`;
}

/** A CSS custom property of the document, as a colour MapLibre can parse. */
export function cssColor(name: string, fallback: string): string {
  return rgbOf(cssVar(name, fallback), fallback);
}

/** Read the atlas colours of the current Skin and theme. */
export function atlasColors(): AtlasColors {
  return {
    land: cssColor("--c-atlas-land", "#e6dfca"),
    water: cssColor("--c-atlas-water", "#9cc0cf"),
    coast: cssColor("--c-atlas-coast", "#54808f"),
    river: cssColor("--c-atlas-river", "#4f8ba3"),
  };
}

const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };

/** Twice a ring's signed area, positive when it runs counter-clockwise. */
function windingOf(ring: [number, number][]): number {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const [p, q] = [ring[i], ring[(i + 1) % ring.length]];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a;
}

type Pt = [number, number];
type Box = [number, number, number, number];

/** Where segment a–b crosses c–d, strictly inside both; null if it does not. */
function crossing(a: Pt, b: Pt, c: Pt, d: Pt): Pt | null {
  const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
  if (den === 0) return null;
  const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den;
  const u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den;
  if (t <= 0 || t >= 1 || u <= 0 || u >= 1) return null;
  return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
}

function boxOf(r: Pt[]): Box {
  let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of r) [w, s, e, n] = [Math.min(w, x), Math.min(s, y), Math.max(e, x), Math.max(n, y)];
  return [w, s, e, n];
}

/** The world's segments bucketed in square cells of `size` degrees, so crossings are only sought nearby. */
class SegmentGrid {
  private cells = new Map<number, [Pt, Pt, number][]>();
  constructor(private size: number) {}
  private *keys(a: Pt, b: Pt) {
    const c = (v: number) => Math.floor(v / this.size);
    for (let x = c(Math.min(a[0], b[0])); x <= c(Math.max(a[0], b[0])); x++)
      for (let y = c(Math.min(a[1], b[1])); y <= c(Math.max(a[1], b[1])); y++) yield (x + 4096) * 8192 + (y + 4096);
  }
  add(a: Pt, b: Pt, tag: number) {
    for (const k of this.keys(a, b)) {
      const list = this.cells.get(k);
      if (list) list.push([a, b, tag]);
      else this.cells.set(k, [[a, b, tag]]);
    }
  }
  /** Each crossing of a–b with a segment in the grid, with that segment's tag. */
  *crossings(a: Pt, b: Pt): Generator<[number, Pt]> {
    for (const k of this.keys(a, b))
      for (const [c, d, tag] of this.cells.get(k) ?? []) {
        const at = crossing(a, b, c, d);
        if (at) yield [tag, at];
      }
  }
}

/** A cell size for a ring's grid: a few of its average segments long. */
function cellFor(r: Pt[]): number {
  let len = 0;
  for (let i = 0; i + 1 < r.length; i++) len += Math.abs(r[i + 1][0] - r[i][0]) + Math.abs(r[i + 1][1] - r[i][1]);
  return Math.max(1e-6, (len / Math.max(1, r.length - 1)) * 4);
}

/** Every pair of a closed ring's segments that cross, the first segment first. */
function kinksOf(r: Pt[]): { i: number; j: number; at: Pt }[] {
  const n = r.length - 1;
  const grid = new SegmentGrid(cellFor(r));
  const found = new Map<string, { i: number; j: number; at: Pt }>();
  for (let j = 0; j < n; j++) {
    for (const [i, at] of grid.crossings(r[j], r[j + 1]))
      // Neighbours share a corner, and so do the last and the first.
      if (j - i >= 2 && !(i === 0 && j === n - 1)) found.set(`${i}/${j}`, { i, j, at });
    grid.add(r[j], r[j + 1], j);
  }
  return [...found.values()];
}

/**
 * A closed ring with its self-crossings undone: each crossing cuts off a
 * loop, and the smaller side goes. Natural Earth's simplified coasts have a
 * few such kinks; a fill draws them, but as holes in the sea they would tear
 * it (#427).
 */
export function unkink(ring: [number, number][]): [number, number][] {
  let r: Pt[] = ring;
  for (let round = 0; round < 50; round++) {
    const kinks = kinksOf(r).sort((p, q) => p.j - p.i - (q.j - q.i));
    if (!kinks.length) return r;
    const whole = Math.abs(windingOf(r));
    // Cut the small loops this round; ones that overlap a cut wait for the next.
    const cut = new Uint8Array(r.length);
    const cuts: { i: number; j: number; at: Pt }[] = [];
    let flip: Pt[] | null = null;
    for (const k of kinks) {
      let free = true;
      for (let x = k.i; x <= k.j + 1 && free; x++) free = !cut[x];
      if (!free) continue;
      const loop: Pt[] = [k.at, ...r.slice(k.i + 1, k.j + 1), k.at];
      if (Math.abs(windingOf(loop)) > whole / 2) {
        // The loop is the bigger side: keep only it.
        if (!cuts.length) flip = loop;
        break;
      }
      for (let x = k.i; x <= k.j + 1; x++) cut[x] = 1;
      cuts.push(k);
    }
    if (flip) {
      r = flip;
      continue;
    }
    cuts.sort((p, q) => p.i - q.i);
    const next: Pt[] = [];
    let from = 0;
    for (const k of cuts) {
      next.push(...r.slice(from, k.i + 1), k.at);
      from = k.j + 1;
    }
    next.push(...r.slice(from));
    r = next;
  }
  return r;
}

/** Whether a point lies inside a ring. */
function inside(p: Pt, r: Pt[]): boolean {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if (r[i][1] > p[1] !== r[j][1] > p[1] && p[0] < ((r[j][0] - r[i][0]) * (p[1] - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0])
      c = !c;
  return c;
}

/**
 * The land split for the sea drawn over the relief: `holes`, rings that
 * neither cross nor hold one another, which the sea leaves open; and
 * `islands`, land that overlaps them (an islet whose simplified coast
 * crosses the mainland's, an island of the Caspian), drawn on top instead.
 */
function landForSea(land: [number, number][][]): { holes: Pt[][]; islands: Pt[][] } {
  const rings = land
    .map(unkink)
    .filter((r) => r.length >= 4)
    .map((r) => ({ r, box: boxOf(r), area: Math.abs(windingOf(r)) }))
    .sort((p, q) => q.area - p.area);
  const holes: { r: Pt[]; box: Box }[] = [];
  const islands: Pt[][] = [];
  const grid = new SegmentGrid(0.5);
  for (const ring of rings) {
    const { r, box } = ring;
    let clear = true;
    for (let i = 0; clear && i + 1 < r.length; i++) for (const _ of grid.crossings(r[i], r[i + 1])) { clear = false; break; }
    // Bigger rings come first, so only they can hold this one.
    if (clear)
      clear = !holes.some(
        (h) => box[0] >= h.box[0] && box[2] <= h.box[2] && box[1] >= h.box[1] && box[3] <= h.box[3] && inside(r[0], h.r),
      );
    if (!clear) {
      islands.push(r);
      continue;
    }
    for (let i = 0; i + 1 < r.length; i++) grid.add(r[i], r[i + 1], holes.length);
    holes.push({ r, box });
  }
  return { holes: holes.map((h) => h.r), islands };
}

/** The world, with the land cut out: the sea drawn over the relief, so heights show on land only. */
function seaOf(holes: Pt[][]): Polygon {
  const world: Pt[] = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]];
  // MapLibre tells a hole from an outer ring by its winding: holes run clockwise.
  return { type: "Polygon", coordinates: [world, ...holes.map((r) => (windingOf(r) > 0 ? [...r].reverse() : r))] };
}

const seaCuts = new WeakMap<AtlasData, { holes: Pt[][]; islands: Pt[][] }>();

/** The atlas shapes as GeoJSON, for the style's sources. */
export function atlasFeatures(a: AtlasData): {
  land: FeatureCollection<Polygon>;
  sea: FeatureCollection<Polygon>;
  islands: FeatureCollection<Polygon>;
  lakes: FeatureCollection<Polygon>;
  rivers: FeatureCollection<LineString>;
} {
  const poly = (rings: [number, number][][]): FeatureCollection<Polygon> => ({
    type: "FeatureCollection",
    features: rings.map((ring) => ({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } })),
  });
  // Cutting the land out of the sea takes a moment: once per session.
  const { holes, islands } = seaCuts.get(a) ?? landForSea(a.land);
  seaCuts.set(a, { holes, islands });
  return {
    land: poly(a.land),
    sea: { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: seaOf(holes) }] },
    islands: poly(islands),
    lakes: poly(a.lakes),
    rivers: {
      type: "FeatureCollection",
      // Natural Earth ranks rivers 0 (the Nile) upwards; bigger draws wider.
      features: a.rivers.map((r) => ({
        type: "Feature",
        properties: { w: Math.max(0.6, 2 - r.rank * 0.2) },
        geometry: { type: "LineString", coordinates: r.line },
      })),
    },
  };
}

/** The sources the atlas fills once its shapes arrive. */
export const ATLAS_SOURCES = ["atlas-land", "atlas-sea", "atlas-islands", "atlas-lakes", "atlas-rivers"] as const;

/** The layer the relief goes under: the sea, drawn over the land's heights. */
export const RELIEF_BEFORE = "atlas-sea-over";

/** The paint properties that carry a Skin colour, by layer: what `restyle` sets. */
export function atlasPaint(c: AtlasColors): Record<string, Record<string, string>> {
  return {
    "atlas-sea": { "background-color": c.water },
    "atlas-land": { "fill-color": c.land },
    [RELIEF_BEFORE]: { "fill-color": c.water },
    "atlas-islands": { "fill-color": c.land },
    "atlas-coast": { "line-color": c.coast },
    "atlas-lakes": { "fill-color": c.water },
    "atlas-lake-shore": { "line-color": c.coast },
    "atlas-rivers": { "line-color": c.river },
  };
}

/**
 * The Map's style: the sea as the background, then land, the sea again over
 * where the relief will go, and coasts, lakes and rivers on top so water
 * stays crisp. Its shapes start empty, so the map draws at once;
 * `atlasFeatures` fills them, and the relief (`reliefLayers`) is added under
 * `RELIEF_BEFORE` after them, so land and sea show first.
 */
export function atlasStyle(c: AtlasColors): StyleSpecification {
  const geo = (): GeoJSONSourceSpecification => ({ type: "geojson", data: EMPTY, tolerance: 0.5 });
  const paint = atlasPaint(c);
  const layers: LayerSpecification[] = [
    { id: "atlas-sea", type: "background", paint: paint["atlas-sea"] },
    { id: "atlas-land", type: "fill", source: "atlas-land", paint: { ...paint["atlas-land"], "fill-antialias": false } },
    { id: RELIEF_BEFORE, type: "fill", source: "atlas-sea", paint: { ...paint[RELIEF_BEFORE], "fill-antialias": false } },
    { id: "atlas-islands", type: "fill", source: "atlas-islands", paint: { ...paint["atlas-islands"], "fill-antialias": false } },
    {
      id: "atlas-coast",
      type: "line",
      source: "atlas-land",
      paint: { ...paint["atlas-coast"], "line-width": ["interpolate", ["linear"], ["zoom"], 3, 0.6, 8, 1, 14, 1.6] },
    },
    { id: "atlas-lakes", type: "fill", source: "atlas-lakes", paint: paint["atlas-lakes"] },
    { id: "atlas-lake-shore", type: "line", source: "atlas-lakes", paint: { ...paint["atlas-lake-shore"], "line-width": 0.6 } },
    {
      id: "atlas-rivers",
      type: "line",
      source: "atlas-rivers",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        ...paint["atlas-rivers"],
        "line-opacity": 0.9,
        // Zoom must be the outermost expression, so each stop scales the rank's width.
        "line-width": [
          "interpolate",
          ["linear"],
          ["zoom"],
          3,
          ["*", 0.7, ["get", "w"]],
          7,
          ["*", 1.2, ["get", "w"]],
          12,
          ["*", 3, ["get", "w"]],
          15,
          ["*", 4.5, ["get", "w"]],
        ],
      },
    },
  ];
  return {
    version: 8,
    sources: {
      "atlas-land": geo(),
      "atlas-sea": geo(),
      "atlas-islands": geo(),
      "atlas-lakes": geo(),
      "atlas-rivers": geo(),
    },
    layers,
  };
}

/** One side, light or dark, of a look's relief. */
export interface ReliefPalette {
  /** The land colour the tint was drawn against. */
  land: string;
  /** The land's colour by height in metres, low to high. */
  tint: [number, string][];
  shadow: string;
  highlight: string;
  /** How strongly slopes are shaded, 0–1. */
  exaggeration: number;
}

/** How a map type draws the heights, on light land and on dark. */
export interface MapLook {
  light: ReliefPalette;
  dark: ReliefPalette;
  /**
   * Whether the tint follows the Skin's land colour: each stop is moved by
   * as much as the Skin's land differs from `land`. Otherwise it is fixed.
   */
  tintFollowsLand: boolean;
}

/** Atlas, the default map type: strong relief on parchment (the owner's "strong" prototype, #419). */
export const ATLAS_LOOK: MapLook = {
  tintFollowsLand: true,
  light: {
    land: "#e6dfca",
    tint: [
      [-430, "#cfd4ad"],
      [0, "#dcdcb9"],
      [500, "#e6dcb8"],
      [1500, "#d3b98d"],
      [3000, "#c4a884"],
    ],
    shadow: "#33241a",
    highlight: "#fff8e4",
    exaggeration: 0.85,
  },
  dark: {
    land: "#35322a",
    tint: [
      [-430, "#28332a"],
      [0, "#30342a"],
      [1500, "#4a3f2e"],
      [3000, "#5b4c39"],
    ],
    shadow: "#000000",
    highlight: "#b09c74",
    exaggeration: 0.8,
  },
};

/** A colour's red, green and blue, from `#rrggbb` or `rgb[a](…)`; null otherwise. */
export function rgbChannels(css: string): [number, number, number] | null {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(css.trim());
  if (hex) return [parseInt(hex[1], 16), parseInt(hex[2], 16), parseInt(hex[3], 16)];
  const fn = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(css.trim());
  return fn ? [Number(fn[1]), Number(fn[2]), Number(fn[3])] : null;
}

/** The side of a look that suits this land: dark land takes the dark relief. */
function sideFor(look: MapLook, land: [number, number, number]): ReliefPalette {
  const [r, g, b] = land;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.45 ? look.dark : look.light;
}

/** The paint properties of the relief's two layers, in `look`, for the Skin's colours. */
export function reliefPaint(look: MapLook, c: AtlasColors) {
  const land = rgbChannels(c.land) ?? rgbChannels(look.light.land)!;
  const side = sideFor(look, land);
  const base = rgbChannels(side.land)!;
  const clamp = (v: number) => Math.round(Math.min(255, Math.max(0, v)));
  const tint = side.tint.flatMap(([h, colour]) => {
    if (!look.tintFollowsLand) return [h, colour];
    const s = rgbChannels(colour)!;
    return [h, `rgb(${s.map((v, i) => clamp(v + land[i] - base[i])).join(", ")})`];
  });
  return {
    "atlas-tint": { "color-relief-color": ["interpolate", ["linear"], ["elevation"], ...tint] } as Record<string, unknown>,
    "atlas-shade": {
      "hillshade-shadow-color": side.shadow,
      "hillshade-highlight-color": side.highlight,
      "hillshade-exaggeration": side.exaggeration,
    } as Record<string, unknown>,
  };
}

/** The URL scheme the relief's heights are read through (`maplibre.ts`). */
export const HEIGHTS_PROTOCOL = "heights";
/** The relief's closest tiles; MapLibre enlarges these further up to the Map's closest zoom. */
export const RELIEF_MAX_ZOOM = 14;

/**
 * The relief's sources: the bundled heights, twice, since MapLibre gives the
 * tint and the shade a source each. Any tile of zooms 3 to 14 is there:
 * enlarged where the bundle has none, flat past it (`heightTiles.ts`).
 */
export function reliefSources(): Record<"atlas-heights-tint" | "atlas-heights-shade", RasterDEMSourceSpecification> {
  const dem = (): RasterDEMSourceSpecification => ({
    type: "raster-dem",
    tiles: [`${HEIGHTS_PROTOCOL}://{z}/{x}/{y}`],
    encoding: "terrarium",
    tileSize: 256,
    minzoom: 3,
    maxzoom: RELIEF_MAX_ZOOM,
  });
  return { "atlas-heights-tint": dem(), "atlas-heights-shade": dem() };
}

/** The relief's layers, low to high: the tint by height, then the shade of the slopes. */
export function reliefLayers(
  look: MapLook,
  c: AtlasColors,
): [Extract<LayerSpecification, { type: "color-relief" }>, Extract<LayerSpecification, { type: "hillshade" }>] {
  const paint = reliefPaint(look, c);
  return [
    { id: "atlas-tint", type: "color-relief", source: "atlas-heights-tint", paint: paint["atlas-tint"] },
    {
      id: "atlas-shade",
      type: "hillshade",
      source: "atlas-heights-shade",
      paint: { ...paint["atlas-shade"], "hillshade-illumination-anchor": "map" },
    },
  ];
}
