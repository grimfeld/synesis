// The Map's base layer on MapLibre (ADR 0030, PLAN §44): the bundled atlas,
// drawn as a MapLibre style. Land, lakes and rivers are the shapes of
// `public/atlas/atlas.json` (Natural Earth's, with shores drawn from the
// heights), filled with the Skin's Map atlas colours. Over the land, under the
// sea, the relief: the bundled heights, `public/atlas/heights`, read through
// the app's `heights://` protocol (`maplibre.ts`, `heightTiles.ts`), tinted by
// height and shaded by MapLibre in the map's look (#427). Nothing is fetched
// from outside the app.
//
// The small maps (a Place's page, Set location) draw it too (#431,
// `SmallMap.tsx`).
import type {
  ExpressionSpecification,
  GeoJSONSourceSpecification,
  LayerSpecification,
  LineLayerSpecification,
  RasterDEMSourceSpecification,
  StyleSpecification,
  SymbolLayerSpecification,
  VectorSourceSpecification,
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
    /** Relative to ATLAS_BASE, with `{area}`, `{z}`, `{x}` and `{y}` to fill in (`tileUrl`). */
    url: string;
    /**
     * By name, each under its own path: `wide` (zooms 3–6), `core` (7–8), `close` (Israel, 8–12) and
     * fourteen close-up places (`ephesus`, `rome`, …; 12). Two may hold the same zoom.
     */
    areas: Record<string, HeightArea>;
  };
  /**
   * Land rings, each clockwise with no self-crossing: first the `seaHoles`
   * the sea is drawn with, which neither cross nor hold one another, then the
   * islands drawn over the sea (`scripts/atlas-sea.mjs`).
   */
  land: [number, number][][];
  seaHoles: number;
  /** Lakes as polygons: the shore, counter-clockwise, then the land inside it as holes. */
  lakes: [number, number][][][];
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

/** The whole world, counter-clockwise: the sea's outer ring. */
const WORLD: [number, number][] = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]];

/** The atlas shapes as GeoJSON, for the style's sources. */
export function atlasFeatures(a: AtlasData): {
  land: FeatureCollection<Polygon>;
  sea: FeatureCollection<Polygon>;
  islands: FeatureCollection<Polygon>;
  lakes: FeatureCollection<Polygon>;
  rivers: FeatureCollection<LineString>;
} {
  const poly = (polygons: [number, number][][][]): FeatureCollection<Polygon> => ({
    type: "FeatureCollection",
    features: polygons.map((coordinates) => ({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates } })),
  });
  const rings = (rs: [number, number][][]) => poly(rs.map((r) => [r]));
  // The build cut the land out of the sea already (`scripts/atlas-sea.mjs`):
  // the first `seaHoles` land rings, clockwise, are the sea's holes.
  return {
    land: rings(a.land),
    sea: poly([[WORLD, ...a.land.slice(0, a.seaHoles)]]),
    islands: rings(a.land.slice(a.seaHoles)),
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
  /** The contour lines' and their labels' colour, where the look draws contours. */
  contour?: string;
  /** The halo around a contour label. */
  halo?: string;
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
  /** Whether contour lines, labelled in metres, are drawn over the relief. */
  contours: boolean;
}

/** Atlas, the default map type: strong relief on parchment (the owner's "strong" prototype, #419). */
export const ATLAS_LOOK: MapLook = {
  tintFollowsLand: true,
  contours: false,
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

/**
 * Topographic: colours by height, softer relief and contours in metres (the
 * owner's "topo" prototype, #419). Its colours are fixed, not Skin tokens;
 * water keeps the Skin's colours, as in Atlas.
 */
export const TOPO_LOOK: MapLook = {
  tintFollowsLand: false,
  contours: true,
  light: {
    land: "#dfe5c3",
    tint: [
      [-430, "#5f9c86"],
      [-200, "#86b58d"],
      [0, "#a9cb98"],
      [200, "#cbdba1"],
      [500, "#ece3a8"],
      [900, "#e2c07e"],
      [1500, "#c99560"],
      [2300, "#a8704d"],
      [3200, "#9b7f77"],
      [4500, "#ffffff"],
    ],
    shadow: "#3a2c22",
    highlight: "#ffffff",
    exaggeration: 0.4,
    contour: "#5a4128",
    halo: "#f6f2df",
  },
  dark: {
    land: "#2c3a2e",
    tint: [
      [-430, "#1a3f3a"],
      [0, "#27463a"],
      [300, "#3f5339"],
      [800, "#665b37"],
      [1500, "#74512f"],
      [2500, "#7c4b38"],
      [4500, "#b9aeb0"],
    ],
    shadow: "#050505",
    highlight: "#a99c80",
    exaggeration: 0.45,
    contour: "#e8d9b0",
    halo: "#1a211c",
  },
};

/** The Map's two map types (ADR 0030), a Device setting. */
export type MapType = "atlas" | "topographic";
export const MAP_TYPES: readonly MapType[] = ["atlas", "topographic"];

/** How each map type draws the heights. */
export const LOOKS: Record<MapType, MapLook> = { atlas: ATLAS_LOOK, topographic: TOPO_LOOK };

/** The settings' map type: Atlas when missing or unknown. */
export function mapTypeOf(v: unknown): MapType {
  return MAP_TYPES.includes(v as MapType) ? (v as MapType) : "atlas";
}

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

/** The side of a look that suits the Skin's land. */
function sideForColors(look: MapLook, c: AtlasColors): ReliefPalette {
  return sideFor(look, rgbChannels(c.land) ?? rgbChannels(look.light.land)!);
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
/** The relief's closest tiles: the Map's closest zoom, so MapLibre never enlarges them itself (`enlarge` does, exactly). */
export const RELIEF_MAX_ZOOM = 15;

/**
 * The relief's sources: the bundled heights, twice, since MapLibre gives the
 * tint and the shade a source each. Any tile of zooms 3 to 15 is there:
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

/**
 * Contour steps, [minor, major] in metres, from the zoom each starts at: the
 * closer the map, the closer the lines (the approved prototype). maplibre-contour
 * marks a line `level` 1 when it is a major one.
 */
export const CONTOUR_STEPS: Record<number, [number, number]> = {
  5: [500, 1000],
  7: [200, 1000],
  9: [100, 500],
  11: [50, 250],
  12: [20, 100],
};

/** The contour tiles' layer, and the properties their lines carry. */
export const CONTOUR_LAYER = "contours";
/** Nothing deeper is land: the Dead Sea's shore is about −430 m; the sea's floor is flat 0. */
const CONTOUR_FLOOR = -450;

/**
 * The contours' source: vector tiles made on the Device by maplibre-contour
 * from the same bundled heights (`maplibre.ts`), at `url` (its protocol URL).
 * Made up to zoom 14, from heights enlarged to zoom 14, so the lines are
 * traced on smooth ground; MapLibre scales zoom 14's up to 15.
 */
export function contourSource(url: string): VectorSourceSpecification {
  return { type: "vector", tiles: [url], minzoom: 5, maxzoom: 14 };
}

/** The paint properties of the contours that change with light or dark land. */
export function contourPaint(look: MapLook, c: AtlasColors) {
  const side = sideForColors(look, c);
  const ink = side.contour ?? side.shadow;
  return {
    "atlas-contour-lines": { "line-color": ink } as Record<string, unknown>,
    "atlas-contour-labels": { "text-color": ink, "text-halo-color": side.halo ?? side.land } as Record<string, unknown>,
  };
}

/**
 * The contour lines and their labels, low to high. Both go under the sea
 * (`RELIEF_BEFORE`), so neither a line nor a label is ever drawn over water.
 * The labels write their heights in `locale`, the app language.
 */
export function contourLayers(
  look: MapLook,
  c: AtlasColors,
  locale: string,
): [LineLayerSpecification, SymbolLayerSpecification] {
  const paint = contourPaint(look, c);
  const ele: ExpressionSpecification = ["get", "ele"];
  const major: ExpressionSpecification = ["get", "level"];
  return [
    {
      id: "atlas-contour-lines",
      type: "line",
      source: "atlas-contours",
      "source-layer": CONTOUR_LAYER,
      filter: [">=", ele, CONTOUR_FLOOR],
      layout: { "line-join": "round" },
      paint: {
        ...paint["atlas-contour-lines"],
        "line-opacity": ["match", major, 1, 0.55, 0.25],
        "line-width": ["match", major, 1, 1.1, 0.6],
      },
    },
    {
      id: "atlas-contour-labels",
      type: "symbol",
      source: "atlas-contours",
      "source-layer": CONTOUR_LAYER,
      filter: ["all", ["==", major, 1], [">=", ele, CONTOUR_FLOOR]],
      layout: {
        "symbol-placement": "line",
        "text-size": 11,
        "text-field": ["concat", ["number-format", ele, { locale }], " m"],
        // No glyphs URL in the style: MapLibre draws these on the Device.
        "text-font": ["sans-serif"],
        "symbol-spacing": 320,
      },
      paint: { ...paint["atlas-contour-labels"], "text-halo-width": 1.2 },
    },
  ];
}
