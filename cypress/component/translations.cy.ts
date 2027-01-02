// A Translation's page (spec #685): its title, then its Dates and its Language
// under the title, nothing when both are empty; the type line says
// "Original-language text" instead of "Translation" once the page is marked.
// Titles the demo vault does not hold: it has a Masoretic Text, a
// Septuagint and a Vulgate (ticket #692).
import { vaultFile } from "../support/vault";

const written = (title: string) =>
  cy.docByTitle(title).then((d) => cy.task<string>("file:read", vaultFile(d.path)));

/** Until the file holds what the page wrote: the save is not instant. */
const writtenMatches = (title: string, re: RegExp) =>
  cy.docByTitle(title).then((d) => {
    const check = (tries: number): Cypress.Chainable =>
      cy.task<string>("file:read", vaultFile(d.path)).then((text) => {
        if (re.test(text) || tries === 0) {
          expect(text).to.match(re);
          return;
        }
        cy.wait(200);
        return check(tries - 1);
      });
    return check(30);
  });

const typeLine = "[data-testid=hub-header] [data-testid=hub-type-line]";
const underTitle = "[data-testid=hub-translation-line]";
const language = "[data-testid=hub-translation-language-input]";
const mark = "[data-testid=hub-translation-original]";

function open(title: string, fields: Record<string, unknown> = {}) {
  cy.bridge("create_document", { docType: "translation", title, fields });
  cy.openApp();
  cy.openDoc(title);
  cy.hubTitle(title);
}

describe("A Translation's page", () => {
  beforeEach(() => cy.viewport(1280, 800));

  it("makes a new Translation with a title, no Language and no mark", () => {
    cy.openApp();
    cy.runCommand("New Translation");
    cy.get("[data-testid=new-doc-title]").type("Old Latin");
    cy.get("[data-testid=submit-doc]").click();
    cy.hubTitle("Old Latin");
    cy.get(typeLine).should("have.text", "Translation");
    cy.get(underTitle).should("not.exist");
    cy.get(language).should("have.value", "");
    cy.get(mark).should("not.be.checked");
    cy.get("[data-testid=hub-dates] [data-testid=date-start]").should("exist");
    cy.get("[data-testid=hub-dates] [data-testid=date-end]").should("exist");
    // The page's own controls hold these: Properties does not offer them again.
    cy.get("[data-testid=hub-properties] [data-testid=property-language]").should("not.exist");
    cy.get("[data-testid=hub-properties] [data-testid=property-original_text]").should("not.exist");
    cy.docByTitle("Old Latin").then((d) => {
      expect(d.type).to.eq("translation");
      expect(d.path).to.match(/^Translations\//);
    });
    written("Old Latin").then((text) => {
      expect(text).to.match(/^type: translation$/m);
      expect(text).to.match(/^original_text: false$/m);
    });
  });

  it("shows its Dates and Language under the title, and nothing of the Language once emptied", () => {
    open("Old Latin", { start: "c. 150 CE", end: "c. 400 CE", language: "Latin" });
    cy.get(underTitle).should("contain", "c. 150 CE – c. 400 CE").and("contain", "Latin");
    cy.get(language).should("have.value", "Latin").clear().blur();
    cy.get(`${underTitle} [data-testid=hub-translation-language]`).should("not.exist");
    cy.get(underTitle).should("contain", "c. 150 CE – c. 400 CE");
    writtenMatches("Old Latin", /^language: (""|'')?$/m);
  });

  it("sets its Language, in the user's own words", () => {
    open("Samaritan Pentateuch");
    cy.get(language).type("Hebrew and Aramaic{enter}").should("have.focus");
    cy.get(`${underTitle} [data-testid=hub-translation-language]`).should("have.text", "Hebrew and Aramaic");
    writtenMatches("Samaritan Pentateuch", /^language: Hebrew and Aramaic$/m);
  });

  it("says Original-language text once marked, and Translation once cleared, keeping the focus on the mark", () => {
    open("Samaritan Pentateuch");
    cy.get(mark).click();
    cy.get(mark).should("be.checked").and("have.focus");
    cy.get(typeLine).should("have.text", "Original-language text");
    cy.get("[data-testid=hub-type]").should("have.text", "Original-language text");
    writtenMatches("Samaritan Pentateuch", /^original_text: true$/m);
    cy.get(mark).click();
    cy.get(mark).should("not.be.checked").and("have.focus");
    cy.get(typeLine).should("have.text", "Translation");
    writtenMatches("Samaritan Pentateuch", /^original_text: false$/m);
  });
});
