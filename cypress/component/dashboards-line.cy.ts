// The Dashboards line on a Source's and a Subject's page (spec #634, ticket
// #637): every Dashboard with a card about the page, each opening it. With
// none, the line still stands, saying so (New Dashboard joins it, #638); with
// many, it scrolls in place rather than push the page's own content down.
import { dashboardAbout, dashboardWith } from "../support/dashboards";

type Doc = { id: string; path: string; title: string; type: string };

const SOURCE = "Jesus, the Way";
const SUBJECT = "Endurance";

const line = () => cy.get("[data-testid=hub-dashboards]");
const titles = (expected: string[]) =>
  cy
    .get("[data-testid=hub-dashboard]")
    .should(($r) => expect([...$r].map((r) => r.textContent?.trim())).to.deep.equal(expected));

describe("Dashboards line", () => {
  beforeEach(() => cy.openApp());

  it("says there is none yet on a Source's and a Subject's page", () => {
    for (const page of [SOURCE, SUBJECT]) {
      cy.openDoc(page);
      line().should("be.visible");
      cy.get("[data-testid=hub-dashboards-none]").should("be.visible");
      cy.get("[data-testid=hub-dashboard]").should("not.exist");
    }
  });

  it("lists every Dashboard with a card about the page, by title, and opens one", () => {
    dashboardAbout("Reading the Way", SOURCE);
    cy.docByTitle<Doc>(SOURCE).then((s) => dashboardWith("A page open", "document", { page: s.id }));
    // About another page, or only naming the Source's title: not listed.
    dashboardAbout("Elsewhere", SUBJECT);
    dashboardWith("Titled only", "list", { sourceTitle: SOURCE, tags: ["prayer"] });
    cy.openApp();
    cy.openDoc(SOURCE);
    titles(["A page open", "Reading the Way"]);
    cy.get("[data-testid=hub-dashboards-none]").should("not.exist");
    cy.contains("[data-testid=hub-dashboard]", "Reading the Way").click();
    cy.get("[data-testid=dashboard-page]").should("be.visible");
    // The line went with the Source's page: the focus lands on the Dashboard's title.
    cy.get("[data-testid=dashboard-page] [data-testid=doc-title]").should("have.value", "Reading the Way").and("have.focus");

    cy.openDoc(SUBJECT);
    titles(["Elsewhere"]);
  });

  it("is not on a Note's page", () => {
    cy.openDoc("Gethsemane and prayer");
    cy.get("[data-testid=hub-dashboards]").should("not.exist");
  });

  it("keeps many Dashboards in a short line that scrolls, the page's content right under it", () => {
    for (let i = 1; i <= 14; i++) dashboardAbout(`Study of endurance, part ${i}`, SUBJECT);
    cy.openApp();
    cy.viewport(390, 844);
    cy.openDoc(SUBJECT);
    cy.get("[data-testid=hub-dashboard]").should("have.length", 14);
    cy.get("[data-testid=hub-dashboards-list]").should(($l) => {
      const l = $l[0];
      expect(l.getBoundingClientRect().height, "the line's height").to.be.lessThan(120);
      expect(l.scrollHeight, "what it holds").to.be.greaterThan(l.clientHeight);
    });
  });
});
