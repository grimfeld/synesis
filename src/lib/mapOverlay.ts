// Shapes over the MapLibre Map that stay elements of the page: Borders,
// Journey routes, the Border being drawn and the measure's line. One SVG over
// the map's canvas and under its pins. Each shape is projected once, when it
// is set, at the Map's closest zoom; a move only changes its group's
// transform, so a frame costs the same whatever the number of corners.
// Strokes do not scale (`vector-effect` in index.css), so widths and dashes
// stay in screen pixels.
//
// Kept as SVG rather than drawn into the map, like the pins (#418): a Border
// opens its Hub on a click, shows its name on hover, and tests can find it by
// `data-testid`. There are tens of shapes, not thousands.
import { worldPoint, type LatLon, type Point, type Viewport } from "./map";
import { MAX_ZOOM, type MlMap } from "./maplibre";

const SVG = "http://www.w3.org/2000/svg";

/** One shape: rings of [lat, lon], filled when `closed`, a line otherwise. */
export interface OverlayShape {
  rings: LatLon[][];
  closed: boolean;
  /** SVG attributes: `class`, `stroke`, `fill`, `data-testid`, … */
  attrs: Record<string, string | number>;
  /** Shown on hover, in a tooltip that follows the pointer. */
  title?: string;
  onClick?: () => void;
}

/** The overlay's groups, bottom to top. */
export const OVERLAY_GROUPS = ["borders", "routes", "draft", "measure"] as const;
export type OverlayGroup = (typeof OVERLAY_GROUPS)[number];

/**
 * The view as the Map writes it for tests (`data-zoom`, `data-center`), so
 * what was worked out for a view can say which one it was.
 */
export function viewMarkOf(map: MlMap): { zoom: string; center: string } {
  const c = map.getCenter();
  return { zoom: String(Math.round(map.getZoom() * 1000) / 1000), center: `${c.lat.toFixed(3)},${c.lng.toFixed(3)}` };
}

/** What the map shows now, for the pure projection. */
export function viewportOf(map: MlMap): Viewport {
  const c = map.getCenter();
  const el = map.getContainer();
  return { center: [c.lat, c.lng], zoom: map.getZoom(), width: el.clientWidth, height: el.clientHeight };
}

/**
 * Where a group's shapes are measured from: its first corner on the world at
 * the closest zoom. Kept near the shapes, so their path holds small numbers
 * that stay exact to a tenth of a pixel at that zoom.
 */
export function originOf(shapes: LatLon[][][]): Point {
  for (const rings of shapes) for (const ring of rings) if (ring.length) return worldPoint(ring[0], MAX_ZOOM);
  return { x: 0, y: 0 };
}

/** An SVG path through the rings, in pixels at the closest zoom from `origin`. */
export function localPathOf(rings: LatLon[][], closed: boolean, origin: Point): string {
  let d = "";
  for (const ring of rings) {
    ring.forEach((at, i) => {
      const p = worldPoint(at, MAX_ZOOM);
      d += `${i === 0 ? "M" : "L"}${(p.x - origin.x).toFixed(1)} ${(p.y - origin.y).toFixed(1)}`;
    });
    if (closed && ring.length) d += "Z";
  }
  return d;
}

/**
 * What puts a group measured from `origin` where the view shows it: a point
 * `p` of its path is drawn at `p · scale + (x, y)` in the map's box, which is
 * `toScreen` of the place it was projected from.
 */
export function groupTransform(origin: Point, v: Viewport): { scale: number; x: number; y: number } {
  const scale = 2 ** (v.zoom - MAX_ZOOM);
  const c = worldPoint(v.center, v.zoom);
  return { scale, x: origin.x * scale - c.x + v.width / 2, y: origin.y * scale - c.y + v.height / 2 };
}

interface Group {
  el: SVGGElement;
  origin: Point;
  /** Whether it holds a shape: an empty group is not moved. */
  drawn: boolean;
}

export class ShapeOverlay {
  readonly svg: SVGSVGElement;
  private readonly groups: Record<OverlayGroup, Group>;
  private tip: HTMLDivElement | null = null;
  private readonly onMove = () => this.redraw();

  constructor(private map: MlMap) {
    this.svg = document.createElementNS(SVG, "svg");
    this.svg.classList.add("map-overlay");
    this.svg.setAttribute("aria-hidden", "true");
    const group = (name: OverlayGroup): Group => {
      const el = document.createElementNS(SVG, "g");
      el.dataset.group = name;
      this.svg.appendChild(el);
      return { el, origin: { x: 0, y: 0 }, drawn: false };
    };
    // Bottom to top, in the order of OVERLAY_GROUPS.
    this.groups = { borders: group("borders"), routes: group("routes"), draft: group("draft"), measure: group("measure") };
    // Over the canvas, under the pins MapLibre adds to the same container.
    const box = map.getCanvasContainer();
    box.insertBefore(this.svg, map.getCanvas().nextSibling);
    map.on("move", this.onMove);
    map.on("resize", this.onMove);
  }

  /** Replace one group's shapes, projected once here. */
  set(name: OverlayGroup, shapes: OverlayShape[]) {
    const g = this.groups[name];
    g.el.replaceChildren();
    // A shape replaced under the pointer never sends its mouseleave.
    this.hideTip();
    g.origin = originOf(shapes.map((sh) => sh.rings));
    g.drawn = shapes.length > 0;
    for (const shape of shapes) {
      const el = document.createElementNS(SVG, "path");
      for (const [k, v] of Object.entries(shape.attrs)) el.setAttribute(k, String(v));
      el.setAttribute("d", localPathOf(shape.rings, shape.closed, g.origin));
      if (shape.title) {
        const title = shape.title;
        el.addEventListener("mousemove", (e) => this.showTip(title, e));
        el.addEventListener("mouseleave", () => this.hideTip());
      }
      if (shape.onClick) {
        el.classList.add("is-interactive");
        el.addEventListener("click", shape.onClick);
      }
      g.el.appendChild(el);
    }
    if (g.drawn) this.place(g, viewportOf(this.map));
  }

  /** The Map's own tooltip, which follows the pointer. */
  private showTip(text: string, e: MouseEvent) {
    const box = this.map.getContainer();
    if (!this.tip) {
      this.tip = document.createElement("div");
      this.tip.className = "map-tip map-tip--sticky";
      this.tip.dataset.testid = "map-tip";
      box.appendChild(this.tip);
    }
    const r = box.getBoundingClientRect();
    this.tip.textContent = text;
    this.tip.style.left = `${e.clientX - r.left}px`;
    this.tip.style.top = `${e.clientY - r.top}px`;
    this.tip.hidden = false;
  }

  private hideTip() {
    if (this.tip) this.tip.hidden = true;
  }

  /** Move every group to the current view: no shape is projected again. */
  redraw() {
    const v = viewportOf(this.map);
    for (const name of OVERLAY_GROUPS) if (this.groups[name].drawn) this.place(this.groups[name], v);
  }

  private place(g: Group, v: Viewport) {
    const t = groupTransform(g.origin, v);
    g.el.setAttribute("transform", `translate(${t.x} ${t.y}) scale(${t.scale})`);
  }

  destroy() {
    this.map.off("move", this.onMove);
    this.map.off("resize", this.onMove);
    this.svg.remove();
    this.tip?.remove();
  }
}
