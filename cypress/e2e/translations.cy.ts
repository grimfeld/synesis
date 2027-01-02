// Descent, as a user does it (spec #686, ticket #695): make two Translations,
// say one was made from the other, and see each on the other's page. The link
// is written once, in the later one's `made_from`, and read from the other
// side; both checked on disk through the bridge.
import { freshVaultEachTest } from "../support/vault";

freshVaultEachTest();

const madeFromRow = "[data-testid=descent-made-from] [data-testid=descent-made-from-row]";
const fromItRow = "[data-testid=descent-made-from-it] [data-testid=descent-made-from-it-row]";

function newTranslation(title: string) {
  cy.runCommand("New Translation");
  cy.get("[data-testid=new-doc-title]").type(title);
  cy.get("[data-testid=submit-doc]").click();
  cy.hubTitle(title);
}

/** Until the page's file matches `re`: the save is not instant. */
const fileMatches = (title: string, re: RegExp, not = false) =>
  cy.docByTitle(title).then((d) => {
    const check = (tries: number): Cypress.Chainable =>
      cy.bridge<{ text: string }>("get_document", { id: d.id }).then(({ text }) => {
        if (re.test(text) !== not || tries === 0) {
          if (not) expect(text).not.to.match(re);
          else expect(text).to.match(re);
          return;
        }
        cy.wait(200);
        return check(tries - 1);
      });
    return check(30);
  });

describe("Translations", () => {
  beforeEach(() => cy.openApp());

  it("makes two Translations, says one was made from the other, and shows each on the other's page", () => {
    newTranslation("Hexapla");
    cy.get("[data-testid=descent-made-from-it-empty]").should("be.visible");

    newTranslation("Syro-Hexapla");
    cy.get("[data-testid=descent-made-from-empty]").should("be.visible");
    cy.get("[data-testid=descent-made-from-add]").click();
    cy.get("[data-testid=descent-picker-input]").should("have.focus").type("Hexapla");
    cy.get("[data-testid=picker-option]").contains("Hexapla").click();
    cy.get(madeFromRow).should("have.length", 1).and("contain", "Hexapla");
    // Stored once, on the later Translation only.
    fileMatches("Syro-Hexapla", /^made_from:[\s\S]*"\[\[Hexapla\]\]"/m);
    fileMatches("Hexapla", /made_from/, true);

    // The other side reads it back, and each page opens the other.
    cy.openDoc("Hexapla", { exact: true });
    cy.hubTitle("Hexapla");
    cy.get(fromItRow).should("have.length", 1).and("contain", "Syro-Hexapla");
    cy.get("[data-testid=descent-made-from-empty]").should("be.visible");
    cy.get(fromItRow).click();
    cy.hubTitle("Syro-Hexapla");
    cy.get(madeFromRow).should("have.length", 1).and("contain", "Hexapla");
  });
});
