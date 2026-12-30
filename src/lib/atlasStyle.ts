// The Map's base layer on MapLibre (ADR 0030, PLAN §27.9): the bundled atlas,
// drawn as a MapLibre style. Land, lakes and rivers are the shapes of
// `public/atlas/atlas.json` (Natural Earth's, with shores drawn from the
// heights), filled with the Skin's Map atlas colours. The bundled heights,
// `public/atlas/heights` (`heights.ts`), are not drawn yet. Nothing is
// fetched from outside the app.
//
// The small maps (a Place's page, Set location) still draw the same atlas on
// Leaflet, in `atlas.ts`, until #412's part 3.
import type { GeoJSONSourceSpecification, LayerSpecification, StyleSpecification } from "maplibre-gl";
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
    land: cssColor("--c-atlas-land", "#efe8d8"),
    water: cssColor("--c-atlas-water", "#c9dbe1"),
    coast: cssColor("--c-atlas-coast", "#9fb4bb"),
    river: cssColor("--c-atlas-river", "#7fa3b3"),
  };
}

const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };

/** The atlas shapes as GeoJSON, for the style's three sources. */
export function atlasFeatures(a: AtlasData): { land: FeatureCollection<Polygon>; lakes: FeatureCollection<Polygon>; rivers: FeatureCollection<LineString> } {
  const poly = (rings: [number, number][][]): FeatureCollection<Polygon> => ({
    type: "FeatureCollection",
    features: rings.map((ring) => ({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } })),
  });
  return {
    land: poly(a.land),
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
export const ATLAS_SOURCES = ["atlas-land", "atlas-lakes", "atlas-rivers"] as const;

/** The paint properties that carry a Skin colour, by layer: what `restyle` sets. */
export function atlasPaint(c: AtlasColors): Record<string, Record<string, string>> {
  return {
    "atlas-sea": { "background-color": c.water },
    "atlas-land": { "fill-color": c.land },
    "atlas-coast": { "line-color": c.coast },
    "atlas-lakes": { "fill-color": c.water },
    "atlas-lake-shore": { "line-color": c.coast },
    "atlas-rivers": { "line-color": c.river },
  };
}

/**
 * The Map's style: the sea as the background, then land, and lakes and
 * rivers on top so water stays crisp. Its shapes start
 * empty, so the map draws at once; `atlasFeatures` fills them.
 */
export function atlasStyle(c: AtlasColors): StyleSpecification {
  const geo = (): GeoJSONSourceSpecification => ({ type: "geojson", data: EMPTY, tolerance: 0.5 });
  const paint = atlasPaint(c);
  const layers: LayerSpecification[] = [
    { id: "atlas-sea", type: "background", paint: paint["atlas-sea"] },
    { id: "atlas-land", type: "fill", source: "atlas-land", paint: { ...paint["atlas-land"], "fill-antialias": false } },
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
      "atlas-lakes": geo(),
      "atlas-rivers": geo(),
    },
    layers,
  };
}
