// Adding a Property from the Properties panel matches the typed name to the
// stored names, not to the words shown (#593): "People" is the built-in
// `characters`, the Property the app shows as People, unless the Vault has a
// `people` Property of its own. The rule itself is tested in propertyName.test.ts.
import { vaultFile } from "../support/vault";

const input = "[data-testid=add-property-input]";
const row = (name: string) => `[data-testid=hub-properties] [data-testid=property-${name}]`;
const written = (title: string) =>
  cy.docByTitle(title).then((d) => cy.task<string>("file:read", vaultFile(d.path)));

function open(title: string) {
  cy.openApp();
  cy.openDoc(title);
  cy.hubTitle(title);
}

describe("Adding a Property named People", () => {
  beforeEach(() => {
    cy.viewport(1280, 800);
    cy.bridge("create_document", { docType: "place", title: "Cy gathering", fields: {} });
  });

  it("adds the built-in characters, the list it already is, and no second Property", () => {
    open("Cy gathering");
    cy.get(input).type("PEOPLE");
    // Known already: its type is shown, not offered.
    cy.get("[data-testid=add-property] button[aria-label='Property type']").should("not.exist");
    cy.get(input).type("{enter}").should("have.value", "").and("have.focus");
    cy.get(row("characters")).should("exist");
    cy.get(row("PEOPLE")).should("not.exist");
    cy.get(row("people")).should("not.exist");
    cy.wait(800);
    written("Cy gathering").then((text) => {
      expect(text).to.match(/^characters:/m);
      expect(text).not.to.match(/^people:/im);
    });
    cy.bridge<{ types: Record<string, string> }>("property_schema").then((s) => {
      expect(s.types.characters).to.equal("list");
      expect(s.types.people).to.equal(undefined);
      expect(s.types.PEOPLE).to.equal(undefined);
    });
  });

  it("adds the Vault's own people Property when it has one", () => {
    cy.bridge("set_property_type", { name: "people", propType: "text" });
    open("Cy gathering");
    cy.get(input).type("People{enter}");
    cy.get(input).should("have.value", "").and("have.focus");
    cy.get(row("people")).should("exist");
    cy.get(row("characters")).should("not.exist");
    cy.wait(800);
    written("Cy gathering").then((text) => {
      expect(text).to.match(/^people:/m);
      expect(text).not.to.match(/^characters:/m);
    });
  });
});
