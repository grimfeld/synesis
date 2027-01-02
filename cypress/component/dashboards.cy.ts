// The Dashboards list (spec #614, ticket #620): the sidebar's Dashboards entry
// opens every Dashboard, the last used on this Device first, with New
// Dashboard; with none, it says so and offers New Dashboard.

import { drawnIds, mapSettledAt } from "../support/map";
import { cdp } from "../support/realInput";

const SAMPLE = "The night in Gethsemane";

type Doc = { id: string; title: string; type: string };

function openList() {
  cy.get("[data-testid=nav-dashboards]").click();
  cy.get("[data-testid=dashboards]").should("be.visible");
}

const rows = () => cy.get("[data-testid=dashboards-row]");
const titles = (expected: string[]) =>
  rows().should(($r) => expect([...$r].map((r) => r.textContent?.trim())).to.deep.equal(expected));

describe("Dashboards list", () => {
  beforeEach(() => cy.openApp());

  it("lists the demo Vault's Dashboard and opens it", () => {
    openList();
    titles([SAMPLE]);
    cy.get("[data-testid=dashboards-empty]").should("not.exist");
    rows().first().click();
    cy.get("[data-testid=dashboard-page]").should("be.visible");
    // The row went with the list: the focus lands on the opened page's title.
    cy.get("[data-testid=dashboard-page] [data-testid=doc-title]").should("have.value", SAMPLE).and("have.focus");
    // A Document card showing the Note the introduction starts from, and a
    // List card of the Notes and Clippings tagged prayer (spec #616), and a
    // Map card set up on the night's Places, drawn as a picture until clicked,
    // and a Timeline card of Jesus's life (spec #628).
    cy.get("[data-testid=dashboard-card]").should("have.length", 4);
    cy.get("[data-testid=dashboard-card][data-kind=document] [data-testid=card-title]").should("have.text", "Gethsemane and prayer");
    cy.get("[data-testid=dashboard-card][data-kind=document] [data-testid=document-card] .cm-content").should("contain", "Gethsemane");
    cy.get("[data-testid=dashboard-card][data-kind=list]").within(() => {
      cy.get("[data-testid=list-card-item]").should(($i) => {
        expect($i.length).to.equal(2);
        expect([...$i].map((e) => e.getAttribute("data-type")).sort()).to.deep.equal(["clipping", "note"]);
      });
      cy.contains("[data-testid=list-card-open]", "Gethsemane and prayer").should("exist");
      // A Clipping is known by its words: they are shown, as a Note's text is.
      cy.get("[data-testid=list-card-item][data-type=clipping] .cm-content").should("contain", "In agony he kept praying");
    });
    cy.docByTitle<Doc>("Gethsemane").then((garden) =>
      cy.docByTitle<Doc>("Jerusalem").then((city) => {
        const map = "[data-testid=dashboard-card][data-kind=map]";
        cy.get(map).find("[data-testid=map-card-chip]").should("have.length", 2).and("contain", "Gethsemane").and("contain", "Jerusalem");
        cy.get(map).find("[data-testid=map-card-wake]").click();
        cy.get(map).find("[data-testid=map-card-map]").should("have.attr", "data-phase", "live");
        mapSettledAt(`${map} [data-testid=map]`);
        drawnIds(`${map} [data-testid=map]`).should("deep.equal", [garden.id, city.id].sort());
      }),
    );
    cy.docByTitle<Doc>("Jesus").then((jesus) => {
      const timeline = "[data-testid=dashboard-card][data-kind=timeline]";
      cy.get(timeline).find("[data-testid=card-title]").should("have.text", "The life of Jesus");
      cy.get(timeline).find("[data-testid=timeline-card-chip]").should("have.length", 1).and("contain", "Jesus");
      cy.get(timeline).scrollIntoView().find("[data-testid=tl-subject]").should("have.length", 1).and("have.attr", "data-subject", jesus.id);
    });
  });

  it("puts the last used on this Device first, then the others by title", () => {
    cy.bridge("create_document", { docType: "dashboard", title: "Acts of the Apostles", fields: {} });
    cy.bridge("create_document", { docType: "dashboard", title: "Babel", fields: {} });
    cy.openApp();
    openList();
    titles(["Acts of the Apostles", "Babel", SAMPLE]);
    rows().contains("Babel").click();
    cy.get("[data-testid=doc-title]").should("have.value", "Babel");
    openList();
    titles(["Babel", "Acts of the Apostles", SAMPLE]);
    // Opened any other way, a Dashboard counts as used too.
    cy.openDoc(SAMPLE);
    cy.get("[data-testid=dashboard-page]").should("be.visible");
    openList();
    titles([SAMPLE, "Babel", "Acts of the Apostles"]);
    // Kept on this Device across a restart.
    cy.openApp();
    openList();
    titles([SAMPLE, "Babel", "Acts of the Apostles"]);
  });

  it("opens a Dashboard from the keyboard", () => {
    openList();
    rows().first().focus().should("have.focus");
    // A real Enter, as a keyboard sends it: a synthetic one clicks nothing.
    for (const type of ["keyDown", "keyUp"])
      cdp("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r" } : {}) });
    cy.get("[data-testid=doc-title]").should("have.value", SAMPLE).and("have.focus");
  });

  it("says so when there is none, and offers New Dashboard", () => {
    cy.docByTitle<Doc>(SAMPLE).then((d) => cy.bridge("delete_document", { id: d.id }));
    cy.openApp();
    openList();
    rows().should("not.exist");
    cy.get("[data-testid=dashboards-empty]").should("be.visible");
    // Cancel gives the focus back to the button that opened the window.
    cy.get("[data-testid=dashboards-new]").click();
    cy.get("[data-testid=new-doc-form]").should("be.visible");
    cy.get("[data-testid=new-doc-title]").type("{esc}");
    cy.get("[data-testid=new-doc-form]").should("not.exist");
    cy.get("[data-testid=dashboards-new]").should("have.focus");
    cy.get("[data-testid=dashboards-new]").click();
    cy.get("[data-testid=new-doc-form] [data-testid=new-doc-title]").type("Job's trials");
    cy.get("[data-testid=submit-doc]").click();
    cy.get("[data-testid=dashboard-page]").should("be.visible");
    cy.get("[data-testid=doc-title]").should("have.value", "Job's trials");
    openList();
    titles(["Job's trials"]);
  });

  it("offers New Dashboard beside the list too", () => {
    openList();
    cy.get("[data-testid=dashboards-new]").click();
    cy.get("[data-testid=new-doc-form] [data-testid=new-doc-title]").type("Corinth");
    cy.get("[data-testid=submit-doc]").click();
    cy.get("[data-testid=doc-title]").should("have.value", "Corinth");
    openList();
    titles(["Corinth", SAMPLE]);
  });
});
