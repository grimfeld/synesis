// Walks the Dashboards Tutorial (docs/tutorials/dashboards.en.md) step by
// step, doing what each step says, so a change to Dashboards that outdates the
// Tutorial fails here (PLAN §25.13). It is also the spec's one e2e case
// (spec #614): make a Dashboard, leave its page, find it again from the sidebar.
import { until } from "../../support/until";
import { vaultFile } from "../../support/vault";

describe("Tutorial: Dashboards", () => {
  beforeEach(() => cy.openApp());

  it("can be followed to the end, and a Dashboard made is found again from the sidebar", () => {
    // The Dashboards list lists this Tutorial.
    cy.get("[data-testid=nav-dashboards]").click();
    cy.get("[data-testid=dashboards]").should("be.visible");
    cy.openTutorial("dashboards");

    // 1. The list, then New Dashboard: it opens.
    cy.tutorialStep(0);
    cy.tutorialCommand("nav.dashboards");
    cy.get("[data-testid=dashboards-row]").should("contain", "The night in Gethsemane");
    cy.tutorialCommand("create.dashboard");
    cy.get("[data-testid=new-doc-form] [data-testid=new-doc-title]").type("The life of Moses");
    cy.get("[data-testid=submit-doc]").click();
    cy.get("[data-testid=dashboard-page]").should("be.visible");
    cy.get("[data-testid=doc-title]").should("have.value", "The life of Moses");
    cy.tutorialNext();

    // 2. The introduction, written in Edit; outside Edit it reads as text.
    cy.tutorialStep(1);
    cy.get("[data-testid=dashboard-intro]").should("not.exist");
    cy.get("[data-testid=dashboard-edit]").click();
    cy.get("[data-testid=dashboard-intro] .cm-content").click().type("From Egypt to Mount Nebo (Deuteronomy 34:1).");
    cy.get("[data-testid=dashboard-edit]").click().should("have.attr", "aria-pressed", "false");
    cy.get("[data-testid=dashboard-intro]").should("contain", "From Egypt to Mount Nebo");
    cy.tutorialNext();

    // 3. Try it once: leave the page, open the list again from the sidebar,
    // and find it at the top, since it was used last.
    cy.tutorialStep(2);
    cy.tutorialCommand("nav.home");
    cy.get("[data-testid=dashboard-page]").should("not.exist");
    cy.get("[data-testid=nav-dashboards]").click();
    cy.get("[data-testid=dashboards-row]").first().should("have.text", "The life of Moses").click();
    cy.get("[data-testid=doc-title]").should("have.value", "The life of Moses");
    cy.get("[data-testid=dashboard-intro]").should("contain", "From Egypt to Mount Nebo");
    cy.docByTitle("The life of Moses").then((d) => {
      expect(d.path).to.match(/^Dashboards\/.+\.md$/);
      until(
        "the introduction saved",
        () => cy.task<string | null>("file:read", vaultFile(d.path)),
        (got) => !!got?.includes("From Egypt to Mount Nebo"),
      );
      cy.task<string>("file:read", vaultFile(d.path.replace(/\.md$/, ".dashboard.json"))).then((text) => {
        expect(JSON.parse(text)).to.deep.include({ page: d.id, cards: [] });
      });
    });
    cy.tutorialDone();
  });
});
