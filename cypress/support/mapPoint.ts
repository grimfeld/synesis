// Pointing at the Map (#567): a spot of empty land, a right-click there, and a
// finger held still there. Shared by the component tests and the e2e suite.

/** A point on the Map's canvas, in page coordinates and from the canvas's top left. */
export interface MapPoint {
  clientX: number;
  clientY: number;
  x: number;
  y: number;
}

/**
 * A spot of bare canvas far from every pin and name, `margin` pixels clear
 * of each, scanned from the top left (or from the bottom right with `last`).
 * With `border`, a spot inside a region's drawn Border counts as land too
 * (close in, a Border covers the land); with `border: "only"`, only such a
 * spot does. With `farthest`, the spot farthest from every pin and name, at
 * least `margin` from each: pins crowd a phone's Map.
 */
export function emptyLand({
  margin = 60,
  last = false,
  border = false,
  farthest = false,
}: { margin?: number; last?: boolean; border?: boolean | "only"; farthest?: boolean } = {}): Cypress.Chainable<MapPoint> {
  return cy.get("[data-testid=map] .maplibregl-canvas").then(($c) => {
    const canvas = $c[0];
    const doc = canvas.ownerDocument;
    const box = canvas.getBoundingClientRect();
    const marks = [...doc.querySelectorAll("[data-testid=map] .maplibregl-marker")].map((m) => m.getBoundingClientRect());
    const far = (x: number, y: number) =>
      marks.every((r) => x < r.left - margin || x > r.right + margin || y < r.top - margin || y > r.bottom + margin);
    const gap = (x: number, y: number) =>
      Math.min(Infinity, ...marks.map((r) => Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom))));
    const land = (x: number, y: number) => {
      const hit = doc.elementFromPoint(x, y);
      const inBorder = !!hit?.matches("[data-testid=map] path[data-testid=map-border]");
      if (border === "only") return inBorder;
      return hit === canvas || (border && inBorder);
    };
    const spots: [number, number][] = [];
    for (let y = box.top + 40; y < box.bottom - 40; y += 20)
      for (let x = box.left + 40; x < box.right - 40; x += 20) spots.push([x, y]);
    if (last) spots.reverse();
    let hit: [number, number] | undefined;
    if (farthest) {
      let best = -1;
      for (const [x, y] of spots) {
        if (!land(x, y)) continue;
        const g = gap(x, y);
        if (g >= margin && g > best) [best, hit] = [g, [x, y]];
      }
    } else hit = spots.find(([x, y]) => land(x, y) && far(x, y));
    if (!hit) throw new Error("no empty land on the Map");
    const [clientX, clientY] = hit;
    return { clientX, clientY, x: clientX - box.left, y: clientY - box.top };
  });
}

/**
 * The latitude and longitude under a point of the Map's canvas, worked out
 * from the view the Map reports (`data-center`, `data-zoom`) in Web Mercator,
 * the way the map library draws it (512-pixel tiles): good to a few
 * hundredths of a degree, as `data-center` is rounded.
 */
export function lngLatAt(p: MapPoint): Cypress.Chainable<{ lat: number; lng: number }> {
  return cy.get("[data-testid=map]").then(($m) => {
    const el = $m[0];
    const [cLat, cLng] = (el.dataset.center ?? "").split(",").map(Number);
    const zoom = Number(el.dataset.zoom);
    const canvas = el.querySelector("canvas")!.getBoundingClientRect();
    const world = 512 * 2 ** zoom;
    const yOf = (lat: number) => (1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2;
    const lng = cLng + ((p.x - canvas.width / 2) / world) * 360;
    const y = yOf(cLat) + (p.y - canvas.height / 2) / world;
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
    return { lat, lng };
  });
}

const touch = (el: Element, type: string, x: number, y: number, id = 1) =>
  el.dispatchEvent(
    new PointerEvent(type, {
      pointerId: id,
      pointerType: "touch",
      isPrimary: id === 1,
      clientX: x,
      clientY: y,
      button: 0,
      buttons: type === "pointerup" || type === "pointercancel" ? 0 : 1,
      bubbles: true,
      cancelable: true,
    }),
  );

/** A finger put down at `p` on the Map, held still past the hold (500 ms), then lifted. */
export function holdOnMap(p: MapPoint, { moveBy = 0 } = {}) {
  cy.get("[data-testid=map] .maplibregl-canvas").then(($c) => {
    const el = $c[0];
    touch(el, "pointerdown", p.clientX, p.clientY);
    // A drag first, when asked: past the slop at once, then still.
    if (moveBy) for (let i = 1; i <= 4; i++) touch(el, "pointermove", p.clientX + (moveBy * i) / 4, p.clientY);
  });
  cy.wait(700);
  cy.get("[data-testid=map] .maplibregl-canvas").then(($c) => touch($c[0], "pointerup", p.clientX + moveBy, p.clientY));
}

/** A right-click at `p` on the Map, on whatever is there. */
export function rightClickMap(p: MapPoint) {
  cy.get("[data-testid=map] .maplibregl-canvas").rightclick(p.x, p.y);
}
