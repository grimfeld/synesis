// A Dashboard's own page (spec #614, ticket #619): its title and Tags, its
// introduction written in Edit and hidden outside Edit while empty, and the
// word that its cards file cannot be read, which it then never writes.
import { en } from "../../src/i18n/en";
import { expectConsoleErrors } from "../support/consoleErrors";
import { VAULT } from "../support/engine";
import { until } from "../support/until";

const vaultFile = (rel: string) => `${VAULT}/${rel}`;

type Doc = { id: string; path: string; title: string };

/** A Dashboard made through the engine, then opened from the palette. */
function openDashboard(title: string, body = "") {
  cy.bridge("create_document", { docType: "dashboard", title, fields: {}, body });
  cy.openApp();
  cy.openDoc(title);
  cy.get("[data-testid=dashboard-page]").should("be.visible");
}

const cardsFile = (d: Doc) => vaultFile(d.path.replace(/\.md$/, ".dashboard.json"));

describe("Dashboard page", () => {
  beforeEach(() => cy.openApp());

  it("New Dashboard makes an empty one and opens it, with nothing in its introduction's place", () => {
    cy.palette(">dashboard");
    cy.get("[data-testid=palette] [cmdk-item][data-value='create.dashboard']").click();
    cy.get("[data-testid=new-doc-form] [data-testid=new-doc-title]").type("Acts of the Apostles");
    cy.get("[data-testid=submit-doc]").click();
    cy.get("[data-testid=dashboard-page]").should("be.visible");
    cy.get("[data-testid=doc-title]").should("have.value", "Acts of the Apostles");
    cy.get("[data-testid=dashboard-edit]").should("have.attr", "aria-pressed", "false");
    cy.get("[data-testid=dashboard-intro]").should("not.exist");
    cy.get("[data-testid=dashboard-page] .cm-editor").should("not.exist");
    cy.get("[data-testid=dashboard-cards]").should("exist");
    cy.docByTitle<Doc>("Acts of the Apostles").then((d) => {
      expect(d.path).to.match(/^Dashboards\//);
      cy.task<string>("file:read", vaultFile(d.path)).should("match", /type: dashboard/);
    });
  });

  it("writes the introduction in Edit, shows it outside, and hands the focus to the Edit button", () => {
    openDashboard("Job's trials");
    cy.get("[data-testid=dashboard-edit]").click().should("have.attr", "aria-pressed", "true");
    cy.get("[data-testid=dashboard-intro] .cm-content").should("have.attr", "contenteditable", "true");
    // The text box is named, not only the region around it.
    cy.get("[data-testid=dashboard-intro] .cm-content")
      .should("have.attr", "role", "textbox")
      .and("have.attr", "aria-label", en.dashboard.intro);
    cy.get("[data-testid=dashboard-intro] .cm-content").click().type("What endured, and why.");
    cy.get("[data-testid=dashboard-edit]").click();
    cy.get("[data-testid=dashboard-edit]").should("have.attr", "aria-pressed", "false").and("have.focus");
    cy.get("[data-testid=dashboard-intro]").should("contain", "What endured, and why.");
    cy.get("[data-testid=dashboard-intro] .cm-content").should("have.attr", "contenteditable", "false");
    cy.docByTitle<Doc>("Job's trials").then((d) =>
      until("the introduction saved", () => cy.task<string>("file:read", vaultFile(d.path)), (got) => got.includes("What endured, and why.")),
    );
  });

  it("shows a filled introduction outside Edit, and an empty one only in Edit", () => {
    openDashboard("Paul's letters", "Read them in the order they were written.\n");
    cy.get("[data-testid=dashboard-intro]").should("contain", "Read them in the order they were written.");
    cy.bridge("create_document", { docType: "dashboard", title: "Empty study", fields: {} });
    cy.openApp();
    cy.openDoc("Empty study");
    cy.get("[data-testid=dashboard-intro]").should("not.exist");
    cy.get("[data-testid=dashboard-edit]").click();
    cy.get("[data-testid=dashboard-intro] .cm-content").should("be.visible").and("have.focus");
    // Leaving Edit with the keyboard: the focus leaves the editor it removes for the button.
    cy.get("[data-testid=dashboard-intro] .cm-content").type("{esc}");
    cy.get("[data-testid=dashboard-edit]").should("have.attr", "aria-pressed", "false").and("have.focus");
    cy.get("[data-testid=dashboard-intro]").should("not.exist");
  });

  it("says in words, not only with an icon, that a change could not be saved", () => {
    openDashboard("Unsaved study");
    expectConsoleErrors("disk full");
    cy.answer("save_document", () => Promise.reject("disk full"));
    cy.get("[data-testid=dashboard-edit]").click();
    cy.get("[data-testid=dashboard-intro] .cm-content").click().type("Lost for now.");
    cy.get("[data-testid=save-status]")
      .should("have.attr", "data-status", "error")
      .and("have.attr", "aria-live", "polite")
      .and("contain.text", en.dashboard.save_failed);
  });

  it("keeps Tags on the page like any other", () => {
    openDashboard("The Exodus");
    cy.get("[data-testid=chips-tags] [data-testid=chip-add]").click();
    cy.get("[data-testid=chips-tags] input").type("study{enter}");
    cy.get("[data-testid=chips-tags] [data-testid=chip]").should("contain", "study");
    cy.docByTitle<Doc>("The Exodus").then((d) =>
      until("the Tag saved", () => cy.task<string>("file:read", vaultFile(d.path)), (got) => /tags:.*study/.test(got)),
    );
  });

  it("says when its cards file cannot be read, and never writes over it", () => {
    const broken = '{ "cards": "not a list" ';
    cy.bridge<{ summary: Doc }>("create_document", { docType: "dashboard", title: "Broken study", fields: {} }).then(({ summary: d }) => {
      cy.task("file:write", { path: cardsFile(d), text: broken });
      cy.openApp();
      cy.openDoc("Broken study");
      cy.get("[data-testid=dashboard-cards-unreadable]").should("be.visible");
      cy.get("[data-testid=dashboard-edit]").click();
      cy.get("[data-testid=dashboard-intro] .cm-content").click().type("Still writable.");
      cy.get("[data-testid=dashboard-edit]").click();
      until("the introduction saved", () => cy.task<string>("file:read", vaultFile(d.path)), (got) => got.includes("Still writable."));
      cy.task<string>("file:read", cardsFile(d)).should("equal", broken);
      // Fixed elsewhere: trying again reads it.
      cy.task("file:write", { path: cardsFile(d), text: JSON.stringify({ page: d.id, cards: [] }) });
      cy.get("[data-testid=dashboard-cards-retry]").click();
      cy.get("[data-testid=dashboard-cards-unreadable]").should("not.exist");
      // The button that held the focus is gone: it lands where the cards are.
      cy.get("[data-testid=dashboard-cards]").should("have.focus");
    });
  });

  it("reads its cards file again when it changes outside the page", () => {
    cy.bridge<{ summary: Doc }>("create_document", { docType: "dashboard", title: "Watched study", fields: {} }).then(({ summary: d }) => {
      cy.task("file:write", { path: cardsFile(d), text: "{" });
      cy.openApp();
      cy.openDoc("Watched study");
      cy.get("[data-testid=dashboard-cards-unreadable]").should("be.visible");
      // Mended on another Device or in another app: the watcher names the Dashboard.
      cy.task("file:write", { path: cardsFile(d), text: JSON.stringify({ page: d.id, cards: [] }) });
      cy.engineEvent("vault:changed", { changed: [], removed: [], dashboards: [d.id] });
      cy.get("[data-testid=dashboard-cards-unreadable]").should("not.exist");
      // Broken again, then a sync merge lands on the page itself.
      cy.task("file:write", { path: cardsFile(d), text: "{" });
      cy.engineEvent("vault:changed", { changed: [d], removed: [] });
      cy.get("[data-testid=dashboard-cards-unreadable]").should("be.visible");
    });
  });
});
