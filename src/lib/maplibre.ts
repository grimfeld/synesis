// MapLibre GL JS, set up once for the app (#418): the CSP build, whose worker
// is one of the app's own files (`worker-src 'self'` in the desktop and web
// content policies, never a blob), and the `heights://` protocol that serves
// the relief's heights at every zoom from the bundled tiles (`heightTiles.ts`).
// `createMap` makes a Map view's map on the bundled atlas.
//
// Only the Map view uses it; the small maps stay on Leaflet until #412's part 3.
import maplibregl from "maplibre-gl/dist/maplibre-gl-csp.js";
import workerUrl from "maplibre-gl/dist/maplibre-gl-csp-worker.js?url";
import type { GeoJSONSource, Map as MlMap, MapOptions } from "maplibre-gl";
import {
  ATLAS_BASE,
  ATLAS_LOOK,
  ATLAS_SOURCES,
  HEIGHTS_PROTOCOL,
  RELIEF_BEFORE,
  atlasColors,
  atlasFeatures,
  atlasPaint,
  atlasStyle,
  loadAtlas,
  reliefLayers,
  reliefPaint,
  reliefSources,
  type MapLook,
} from "./atlasStyle";
import { decodeHeights, encodeHeights } from "./heights";
import {
  TILE_SIZE,
  blendInside,
  enlarge,
  fadeAtLimit,
  fades,
  hasTile,
  neededTiles,
  planTile,
  type HeightIndex,
  type TileId,
} from "./heightTiles";

export type { MlMap };
export const Marker = maplibregl.Marker;
export const LngLatBounds = maplibregl.LngLatBounds;

/** The Map's closest zoom (#418). */
export const MAX_ZOOM = 15;
/** The furthest out: the whole of the bundled land still fills a wide window. Its tiles are the relief's zoom 3. */
export const MIN_ZOOM = 2;
/** Where the bundled land shapes stop: west, south, east, north. Past them is only sea. */
export const ATLAS_EXTENT: [[number, number], [number, number]] = [
  [-30, -35],
  [110, 72],
];

function canvas2d(w: number, h: number) {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true });
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c.getContext("2d", { willReadFrequently: true });
}

/** Decoded bundled tiles, the latest few: two sources and their neighbours read the same ones. */
const decoded = new Map<string, Promise<Float32Array | null>>();
const DECODED_KEPT = 96;

/** A bundled height tile's heights, or null where it is missing or unreadable. */
function bundledHeights(t: TileId): Promise<Float32Array | null> {
  const key = `${t.z}/${t.x}/${t.y}`;
  let got = decoded.get(key);
  if (got) {
    // Most recently used goes last.
    decoded.delete(key);
    decoded.set(key, got);
    return got;
  }
  got = (async () => {
    const r = await fetch(`${ATLAS_BASE}heights/${key}.png`);
    if (!r.ok) return null;
    const img = await createImageBitmap(await r.blob(), { premultiplyAlpha: "none", colorSpaceConversion: "none" });
    const ctx = canvas2d(img.width, img.height);
    if (!ctx || img.width !== TILE_SIZE || img.height !== TILE_SIZE) return null;
    ctx.drawImage(img, 0, 0);
    return decodeHeights(ctx.getImageData(0, 0, img.width, img.height).data);
  })().catch(() => null);
  decoded.set(key, got);
  while (decoded.size > DECODED_KEPT) decoded.delete(decoded.keys().next().value!);
  return got;
}

/** A tile of heights as a picture MapLibre reads, in Terrarium. */
function heightsPicture(h: Float32Array): Promise<ImageBitmap> {
  return createImageBitmap(new ImageData(encodeHeights(h), TILE_SIZE, TILE_SIZE));
}

const FLAT = new Float32Array(TILE_SIZE * TILE_SIZE);

/** Tile `t`'s heights drawn from the bundled tile `src`: itself, or enlarged from it. */
async function tileHeights(index: HeightIndex, t: TileId, src: TileId): Promise<Float32Array> {
  // Only tiles the bundle has: the rest would be fetched for nothing.
  const around = src.z === t.z ? [src] : neededTiles(t, src).filter((n) => hasTile(index, n));
  const got = new Map<string, Float32Array | null>();
  await Promise.all(around.map(async (n) => got.set(`${n.x}/${n.y}`, await bundledHeights(n))));
  const home = got.get(`${src.x}/${src.y}`);
  if (!home) return new Float32Array(FLAT.length);
  if (src.z === t.z) return home.slice();
  return enlarge(t, src, (n) => got.get(`${n.x}/${n.y}`) ?? null);
}

/**
 * `heights://z/x/y` → that tile's heights (`planTile`): the bundled tile
 * itself, or the nearest coarser one enlarged; a closer area eased into the
 * coarser heights around it; flat land past the bundle or where a tile is
 * missing, never an error; faded out near the widest heights' limit.
 */
async function loadHeights(params: { url: string }, abort: AbortController) {
  const [z, x, y] = params.url.slice(`${HEIGHTS_PROTOCOL}://`.length).split("/").map(Number);
  const t = { z, x, y };
  try {
    const a = await loadAtlas();
    const steps = a ? planTile(a.heights, t) : [];
    if (!a || !steps.length) return { data: await heightsPicture(FLAT) };
    const { west, south, east, north } = a.bbox;
    const limit: [number, number, number, number] = [west, south, east, north];
    const [first] = steps;
    if (steps.length === 1 && first.src.z === z && !fades(t, limit)) {
      // The bundled tile as it is: MapLibre decodes it.
      const r = await fetch(`${ATLAS_BASE}heights/${z}/${x}/${y}.png`, { signal: abort.signal });
      if (r.ok) return { data: await r.arrayBuffer() };
      return { data: await heightsPicture(FLAT) };
    }
    const layers = await Promise.all(steps.map((s) => tileHeights(a.heights, t, s.src)));
    if (abort.signal.aborted) throw new DOMException("aborted", "AbortError");
    let h: Float32Array = new Float32Array(FLAT.length);
    steps.forEach((s, i) => {
      if (s.inside && s.band) blendInside(h, layers[i], t, s.inside, s.band);
      else h = layers[i];
    });
    fadeAtLimit(h, t, limit);
    return { data: await heightsPicture(h) };
  } catch (e) {
    // Aborted because the map moved on: MapLibre expects the rejection.
    if (abort.signal.aborted) throw e;
    return { data: await heightsPicture(FLAT) };
  }
}

let setUp = false;
function setUpOnce() {
  if (setUp) return;
  setUp = true;
  maplibregl.setWorkerUrl(new URL(workerUrl, document.baseURI).href);
  maplibregl.addProtocol(HEIGHTS_PROTOCOL, loadHeights);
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
 * A Map view's map on the bundled atlas: smooth zoom by every input, no
 * rotation or tilt, zoom buttons, and the data sources credited. Land and sea
 * draw first; the shapes fill in when `atlas.json` arrives, and the relief,
 * in `look`, once the sea is drawn over them. Pins, being markers, wait for
 * neither. Call `canDrawMap`
 * first: without WebGL2, MapLibre falls back to
 * WebGL1, which the Map is neither built nor tested on.
 *
 * The caller owns it: `map.remove()` when its page closes frees its graphics
 * memory, since a browser keeps only a few WebGL contexts alive.
 */
export function createMap(
  container: HTMLElement,
  opts: Pick<MapOptions, "center" | "zoom"> & { words: MapWords; look?: MapLook },
): AtlasMap {
  const w = opts.words;
  const look = opts.look ?? ATLAS_LOOK;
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
  // or theme change while tiles load would be lost if read from it.
  let styled = false;
  const paintColors = () => {
    const c = atlasColors();
    // The relief's layers arrive after the style: paint those that are in.
    for (const [layer, paint] of Object.entries({ ...atlasPaint(c), ...reliefPaint(look, c) }))
      if (map.getLayer(layer)) for (const [prop, value] of Object.entries(paint)) map.setPaintProperty(layer, prop, value);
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
      const [land, sea, islands, lakes, rivers] = ATLAS_SOURCES.map((id) => map.getSource(id) as GeoJSONSource | undefined);
      land?.setData(f.land);
      islands?.setData(f.islands);
      lakes?.setData(f.lakes);
      rivers?.setData(f.rivers);
      // The relief would tint the sea too until the sea is drawn over it.
      sea
        ?.setData(f.sea, true)
        .then(() => (removed ? undefined : seaDrawn()))
        .then(() => addRelief())
        .catch(() => {});
    });
  });
  /** Resolves once the sea's tiles in view are in. */
  const seaDrawn = () =>
    new Promise<void>((done) => {
      const check = () => {
        if (removed || map.isSourceLoaded("atlas-sea")) {
          map.off("sourcedata", check);
          done();
        }
      };
      map.on("sourcedata", check);
      check();
    });
  const addRelief = () => {
    if (removed || map.getLayer("atlas-tint")) return;
    for (const [id, source] of Object.entries(reliefSources())) map.addSource(id, source);
    for (const layer of reliefLayers(look, atlasColors())) map.addLayer(layer, RELIEF_BEFORE);
    container.dataset.relief = "true";
  };
  return { map, restyle };
}
