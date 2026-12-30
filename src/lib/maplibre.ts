// MapLibre GL JS, set up once for the app (#418): the CSP build, whose worker
// is one of the app's own files (`worker-src 'self'` in the desktop and web
// content policies, never a blob), and the relief tiles read through a custom
// protocol that turns the bundled grey hillshade into shade MapLibre can lay
// over the land. `createMap` makes a Map view's map on today's atlas.
//
// Only the Map view uses it; the small maps stay on Leaflet until #412's part 3.
import maplibregl from "maplibre-gl/dist/maplibre-gl-csp.js";
import workerUrl from "maplibre-gl/dist/maplibre-gl-csp-worker.js?url";
import type { GeoJSONSource, Map as MlMap, MapOptions } from "maplibre-gl";
import {
  ATLAS_BASE,
  ATLAS_SOURCES,
  RELIEF_PROTOCOL,
  atlasColors,
  atlasFeatures,
  atlasPaint,
  atlasStyle,
  loadAtlas,
  reliefPixels,
} from "./atlasStyle";

export type { MlMap };
export const Marker = maplibregl.Marker;
export const LngLatBounds = maplibregl.LngLatBounds;

/** The Map's closest zoom (#418): the relief is drawn larger past its zoom 7. */
export const MAX_ZOOM = 15;
/** The furthest out: the whole of the bundled land still fills a wide window. */
export const MIN_ZOOM = 2;
/** Where the bundled land shapes stop: west, south, east, north. Past them is only sea. */
export const ATLAS_EXTENT: [[number, number], [number, number]] = [
  [-30, -35],
  [110, 72],
];


const TILE = 256;
let blank: Promise<ImageBitmap> | null = null;

/** A clear tile, for relief the bundle does not have: flat land, never a hole. */
function blankTile(): Promise<ImageBitmap> {
  blank ??= createImageBitmap(new ImageData(TILE, TILE));
  return blank;
}

function canvas2d(w: number, h: number) {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true });
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c.getContext("2d", { willReadFrequently: true });
}

/** `relief://z/x/y` → the bundled tile, as shade and light (`reliefPixels`). */
async function loadRelief(params: { url: string }, abort: AbortController) {
  const path = params.url.slice(`${RELIEF_PROTOCOL}://`.length);
  try {
    const r = await fetch(`${ATLAS_BASE}relief/${path}.png`, { signal: abort.signal });
    if (!r.ok) return { data: await blankTile() };
    const grey = await createImageBitmap(await r.blob());
    const ctx = canvas2d(grey.width, grey.height);
    if (!ctx) return { data: await blankTile() };
    ctx.drawImage(grey, 0, 0);
    const px = ctx.getImageData(0, 0, grey.width, grey.height);
    const shade = new ImageData(new Uint8ClampedArray(reliefPixels(px.data)), grey.width, grey.height);
    return { data: await createImageBitmap(shade) };
  } catch (e) {
    // Aborted because the map moved on: MapLibre expects the rejection.
    if (abort.signal.aborted) throw e;
    return { data: await blankTile() };
  }
}

let setUp = false;
function setUpOnce() {
  if (setUp) return;
  setUp = true;
  maplibregl.setWorkerUrl(new URL(workerUrl, document.baseURI).href);
  maplibregl.addProtocol(RELIEF_PROTOCOL, loadRelief);
}

/**
 * Whether this browser can draw the Map: MapLibre needs WebGL2 (Safari 15,
 * macOS Catalina and later). Where it cannot, #424 shows the Map page's lists.
 */
export function canDrawMap(): boolean {
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}

/** The names MapLibre gives the map and its controls, in the app's language. */
export interface MapWords {
  /** The map itself, as a screen reader names it. */
  map: string;
  /** A marker with no name of its own. */
  marker: string;
  zoomIn: string;
  zoomOut: string;
  /** The ⓘ button that folds and unfolds the credits. */
  toggleCredits: string;
  /** The data sources, credited on the map. */
  credits: string;
}

export interface AtlasMap {
  map: MlMap;
  /** Re-read the Skin's atlas colours, after a Skin or theme change. */
  restyle: () => void;
}

/**
 * A Map view's map on today's atlas: smooth zoom by every input, no rotation
 * or tilt, zoom buttons, and the data sources credited. Land and sea draw
 * first; the shapes fill in when `atlas.json` arrives and the relief after
 * them. Call `canDrawMap` first: without WebGL2, MapLibre falls back to
 * WebGL1, which the Map is neither built nor tested on.
 *
 * The caller owns it: `map.remove()` when its page closes frees its graphics
 * memory, since a browser keeps only a few WebGL contexts alive.
 */
export function createMap(container: HTMLElement, opts: Pick<MapOptions, "center" | "zoom"> & { words: MapWords }): AtlasMap {
  const w = opts.words;
  setUpOnce();
  const map = new maplibregl.Map({
    container,
    style: atlasStyle(atlasColors()),
    center: opts.center,
    zoom: opts.zoom,
    minZoom: MIN_ZOOM,
    maxZoom: MAX_ZOOM,
    maxBounds: ATLAS_EXTENT,
    renderWorldCopies: false,
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    maxPitch: 0,
    attributionControl: { compact: true, customAttribution: w.credits },
    locale: {
      "Map.Title": w.map,
      "Marker.Title": w.marker,
      "NavigationControl.ZoomIn": w.zoomIn,
      "NavigationControl.ZoomOut": w.zoomOut,
      "AttributionControl.ToggleAttribution": w.toggleCredits,
    },
  });
  map.touchZoomRotate.disableRotation();
  map.keyboard.disableRotation();
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-left");

  let removed = false;
  map.once("remove", () => (removed = true));
  // Set once the style is in: its paint can change from then on, while tiles
  // still load. `isStyleLoaded()` is false until every tile is in, so a Skin
  // or theme change while the relief loads would be lost if read from it.
  let styled = false;
  const paintColors = () => {
    for (const [layer, paint] of Object.entries(atlasPaint(atlasColors())))
      for (const [prop, value] of Object.entries(paint)) map.setPaintProperty(layer, prop, value);
    // The land colour the map paints now, for tests: what it draws is not in the page.
    container.dataset.land = String(map.getPaintProperty("atlas-land", "fill-color"));
  };
  // Before the style is in, `style.load` paints the colours of that moment.
  const restyle = () => {
    if (!removed && styled) paintColors();
  };
  // On a phone the credits start folded behind their ⓘ button, clear of the
  // legend; wider, they show until the map is first moved.
  map.once("load", () => {
    if (container.clientWidth < 640)
      container.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
  });
  map.once("style.load", () => {
    styled = true;
    // The Skin or theme may have changed since the style was made.
    paintColors();
    loadAtlas().then((a) => {
      // The map may have been removed while the shapes were loading.
      if (!a || removed) return;
      const f = atlasFeatures(a);
      const [land, lakes, rivers] = ATLAS_SOURCES.map((id) => map.getSource(id) as GeoJSONSource | undefined);
      land?.setData(f.land);
      lakes?.setData(f.lakes);
      rivers?.setData(f.rivers);
    });
  });
  return { map, restyle };
}
