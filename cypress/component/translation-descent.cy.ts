// A Translation's Descent on its page (spec #686, ticket #694): the Made from
// list, added to with a Translation picker and removed from, and the
// Translations made from it, read from the other side. Each empty list says
// so; a link to no page shows as a tie section shows one; a link to the page
// itself, or to a page that is not a Translation, is left out with its
// reason; the pages listed here are not listed again among the backlinks.
// On the demo vault's Masoretic Text, Septuagint and Vulgate (the Septuagint
// made from the Masoretic Text, the Vulgate from both, ticket #695), beside
// new Translations each test writes as it needs.
import { vaultFile } from "../support/vault";

const section = "[data-testid=descent-made-from]";
const row = `${section} [data-testid=descent-made-from-row]`;
const remove = `${section} [data-testid=descent-made-from-remove]`;
const add = `${section} [data-testid=descent-made-from-add]`;
const empty = `${section} [data-testid=descent-made-from-empty]`;
const leftOut = `${section} [data-testid=descent-left-out]`;
const fromIt = "[data-testid=descent-made-from-it]";
const fromItRow = `${fromIt} [data-testid=descent-made-from-it-row]`;
const fromItEmpty = `${fromIt} [data-testid=descent-made-from-it-empty]`;
const picker = "[data-testid=descent-picker-input]";

/** Until the file holds what the page wrote: the save is not instant. */
const writtenMatches = (title: string, re: RegExp, not = false) =>
  cy.docByTitle(title).then((d) => {
    const check = (tries: number): Cypress.Chainable =>
      cy.task<string>("file:read", vaultFile(d.path)).then((text) => {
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

const make = (title: string, made_from?: string[]) =>
  cy.bridge("create_document", { docType: "translation", title, fields: made_from ? { made_from } : {} });

function open(title: string) {
  cy.openApp();
  cy.openDoc(title);
  cy.hubTitle(title);
}

describe("A Translation's Descent", () => {
  beforeEach(() => cy.viewport(1280, 800));

  it("says each list is empty on a new Translation, and offers Add", () => {
    make("Old Latin");
    open("Old Latin");
    cy.get(empty).should("be.visible");
    cy.get(row).should("not.exist");
    cy.get(add).should("be.visible");
    cy.get(fromItEmpty).should("be.visible");
    cy.get(fromItRow).should("not.exist");
    // Its own section holds it: Properties does not offer it again.
    cy.get("[data-testid=hub-properties] [data-testid=property-made_from]").should("not.exist");
  });

  it("lists what it was made from in the order written, a missing page as written, and what was made from it", () => {
    make("Old Latin", ["[[Septuagint]]", "[[Hexapla]]"]);
    make("Vetus Itala Revised", ["[[Old Latin]]"]);
    open("Old Latin");
    cy.get(row).should("have.length", 2);
    cy.get(row).eq(0).should("contain", "Septuagint").and("not.have.attr", "data-problem");
    cy.get(row).eq(1).should("contain", "[[Hexapla]]").and("have.attr", "data-problem", "no_page");
    cy.get(empty).should("not.exist");
    cy.get(fromItRow).should("have.length", 1).and("contain", "Vetus Itala Revised");
    cy.get(fromItEmpty).should("not.exist");
    cy.get(fromItRow).click();
    cy.hubTitle("Vetus Itala Revised");
  });

  it("adds a Translation with the picker, leaving out the page itself and those already listed", () => {
    make("Old Latin", ["[[Septuagint]]"]);
    open("Old Latin");
    cy.get(add).click();
    cy.get(picker).should("have.focus").type("Old Latin");
    cy.get("[data-testid=picker-option]").should("not.exist");
    cy.get(picker).clear().type("Septua");
    cy.get("[data-testid=picker-option]").should("not.exist");
    cy.get(picker).clear().type("Vulg");
    cy.get("[data-testid=picker-option]").contains("Vulgate").click();
    cy.get(row).should("have.length", 2).eq(1).should("contain", "Vulgate");
    writtenMatches("Old Latin", /made_from:[\s\S]*Septuagint[\s\S]*\[\[Vulgate\]\]/);
    cy.openDoc("Vulgate");
    cy.get(fromItRow).should("contain", "Old Latin");
  });

  it("removes a Translation, moving the focus to the next one, else to Add", () => {
    make("Old Latin", ["[[Septuagint]]", "[[Masoretic Text]]"]);
    open("Old Latin");
    cy.get(remove).first().click();
    cy.get(row).should("have.length", 1).and("contain", "Masoretic Text");
    cy.get(remove).first().should("have.focus");
    writtenMatches("Old Latin", /Septuagint/, true);
    cy.get(remove).first().click();
    cy.get(row).should("not.exist");
    cy.get(empty).should("be.visible");
    cy.get(add).should("have.focus");
    writtenMatches("Old Latin", /Masoretic/, true);
  });

  it("leaves out a link to itself and one to a page that is not a Translation, saying why", () => {
    cy.bridge("create_document", { docType: "character", title: "Jerome of Stridon", fields: {} });
    make("Old Latin", ["[[Old Latin]]", "[[Jerome of Stridon]]", "[[Septuagint]]"]);
    open("Old Latin");
    cy.get(row).should("have.length", 1).and("contain", "Septuagint");
    cy.get(leftOut).should("have.length", 2);
    cy.get(`${leftOut}[data-kind=self_link]`).should("contain", "Old Latin");
    cy.get(`${leftOut}[data-kind=not_a_translation]`).should("contain", "Jerome of Stridon");
    // What was left out can be removed from the file here, the focus going on.
    cy.get(`${leftOut}[data-kind=self_link] [data-testid=descent-left-out-remove]`).click();
    cy.get(`${leftOut}[data-kind=self_link]`).should("not.exist");
    cy.get("[data-testid=descent-left-out-remove]").should("have.focus");
    writtenMatches("Old Latin", /\[\[Old Latin\]\]/, true);
  });

  it("does not list again among its backlinks the pages its Descent lists", () => {
    make("Old Latin", ["[[Vulgate]]"]);
    cy.bridge("create_document", { docType: "note", title: "Reading the Vulgate", body: "On the [[Vulgate]].\n" });
    open("Vulgate");
    cy.get(fromItRow).should("contain", "Old Latin");
    cy.get("[data-testid=backlinks] [data-testid=backlink-row]").should("contain", "Reading the Vulgate");
    cy.get("[data-testid=backlinks]").should("not.contain", "Old Latin");
  });
});
