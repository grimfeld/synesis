/// <reference types="cypress" />

/**
 * Wait until the Map is drawn and still: its style has loaded (`data-ready`)
 * and no move, zoom or fit is under way (`data-moving`). Pins and corners
 * placed or clicked while a fit is moving the map would land elsewhere.
 */
export function mapSettled() {
  cy.get("[data-testid=map]").should(($m) => {
    expect($m.attr("data-ready"), "map drawn").to.equal("true");
    expect($m.attr("data-moving"), "map still").to.equal(undefined);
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
