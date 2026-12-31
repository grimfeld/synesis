// The Map's panel (spec #533, ticket #537): Map type, Colour by and the
// legend together in one small card over the map's bottom-left corner. It
// opens and closes; on a phone it is closed at first, and each Device
// remembers whether it is open. Closing it leaves the focus on the button that
// opens it again.
import { mapFitted } from "../support/map";

const panel = "[data-testid=map-panel]";
const opener = "[data-testid=map-panel-open]";
const closer = "[data-testid=map-panel-close]";

function openMap() {
  cy.runCommand("Go to Map");
  mapFitted();
}

function openMapOnPhone() {
  cy.get("[data-sidebar=trigger]").first().click();
  cy.get("[data-testid=nav-map]").click();
  cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
  mapFitted();
}

describe("Map: the panel with Map type, Colour by and the legend", () => {
  it("is open at first on a computer and holds all three; the row has no Colour by", () => {
    cy.openApp();
    openMap();
    cy.get(panel).should("be.visible");
    cy.get(panel).find("[data-testid=map-type]").should("be.visible");
    cy.get(panel).find("[data-testid=map-color-by]").should("be.visible");
    cy.get(panel).find("[data-testid=map-legend]").should("be.visible");
    cy.get(opener).should("not.exist");
    cy.get("[data-testid=map-filter-row] [data-testid=map-color]").should("not.exist");
  });

  it("colours by Book from the panel, and the legend under it lists the values", () => {
    cy.openApp();
    openMap();
    cy.get(panel).find("[data-testid=map-color-by-book]").click();
    cy.get(panel).find("[data-testid=map-color-values] button").contains("Exodus").click();
    cy.contains("[data-testid=map] [data-testid=map-pin]", "Mount Sinai").should("have.attr", "data-colors", "--c-route-1");
    cy.get(panel).find("[data-testid=map-legend-color]").should("have.length", 1).and("contain", "Exodus");
    // Colour hides nothing: no entry in the row.
    cy.get("[data-testid=map-filter-row]").should("have.attr", "data-active", "0");
  });

  it("closes with ✕ and with Escape, the focus on the button that opens it; opening puts it on ✕", () => {
    cy.openApp();
    openMap();
    cy.get(closer).click();
    cy.get(panel).should("not.exist");
    cy.get(opener).should("have.focus").and("have.attr", "aria-expanded", "false");
    cy.get(opener).click();
    cy.get(panel).should("be.visible");
    cy.get(closer).should("have.focus");
    cy.get(panel).find("[data-testid=map-type-topographic]").focus().type("{esc}");
    cy.get(panel).should("not.exist");
    cy.get(opener).should("have.focus");
  });

  it("keeps Colour by and Map type when closed and opened again", () => {
    cy.openApp();
    openMap();
    cy.get("[data-testid=map-type-topographic]").click();
    cy.get("[data-testid=map-color-by-tag]").click();
    cy.get(closer).click();
    cy.get("[data-testid=map]").should("have.attr", "data-map-type", "topographic");
    cy.get(opener).click();
    cy.get("[data-testid=map-type-topographic]").should("have.attr", "data-state", "on");
    cy.get("[data-testid=map-color-by-tag]").should("have.attr", "data-state", "on");
  });

  for (const width of [390, 320]) {
    it(`is closed at first on a ${width}px phone, and the Device remembers it open`, () => {
      cy.viewport(width, 700);
      cy.openApp();
      openMapOnPhone();
      cy.get(opener).should("be.visible");
      cy.get(panel).should("not.exist");
      cy.get("[data-testid=map-type]").should("not.exist");
      cy.get(opener).click();
      cy.get(panel).should("be.visible");
      cy.openApp();
      openMapOnPhone();
      cy.get(panel).should("be.visible");
    });
  }

  // The same test as the row's phone layout: the Map's width, not the window's.
  it("is open at first in a 600px window, where the Map is not a phone's and the row is a row", () => {
    cy.viewport(600, 700);
    cy.openApp();
    openMapOnPhone();
    cy.get("[data-testid=map]").invoke("outerWidth").should("be.gte", 520);
    cy.get("[data-testid=map-filter-row] [data-testid=period]").should("be.visible");
    cy.get("[data-testid=map-filter]").should("not.exist");
    cy.get(panel).should("be.visible");
    cy.get(opener).should("not.exist");
  });

  it("stays closed on a computer once closed there", () => {
    cy.openApp();
    openMap();
    cy.get(closer).click();
    cy.openApp();
    openMap();
    cy.get(opener).should("be.visible");
    cy.get(panel).should("not.exist");
  });

  it("is there with Map type even when nothing on the map needs a legend", () => {
    cy.openApp();
    openMap();
    // Only Corinth, among the Places Exodus mentions: none.
    cy.get("[data-testid=map-books]").click();
    cy.contains("[data-testid=map-filter-books] button", "Exodus").click();
    cy.closePopover();
    cy.get("[data-testid=map-search]").type("corin");
    cy.get("[data-testid=map-search-only]").click();
    cy.get(panel).find("[data-testid=map-type]").should("be.visible");
    cy.get("[data-testid=map-legend]").should("not.exist");
  });
});
