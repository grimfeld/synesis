// The rough Borders that come with the app (PLAN §46), on a region's page and
// in the Command list: where one is offered, what using it writes and says,
// where the focus goes, and a write that fails. Which outline a region gets is
// tested in the engine.
import { vaultFile } from "../support/vault";

const use = () => cy.get("[data-testid=hub-border-rough]");
const words = () => cy.get("[data-testid=border-rough]");
const draw = () => cy.get("[data-testid=hub-border-draw]");

/** Search the Command list for the rough Border. */
const searchCommand = () => cy.palette(">Use a rough Border");
const command = () => cy.contains("[data-testid=palette] [cmdk-item]", "Use a rough Border");
const closeCommands = () => {
  cy.get("body").type("{esc}");
  cy.get("[data-testid=palette]").should("not.exist");
};

describe("Rough Borders", () => {
  beforeEach(() => cy.openApp());

  it("is offered on a region with an outline and no Border, and nowhere else", () => {
    cy.openDoc("Egypt");
    use().should("contain", "Use a rough Border");
    cy.get("[data-testid=hub-border-import]").should("exist");
    searchCommand();
    command().should("exist");
    closeCommands();

    // A region the app has no outline of.
    cy.bridge("create_document", { docType: "place", title: "Atlantis", fields: { kind: "region" } });
    cy.openApp();
    cy.openDoc("Atlantis");
    draw().should("exist");
    use().should("not.exist");
    searchCommand();
    command().should("not.exist");
    closeCommands();
    // Not a region.
    cy.openDoc("Corinth");
    cy.hubTitle("Corinth");
    use().should("not.exist");
  });

  it("is written when asked, says it is approximate, and becomes the user's own once edited", () => {
    cy.docByTitle("Egypt").then((egypt) => {
      cy.openDoc("Egypt");
      words().should("not.exist");
      use().click();
      words().should("contain", "approximate").and("contain", "OpenBible.info");
      // The button is gone: the focus is on the one that edits what it made.
      use().should("not.exist");
      draw().should("contain", "Edit Border").and("have.focus");
      cy.get("[data-testid=border-file]").should("contain", "Egypt.geojson");
      const file = vaultFile(egypt.path.replace(/[^/]+$/, "Egypt.geojson"));
      cy.task<string>("file:read", file).then((text) => expect(JSON.parse(text).rough).to.equal("OpenBible.info"));

      draw().click();
      cy.get("[data-testid=border-corner]").should("have.length.greaterThan", 3);
      cy.get("[data-testid=border-save]").click();
      cy.get("[data-testid=border-toolbar]").should("not.exist");
      cy.openDoc("Egypt");
      cy.get("[data-testid=border-file]").should("exist");
      words().should("not.exist");

      // Deleted, it is offered again.
      cy.get("[data-testid=hub-border-delete]").click();
      cy.get("[data-testid=confirm-batch]").click();
      use().should("exist");
    });
  });

  it("is used from the Command list", () => {
    cy.openDoc("Egypt");
    use().should("exist");
    cy.runCommand("Use a rough Border");
    words().should("exist");
    use().should("not.exist");
  });

  it("says when it could not be written, and stays offered", () => {
    cy.answer("use_rough_border", () => Promise.reject("the disk is full"));
    cy.openDoc("Egypt");
    use().click();
    cy.contains("[data-sonner-toast]", "the disk is full").should("contain", "Border not added");
    use().should("exist").and("have.focus");
    words().should("not.exist");
  });
});
