// The verses that name a Place, on its page (spec #502): by Book, a long list
// closed, the cited ones marked, each opening the Verse's page. What the
// engine answers for an ID is tested in place_verses.rs.
import { expectNoOverflow } from "../support/layout";

const section = () => cy.get("[data-testid=place-verses]");
const books = () => cy.get("[data-testid=place-verses-book]");
const book = (name: string) => cy.contains("[data-testid=place-verses-book]", name);
const verses = () => cy.get("[data-testid=place-verse]");
const verse = (name: string) => cy.get(`[data-testid=place-verse][data-verse="${name}"]`);

function open(title: string) {
  cy.openApp();
  cy.openDoc(title);
  cy.hubTitle(title);
}

describe("The verses that name a Place", () => {
  it("Jerusalem: the Books closed with their counts, one opened and closed by its button", () => {
    open("Jerusalem");
    section().should("contain", "Named in the Bible").and("contain", "955 verses");
    section().should("contain", "follow English translations");
    books().first().should("contain", "Joshua").and("contain", "9");
    books().each(($b) => expect($b.attr("aria-expanded")).to.equal("false"));
    verses().should("not.exist");
    book("Joshua").click().should("have.attr", "aria-expanded", "true").and("have.focus");
    verses().should("have.length", 9);
    verse("6:10.1").should("exist");
    book("Joshua").click().should("have.attr", "aria-expanded", "false").and("have.focus");
    verses().should("not.exist");
  });

  it("Corinth: a short list is open, by Chapter, and the verses a document cites are marked in words too", () => {
    open("Corinth");
    section().should("contain", "11 verses");
    books().should("have.length", 4);
    books().each(($b) => expect($b.attr("aria-expanded")).to.equal("true"));
    verses().should("have.length", 11);
    // The demo Vault cites 1 Corinthians 1:2 and Acts 15:36-18:22, not 2 Timothy 4:20.
    verse("46:1.2")
      .should("have.attr", "data-cited", "true")
      .and("have.attr", "aria-label", "1 Corinthians 1:2, cited in one of your documents")
      .find("svg")
      .should("be.visible");
    verse("55:4.20").should("not.have.attr", "data-cited");
    verse("55:4.20").should("have.attr", "aria-label", "2 Timothy 4:20").find("svg").should("not.exist");
    cy.get("[data-testid=place-verses-legend]").should("contain", "Cited in one of your documents");
  });

  it("a verse cited while the page is open is marked", () => {
    open("Corinth");
    verse("55:4.20").should("not.have.attr", "data-cited");
    cy.bridge("create_document", { docType: "note", title: "Erastus", fields: {} });
    cy.docByTitle("Erastus").then((note) => {
      cy.bridge<{ text: string }>("get_document", { id: note.id }).then((doc) =>
        cy.bridge("save_document", { id: note.id, text: `${doc.text}\nErastus stays in 2 Timothy 4:20.\n` }),
      );
      cy.engineEvent("vault:changed", { changed: [note], removed: [] });
    });
    verse("55:4.20").should("have.attr", "data-cited", "true");
  });

  it("a click opens the Verse's page", () => {
    open("Corinth");
    verse("44:18.8").click();
    cy.hubTitle("Acts 18:8");
  });

  it("no section for a Place with no ID, an unknown one, or an entry with no verses", () => {
    cy.bridge("create_document", { docType: "place", title: "Nowhere", fields: {} });
    cy.bridge("create_document", { docType: "place", title: "Unknown", fields: { bible_place: "nope" } });
    cy.openApp();
    for (const title of ["Nowhere", "Unknown", "Judah"]) {
      cy.openDoc(title);
      cy.hubTitle(title);
      cy.get("[data-testid=hub-ties]").should("exist");
      section().should("not.exist");
    }
  });

  for (const lang of ["en", "fr"] as const) {
    it(`fits a phone, a long Book open (${lang})`, () => {
      cy.bridge("set_language", { lang });
      cy.viewport(375, 667);
      open("Jerusalem");
      section().should("contain", lang === "fr" ? "traductions anglaises" : "English translations");
      book(lang === "fr" ? "Jérémie" : "Jeremiah").scrollIntoView().click();
      verses().should("have.length.greaterThan", 50);
      expectNoOverflow();
    });
  }
});
