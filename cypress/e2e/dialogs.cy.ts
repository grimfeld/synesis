import { pathLink, twoIntroductions } from "../support/sameTitled";
import { vaultFile } from "../support/vault";

const noteFile = (title: string) =>
  cy.docByTitle<{ path: string }>(title).then((d) => cy.task<string>("file:read", vaultFile(d.path)));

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

  // Spec #324: the Source picker tells two "Introduction" chapters apart, and
  // the Note names the one picked, by a path link since the title is shared.
  it("tells two same-titled Sources apart in a Note's Source picker and links the one picked", () => {
    twoIntroductions().then(({ first, second }) => {
      cy.get("[data-testid=sidebar-new]").click();
      cy.get("[data-testid=new-doc-title]").type("Cy note on an Introduction");
      cy.get("[data-testid=source-picker]").type("Introduction");
      cy.get(`[data-testid=picker-option][data-id="${first.id}"] [data-testid=source-line]`).should(
        "contain",
        "Cy Book A",
      );
      cy.get(`[data-testid=picker-option][data-id="${second.id}"] [data-testid=source-line]`)
        .should("contain", "Chapter")
        .and("contain", "Cy Book B");
      // The title is taken: a second one is a deliberate last row.
      cy.get("[data-testid=picker-create]").should("contain", "Create another “Introduction”");
      // Two Sources with the very title typed: Enter chooses neither.
      cy.get("[data-testid=source-picker]").type("{enter}");
      cy.get("[data-testid=source-picker-line]").should("not.exist");
      cy.get(`[data-testid=picker-option][data-id="${second.id}"]`).click();
      cy.get("[data-testid=source-picker]").should("have.value", "Introduction");
      cy.get("[data-testid=source-picker-line]").should("contain", "Cy Book B");
      cy.get("[data-testid=submit-doc]").click();
      cy.get("[data-testid=doc-title]").should("have.value", "Cy note on an Introduction");
      noteFile("Cy note on an Introduction").should("contain", `source: "${pathLink(second)}"`);
    });
  });

  it("lists a book's chapters after the Sources its title matches", () => {
    twoIntroductions().then(({ first }) => {
      cy.get("[data-testid=sidebar-new]").click();
      cy.get("[data-testid=source-picker]").type("cy book a");
      cy.get("[data-testid=picker-option]").eq(0).should("contain", "Cy Book A");
      cy.get("[data-testid=picker-option]").eq(1).should("have.attr", "data-id", first.id);
      // Arrows and Enter pick without a mouse.
      cy.get("[data-testid=source-picker]").type("{downarrow}{downarrow}{enter}");
      cy.get("[data-testid=source-picker]").should("have.value", "Introduction");
      cy.get("[data-testid=source-picker-line]").should("contain", "Cy Book A");
      // Escape closes the list, not the dialog.
      cy.get("[data-testid=source-picker]").clear().type("cy book");
      cy.get("[data-testid=picker-option]").should("exist");
      cy.get("[data-testid=source-picker]").type("{esc}");
      cy.get("[data-testid=picker-option]").should("not.exist");
      cy.get("[data-testid=new-doc-form]").should("exist");
    });
  });

  it("writes no source for a Source name typed and not picked", () => {
    twoIntroductions().then(() => {
      cy.get("[data-testid=sidebar-new]").click();
      cy.get("[data-testid=new-doc-title]").type("Cy note without a Source");
      cy.get("[data-testid=source-picker]").type("Introduction");
      cy.get("[data-testid=submit-doc]").click();
      cy.get("[data-testid=doc-title]").should("have.value", "Cy note without a Source");
      noteFile("Cy note without a Source").should("not.contain", "source:");
    });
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

  it("changing the type property moves the document between groups", () => {
    cy.openDoc("2026-09-01 10.30");
    cy.get("[data-testid=right-panel] [data-slot=select-trigger]").click();
    cy.get("[role=option]").contains("Concept").click();
    cy.get("[data-testid=hub-header]").should("contain", "Concept");
    cy.docByTitle("2026-09-01 10.30").its("type").should("equal", "concept");
  });
});
