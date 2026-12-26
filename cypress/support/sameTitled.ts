/// <reference types="cypress" />

// Two Sources with one title (#323): a chapter "Introduction" in "Cy Book A"
// and another in "Cy Book B". The second lands beside the first with a number
// on its file name, so only a path link opens it.

export type Made = { id: string; path: string };
export type Introductions = { first: Made; second: Made };

const create = (docType: string, title: string, fields: Record<string, unknown>, body = "") =>
  cy.bridge<{ summary: Made }>("create_document", { docType, title, fields, body }).then((r) => r.summary);

/** Make both chapters, and yield them in the order they were made. */
export function twoIntroductions(): Cypress.Chainable<Introductions> {
  const chapter = (book: string) =>
    create("source", book, { kind: "book" }).then(() =>
      create("source", "Introduction", { kind: "chapter", parent: `[[${book}]]` }),
    );
  return chapter("Cy Book A").then((first) =>
    chapter("Cy Book B").then((second) => {
      expect(second.path, "a file of its own").not.to.equal(first.path);
      return { first, second };
    }),
  );
}

/** The path link that opens `doc`: `[[<path>|Introduction]]`. */
export const pathLink = (doc: { path: string }) => `[[${doc.path.replace(/\.md$/, "")}|Introduction]]`;

/** Open the chapter "Introduction" of `book` from that book's parts. */
export function openIntroduction(book: "Cy Book A" | "Cy Book B") {
  cy.openDoc(book);
  cy.get("[data-testid=hub-contains] li").contains("Introduction").click();
  cy.hubTitle("Introduction");
  cy.get("[data-testid=hub-breadcrumb]").should("contain", book);
}
