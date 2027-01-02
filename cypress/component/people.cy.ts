// In English, the kind of Subject stored as `type: character` reads Person /
// People (spec #593): the Command and the palette's filter answer to the old
// name and the new, and what is written does not change.
import { vaultFile } from "../support/vault";

const commandRow = () => cy.get("[data-testid=palette] [cmdk-item]");
const closePalette = () => {
  cy.get("body").type("{esc}");
  cy.get("[data-testid=palette]").should("not.exist");
};

describe("People", () => {
  beforeEach(() => cy.openApp());

  it("finds New Person by character, characters, person or people", () => {
    for (const word of ["character", "characters", "person", "People"]) {
      cy.palette(">" + word);
      commandRow().should("contain", "New Person").and("not.contain", "New Character");
      closePalette();
    }
  });

  it("filters the palette to People on type:character, characters, person or people, under the People chip", () => {
    cy.palette("x");
    cy.get("[data-testid=palette-type-character]").should("have.text", "People");
    for (const word of ["character", "characters", "person", "people"]) {
      cy.get("[data-testid=palette] input[cmdk-input]").clear().type(`type:${word} Paul`);
      cy.get("[data-testid=palette-type-character]").should("have.attr", "aria-pressed", "true");
      cy.get("[data-testid=palette-doc-name]").should("contain", "Paul");
    }
    closePalette();
  });

  it("saves a new Person with type: character in the Characters folder", () => {
    cy.runCommand("New Person");
    cy.get("[data-testid=new-doc-title]").type("Origen");
    cy.get("[data-testid=submit-doc]").click();
    cy.hubTitle("Origen");
    cy.docByTitle("Origen").then((d) => {
      expect(d.path).to.match(/^Characters\/origen\.md$/i);
      expect(d.type).to.eq("character");
      cy.task<string>("file:read", vaultFile(d.path)).should("match", /^type: character$/m);
    });
  });
});
