// Shapes over the MapLibre Map that stay elements of the page: Borders,
// Journey routes and the Border being drawn. One SVG over the map's canvas
// and under its pins, redrawn in the same frame as the map on every move,
// with the pure projection (`toScreen`) so it matches at any zoom.
//
// Kept as SVG rather than drawn into the map, like the pins (#418): a Border
// opens its Hub on a click, shows its name on hover, and tests can find it by
// `data-testid`. There are tens of shapes, not thousands.
import type { MlMap } from "./maplibre";
import { toScreen, type LatLon, type Viewport } from "./map";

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
export const OVERLAY_GROUPS = ["borders", "routes", "draft"] as const;
export type OverlayGroup = (typeof OVERLAY_GROUPS)[number];

/** What the map shows now, for the pure projection. */
export function viewportOf(map: MlMap): Viewport {
  const c = map.getCenter();
  const el = map.getContainer();
  return { center: [c.lat, c.lng], zoom: map.getZoom(), width: el.clientWidth, height: el.clientHeight };
}

/** An SVG path through the rings at a view. */
export function pathOf(rings: LatLon[][], closed: boolean, v: Viewport): string {
  let d = "";
  for (const ring of rings) {
    ring.forEach((at, i) => {
      const { x, y } = toScreen(at, v);
      d += `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
    });
    if (closed && ring.length) d += "Z";
  }
  return d;
}

export class ShapeOverlay {
  readonly svg: SVGSVGElement;
  private groups = new Map<OverlayGroup, SVGGElement>();
  private shapes = new Map<OverlayGroup, { shape: OverlayShape; el: SVGPathElement }[]>();
  private tip: HTMLDivElement | null = null;
  private readonly onMove = () => this.redraw();

  constructor(private map: MlMap) {
    this.svg = document.createElementNS(SVG, "svg");
    this.svg.classList.add("map-overlay");
    this.svg.setAttribute("aria-hidden", "true");
    for (const g of OVERLAY_GROUPS) {
      const el = document.createElementNS(SVG, "g");
      el.dataset.group = g;
      this.svg.appendChild(el);
      this.groups.set(g, el);
      this.shapes.set(g, []);
    }
    // Over the canvas, under the pins MapLibre adds to the same container.
    const box = map.getCanvasContainer();
    box.insertBefore(this.svg, map.getCanvas().nextSibling);
    map.on("move", this.onMove);
    map.on("resize", this.onMove);
  }

  /** Replace one group's shapes. */
  set(group: OverlayGroup, shapes: OverlayShape[]) {
    const g = this.groups.get(group)!;
    g.replaceChildren();
    // A shape replaced under the pointer never sends its mouseleave.
    this.hideTip();
    const drawn = shapes.map((shape) => {
      const el = document.createElementNS(SVG, "path");
      for (const [k, v] of Object.entries(shape.attrs)) el.setAttribute(k, String(v));
      if (shape.title) {
        const title = shape.title;
        el.addEventListener("mousemove", (e) => this.showTip(title, e));
        el.addEventListener("mouseleave", () => this.hideTip());
      }
      if (shape.onClick) {
        el.classList.add("is-interactive");
        el.addEventListener("click", shape.onClick);
      }
      g.appendChild(el);
      return { shape, el };
    });
    this.shapes.set(group, drawn);
    this.draw(drawn);
  }

  /** The Map's own tooltip beside the pointer, as Leaflet's sticky one was. */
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

  /** Redraw every shape at the current view. */
  redraw() {
    for (const drawn of this.shapes.values()) this.draw(drawn);
  }

  private draw(drawn: { shape: OverlayShape; el: SVGPathElement }[]) {
    if (!drawn.length) return;
    const v = viewportOf(this.map);
    for (const { shape, el } of drawn) el.setAttribute("d", pathOf(shape.rings, shape.closed, v));
  }

  destroy() {
    this.map.off("move", this.onMove);
    this.map.off("resize", this.onMove);
    this.svg.remove();
    this.tip?.remove();
  }
}
