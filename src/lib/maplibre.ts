// MapLibre GL JS, set up once for the app (#418): the CSP build, whose worker
// is one of the app's own files (`worker-src 'self'` in the desktop and web
// content policies, never a blob), and the `heights://` protocol that serves
// the relief's heights at every zoom from the bundled tiles (`heightTiles.ts`).
// `createMap` makes a Map view's map on the bundled atlas. Topographic's
// contours are made on the Device by maplibre-contour from those same heights,
// through its own protocol: no request leaves the app.
//
// The Map view, a Place's small map and Set location's map all use it (#431).
import maplibregl from "maplibre-gl/dist/maplibre-gl-csp.js";
import workerUrl from "maplibre-gl/dist/maplibre-gl-csp-worker.js?url";
import mlcontour from "maplibre-contour";
import type { GeoJSONSource, Map as MlMap, MapOptions } from "maplibre-gl";
import {
  ATLAS_BASE,
  ATLAS_SOURCES,
  CONTOUR_LAYER,
  CONTOUR_STEPS,
  HEIGHTS_PROTOCOL,
  LOOKS,
  RELIEF_BEFORE,
  atlasColors,
  atlasFeatures,
  atlasPaint,
  atlasStyle,
  contourLayers,
  contourPaint,
  contourSource,
  loadAtlas,
  reliefLayers,
  reliefPaint,
  reliefSources,
  type MapType,
} from "./atlasStyle";
import type { Dict } from "@/i18n/en";
import type { Lang } from "./api";
import { decodeHeights, encodeHeights } from "./heights";
import { recentCache } from "./recentCache";
import { sharedTiles } from "./sharedTiles";
import {
  TILE_SIZE,
  blendInside,
  enlarge,
  fadeAtLimit,
  fades,
  hasTile,
  neededTiles,
  planTile,
  readHeight,
  smoothForContours,
  tileUrl,
  type AreaTile,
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

/**
 * A bundled height tile's heights, by its path (`tileUrl`), or null where it
 * is missing or unreadable. The latest few decoded are kept: two sources and
 * their neighbours read the same ones.
 */
const bundledTile = recentCache(96, async (url) => {
  const r = await fetch(`${ATLAS_BASE}${url}`);
  if (!r.ok) return null;
  const img = await createImageBitmap(await r.blob(), { premultiplyAlpha: "none", colorSpaceConversion: "none" });
  const ctx = canvas2d(img.width, img.height);
  if (!ctx || img.width !== TILE_SIZE || img.height !== TILE_SIZE) return null;
  ctx.drawImage(img, 0, 0);
  return decodeHeights(ctx.getImageData(0, 0, img.width, img.height).data);
});

const bundledHeights = (index: HeightIndex, t: AreaTile) => bundledTile(tileUrl(index, t));

/**
 * The height at a point (latitude, longitude), in metres, from the bundled
 * heights (`readHeight`): what a Place's card on the Map says (PLAN §48).
 * Null where the bundle has none, or its tile cannot be read.
 */
export async function placeHeight(at: [number, number]): Promise<number | null> {
  const a = await loadAtlas();
  return a ? readHeight(a.heights, at, (t) => bundledHeights(a.heights, t)) : null;
}

/** A tile of heights as a picture MapLibre reads, in Terrarium. */
function heightsPicture(h: Float32Array): Promise<ImageBitmap> {
  return createImageBitmap(new ImageData(encodeHeights(h), TILE_SIZE, TILE_SIZE));
}

const FLAT = new Float32Array(TILE_SIZE * TILE_SIZE);

/** Tile `t`'s heights drawn from the bundled tile `src`: itself, or enlarged from it and its area's neighbours. */
async function tileHeights(index: HeightIndex, t: TileId, src: AreaTile): Promise<Float32Array> {
  // Only tiles the area has: the rest would be fetched for nothing.
  const around = src.z === t.z ? [src] : neededTiles(t, src).map((n) => ({ ...n, area: src.area })).filter((n) => hasTile(index, n));
  const got = new Map<string, Float32Array | null>();
  await Promise.all(around.map(async (n) => got.set(`${n.x}/${n.y}`, await bundledHeights(index, n))));
  const home = got.get(`${src.x}/${src.y}`);
  if (!home) return new Float32Array(FLAT.length);
  if (src.z === t.z) return home.slice();
  return enlarge(t, src, (n) => got.get(`${n.x}/${n.y}`) ?? null);
}

/**
 * Tile `t`'s heights (`planTile`): the bundled tile itself (`{ bundled }`, its
 * area's tile, so a caller can hand it over as it is), or the nearest coarser one enlarged; a
 * closer area eased into the coarser heights around it; flat land past the
 * bundle; faded out near the widest heights' limit. Throws where they cannot be made.
 */
async function makeHeights(t: TileId): Promise<Float32Array | { bundled: string }> {
  const a = await loadAtlas();
  const steps = a ? planTile(a.heights, t) : [];
  if (!a || !steps.length) return FLAT;
  const { west, south, east, north } = a.bbox;
  const limit: [number, number, number, number] = [west, south, east, north];
  const [first] = steps;
  if (steps.length === 1 && first.src.z === t.z && !fades(t, limit)) return { bundled: tileUrl(a.heights, first.src) };
  const layers = await Promise.all(steps.map((s) => tileHeights(a.heights, t, s.src)));
  let h: Float32Array = new Float32Array(FLAT.length);
  steps.forEach((s, i) => {
    if (s.inside && s.band) blendInside(h, layers[i], t, s.inside, s.band);
    else h = layers[i];
  });
  fadeAtLimit(h, t, limit);
  return h;
}

/**
 * The latest tiles' heights made (`makeHeights`), each made once for the
 * relief's two sources and the contours that read it (`sharedTiles`). They are
 * shared: never changed in place.
 */
const madeHeights = sharedTiles(48, async (t) => {
  try {
    return await makeHeights(t);
  } catch (e) {
    // Flat land rather than a hole in the map, but not unseen.
    console.warn(`The Map's heights for tile ${t.z}/${t.x}/${t.y} could not be made; drawing it flat.`, e);
    throw e;
  }
});

/**
 * Tile `t`'s heights (`makeHeights`), shared with its other readers; flat
 * where they could not be made, never an error. Rejects once `abort` is
 * aborted: MapLibre expects it when the map has moved on.
 */
async function heightsOf(t: TileId, abort: AbortController): Promise<Float32Array | { bundled: string }> {
  return (await madeHeights(t, abort.signal)) ?? FLAT;
}

/** `heights://z/x/y` → that tile's heights (`heightsOf`), as a Terrarium picture. */
async function loadHeights(params: { url: string }, abort: AbortController) {
  const [z, x, y] = params.url.slice(`${HEIGHTS_PROTOCOL}://`.length).split("/").map(Number);
  const h = await heightsOf({ z, x, y }, abort);
  if (h instanceof Float32Array) return { data: await heightsPicture(h) };
  try {
    // The bundled tile as it is: MapLibre decodes it.
    const r = await fetch(`${ATLAS_BASE}${h.bundled}`, { signal: abort.signal });
    if (r.ok) return { data: await r.arrayBuffer() };
  } catch (e) {
    if (abort.signal.aborted) throw e;
  }
  return { data: await heightsPicture(FLAT) };
}

/**
 * The closest heights maplibre-contour reads, enlarged exactly (`enlarge`)
 * past the bundle's own zooms; closer than this it enlarges them itself.
 * The contours' own tiles stop here too (`contourSource`).
 */
const CONTOUR_DEM_MAX_ZOOM = 14;

/**
 * Topographic's contours, made by maplibre-contour on the main thread (its
 * worker would be a blob, which the app's content policy refuses) from the
 * same heights as the relief, smoothed (`smoothForContours`) and handed over
 * decoded rather than as pictures.
 */
const contours = new mlcontour.DemSource({
  url: `${HEIGHTS_PROTOCOL}://{z}/{x}/{y}`,
  id: "contours",
  encoding: "terrarium",
  maxzoom: CONTOUR_DEM_MAX_ZOOM,
  worker: false,
});
contours.manager = new mlcontour.LocalDemManager({
  demUrlPattern: `${HEIGHTS_PROTOCOL}://{z}/{x}/{y}`,
  cacheSize: 100,
  encoding: "terrarium",
  maxzoom: CONTOUR_DEM_MAX_ZOOM,
  timeoutMs: 30_000,
  getTile: async (url, abort) => {
    const [z, x, y] = url.slice(`${HEIGHTS_PROTOCOL}://`.length).split("/").map(Number);
    const t = { z, x, y };
    const got = await heightsOf(t, abort);
    const h = got instanceof Float32Array ? got : ((await bundledTile(got.bundled)) ?? FLAT);
    // Smoothed, so the lines bend gently enough to carry their labels.
    return { data: new Blob([smoothForContours(h).buffer as ArrayBuffer]) };
  },
  decodeImage: async (blob) => ({ width: TILE_SIZE, height: TILE_SIZE, data: new Float32Array(await blob.arrayBuffer()) }),
});

/** Where the contour tiles are read, with their steps by zoom. */
const CONTOUR_URL = contours.contourProtocolUrl({
  thresholds: CONTOUR_STEPS,
  contourLayer: CONTOUR_LAYER,
  elevationKey: "ele",
  levelKey: "level",
  extent: 4096,
  buffer: 1,
});

let setUp = false;
function setUpOnce() {
  if (setUp) return;
  setUp = true;
  maplibregl.setWorkerUrl(new URL(workerUrl, document.baseURI).href);
  maplibregl.addProtocol(HEIGHTS_PROTOCOL, loadHeights);
  maplibregl.addProtocol(contours.contourProtocolId, contours.contourProtocolV4);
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
  /** The app language, which numbers on the map are written in. */
  locale: string;
}

/** MapLibre's names for the map and its controls, and the credits, in `lang`. */
export function mapWords(t: Dict, lang: Lang): MapWords {
  return {
    map: t.views.map,
    marker: t.map_marker,
    zoomIn: t.zoom_in,
    zoomOut: t.zoom_out,
    toggleCredits: t.map_credits_toggle,
    credits: t.map_credits,
    locale: lang,
  };
}

export interface AtlasMap {
  map: MlMap;
  /** Re-read the Skin's atlas colours, after a Skin or theme change. */
  restyle: () => void;
  /** Draw the map as another map type, at once: the view stays where it is. */
  setType: (type: MapType) => void;
}

/**
 * A Map view's map on the bundled atlas: smooth zoom by every input, no
 * rotation or tilt, zoom buttons, and the data sources credited. Land and sea
 * draw first; the shapes fill in when `atlas.json` arrives, and the relief,
 * in the look of `type` (Atlas when not given), once the sea is drawn over
 * them; Topographic's contours with it. Pins, being markers, wait for
 * neither. Call `canDrawMap`
 * first: without WebGL2, MapLibre falls back to
 * WebGL1, which the Map is neither built nor tested on.
 *
 * `still` makes a picture of the map rather than a map to move (a Place's
 * small map): no input moves it, and it has no controls or credits of its own.
 *
 * The caller owns it: `map.remove()` when its page closes frees its graphics
 * memory, since a browser keeps only a few WebGL contexts alive.
 */
export function createMap(
  container: HTMLElement,
  opts: Pick<MapOptions, "center" | "zoom" | "bounds" | "fitBoundsOptions"> & { words: MapWords; type?: MapType; still?: boolean },
): AtlasMap {
  const w = opts.words;
  let type: MapType = opts.type ?? "atlas";
  const look = () => LOOKS[type];
  container.dataset.mapType = type;
  setUpOnce();
  const map = new maplibregl.Map({
    container,
    style: atlasStyle(atlasColors()),
    center: opts.center,
    zoom: opts.zoom,
    bounds: opts.bounds,
    fitBoundsOptions: opts.fitBoundsOptions,
    minZoom: MIN_ZOOM,
    maxZoom: MAX_ZOOM,
    maxBounds: ATLAS_EXTENT,
    renderWorldCopies: false,
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    maxPitch: 0,
    interactive: !opts.still,
    attributionControl: opts.still ? false : { compact: true, customAttribution: w.credits },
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
  if (!opts.still) map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-left");

  let removed = false;
  map.once("remove", () => (removed = true));
  // Set once the style is in: its paint can change from then on, while tiles
  // still load. `isStyleLoaded()` is false until every tile is in, so a Skin
  // or theme change while tiles load would be lost if read from it.
  let styled = false;
  const paintColors = () => {
    const c = atlasColors();
    // The relief's layers arrive after the style: paint those that are in.
    const paints = { ...atlasPaint(c), ...reliefPaint(look(), c), ...(look().contours ? contourPaint(look(), c) : {}) };
    for (const [layer, paint] of Object.entries(paints))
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
        // The map stays drawn without relief.
        .catch((e) => console.warn("The Map's relief could not be added.", e));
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
    for (const layer of reliefLayers(look(), atlasColors())) map.addLayer(layer, RELIEF_BEFORE);
    container.dataset.relief = "true";
    showContours();
  };
  /**
   * Topographic's contours, under the sea like the relief, so no line or label
   * is drawn over water. Added the first time they are wanted, hidden in Atlas:
   * a hidden layer reads no tiles.
   */
  // Whether contour tiles have come in, for tests: what the map draws is not in the page.
  let contoursIn = false;
  const markContours = () => {
    if (contoursIn && look().contours) container.dataset.contours = "true";
    else delete container.dataset.contours;
  };
  const showContours = () => {
    if (removed || !map.getLayer("atlas-tint")) return;
    const want = look().contours;
    if (want && !map.getSource("atlas-contours")) {
      map.addSource("atlas-contours", contourSource(CONTOUR_URL));
      for (const layer of contourLayers(look(), atlasColors(), w.locale)) map.addLayer(layer, RELIEF_BEFORE);
      const arrived = () => {
        if (removed) return map.off("sourcedata", arrived);
        if (map.isSourceLoaded("atlas-contours") && map.querySourceFeatures("atlas-contours", { sourceLayer: CONTOUR_LAYER }).length) {
          contoursIn = true;
          markContours();
          map.off("sourcedata", arrived);
        }
      };
      map.on("sourcedata", arrived);
    }
    for (const id of ["atlas-contour-lines", "atlas-contour-labels"])
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", want ? "visible" : "none");
    markContours();
  };
  const setType = (next: MapType) => {
    if (removed || next === type) return;
    type = next;
    container.dataset.mapType = type;
    restyle();
    showContours();
  };
  return { map, restyle, setType };
}
