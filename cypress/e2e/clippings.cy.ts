import { pathLink, twoIntroductions } from "../support/sameTitled";
import { vaultFile } from "../support/vault";

// The Clippings view and what a title-less Clipping looks like (ADR 0013):
// its own words wherever one line is shown, its Citation where it came from.
describe("Clippings", () => {
  beforeEach(() => cy.openApp());

  const openClippings = () => {
    cy.runCommand("Go to Clippings");
    cy.get("[data-testid=clippings]").should("exist");
  };

  it("shows every Clipping as its own words, with its Citation", () => {
    openClippings();
    cy.get("[data-testid=clipping-card]").should("have.length", 5);
    // The card is the quote, not a name someone invented for it.
    cy.get("[data-testid=clippings]")
      .should("contain", "Endurance is not merely putting up")
      .and("contain", "Love waits before it speaks");
    // The Citation says where it came from.
    cy.get("[data-testid=clipping-card]")
      .contains("Endurance is not merely putting up")
      .parent()
      .find("[data-testid=clipping-citation]")
      .should("contain", "Keep Enduring with Joy")
      .and("contain", "par. 12");
  });

  it("narrows by Tag and by Source, and clears again", () => {
    openClippings();
    cy.get("[data-testid=clippings-tag-endurance]").click();
    cy.get("[data-testid=clipping-card]").should("have.length", 1);
    cy.get("[data-testid=clippings]").should(
      "contain",
      "Endurance is not merely putting up",
    );
    cy.get("[data-testid=clippings-clear]").click();
    cy.get("[data-testid=clipping-card]").should("have.length", 5);
  });

  it("opens a Clipping on its Citation, with no title to edit", () => {
    openClippings();
    cy.get("[data-testid=clipping-card]")
      .contains("Endurance is not merely putting up")
      .click();
    // A Clipping has no title, so the header is its Citation and there is no
    // title input to type into.
    cy.get("[data-testid=doc-citation]")
      .should("contain", "Keep Enduring with Joy")
      .and("contain", "par. 12");
    cy.get("[data-testid=doc-title]").should("not.exist");
    cy.get(".cm-content").should("contain", "remaining steadfast");
  });

  it("a Source Hub reads its Clippings before its reading trail", () => {
    cy.openDoc("Keep Enduring with Joy");
    cy.get("[data-testid=hub-clippings]")
      .should("contain", "Endurance is not merely putting up")
      .and("contain", "par. 12");
  });

  it("names a new Clipping from its Citation, never from a title", () => {
    cy.runCommand("New Clipping");
    // There is no Title field to fill.
    cy.get("[data-testid=new-doc-title]").should("not.exist");
    cy.get("[data-testid=clipping-text] .cm-content").type(
      "A borrowed sentence worth keeping.",
    );
    cy.get("[data-testid=source-picker]").type("Keep Enduring");
    // The picker's rows are list items, each with the Source's kind under
    // its title (spec #324).
    cy.contains("[data-testid=picker-option]", "Keep Enduring with Joy").click();
    cy.get("[data-testid=source-picker]").should("have.value", "Keep Enduring with Joy");
    cy.get("[data-testid=new-doc-form] input[placeholder^='par. 12']").type(
      "par. 20",
    );
    cy.get("[data-testid=submit-doc]").click();
    // The file is named by its Citation, and the page shows the quote.
    cy.get("[data-testid=doc-citation]").should(
      "contain",
      "Keep Enduring with Joy",
    );
    cy.get(".cm-content").should("contain", "A borrowed sentence worth keeping");
  });

  // #323: a Clipping citing the second of two "Introduction" chapters by a
  // path link is listed under that Source, and says its words, not its path.
  it("lists a path-linked Clipping under its own Source, cited by its words", () => {
    twoIntroductions().then(({ first, second }) => {
      cy.bridge("create_document", {
        docType: "clipping",
        title: "",
        fields: { source: pathLink(second), locator: "p. 2" },
        body: "> Kept from the second introduction.\n",
      }).then(() => {
        cy.openApp();
        openClippings();
        cy.get(`[data-testid=clippings-source-${first.id}]`).should("not.exist");
        cy.get(`[data-testid=clippings-source-${second.id}]`).should("have.text", "Introduction").click();
        cy.get("[data-testid=clipping-card]").should("have.length", 1).click();
        cy.get("[data-testid=doc-citation]").should("have.text", "Introduction · p. 2");
        cy.get(".cm-content").should("contain", "Kept from the second introduction.");
      });
    });
  });

  // #326: a Clipping's Source is chosen with the Source picker in its
  // Properties; the file keeps the name its first Citation gave it.
  it("changes a Clipping's Source from Properties and keeps its file name", () => {
    twoIntroductions().then(({ first, second }) => {
      cy.bridge<{ summary: { id: string; path: string } }>("create_document", {
        docType: "clipping",
        title: "",
        fields: { source: pathLink(first), locator: "p. 3" },
        body: "> Moved to the other introduction.\n",
      }).then(({ summary }) => {
        cy.openApp();
        openClippings();
        cy.get("[data-testid=clipping-card]").contains("Moved to the other introduction").click();
        cy.get("[data-testid=property-source]").should("have.attr", "data-source-state", "source");
        cy.get("[data-testid=property-source-remove]").should("not.exist");
        cy.get("[data-testid=property-source-picker]").clear().type("Introduction");
        cy.contains("[data-testid=picker-option]", "Cy Book B").click();
        cy.wait(800);
        cy.task<string>("file:read", vaultFile(summary.path)).then((text) => {
          expect(text).to.contain(`source: "${pathLink(second)}"`);
        });
        cy.query<{ id: string; path: string }[]>({ kind: "list", docType: "clipping" }).then((docs) => {
          expect(docs.find((d) => d.id === summary.id)?.path, "the same file name").to.equal(summary.path);
        });
        // Listed under the Source it now cites.
        openClippings();
        cy.get(`[data-testid=clippings-source-${first.id}]`).should("not.exist");
        cy.get(`[data-testid=clippings-source-${second.id}]`).click();
        cy.get("[data-testid=clipping-card]").should("have.length", 1).and("contain", "Moved to the other introduction");
      });
    });
  });
});
