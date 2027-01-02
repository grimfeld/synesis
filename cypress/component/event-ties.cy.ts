// An Event's tie sections on its Hub (spec #362; focus from spec #686's
// review): once a × removes a Character, the focus goes to the next one's ×,
// else to Add; once a pick is written, to the Character added. On the demo
// vault's Paul, Timothy and Peter.
import { expectConsoleErrors } from "../support/consoleErrors";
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

  it("creates a missing Character from the picker and lists it", () => {
    cy.openApp();
    cy.openDoc("Return from exile");
    cy.get(row).should("not.exist");
    cy.get(add).click();
    cy.get("[data-testid=tie-picker-input]").type("Zerubbabel");
    cy.get("[data-testid=picker-create]").click();
    cy.get(row).should("have.length", 1).and("contain", "Zerubbabel").and("have.attr", "data-id");
    writtenMatches("Return from exile", /characters: \["\[\[Zerubbabel\]\]"\]/);
  });
});

describe("An Event's Place", () => {
  beforeEach(() => cy.viewport(1280, 800));

  it("says so when the write fails, and the Place stays as the file has it", () => {
    cy.openApp();
    cy.openDoc("Paul in Ephesus");
    expectConsoleErrors("disk full", "could not save");
    cy.answer("save_document", () => Promise.reject("disk full"));
    cy.get("[data-testid=hub-event-place-add]").click();
    cy.get("[data-testid=tie-picker-input]").type("Corin");
    cy.get("[data-testid=hub-event-place-picker] [data-testid=picker-option]").contains("Corinth").click();
    cy.contains("[data-sonner-toast]", "Could not save this change").should("be.visible");
    cy.get("[data-testid=hub-event-place-row]").should("have.length", 1).and("contain", "Ephesus");
  });
});
