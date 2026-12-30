import { until } from "../../support/until";

// Walks the Linkables & Unlinked mentions Tutorial
// (docs/tutorials/linkables.en.md) step by step, doing what each step says,
// so a change to either list that outdates the Tutorial fails here
// (PLAN §25.13).
describe("Tutorial: Linkables & Unlinked mentions", () => {
  beforeEach(() => cy.openApp());

  const saved = () => {
    cy.wait(1000);
    cy.get("[data-testid=save-status]").should("have.attr", "data-status", "saved");
  };

  it("can be followed to the end", () => {
    // The editor lists this Tutorial.
    cy.openDoc("The brothers at Antioch");
    cy.get(".cm-content").should("contain", "The brothers at Antioch");
    cy.openTutorial("linkables");

    // 1. Linkable names: one row per name, counted when written twice.
    cy.tutorialStep(0);
    cy.get("[data-testid=right-panel]").should("contain", "Linkable names");
    cy.get("[data-testid=linkables]")
      .parent()
      .should("contain", "Paul")
      .and("contain", "2×")
      .and("contain", "Troas");
    cy.tutorialNext();

    // 2. Clicking a name selects where it is written.
    cy.tutorialStep(1);
    cy.get("[data-testid=linkables]").parent().contains("button", "Troas").click();
    cy.window().then((win) => {
      expect(String(win.getSelection())).to.equal("Troas");
    });
    cy.get("[data-testid=linkable-link][data-target='Troas']").should("exist");
    cy.tutorialNext();

    // 3. The Subject's page lists the Note under Unlinked mentions, beside Backlinks.
    cy.tutorialStep(2);
    cy.openDoc("Antioch");
    cy.hubTitle("Antioch");
    cy.get("[data-testid=backlinks]").should("exist");
    cy.get("[data-testid=unlinked-mentions]")
      .should("contain", "The brothers at Antioch")
      .and("contain", "first called Christians");
    cy.tutorialNext();

    // 4. A name two pages answer to: after picking Antioch in Pisidia, whose
    // Alias is Antioch, the link icon asks which page; the pick is a path
    // link to that very page, the words unchanged (PLAN §43).
    cy.tutorialStep(3);
    cy.tutorialCommand("create.place");
    cy.get("[data-testid=gazetteer] input").type("Antioch");
    cy.get("[data-testid=gazetteer-option][data-id=a6c704a]").click();
    cy.get("[data-testid=new-doc-title]").should("have.value", "Antioch (of Pisidia)");
    cy.get("[data-testid=new-doc-form]").contains("button", "Create").click();
    cy.hubTitle("Antioch (of Pisidia)");
    cy.openDoc("The brothers at Antioch");
    cy.docByTitle("The brothers at Antioch").then((note) => {
      cy.bridge<{ text: string }>("get_document", { id: note.id }).then((before) => {
        cy.get("[data-testid=linkable-link][data-target='Antioch'][data-shared]", { timeout: 10000 }).click();
        cy.get("[data-testid=linkable-pick]").should("have.length", 2);
        cy.docByTitle("Antioch (of Pisidia)").then((pisidia) =>
          cy.get(`[data-testid=linkable-pick][data-id='${pisidia.id}']`).should("contain", pisidia.path.replace(/\.md$/, "")),
        );
        cy.docByTitle("Antioch").then((syria) => {
          cy.get(`[data-testid=linkable-pick][data-id='${syria.id}']`).should("contain", "Antioch").click();
          saved();
          cy.bridge<{ text: string }>("get_document", { id: note.id }).then((after) => {
            const link = `[[${syria.path.replace(/\.md$/, "")}|Antioch]]`;
            expect(after.text).to.contain(link);
            expect(after.text.replace(link, "Antioch")).to.equal(before.text);
          });
        });
      });
    });
    cy.tutorialNext();

    // 5. A Bible place the Vault does not hold: Tarsus, doubtful as an
    // ordinary English word, is listed because the Note cites Ac 11:25. ✕
    // hides it for the Vault and "Hidden names (1)" appears; Show again
    // brings it back (PLAN §51, spec #515).
    cy.tutorialStep(4);
    cy.get("[data-testid=named-places]", { timeout: 10000 })
      .contains("[data-testid=named-place]", "Tarsus")
      .find("[data-testid=named-place-verse]")
      .should("contain", "11:25");
    cy.get("[data-testid=named-place-hide][data-target='Tarsus']").click();
    cy.get("[data-testid=named-place-hide][data-target='Tarsus']", { timeout: 10000 }).should("not.exist");
    cy.get("[data-testid=named-places-hidden-toggle]").should("have.text", "Hidden names (1)").click();
    cy.get("[data-testid=named-place-show][data-target='Tarsus']").click();
    cy.get("[data-testid=named-place-hide][data-target='Tarsus']", { timeout: 10000 }).should("have.focus");
    cy.get("[data-testid=named-places-hidden-toggle]").should("not.exist");
    cy.tutorialNext();

    // 6. One click makes the Place and links the word; one undo takes the
    // link out (PLAN §51).
    cy.tutorialStep(5);
    cy.docByTitle("The brothers at Antioch").then((note) => {
      const text = () => cy.bridge<{ text: string }>("get_document", { id: note.id }).its("text");
      text().then((before) => {
        cy.get("[data-testid=named-places]", { timeout: 10000 })
          .contains("[data-testid=named-place]", "Tarsus")
          .find("[data-testid=named-place-verse]")
          .should("contain", "11:25");
        cy.get("[data-testid=named-place-link][data-target='Tarsus']").click();
        cy.get("[data-testid=named-place-link][data-target='Tarsus']", { timeout: 10000 }).should("not.exist");
        cy.docByTitle("Tarsus").then((place) => {
          cy.bridge<{ text: string }>("get_document", { id: place.id }).its("text").should("contain", "bible_place: a666ea0");
        });
        until("the link saved", text, (t) => t.includes("to [[Tarsus]] to look for Saul"));
        text().then((after) => expect(after.replace("[[Tarsus]]", "Tarsus")).to.equal(before));
        cy.get(".cm-content").type(Cypress.platform === "darwin" ? "{cmd}z" : "{ctrl}z");
        until("the link undone", text, (t) => t === before);
      });
    });
    cy.tutorialNext();

    // 7. Do it once: a new Note naming two Subjects; one linked from the
    // panel, the other from the Subject's page.
    cy.tutorialStep(6);
    cy.tutorialCommand("create.note");
    cy.get("[data-testid=new-doc-title]").type("Linkable practice");
    cy.get("[data-testid=submit-doc]").click();
    cy.get("[data-testid=doc-title]").should("have.value", "Linkable practice");
    cy.get(".cm-content").click().type("{ctrl}{end}").type("{enter}Moses came out of Egypt.");
    cy.get("[data-testid=linkables]", { timeout: 10000 })
      .parent()
      .should("contain", "Moses")
      .and("contain", "Egypt");
    cy.get("[data-testid=linkable-link][data-target='Moses']").click();
    cy.get("[data-testid=linkables]", { timeout: 10000 }).parent().should("not.contain", "Moses");
    saved();
    cy.openDoc("Egypt");
    cy.hubTitle("Egypt");
    cy.get("[data-testid=unlinked-mentions]", { timeout: 10000 }).should("contain", "Linkable practice");
    cy.get("[data-testid=unlinked-link][data-target='Linkable practice']").click();
    cy.get("[data-testid=unlinked-mentions]", { timeout: 10000 }).should("not.contain", "Linkable practice");
    cy.get("[data-testid=backlinks]").should("contain", "Linkable practice");
    // The words stay as written; only the brackets are new.
    cy.docByTitle("Linkable practice").then((d) => {
      cy.bridge<{ text: string }>("get_document", { id: d.id }).then((doc) => {
        expect(doc.text).to.contain("[[Moses]] came out of [[Egypt]].");
      });
    });
    cy.tutorialDone();
  });
});
