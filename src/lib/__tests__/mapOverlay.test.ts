// The Map's SVG overlay (#418): Borders and routes are projected once, when
// they are set, and a move only moves their group, so a detailed Border costs
// nothing per frame however many corners it has.
import { describe, expect, it } from "vitest";
import { toScreen, type LatLon, type Viewport } from "../map";
import { groupTransform, localPathOf, originOf, ShapeOverlay } from "../mapOverlay";
import type { MlMap } from "../maplibre";

/** A small seeded generator (mulberry32), so a failure can be replayed. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The points of a path, through its group's transform, in the map's pixels. */
function onScreenOf(d: string, t: { scale: number; x: number; y: number }) {
  return [...d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => ({ x: Number(m[1]) * t.scale + t.x, y: Number(m[2]) * t.scale + t.y }));
}

describe("groupTransform", () => {
  it("puts every corner where the projection does, at any view", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const r = rng(seed);
      const ring: LatLon[] = Array.from({ length: 6 }, () => [-30 + r() * 100, -25 + r() * 130]);
      const v: Viewport = {
        center: [-30 + r() * 100, -25 + r() * 130],
        zoom: 2 + r() * 13,
        width: 200 + Math.floor(r() * 1600),
        height: 200 + Math.floor(r() * 1000),
      };
      const origin = originOf([[ring]]);
      const got = onScreenOf(localPathOf([ring], false, origin), groupTransform(origin, v));
      ring.forEach((at, i) => {
        const want = toScreen(at, v);
        // The path is written to a tenth of a pixel at the closest zoom.
        expect(Math.abs(got[i].x - want.x), `seed ${seed}, x of corner ${i}`).toBeLessThan(0.06);
        expect(Math.abs(got[i].y - want.y), `seed ${seed}, y of corner ${i}`).toBeLessThan(0.06);
      });
    }
  });

  it("closes a closed ring and leaves a line open", () => {
    const ring: LatLon[] = [[31, 35], [32, 35], [32, 36]];
    const o = originOf([[ring]]);
    expect(localPathOf([ring], true, o)).toMatch(/Z$/);
    expect(localPathOf([ring], false, o)).not.toMatch(/Z/);
  });
});

/** Just enough of a MapLibre map for the overlay: a view that can move. */
function fakeMap(v: Viewport) {
  const handlers = new Map<string, (() => void)[]>();
  const box = document.createElement("div");
  const canvas = document.createElement("canvas");
  box.appendChild(canvas);
  Object.defineProperty(box, "clientWidth", { get: () => v.width });
  Object.defineProperty(box, "clientHeight", { get: () => v.height });
  const map = {
    getCenter: () => ({ lat: v.center[0], lng: v.center[1] }),
    getZoom: () => v.zoom,
    getContainer: () => box,
    getCanvasContainer: () => box,
    getCanvas: () => canvas,
    on: (e: string, f: () => void) => handlers.set(e, [...(handlers.get(e) ?? []), f]),
    off: (e: string, f: () => void) => handlers.set(e, (handlers.get(e) ?? []).filter((g) => g !== f)),
  };
  const move = (to: Partial<Viewport>) => {
    Object.assign(v, to);
    for (const f of handlers.get("move") ?? []) f();
  };
  return { map: map as unknown as MlMap, move, box };
}

describe("ShapeOverlay", () => {
  it("moves a group on a move, never rewriting its shapes", () => {
    const { map, move, box } = fakeMap({ center: [31.8, 35.2], zoom: 5, width: 800, height: 600 });
    const overlay = new ShapeOverlay(map);
    const ring: LatLon[] = [[31, 34], [33, 34], [33, 36], [31, 36]];
    overlay.set("borders", [{ rings: [ring], closed: true, attrs: { "data-testid": "map-border" } }]);
    const path = box.querySelector("[data-testid=map-border]")!;
    const group = path.parentElement!;
    const d = path.getAttribute("d");
    const before = group.getAttribute("transform");
    move({ zoom: 7.5, center: [32, 35] });
    expect(path.getAttribute("d")).toBe(d);
    expect(group.getAttribute("transform")).not.toBe(before);
    overlay.destroy();
  });
});
