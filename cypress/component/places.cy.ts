// Set location and a Place's small map (PLAN §27.16, #430, #431): the
// dialog's coordinates field, what it says about a wrong value, where the
// focus goes, and what both maps say without WebGL2. Opening and closing them
// many times without leaving a map blank needs the real app's browser and
// stays in cypress/e2e (places, hubs).
import { withoutWebGL2 } from "../support/map";

const field = () => cy.get("[data-testid=set-location-coords]");
const error = () => cy.get("[data-testid=set-location-coords-error]");
const position = () => cy.get("[data-testid=set-location]");

/** A new Place with no position yet, its page open. */
function newPlace(title: string) {
  cy.bridge("create_document", { docType: "place", title, fields: {} });
  cy.openApp();
  cy.openDoc(title);
}

describe("Places", () => {
  beforeEach(() => cy.openApp());

  it("Set location by typed coordinates: a French comma is read, a wrong value says what is expected and changes nothing", () => {
    newPlace("Where the Lord wept");
    cy.get("[data-testid=set-location-open]").click();
    position().should("be.visible");
    // No position yet: the field shows where the map starts.
    field().should("have.value", "31.8000, 35.2000");
    // Nonsense keeps its text and says what is expected; nothing changes.
    field().clear().type("Jerusalem").blur();
    field().should("have.value", "Jerusalem").and("have.attr", "aria-invalid", "true");
    error().should("contain", "such as 31.7794, 35.2397");
    // Use this location refuses it and sends the focus back to the field.
    cy.contains("button", "Use this location").click();
    position().should("be.visible");
    field().should("have.focus");
    // Out of range: the same, with the ranges.
    field().clear().type("95, 35{enter}");
    field().should("have.value", "95, 35");
    error().should("contain", "from -90 to 90");
    // A French decimal comma moves the pin; the error goes.
    field().clear().type("31,7794 ; 35,2397");
    error().should("not.exist");
    field().should("not.have.attr", "aria-invalid", "true");
    cy.contains("button", "Use this location").click();
    position().should("not.exist");
    cy.get("[data-testid=property-lat] input").should("have.value", "31.7794");
    cy.get("[data-testid=property-lon] input").should("have.value", "35.2397");
  });

  it("Set location without WebGL2: the lookup and the coordinates still set the position", () => {
    withoutWebGL2();
    cy.openDoc("Corinth");
    cy.get("[data-testid=set-location-open]").click();
    position().should("be.visible");
    cy.get("[data-testid=set-location-map-cannot-draw]").should("be.visible").and("contain", "WebGL2");
    cy.get("[data-testid=set-location] .maplibregl-canvas").should("not.exist");
    cy.get("[data-testid=gazetteer] input").type("Jerusalem");
    cy.get("[data-testid=gazetteer-option]").contains("[data-testid=place-row-name]", /^Jerusalem$/).click();
    field().should("have.value", "31.7767, 35.2342");
    field().clear().type("31.7794, 35.2397");
    cy.contains("button", "Use this location").click();
    position().should("not.exist");
    cy.get("[data-testid=property-lat] input").should("have.value", "31.7794");
    cy.get("[data-testid=property-lon] input").should("have.value", "35.2397");
  });

  it("Place page without WebGL2: the small map's place says why it cannot be drawn", () => {
    withoutWebGL2();
    cy.openDoc("Ephesus");
    cy.hubTitle("Ephesus");
    cy.get("[data-testid=hub-map-cannot-draw]").should("be.visible").and("contain", "WebGL2");
    cy.get("[data-testid=hub-map] .maplibregl-canvas").should("not.exist");
    // Still the way to the Map, which says the same and lists the Places.
    cy.get("[data-testid=hub-map]").click();
    cy.get("[data-testid=map-cannot-draw]").should("be.visible");
  });
});
