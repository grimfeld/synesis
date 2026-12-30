// The small maps (#431): a Place's page and Set location. The Map's own
// MapLibre map on the bundled atlas (`createMap`), in the chosen map type,
// with one pin. Each frees its graphics memory when it closes, since a browser
// keeps only a few WebGL contexts alive and drops the oldest past that, which
// would leave a map blank. Without WebGL2 the caller shows `SmallMapCannotDraw`
// in the map's place.
import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "cn";
import { useLang, useT } from "@/i18n";
import { useStore } from "@/lib/store";
import { canDrawMap, createMap, mapWords, Marker, type AtlasMap } from "@/lib/maplibre";
import type { LatLon } from "@/lib/map";

type Pin = InstanceType<typeof Marker>;

export interface SmallMapOptions {
  /** Where it opens, and where its pin starts. */
  center: LatLon;
  zoom: number;
  /** A picture rather than a map to move: a Place's page. */
  still?: boolean;
  /** The pin's markup; it is redrawn when this changes. */
  pinHtml: string;
  /** The pin's `data-testid`. */
  pinTestId: string;
  /** A click on the map, at latitude and longitude. */
  onClick?: (lat: number, lon: number) => void;
}

/**
 * A small map in the element given to `ref` (a callback ref, so it works
 * inside a dialog's portal). `map` and `pin` are null until it is made and
 * once it is gone; `cannotDraw` is set where there is no WebGL2. The host
 * gets `data-ready` once the map is drawn, and `data-map-type`.
 */
export function useSmallMap(opts: SmallMapOptions) {
  const s = useStore();
  const t = useT();
  const lang = useLang();
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [cannotDraw, setCannotDraw] = useState(false);
  const map = useRef<AtlasMap | null>(null);
  const pin = useRef<Pin | null>(null);
  // Read when the map is made, and on a click: not reasons to make it again.
  const latest = useRef({ opts, type: s.mapType, words: mapWords(t, lang) });
  latest.current = { opts, type: s.mapType, words: mapWords(t, lang) };

  useEffect(() => {
    if (!host) return;
    const { opts: o, type, words } = latest.current;
    let made: AtlasMap;
    try {
      // MapLibre would fall back to WebGL1, which the maps are not built or tested on.
      if (!canDrawMap()) throw new Error("no WebGL2");
      made = createMap(host, { center: [o.center[1], o.center[0]], zoom: o.zoom, words, type, still: o.still });
    } catch (e) {
      console.warn("A small map cannot be drawn:", e);
      setCannotDraw(true);
      return;
    }
    const m = made.map;
    const el = document.createElement("div");
    el.className = "map-place-icon";
    el.dataset.testid = o.pinTestId;
    el.setAttribute("aria-hidden", "true");
    el.innerHTML = o.pinHtml;
    const p = new Marker({ element: el, anchor: "center" }).setLngLat([o.center[1], o.center[0]]).addTo(m);
    m.on("click", (e) => latest.current.opts.onClick?.(e.lngLat.lat, e.lngLat.lng));
    m.once("load", () => (host.dataset.ready = "true"));
    // A dialog's box may still be settling when the map is made.
    const ro = new ResizeObserver(() => {
      const c = m.getCanvas();
      if (c.clientWidth !== host.clientWidth || c.clientHeight !== host.clientHeight) m.resize();
    });
    ro.observe(host);
    const restyle = () => made.restyle();
    window.addEventListener("skin:applied", restyle);
    map.current = made;
    pin.current = p;
    return () => {
      window.removeEventListener("skin:applied", restyle);
      ro.disconnect();
      p.remove();
      // Frees its WebGL context: reopened many times, a map must never come up blank.
      m.remove();
      map.current = null;
      pin.current = null;
      delete host.dataset.ready;
    };
  }, [host]);

  useEffect(() => {
    map.current?.setType(s.mapType);
  }, [s.mapType]);

  useEffect(() => {
    const el = pin.current?.getElement();
    if (el) el.innerHTML = opts.pinHtml;
  }, [opts.pinHtml]);

  const ref = useCallback((el: HTMLDivElement | null) => setHost(el), []);
  return { ref, map, pin, cannotDraw };
}

/** Said in a small map's place where it cannot be drawn. */
export function SmallMapCannotDraw({ text, testId, className }: { text: string; testId: string; className?: string }) {
  return (
    <div
      data-testid={testId}
      className={cn(
        "flex h-full w-full min-w-0 items-center justify-center bg-muted p-3 text-center text-xs text-muted-foreground",
        className,
      )}
    >
      <p className="min-w-0">{text}</p>
    </div>
  );
}

/** A Place's pin as the Map draws it, in its kind's colour and icon (PLAN §27.15). */
export function placePinHtml(token: string | null, glyph: string | null): string {
  const inner = glyph ?? `<span class="map-pin-dot"></span>`;
  return (
    `<div class="map-place has-pin"><span class="map-pin" style="background:var(${token ?? "--c-place"}, #c04f6b)">` +
    `<span class="map-pin-glyph">${inner}</span></span></div>`
  );
}
