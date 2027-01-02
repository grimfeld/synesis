/// <reference types="cypress" />

/**
 * How long the relief may take to draw once its layers are in. On a graphics
 * card it is a moment; CI draws in software, where every frame holds up the
 * height tiles read behind it. Measured from opening the Map to `data-ready`
 * (#497): 7 to 8 s on an idle 4-core machine, 15 to 18 s on a busy one, and
 * 1 to 2 s with the same tiles and nothing drawn.
 *
 * A second Map's relief may also start that late. MapLibre has one worker for
 * every Map on the page, which takes its work in order, so the second Map's
 * shapes wait for the height tiles the first still wants (about 28 after a
 * zoom). Measured from opening the second Map to its `data-relief`: 1.4 to
 * 2.3 s on an idle 4-core machine, 3.4 to 5.3 s with 4 busy loops beside it,
 * and 6.8 to 8.4 s with 12. It always came.
 */
const SOFTWARE_DRAW_MS = 30000;

/**
 * Wait until the Map at `selector` is drawn and still: its shapes are in and
 * its relief started (`data-relief`), every tile is drawn (`data-ready`), and
 * no move, zoom or fit is under way (`data-moving`). Pins and corners placed or
 * clicked while a fit is moving the map would land elsewhere. The relief and the
 * drawing get longer than usual (`SOFTWARE_DRAW_MS`); coming to rest does not.
 * It reads the first match only, so with two Panes name the one meant.
 */
export function mapSettledAt(selector: string) {
  cy.get(selector, { timeout: SOFTWARE_DRAW_MS }).should("have.attr", "data-relief", "true");
  cy.get(selector, { timeout: SOFTWARE_DRAW_MS }).should(($m) => {
    expect($m.attr("data-ready"), "map drawn").to.equal("true");
  });
  cy.get(selector).should(($m) => {
    expect($m.attr("data-moving"), "map still").to.equal(undefined);
    // Pins are grouped into Clusters again once a zoom comes to rest (PLAN §48).
    expect($m.attr("data-clustered-at"), "pins grouped for this zoom").to.equal($m.attr("data-zoom"));
  });
}

/** Wait until the Map is drawn and still (`mapSettledAt`). */
export function mapSettled() {
  mapSettledAt("[data-testid=map]");
}

/**
 * Press Show all once the Map is drawn, and wait until it rests on every
 * Place shown: the Map first opens on Israel and the Jordan valley, so a Place
 * farther off is not drawn until then.
 */
export function showAll() {
  mapSettled();
  cy.get("[data-testid=map-show-all]").click();
  mapSettled();
}

/**
 * Show every Place with Show all, and wait until the Map comes to rest: the
 * demo vault's spread, Rome to Babylon, pulls the view far back from Israel
 * and the Jordan valley, where the Map first opens, so a fit that never ran
 * fails here.
 */
export function mapFitted() {
  showAll();
  cy.get("[data-testid=map]").should(($m) => {
    expect(Number($m.attr("data-zoom")), "zoomed out to every Place").to.be.lessThan(5);
  });
}

/** Kept apart, so two corners are never read as one double click. */
const DOUBLE_CLICK_MS = 300;

/**
 * Click the Map at each of `points`, then double-click the last one, the way
 * a Border's corners are placed.
 */
export function placeCorners(points: [number, number][]) {
  const map = () => cy.get("[data-testid=map]");
  mapSettled();
  points.slice(0, -1).forEach(([x, y], i) => {
    map().click(x, y);
    cy.get("[data-testid=border-corner]").should("have.length", i + 1);
    cy.wait(DOUBLE_CLICK_MS);
  });
  map().dblclick(...points[points.length - 1]);
}

/**
 * A finger tap at (x,y) in the page, on whatever is there: what a phone sends,
 * short of the click it may add.
 */
function fingerTap(doc: Document, x: number, y: number, id: number) {
  const el = doc.elementFromPoint(x, y);
  if (!el) throw new Error(`nothing to tap at ${x},${y}`);
  for (const type of ["pointerdown", "pointerup"])
    el.dispatchEvent(
      new PointerEvent(type, {
        pointerId: id,
        pointerType: "touch",
        isPrimary: true,
        clientX: x,
        clientY: y,
        button: 0,
        buttons: type === "pointerup" ? 0 : 1,
        bubbles: true,
        cancelable: true,
      }),
    );
}

/**
 * Tap the Map with a finger at each of `points` (relative to the Map's top
 * left), then tap the last one twice, the way a Border's corners are placed
 * on a phone. With `close: false`, the corners are only placed.
 */
export function tapCorners(points: [number, number][], { close = true } = {}) {
  mapSettled();
  const canvas = () => cy.get("[data-testid=map] .maplibregl-canvas");
  let id = 1;
  const tapAt = (doc: Document, r: DOMRect, [x, y]: [number, number]) => fingerTap(doc, r.left + x, r.top + y, id++);
  const placed = close ? points.slice(0, -1) : points;
  placed.forEach((p, i) => {
    canvas().then(($c) => tapAt($c[0].ownerDocument, $c[0].getBoundingClientRect(), p));
    cy.get("[data-testid=border-corner]").should("have.length", i + 1);
    // Kept apart, so two corners are never read as one double tap.
    cy.wait(DOUBLE_CLICK_MS + 150);
  });
  if (!close) return;
  // The last corner, tapped twice at once; the second tap lands a few pixels
  // off, as a finger does.
  const [x, y] = points[points.length - 1];
  canvas().then(($c) => {
    const doc = $c[0].ownerDocument;
    const r = $c[0].getBoundingClientRect();
    tapAt(doc, r, [x, y]);
    tapAt(doc, r, [x + 4, y - 3]);
  });
}

/** Drag a Border's corner with one finger by (dx,dy), in touch events, as the map library reads a finger. */
export function touchDragCorner(index: number, dx: number, dy: number) {
  cy.get("[data-testid=border-corner]")
    .eq(index)
    .then(($s) => {
      const el = $s[0];
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      const touch = (cx: number, cy2: number) => new Touch({ identifier: 7, target: el, clientX: cx, clientY: cy2 });
      const send = (type: string, t: Touch, down: boolean) =>
        el.dispatchEvent(
          new TouchEvent(type, {
            touches: down ? [t] : [],
            targetTouches: down ? [t] : [],
            changedTouches: [t],
            bubbles: true,
            cancelable: true,
          }),
        );
      send("touchstart", touch(x, y), true);
      for (let i = 1; i <= 8; i++) send("touchmove", touch(x + (dx * i) / 8, y + (dy * i) / 8), true);
      send("touchend", touch(x + dx, y + dy), false);
    });
}

/**
 * Take WebGL2 away from the page loaded now, as on a device without it
 * (#424): every canvas answers `null` for a `webgl2` context, so the Map
 * cannot be drawn and shows its page of Places and Journeys instead. Call it
 * after `cy.openApp()` and before opening the Map; the next visit undoes it.
 */
export function withoutWebGL2() {
  cy.window().then((win) => {
    const proto = win.HTMLCanvasElement.prototype;
    const getContext = proto.getContext;
    cy.stub(proto, "getContext").callsFake(function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      return kind === "webgl2" ? null : getContext.call(this, kind, ...(rest as []));
    });
  });
}

/**
 * Keep count of the WebGL2 contexts the page loaded now makes, so a test can
 * ask how many are still alive (`liveWebGL2`): a map that frees its graphics
 * memory when it closes loses its context. Call it after `cy.openApp()`.
 */
export function trackWebGL2() {
  cy.window().then((win) => {
    const made: WebGL2RenderingContext[] = [];
    (win as unknown as { __webgl2: WebGL2RenderingContext[] }).__webgl2 = made;
    const proto = win.HTMLCanvasElement.prototype;
    const getContext = proto.getContext;
    cy.stub(proto, "getContext").callsFake(function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      const ctx = getContext.call(this, kind, ...(rest as []));
      if (kind === "webgl2" && ctx && !made.includes(ctx as WebGL2RenderingContext)) made.push(ctx as WebGL2RenderingContext);
      return ctx;
    });
  });
}

/**
 * Wait until at most `n` of the WebGL2 contexts made since `trackWebGL2` are
 * still alive: the maps on screen. A browser keeps only a few, and drops the
 * oldest past that, so a map left holding one would leave a later one blank.
 */
export function liveWebGL2AtMost(n: number) {
  cy.window().should((win) => {
    const made = (win as unknown as { __webgl2?: WebGL2RenderingContext[] }).__webgl2 ?? [];
    expect(made.length, "WebGL2 contexts made").to.be.greaterThan(0);
    expect(made.filter((gl) => !gl.isContextLost()).length, "WebGL2 contexts alive").to.be.at.most(n);
  });
}

/**
 * The Cluster on the Map that holds the Place `id` (PLAN §48), if any is
 * drawn: found by the ids it stands for, never by its localized name.
 */
export function clusterHolding($map: JQuery<HTMLElement>, id: string): HTMLElement | undefined {
  return $map[0].querySelector<HTMLElement>(clusterSelector(id)) ?? undefined;
}

/** A selector for the Cluster that holds the Place `id`. */
export function clusterSelector(id: string): string {
  return `[data-testid=map-cluster][data-ids~="${id}"]`;
}

/**
 * Bring the pin of the Place `title` out of any Cluster, as a reader would:
 * click the Cluster holding it, which zooms until its pins part, and again
 * while it is still in one. Fails when a click lists them instead.
 */
export function revealPin(title: string, selector = "[data-testid=map]") {
  cy.docByTitle(title).then((p) => {
    const step = (left: number) => {
      mapSettledAt(selector);
      cy.get(selector).then(($m) => {
        const c = clusterHolding($m, p.id);
        if (!c) return;
        if (left === 0) throw new Error(`${title} is still in a Cluster`);
        const before = $m.attr("data-zoom");
        cy.wrap(c).find(".map-pin").click({ force: true });
        cy.get(`${selector} [data-testid=map-cluster-list]`).should("not.exist");
        // The zoom has begun, or ended already: settled now means at rest after it.
        cy.get(selector).should(($n) => expect($n.attr("data-zoom"), "zoomed in").not.to.equal(before));
        step(left - 1);
      });
    };
    step(6);
    cy.get(`${selector} [data-testid=map-pin][data-id="${p.id}"]`).should("exist");
  });
}

/**
 * Open the list of the Cluster holding the Place `title`, as a reader would:
 * click it, which zooms while some of its pins can still part, and again until
 * it lists the ones no zoom parts (PLAN §48). Fails when it never lists them.
 */
export function openClusterList(title: string, selector = "[data-testid=map]") {
  cy.docByTitle(title).then((p) => {
    const step = (left: number) => {
      mapSettledAt(selector);
      cy.get(selector).then(($m) => {
        const c = clusterHolding($m, p.id);
        if (!c) throw new Error(`${title} is in no Cluster`);
        const before = $m.attr("data-zoom");
        cy.wrap(c).find(".map-pin").click({ force: true });
        // Listed, or zooming in: the zoom has begun, or ended already.
        cy.get(selector).should(($n) => {
          const listed = $n[0].parentElement!.querySelector("[data-testid=map-cluster-list]");
          expect(!!listed || $n.attr("data-zoom") !== before, "listed or zoomed in").to.equal(true);
        });
        cy.get(selector).then(($n) => {
          if ($n[0].parentElement!.querySelector("[data-testid=map-cluster-list]")) return;
          if (left === 0) throw new Error(`${title}'s Cluster never lists its Places`);
          step(left - 1);
        });
      });
    };
    step(6);
  });
}

/** A selector for the Place `id` as the Map draws it: its own pin, or the Cluster holding it. */
export function drawnSelector(id: string, selector = "[data-testid=map]"): string {
  return `${selector} [data-testid=map-pin][data-id="${id}"], ${selector} ${clusterSelector(id)}`;
}

/** The ids of every Place drawn, alone or in a Cluster, sorted. */
export function drawnIds(selector = "[data-testid=map]") {
  return cy.get(selector).then(($m) => {
    const pins = [...$m[0].querySelectorAll<HTMLElement>("[data-testid=map-pin]")].map((el) => el.dataset.id ?? "");
    const held = [...$m[0].querySelectorAll<HTMLElement>("[data-testid=map-cluster]")].flatMap((el) =>
      (el.dataset.ids ?? "").split(" "),
    );
    return [...pins, ...held].sort();
  });
}
