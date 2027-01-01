// What several of the Map's component tests share (cypress/component/map*.cy.ts):
// its marks, its card, its follow panel, and the demo Vault's Places and Journeys they name.
import { mapFitted, mapSettled, revealPin } from "./map";

export const card = () => cy.get("[data-testid=map-pin-card]");

/**
 * A Place's pin, the round badge itself: the name may be hidden where Places
 * crowd. Brought out of the Cluster it joins first (PLAN §48), as a reader would.
 */
export const pin = (title: string) => {
  revealPin(title);
  return cy.contains("[data-testid=map] [data-testid=map-pin]", title).find(".map-pin");
};

/** The element the keyboard reaches: the marker that holds the pin. */
export const marker = (title: string) => cy.contains("[data-testid=map] .maplibregl-marker", title);

/** Narrow the Map by title: the search's last entry, "Show only matches for '…'" (spec #534). */
export function showOnly(text: string) {
  cy.get("[data-testid=map-search]").type(text);
  cy.get("[data-testid=map-search-only]").click();
  cy.get("[data-testid=map-search]").should("have.value", "");
}
export const titleFilter = () => cy.get("[data-testid=map-active-title]");

export function openMap() {
  cy.runCommand("Go to Map");
  mapFitted();
}

/** Click the Map on empty land: a spot of bare canvas far from every pin and name. */
export function clickEmptyLand() {
  cy.get("[data-testid=map] .maplibregl-canvas").then(($c) => {
    const canvas = $c[0];
    const doc = canvas.ownerDocument;
    const box = canvas.getBoundingClientRect();
    const marks = [...doc.querySelectorAll("[data-testid=map] .maplibregl-marker")].map((m) => m.getBoundingClientRect());
    const far = (x: number, y: number) =>
      marks.every((r) => x < r.left - 60 || x > r.right + 60 || y < r.top - 60 || y > r.bottom + 60);
    for (let y = box.top + 40; y < box.bottom - 40; y += 20)
      for (let x = box.left + 40; x < box.right - 40; x += 20)
        if (doc.elementFromPoint(x, y) === canvas && far(x, y)) return void cy.wrap(canvas).click(x - box.left, y - box.top);
    throw new Error("no empty land on the Map");
  });
}

/** Tell the app a document changed outside it, as the watcher does. */
export function announce(change: { changed?: unknown[]; removed?: string[] }) {
  cy.engineEvent("vault:changed", { changed: change.changed ?? [], removed: change.removed ?? [] });
}

/** The Map's Vault with Edom, a region with no coordinates and a Border of `ring`. */
export function withEdom(ring: [number, number][], more: Record<string, string> = {}) {
  cy.restartEngine({
    ...more,
    "Places/edom.md": '---\ntype: place\ntitle: "Edom"\nkind: region\nborder: "[[edom.geojson]]"\n---\nSouth of the Dead Sea.\n',
    "Places/edom.geojson": JSON.stringify({
      type: "FeatureCollection",
      features: [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } }],
    }),
  });
  cy.openApp();
}

/** Switch the Journey of this title on or off, opening the Journeys list first when it is closed. */
export function switchJourney(title: string) {
  cy.get("body").then(($b) => {
    if (!$b.find("[data-testid=map-journeys-list]").length) cy.get("[data-testid=map-journeys]").click();
  });
  cy.contains("[data-testid=map-journey]", title).click();
}

export const PAUL = "01M2A0J100000000000000000J1";

/** The follow panel (spec #544), and its Stops in order. */
export const follow = () => cy.get("[data-testid=map-follow]");
export const stops = () => cy.get("[data-testid=map-follow-stop]");

/** Follow the Journey of this id from the Journeys list. */
export function followJourney(id: string) {
  cy.get("[data-testid=map-journeys]").click();
  cy.get(`[data-testid=map-journey-follow][data-id=${id}]`).click();
  mapSettled();
}

/** The Stop marked current: its number in the panel and the Place marked on the Map. */
export function currentStop(n: number, place: string) {
  cy.get("[data-testid=map-follow-stop][aria-current=step]").should("have.length", 1).and("have.attr", "data-n", String(n));
  cy.get("[data-testid=map] [data-testid=map-pin][data-current=true]").should("have.length", 1).and("have.attr", "data-id", place);
}

/** The Map's centre once it rests, as [lat, lon]. */
export const centre = () =>
  cy.get("[data-testid=map]").then(($m) => $m.attr("data-center")!.split(",").map(Number));

export const ANTIOCH = "01M2A0P100000000000000000P1";
export const CORINTH = "01M26CD26JBGA0KGVDDT478NVG";
export const JERUSALEM = "01M26CD28ET1WB86APAXAK0D5Y";
