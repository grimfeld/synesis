// Search finds an Artifact by the words of its Kept at (spec #667), and the
// result says so and shows the words that matched.
describe("Search by Kept at", () => {
  beforeEach(() => cy.openApp());

  it("finds an Artifact by a word of its Kept at and shows the matched words under Kept at", () => {
    cy.bridge("create_document", {
      docType: "artifact",
      title: "Great Isaiah Scroll",
      fields: { kept_at: "Shrine of the Book, Jerusalem" },
      body: "Found in a cave.",
    });
    cy.palette("shrine");
    cy.get("[data-testid=palette-doc]")
      .filter(':contains("Great Isaiah Scroll")')
      .should("have.length", 1)
      .within(() => {
        cy.get("[data-testid=palette-hit-kept-at]").should("have.text", "Kept at");
        cy.get("mark").should("have.text", "Shrine");
        cy.get("[data-testid=palette-hit-snippet]").should("contain", "of the Book");
      });
  });

  it("shows no Kept at label when the page's text matched", () => {
    cy.bridge("create_document", {
      docType: "artifact",
      title: "Tel Dan Stele",
      fields: { kept_at: "Israel Museum" },
      body: "Basalt, broken in pieces.",
    });
    cy.palette("basalt");
    cy.get("[data-testid=palette-doc]")
      .filter(':contains("Tel Dan Stele")')
      .within(() => {
        cy.get("[data-testid=palette-hit-kept-at]").should("not.exist");
        cy.get("mark").should("have.text", "Basalt");
      });
  });
});
