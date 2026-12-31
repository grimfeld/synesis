// Where the focus goes when MarkerLayer redraws the marks (Keyboard focus,
// CLAUDE.md): a zoom that groups or splits pins moves it to the mark's heir
// (`heirOf`), drawn even off screen, else to the Map; never to the page.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MlMap } from "../maplibre";
import type { MarkerSpec } from "../mapMarkers";

// MapLibre's Marker, as far as MarkerLayer uses it: on the map while added.
vi.mock("../maplibre", async (original) => {
  class Marker {
    private el: HTMLElement;
    private on: HTMLElement | null = null;
    constructor({ element }: { element: HTMLElement }) {
      this.el = element;
    }
    setLngLat() {
      return this;
    }
    addTo(map: { getCanvasContainer(): HTMLElement }) {
      this.on = map.getCanvasContainer();
      this.on.appendChild(this.el);
      return this;
    }
    remove() {
      this.el.remove();
      this.on = null;
      return this;
    }
  }
  return { ...(await original<object>()), Marker };
});

const { MarkerLayer } = await import("../mapMarkers");

/** A Map 800 by 600 at zoom 8 on Jerusalem. */
function fakeMap() {
  const box = document.createElement("div");
  const canvas = document.createElement("canvas");
  canvas.tabIndex = 0;
  const container = document.createElement("div");
  box.append(canvas, container);
  document.body.appendChild(box);
  const map = {
    getCanvasContainer: () => container,
    getCanvas: () => canvas,
    getContainer: () => ({ clientWidth: 800, clientHeight: 600 }),
    getCenter: () => ({ lat: 31.78, lng: 35.23 }),
    getZoom: () => 8,
    on: () => {},
    off: () => {},
  };
  return { map: map as unknown as MlMap, canvas, container };
}

const mark = (key: string, at: [number, number], holds?: string[]): MarkerSpec => ({
  key,
  at,
  className: "c",
  html: `<span data-key="${key}"></span>`,
  title: key,
  onOpen: () => {},
  holds,
});

const here: [number, number] = [31.78, 35.23];
// Far off the 800 by 600 screen at zoom 8.
const away: [number, number] = [41.9, 12.5];

afterEach(() => {
  document.body.innerHTML = "";
});

describe("MarkerLayer.set: the focus on a mark the redraw takes away", () => {
  it("goes to its heir, drawn though it is off screen", () => {
    const { map, container } = fakeMap();
    const layer = new MarkerLayer(map);
    layer.set([mark("cluster:jer", here, ["jer", "geth"])]);
    container.querySelector<HTMLElement>(".c")!.focus();
    // It splits, and the Place that led it is now off screen.
    layer.set([mark("jer", away), mark("geth", away)]);
    expect(document.activeElement?.querySelector("[data-key]")?.getAttribute("data-key")).toBe("jer");
    expect(container.contains(document.activeElement)).toBe(true);
  });

  it("goes to the Map when no mark takes it", () => {
    const { map, container, canvas } = fakeMap();
    const layer = new MarkerLayer(map);
    layer.set([mark("jer", here)]);
    container.querySelector<HTMLElement>(".c")!.focus();
    layer.set([mark("rome", here)]);
    expect(document.activeElement).toBe(canvas);
  });
});
