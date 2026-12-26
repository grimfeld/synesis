import { vaultFile } from "../support/vault";

describe("Dialogs", () => {
  beforeEach(() => cy.openApp());

  it("creates and deletes a Note", () => {
    cy.get("[data-testid=sidebar-new]").click();
    cy.get("[data-testid=new-doc-title]").type("Cypress note");
    cy.get("[data-testid=new-doc-form]").contains("button", "Create").click();
    cy.get("[data-testid=doc-title]").should("have.value", "Cypress note");
    cy.docByTitle("Cypress note")
      .its("path")
      .should("equal", "Notes/cypress note.md");
    cy.get("button[aria-label=Delete]").click();
    cy.get("[data-testid=confirm-delete]").click();
    cy.get("h1").should("contain", "Home");
    cy.query<{ title: string }[]>({ kind: "list", docType: "note" }).then(
      (notes) => {
        expect(notes.map((n) => n.title)).to.not.include("Cypress note");
      },
    );
  });

  it("creates a Place with coordinates and shows it on the map", () => {
    cy.get("body").type("{ctrl}n");
    cy.get("[data-testid=new-doc-form]").contains("button", "Place").click();
    cy.get("[data-testid=new-doc-title]").type("Antioch");
    cy.get("[data-testid=new-doc-form] input[placeholder='31.7683']").type(
      "36.2",
    );
    cy.get("[data-testid=new-doc-form] input[placeholder='35.2137']").type(
      "36.16",
    );
    cy.get("[data-testid=new-doc-form]").contains("button", "Create").click();
    cy.hubTitle("Antioch");
    cy.get("[data-testid=hub-map]").should("exist");
    cy.get("[data-testid=nav-map]").click();
    cy.get("[data-testid=map] .map-name").should("contain", "Antioch");
  });

  it("creates a Clipping with a new Source from the same dialog", () => {
    cy.runCommand("New Clipping");
    cy.get("[data-testid=clipping-text] .cm-content").type(
      "A line worth keeping (Ps 119:105).",
    );
    cy.get(
      "[data-testid=new-doc-form] input[placeholder*='Existing Source']",
    ).type("Brand new source");
    // The Source does not exist yet, so creating it is an explicit choice
    // rather than a consequence of typing (ADR 0012).
    cy.get("[data-testid=picker-create]").click();
    cy.get("[data-testid=new-doc-form] input[placeholder^='par. 12']").type(
      "p. 3",
    );
    cy.get("[data-testid=submit-doc]").click();
    // A Clipping has no title: no field to fill in the dialog, none to edit on
    // the page, and its Citation in place of the heading (ADR 0013).
    cy.get("[data-testid=doc-title]").should("not.exist");
    cy.get("[data-testid=doc-citation]")
      .should("contain", "Brand new source")
      .and("contain", "p. 3");
    cy.get(
      "[data-testid=right-panel] input[value='[[Brand new source]]']",
    ).should("exist");
    cy.get("[data-testid=right-panel] input[value='p. 3']").should("exist");
    cy.docByTitle("Brand new source").its("type").should("equal", "source");
  });

  it("creates an Event with several Characters, one of them made from the picker (spec #362)", () => {
    const field = "[data-testid=new-characters]";
    const row = "[data-testid=new-characters-row]";
    const add = "[data-testid=new-characters-add]";
    const picker = "[data-testid=new-characters-picker]";
    const search = "[data-testid=tie-picker-input]";
    cy.runCommand("New Event");
    cy.get("[data-testid=new-doc-title]").type("Elders at Miletus");
    // Empty: the label and its Add button, no names.
    cy.get(field).should("be.visible");
    cy.get(row).should("not.exist");
    cy.get(add).should("contain", "Add Character").click();
    cy.get(picker).should("have.attr", "data-shell", "popover");
    cy.get(search).type("Pau");
    cy.get(`${picker} [data-testid=picker-option]`).contains("Paul").click();
    cy.get(picker).should("not.exist");
    cy.get(row).should("have.length", 1).and("contain", "Paul");
    // A Character already chosen is not offered twice.
    cy.get(add).click();
    cy.get(search).type("Pau");
    cy.get(`${picker} [data-testid=picker-option]`).should("not.exist");
    cy.get(search).clear().type("Tim");
    cy.get(`${picker} [data-testid=picker-option]`).contains("Timothy").click();
    // One the Vault lacks is made from the picker and chosen at once.
    cy.get(add).click();
    cy.get(search).type("Sopater of Beroea");
    cy.get(`${picker} [data-testid=picker-create]`).click();
    cy.get(row).should("have.length", 3).last().should("contain", "Sopater of Beroea");
    cy.docByTitle("Sopater of Beroea").its("type").should("equal", "character");
    // × takes a name off the list before anything is written, never a page.
    cy.get(`${row}:contains("Timothy") [data-testid=new-characters-remove]`).click();
    cy.get(row).should("have.length", 2);
    cy.docByTitle("Timothy").its("type").should("equal", "character");
    cy.get("[data-testid=submit-doc]").click();
    cy.hubTitle("Elders at Miletus");
    // Written as a list of links, in the order chosen, and shown on the Hub.
    cy.docByTitle("Elders at Miletus").then((d) =>
      cy
        .task<string>("file:read", vaultFile(d.path))
        .should("contain", 'characters: ["[[Paul]]", "[[Sopater of Beroea]]"]'),
    );
    cy.get("[data-testid=hub-event-characters-row]").should("have.length", 2);
  });

  it("creates a page for an unresolved link", () => {
    cy.get("[data-testid=group-unresolved]").click();
    cy.get("[data-testid=unresolved-item]").contains("Priscilla").click();
    cy.get("[data-testid=create-link]").should("exist");
    cy.get("[role=dialog]").contains("button", "Character").click();
    cy.get("[role=dialog]").contains("button", "Create").click();
    cy.hubTitle("Priscilla");
    cy.get("[data-testid=hub-header]").should("contain", "Character");
    cy.get("[data-testid=backlinks]").should("contain", "Paul in Ephesus");
  });

  it("quick capture dialog creates and opens a Note", () => {
    cy.get("body").type("{ctrl}{shift}n");
    cy.get("[data-testid=quick-capture-box] .cm-content").type(
      "From the quick capture dialog{ctrl}{enter}",
    );
    cy.get("[role=dialog]").should("not.exist");
    cy.get(".cm-content").should("contain", "From the quick capture dialog");
  });

  it("quick capture creates one Note, however often the key is pressed", () => {
    // A slow save, so the second press comes while the first is running.
    cy.intercept("POST", "**/invoke/create_document", (req) =>
      req.continue((res) => {
        res.setDelay(500);
      }),
    ).as("create");
    cy.get("body").type("{ctrl}{shift}n");
    cy.get("[data-testid=quick-capture-box] .cm-content").type("Pressed twice{ctrl}{enter}{enter}");
    cy.get("[role=dialog]").should("not.exist");
    cy.get(".cm-content").should("contain", "Pressed twice");
    cy.get("@create.all").should("have.length", 1);
  });

  it("changing the type property moves the document between groups", () => {
    cy.openDoc("2026-09-01 10.30");
    cy.get("[data-testid=right-panel] [data-slot=select-trigger]").click();
    cy.get("[role=option]").contains("Concept").click();
    cy.get("[data-testid=hub-header]").should("contain", "Concept");
    cy.docByTitle("2026-09-01 10.30").its("type").should("equal", "concept");
  });
});
