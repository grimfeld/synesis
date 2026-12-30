// Bible places named in the text (PLAN §48): below Linkable names, the
// bundled places a document names that the Vault does not hold, each with a
// verse that names it; five, then Show more. Which names count is tested in
// the engine (`api::named_places_tests`); the layout at phone width in
// locales.ts.
const group = () => cy.get("[data-testid=named-places]");
const rows = () => cy.get("[data-testid=named-place]");
const more = () => cy.get("[data-testid=named-places-more]");
const names = (expected: string[]) =>
  cy
    .get("[data-testid=named-place-name]")
    .should(($n) => expect([...$n].map((n) => n.textContent)).to.deep.equal(expected));

/** A new Note holding `body`, open in the editor once it shows `seen`. */
function write(title: string, body: string, seen = body.trim()) {
  cy.bridge("create_document", { docType: "note", title, fields: {}, body });
  cy.openApp();
  cy.openDoc(title);
  cy.get(".cm-content").should("contain", seen);
}

describe("Bible places named in the text", () => {
  it("offers Philippes when the Vault holds Troas, with a verse that names it", () => {
    write("Paul en Macédoine", "Paul quitta Troas pour Philippes.\n");
    group().should("contain", "Bible places");
    names(["Philippes"]);
    rows().first().should("contain", "Acts 16:12");
    // Troas is the Vault's: a Linkable, not a Bible place to make.
    cy.get("[data-testid=linkable-link][data-target='Troas']").should("exist");
  });

  it("selects the words when a row is clicked", () => {
    write("Paul en Macédoine", "Paul quitta Troas pour Philippes.\n");
    rows().first().find("button").first().click();
    cy.window().then((win) => {
      expect(String(win.getSelection())).to.equal("Philippes");
    });
  });

  it("shows five names in the order written, the total in the title, then Show more", () => {
    write(
      "The second journey",
      "Derbe, Lystra and Iconium, then Philippi, Thessalonica, Berea and Athens.\n",
    );
    group().find("[data-testid=named-places-count]").should("have.text", "7");
    names(["Derbe", "Lystra", "Iconium", "Philippi", "Thessalonica"]);
    more().should("have.attr", "aria-expanded", "false").and("contain", "Show 2 more").click();
    names(["Derbe", "Lystra", "Iconium", "Philippi", "Thessalonica", "Berea", "Athens"]);
    more().should("have.attr", "aria-expanded", "true").and("have.focus").and("contain", "Show fewer").click();
    rows().should("have.length", 5);
    more().should("have.focus");
  });

  it("is not shown when nothing is left to suggest", () => {
    // A heading, a link, a lower-case name and a Passage: none of them is prose naming a place.
    write("Nothing to suggest", "# Philippi\n\n[[Lystra]] and derbe, in Dan 1:1.\n", "and derbe, in Dan 1:1.");
    cy.get("[data-testid=linkables]").should("exist");
    group().should("not.exist");
  });

  it("is absent in Reading mode", () => {
    write("Paul en Macédoine", "Paul quitta Troas pour Philippes.\n");
    names(["Philippes"]);
    cy.get("[data-testid=reading-toggle]").click();
    group().should("not.exist");
    cy.get("[data-testid=reading-toggle]").click();
    names(["Philippes"]);
  });
});
