// The Map's ground close up (spec #498): Atlas and Topographic drawn at the
// spec's views, Ephesus at zoom 12, Jerusalem at zoom 15 and Zora at zoom 12,
// from the heights bundled with the app alone. No request leaves the app, and
// the close-up heights (Ephesus's own area, Israel's `close` area) are read.
import { VAULT } from "../support/engine";
import { mapSettled } from "../support/map";

const VIEWS = [
  { name: "Ephesus", center: [37.94, 27.36], zoom: 12, heights: "atlas/heights/ephesus/12/" },
  { name: "Jerusalem", center: [31.778, 35.237], zoom: 15, heights: "atlas/heights/close/12/" },
  { name: "Zora", center: [31.77, 35.0], zoom: 12, heights: "atlas/heights/close/12/" },
] as const;

describe("Map: the ground close up, from the bundled heights", () => {
  for (const type of ["atlas", "topographic"] as const)
    for (const view of VIEWS)
      it(`draws ${type} at ${view.name}, zoom ${view.zoom}, with no request leaving the app`, () => {
        const app = new URL(Cypress.config("baseUrl")!).origin;
        const outside: string[] = [];
        // Read afresh, so each tile read is seen here and answered in full.
        cy.then(() => Cypress.automation("remote:debugger:protocol", { command: "Network.clearBrowserCache" }));
        cy.intercept({ url: /.*/ }, (req) => {
          if (new URL(req.url).origin !== app) {
            outside.push(req.url);
            return req.destroy();
          }
          delete req.headers["if-none-match"];
          delete req.headers["if-modified-since"];
        });
        cy.intercept("GET", `**/${view.heights}**`).as("heights");
        // The Map opens on the view it was left on in this Vault (`readMapView`).
        cy.bridge("set_map_type", { mapType: type });
        cy.loadApp();
        cy.window().then((w) =>
          w.localStorage.setItem(`synesis.mapView:${VAULT}`, JSON.stringify({ center: view.center, zoom: view.zoom })),
        );
        cy.openApp();
        cy.runCommand("Go to Map");
        mapSettled();
        cy.get("[data-testid=map]")
          .should("have.attr", "data-map-type", type)
          .and(($m) => expect(Number($m.attr("data-zoom")), "the view kept").to.be.closeTo(view.zoom, 0.01));
        cy.get("@heights.all").should((reads) => {
          const statuses = (reads as unknown as { response?: { statusCode: number } }[]).map((r) => r.response?.statusCode);
          expect(statuses, `tiles read under ${view.heights}`).to.include(200);
        });
        cy.then(() => expect(outside, "requests that left the app").to.deep.equal([]));
      });
});
