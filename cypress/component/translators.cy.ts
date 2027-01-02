// A Translation's Translators (spec #687, ticket #697): links to People or
// plain text, added with a Person picker that also takes the words typed, and
// removed with each entry's ×, the focus going on to what the action left; a
// Person's page lists the Translations naming them, only when there are any,
// and does not list those pages again among its backlinks; search says when a
// Translation was found by its translators. On the demo vault's Vulgate (by
// [[Jerome]]) and Septuagint ("72 translators, by tradition"), beside new
// pages each test writes as it needs.
import { writtenMatches } from "../support/vault";

const section = "[data-testid=hub-translators]";
const row = `${section} [data-testid=hub-translators-row]`;
const remove = `${section} [data-testid=hub-translators-remove]`;
const add = `${section} [data-testid=hub-translators-add]`;
const picker = "[data-testid=tie-picker-input]";
const asText = "[data-testid=picker-extra][data-kind=text]";
const translations = "[data-testid=hub-translations]";
const translationsRow = `${translations} [data-testid=hub-translations-row]`;

const make = (title: string, translators?: string[]) =>
  cy.bridge("create_document", { docType: "translation", title, fields: translators ? { translators } : {} });

function open(title: string) {
  cy.openApp();
  cy.openDoc(title);
  cy.hubTitle(title);
}

describe("A Translation's Translators", () => {
  beforeEach(() => cy.viewport(1280, 800));

  it("offers Add on a Translation with no translators, and Properties does not offer them again", () => {
    make("Old Latin");
    open("Old Latin");
    cy.get(section).should("be.visible");
    cy.get(row).should("not.exist");
    cy.get(add).should("be.visible");
    cy.get("[data-testid=hub-properties] [data-testid=property-translators]").should("not.exist");
  });

  it("lists links to People and plain text, a link to no page as written", () => {
    make("Old Latin", ["[[Jerome]]", "72 translators, by tradition", "[[Nobody Known]]"]);
    open("Old Latin");
    cy.get(row).should("have.length", 3);
    cy.get(row).eq(0).should("contain", "Jerome").and("have.attr", "data-id").and("not.be.empty");
    cy.get(row).eq(0).should("not.have.attr", "data-problem");
    // Plain text is a translator like a link: no hint that it is not one.
    cy.get(row).eq(1).should("have.attr", "data-text");
    cy.get(row).eq(1).should("not.have.attr", "data-problem");
    cy.get(row).eq(1).should("have.text", "72 translators, by tradition");
    cy.get(row).eq(2).should("contain", "[[Nobody Known]]").and("have.attr", "data-problem", "no_page");
    cy.get(row).eq(0).find("button").first().click();
    cy.hubTitle("Jerome");
  });

  it("adds a Person with the picker, the focus on the Person added", () => {
    make("Old Latin");
    open("Old Latin");
    cy.get(add).click();
    cy.get(picker).should("have.focus").type("Jero");
    cy.get("[data-testid=picker-option]").contains("Jerome").click();
    cy.get(row).should("have.length", 1).and("contain", "Jerome");
    cy.get(row).should("not.have.attr", "data-problem");
    cy.get(row).find("button").first().should("have.focus");
    writtenMatches("Old Latin", /translators:[\s\S]*\[\[Jerome\]\]/);
  });

  it("adds the words typed as plain text, the focus on its ×", () => {
    make("Old Latin");
    open("Old Latin");
    cy.get(add).click();
    cy.get(picker).type("The monks of Lérins");
    cy.get(asText).should("contain", "The monks of Lérins").click();
    cy.get(row).should("have.length", 1).and("have.attr", "data-text");
    cy.get(row).should("have.text", "The monks of Lérins");
    cy.get(remove).first().should("have.focus");
    writtenMatches("Old Latin", /translators:[\s\S]*The monks of Lérins/);
    writtenMatches("Old Latin", /\[\[The monks/, { not: true });
  });

  it("removes a translator, moving the focus to the next one, else to Add", () => {
    make("Old Latin", ["[[Jerome]]", "Unknown scribes"]);
    open("Old Latin");
    cy.get(remove).first().click();
    cy.get(row).should("have.length", 1).and("contain", "Unknown scribes");
    cy.get(remove).first().should("have.focus");
    writtenMatches("Old Latin", /Jerome/, { not: true });
    cy.get(remove).first().click();
    cy.get(row).should("not.exist");
    cy.get(add).should("have.focus");
    writtenMatches("Old Latin", /Unknown scribes/, { not: true });
  });

  it("wraps many translators at phone width", () => {
    const many = Array.from({ length: 12 }, (_, i) => `Translator number ${i + 1} of the committee`);
    make("King James Version", ["[[Jerome]]", ...many]);
    cy.viewport(320, 700);
    open("King James Version");
    cy.get(row).should("have.length", 13);
    cy.get(section).should(($s) => {
      expect($s[0].scrollWidth).to.be.at.most($s[0].clientWidth + 1);
    });
    cy.get(row).first().then(($first) => {
      cy.get(row).last().should(($last) => {
        expect($last[0].getBoundingClientRect().top).to.be.greaterThan($first[0].getBoundingClientRect().top);
      });
    });
  });
});

describe("A Person's Translations", () => {
  beforeEach(() => cy.viewport(1280, 800));

  it("lists the Translations naming the Person among their translators, and opens one", () => {
    make("Old Latin", ["[[Jerome]]"]);
    open("Jerome");
    cy.get(translationsRow).should("have.length", 2);
    cy.get(translationsRow).eq(0).should("contain", "Old Latin");
    cy.get(translationsRow).eq(1).should("contain", "Vulgate");
    cy.get(translationsRow).eq(1).click();
    cy.hubTitle("Vulgate");
  });

  it("has no Translations section when no Translation names the Person", () => {
    open("Moses");
    cy.get("[data-testid=hub-relations], [data-testid=backlinks]").should("exist");
    cy.get(translations).should("not.exist");
  });

  it("does not list again among its backlinks the Translations it lists", () => {
    cy.bridge("create_document", { docType: "note", title: "Reading Jerome", body: "On [[Jerome]].\n" });
    open("Jerome");
    cy.get(translationsRow).should("contain", "Vulgate");
    cy.get("[data-testid=backlinks] [data-testid=backlink-row]").should("contain", "Reading Jerome");
    cy.get("[data-testid=backlinks]").should("not.contain", "Vulgate");
  });
});

describe("Search by translator", () => {
  beforeEach(() => cy.openApp());

  it("finds a Translation by its plain-text translators and says so", () => {
    cy.palette("tradition");
    cy.get("[data-testid=palette-doc]")
      .filter(':contains("Septuagint")')
      .should("have.length", 1)
      .within(() => {
        cy.get("[data-testid=palette-hit-translators]").should("have.text", "Translators");
        cy.get("mark").should("have.text", "tradition");
      });
  });
});
