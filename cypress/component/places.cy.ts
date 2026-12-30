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
    cy.get("[data-testid=set-location-use]").click();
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
    cy.get("[data-testid=set-location-use]").click();
    position().should("not.exist");
    cy.get("[data-testid=property-lat] input").should("have.value", "31.7794");
    cy.get("[data-testid=property-lon] input").should("have.value", "35.2397");
  });

  it("Set location: the error is announced and names the field it is about", () => {
    cy.openDoc("Corinth");
    cy.get("[data-testid=set-location-open]").click();
    field().clear().type("north{enter}");
    error().should("have.attr", "role", "alert").invoke("attr", "id").then((id) => {
      field().should("have.attr", "aria-describedby", id);
    });
  });

  it("Set location: an out-of-range value typed through positions leaves the pin where it was", () => {
    cy.openDoc("Corinth");
    cy.get("[data-testid=set-location-open]").click();
    position().invoke("attr", "data-position").then((before) => {
      // `31, 2` and `31, 20` read as positions on the way to `31, 200`.
      field().clear().type("31, 200");
      position().should("have.attr", "data-position", "31, 20");
      field().blur();
      error().should("contain", "from -90 to 90");
      field().should("have.value", "31, 200");
      position().should("have.attr", "data-position", before);
      // Used anyway: refused, and the Place keeps its own position.
      cy.get("[data-testid=set-location-use]").click();
      field().should("have.focus");
      position().should("have.attr", "data-position", before);
    });
  });

  it("Set location: the coordinates field opens a phone's full keyboard", () => {
    cy.openDoc("Corinth");
    cy.get("[data-testid=set-location-open]").click();
    // A decimal keypad has no space, comma or semicolon to part the two numbers.
    field()
      .should("have.attr", "autocapitalize", "off")
      .and("have.attr", "autocorrect", "off")
      .and("have.attr", "autocomplete", "off")
      .and("not.have.attr", "inputmode");
  });

  it("Set location without WebGL2: the lookup and the coordinates still set the position", () => {
    withoutWebGL2();
    cy.openDoc("Corinth");
    cy.get("[data-testid=set-location-open]").click();
    position().should("be.visible");
    cy.get("[data-testid=set-location-map-cannot-draw]").should("be.visible").and("contain", "WebGL2");
    cy.get("[data-testid=set-location] .maplibregl-canvas").should("not.exist");
    // With no map to click, the dialog does not say to click it.
    cy.get("[role=dialog]").should("contain", "Look the place up above, or type its coordinates.").and("not.contain", "Click the map");
    cy.get("[data-testid=gazetteer] input").type("Jerusalem");
    cy.get("[data-testid=gazetteer-option]").contains("[data-testid=place-row-name]", /^Jerusalem$/).click();
    field().should("have.value", "31.7767, 35.2342");
    field().clear().type("31.7794, 35.2397");
    cy.get("[data-testid=set-location-use]").click();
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
