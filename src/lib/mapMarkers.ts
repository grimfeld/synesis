// Page elements on the MapLibre Map (#418): Places' pins, Event marks and
// route arrows. They stay elements of the page so they can be focused, read
// by a screen reader and found by `data-testid`. Off-screen ones are not
// drawn (`onScreen`), and names are laid out with the pure projection
// (`hiddenAt`), so both hold at any zoom, whole or not.
import { Marker, type MlMap } from "./maplibre";
import { hiddenAt, onScreen, type LatLon, type PlacedName } from "./map";
import { viewportOf } from "./mapOverlay";

/** One element on the map. */
export interface MarkerSpec {
  /** Unique within its layer. */
  key: string;
  at: LatLon;
  /** The class of the zero-size box the element is drawn around. */
  className: string;
  html: string;
  /** Stacking: the higher, the more on top. */
  z?: number;
  /**
   * Its name, read out: a button's with `onOpen` (and shown on hover), an
   * image's without. With no title the element is hidden from assistive tech.
   */
  title?: string;
  /**
   * Show `title` in the Map's own tooltip (`.map-tip`, placed by the CSS of
   * `className`) on hover and keyboard focus, rather than the browser's.
   */
  tip?: boolean;
  /** CSS custom properties on the element, for its html and its tooltip. */
  vars?: Record<string, string | number>;
  /** A click, Enter or Space: `by` says which, so a card opened by keyboard can take the focus. */
  onOpen?: (by: "pointer" | "keyboard") => void;
  /**
   * A double-click, after the two clicks have opened it: a Place's pin opens
   * its Hub (PLAN §48). It never reaches the map, which would zoom.
   */
  onDouble?: () => void;
  /** A Place's name, laid out so names never overlap (PLAN §27.10). */
  label?: Omit<PlacedName, "at" | "name">;
  /**
   * The keys of the marks it stands for: a Cluster's Places. When a redraw
   * takes away the mark that held the focus, the focus goes on (`heirOf`).
   */
  holds?: string[];
}

/**
 * Which of `specs` takes the focus from a mark the Map no longer draws
 * (Keyboard focus, CLAUDE.md): the same mark drawn again; else the Cluster it
 * joined; else, for a Cluster that split, the first of its Places still drawn,
 * its lead first.
 */
export function heirOf(lost: Pick<MarkerSpec, "key" | "holds">, specs: MarkerSpec[]): MarkerSpec | undefined {
  const byKey = new Map(specs.map((s) => [s.key, s]));
  const same = byKey.get(lost.key) ?? specs.find((s) => s.holds?.includes(lost.key));
  if (same) return same;
  for (const k of lost.holds ?? []) {
    const heir = byKey.get(k) ?? specs.find((s) => s.holds?.includes(k));
    if (heir) return heir;
  }
  return undefined;
}

interface Drawn {
  spec: MarkerSpec;
  el: HTMLElement;
  marker: InstanceType<typeof Marker> | null;
}

/** Whether an event's target is one of these elements, or inside one, rather than the map. */
export function isMarkerTarget(t: EventTarget | null | undefined): boolean {
  return t instanceof Element && !!t.closest(".maplibregl-marker");
}

/** Whether a map event started on one of these elements rather than the map. */
export function onMarker(e: { originalEvent?: Event }): boolean {
  return isMarkerTarget(e.originalEvent?.target);
}

export class MarkerLayer {
  private drawn: Drawn[] = [];
  private frame = 0;
  private zoomTimer = 0;
  private readonly onMove = () => {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.cull();
    });
  };
  private readonly onZoom = () => {
    window.clearTimeout(this.zoomTimer);
    this.zoomTimer = window.setTimeout(() => this.relabel(), 120);
  };
  private readonly onEnd = () => {
    this.cull();
    this.relabel();
  };

  constructor(private map: MlMap) {
    // A focused element kept off screen goes once it lets the focus go.
    map.getCanvasContainer().addEventListener("focusout", this.onMove);
    map.on("move", this.onMove);
    map.on("zoom", this.onZoom);
    map.on("moveend", this.onEnd);
    map.on("resize", this.onEnd);
  }

  /**
   * Replace every element with these. The focus held by one of them moves to
   * its heir (`heirOf`), drawn even off screen (it stays until it lets the
   * focus go), else to the Map, so a zoom that groups or splits pins never
   * drops it on the page.
   */
  set(specs: MarkerSpec[]) {
    const focused = this.drawn.find((d) => d.marker && d.el.contains(document.activeElement));
    for (const d of this.drawn) d.marker?.remove();
    this.drawn = specs.map((spec) => ({ spec, el: markerElement(spec), marker: null }));
    this.cull();
    this.relabel();
    if (!focused) return;
    const heir = heirOf(focused.spec, specs);
    const to = heir && this.drawn.find((d) => d.spec === heir);
    if (to) {
      this.add(to);
      to.el.focus({ preventScroll: true });
    } else this.map.getCanvas().focus({ preventScroll: true });
  }

  /** Put it on the Map, if it is not already. */
  private add(d: Drawn) {
    if (d.marker) return;
    d.marker = new Marker({ element: d.el, anchor: "center" }).setLngLat([d.spec.at[1], d.spec.at[0]]).addTo(this.map);
    // MapLibre sets its own classes; the stacking is ours.
    if (d.spec.z != null) d.el.style.zIndex = String(d.spec.z);
  }

  /** Add what came on screen, remove what left it, unless it holds the focus. */
  cull() {
    const v = viewportOf(this.map);
    for (const d of this.drawn) {
      const show = onScreen(d.spec.at, v);
      if (show) this.add(d);
      else if (d.marker && !d.el.contains(document.activeElement)) {
        // One that holds the focus stays, off screen, until it lets it go
        // (arrow keys on a pin pan the map): the focus never falls to the page.
        d.marker.remove();
        d.marker = null;
      }
    }
  }

  /**
   * Hide the names that would overlap, least-mentioned first, and never a
   * Stop's. A name's size is measured, since it depends on its font, its
   * kind's style and the Text scale; where it sits comes from the view.
   */
  relabel() {
    const places: PlacedName[] = [];
    const names = new Map<string, HTMLElement>();
    for (const d of this.drawn) {
      const l = d.spec.label;
      if (!l || !d.marker) continue;
      const name = d.el.querySelector<HTMLElement>(".map-name");
      const r = name?.getBoundingClientRect();
      const size = r && (r.width > 0 || r.height > 0) ? { w: r.width, h: r.height } : null;
      if (name && size) names.set(l.id, name);
      places.push({ ...l, at: d.spec.at, name: size });
    }
    const hidden = hiddenAt(places, viewportOf(this.map));
    for (const [id, el] of names) el.classList.toggle("is-hidden", hidden.has(id));
  }

  destroy() {
    cancelAnimationFrame(this.frame);
    window.clearTimeout(this.zoomTimer);
    this.map.getCanvasContainer().removeEventListener("focusout", this.onMove);
    this.map.off("move", this.onMove);
    this.map.off("zoom", this.onZoom);
    this.map.off("moveend", this.onEnd);
    this.map.off("resize", this.onEnd);
    for (const d of this.drawn) d.marker?.remove();
    this.drawn = [];
  }
}

export function markerElement(spec: MarkerSpec): HTMLElement {
  const el = document.createElement("div");
  el.className = spec.className;
  el.innerHTML = spec.html;
  for (const [k, v] of Object.entries(spec.vars ?? {})) el.style.setProperty(k, String(v));
  if (spec.title && spec.tip) {
    const tip = document.createElement("span");
    tip.className = "map-tip";
    tip.dataset.testid = "map-tip";
    // The element's own name already reads it out.
    tip.setAttribute("aria-hidden", "true");
    tip.textContent = spec.title;
    el.appendChild(tip);
    const show = (on: boolean) => () => el.classList.toggle("is-tipped", on);
    el.addEventListener("mouseenter", show(true));
    el.addEventListener("mouseleave", show(false));
    el.addEventListener("focus", show(true));
    el.addEventListener("blur", show(false));
  } else if (spec.title && spec.onOpen) el.title = spec.title;
  // A role and name of its own, set before MapLibre adds it: a marker without
  // them becomes an English "Map marker" button that does nothing.
  if (!spec.onOpen) {
    // A name that opens nothing (a region's) is read as its name; a mark
    // with none (a route's arrow) is decoration.
    if (spec.title) {
      el.setAttribute("role", "img");
      el.setAttribute("aria-label", spec.title);
    } else {
      el.setAttribute("role", "presentation");
      el.setAttribute("aria-hidden", "true");
    }
  } else {
    const open = spec.onOpen;
    el.tabIndex = 0;
    el.setAttribute("role", "button");
    el.setAttribute("aria-label", spec.title ?? "");
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      open("pointer");
    });
    el.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      e.stopPropagation();
      open("keyboard");
    });
    const double = spec.onDouble;
    if (double)
      el.addEventListener("dblclick", (e) => {
        e.stopPropagation();
        e.preventDefault();
        double();
      });
  }
  return el;
}
