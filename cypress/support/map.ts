/// <reference types="cypress" />

/** Leaflet takes two clicks closer than this for a double tap, wherever they land. */
const DOUBLE_TAP_MS = 200;

/**
 * Click the Map at each of `points`, then double-click the last one, the way
 * a Border's corners are placed. Leaflet lets a mouse click twice as fast as it
 * likes, but Cypress's clicks do not say they come from a mouse, so they are
 * kept further apart than a double tap.
 */
export function placeCorners(points: [number, number][]) {
  const map = () => cy.get("[data-testid=map]");
  // A view still being fitted to the Places would move under the corners.
  cy.get("[data-testid=map] .leaflet-zoom-anim").should("not.exist");
  points.slice(0, -1).forEach(([x, y], i) => {
    map().click(x, y);
    cy.get("[data-testid=border-corner]").should("have.length", i + 1);
    cy.wait(DOUBLE_TAP_MS + 50);
  });
  map().dblclick(...points[points.length - 1]);
}
