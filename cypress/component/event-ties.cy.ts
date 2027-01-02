// An Event's tie sections on its Hub (spec #362; focus from spec #686's
// review): once a × removes a Character, the focus goes to the next one's ×,
// else to Add; once a pick is written, to the Character added. On the demo
// vault's Paul, Timothy and Peter.
import { writtenMatches } from "../support/vault";

const section = "[data-testid=hub-event-characters]";
const row = `${section} [data-testid=hub-event-characters-row]`;
const remove = `${section} [data-testid=hub-event-characters-remove]`;
const add = `${section} [data-testid=hub-event-characters-add]`;

describe("An Event's Characters", () => {
  beforeEach(() => cy.viewport(1280, 800));

  it("moves the focus to the next Character's ×, else to Add, and to a Character added", () => {
    const title = "Paul sends Timothy to Corinth";
    cy.bridge("create_document", {
      docType: "event",
      title,
      fields: { characters: ["[[Paul]]", "[[Timothy]]"] },
      body: "",
    });
    cy.openApp();
    cy.openDoc(title);
    cy.get(remove).first().click();
    cy.get(row).should("have.length", 1).and("contain", "Timothy");
    cy.get(remove).first().should("have.focus");
    cy.get(remove).first().click();
    cy.get(row).should("not.exist");
    cy.get(add).should("have.focus");
    writtenMatches(title, /\[\[Timothy\]\]/, { not: true });
    cy.get(add).click();
    cy.get("[data-testid=tie-picker-input]").type("Peter");
    cy.get("[data-testid=picker-option]").contains("Peter").click();
    cy.get(row).should("have.length", 1).find("button").first().should("have.focus");
    writtenMatches(title, /\[\[Peter\]\]/);
  });
});
