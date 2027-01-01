// The quick box on a Source's page (spec #581): a Note takes a Locator too,
// beside its optional title, and keeps it for the next Note, so a run of short
// Notes on one paragraph costs no retyping. Only Notes keep it: a Clipping's
// Locator empties after it, and one kept from a Note never reaches a Clipping
// unless typed again.

const SOURCE = "Keep Enduring with Joy";
const TEXT = "[data-testid=capture-text] .cm-content";
const locator = () => cy.get("[data-testid=capture-locator]");
const title = () => cy.get("[data-testid=capture-title]");
const submit = () => cy.get("[data-testid=capture-submit]").click();
const focusedInBox = () =>
  cy.focused().should("have.class", "cm-content").closest("[data-testid=capture-text]").should("exist");
const file = (docTitle: string) =>
  cy.docByTitle(docTitle).then((d) => cy.bridge<{ text: string }>("get_document", { id: d.id }).its("text"));

function openSourceAsNote() {
  cy.openApp();
  cy.openDoc(SOURCE);
  cy.get("[data-testid=hub-capture]").should("exist");
  cy.get("[data-testid=capture-as-note]").click();
}

/** Write a Note from the box and wait for it in the reading trail. */
function note(text: string, noteTitle: string, at?: string) {
  cy.get(TEXT).type(text);
  title().type(noteTitle);
  if (at !== undefined) locator().clear().type(at);
  submit();
  cy.contains("[data-testid=hub-trail-entry]", noteTitle).should("exist");
}

describe("The quick box on a Source's page", () => {
  it("shows the Locator beside the optional title for a Note, empty when the page opens", () => {
    openSourceAsNote();
    locator().should("be.visible").and("have.value", "");
    title().should("be.visible").and("have.value", "");
  });

  it("writes a Note's Locator into its front matter, keeps it for the next Note, and empties the text and title", () => {
    openSourceAsNote();
    note("Endurance is not passive.", "Not passive", "par. 9");
    file("Not passive").should("contain", "locator: par. 9").and("contain", "Endurance is not passive.");
    locator().should("have.value", "par. 9");
    title().should("have.value", "");
    cy.get("[data-testid=capture-text] .cm-placeholder").should("exist");
    focusedInBox();
  });

  it("writes a Note without a Locator as before", () => {
    openSourceAsNote();
    note("No paragraph for this one.", "Unplaced thought");
    file("Unplaced thought").should("not.contain", "locator:");
  });

  it("shows each Note under its Locator in the reading trail, in Locator order", () => {
    openSourceAsNote();
    note("Joy comes with the test.", "Later paragraph", "par. 10");
    note("First idea on nine.", "Nine first", "par. 9");
    // The kept Locator serves the next Note: nothing typed in it.
    locator().should("have.value", "par. 9");
    note("Second idea on nine.", "Nine second");
    file("Nine second").should("contain", "locator: par. 9");

    cy.get("[data-testid=hub-trail-entry]").should(($rows) => {
      const mine = [...$rows]
        .map((r) => ({
          title: r.querySelector("[data-testid=hub-trail-title]")?.textContent ?? "",
          at: r.querySelector("[data-testid=hub-trail-locator]")?.textContent ?? "",
        }))
        .filter((r) => ["Nine first", "Nine second", "Later paragraph"].includes(r.title));
      expect(mine).to.deep.equal([
        { title: "Nine first", at: "par. 9" },
        { title: "Nine second", at: "par. 9" },
        { title: "Later paragraph", at: "par. 10" },
      ]);
    });
  });

  it("empties the Locator after a Clipping, as before", () => {
    cy.openApp();
    cy.openDoc(SOURCE);
    cy.get(TEXT).type("Words worth keeping.");
    locator().type("par. 4");
    submit();
    cy.contains("[data-testid=hub-clipping]", "Words worth keeping.").should("contain", "par. 4");
    locator().should("have.value", "");
  });

  it("never carries a Locator kept from a Note into a Clipping", () => {
    openSourceAsNote();
    note("An idea on six.", "On six", "par. 6");
    locator().should("have.value", "par. 6");
    cy.get("[data-testid=capture-as-clipping]").click();
    locator().should("have.value", "");
    cy.get(TEXT).type("A quotation with no paragraph given.");
    submit();
    cy.contains("[data-testid=hub-clipping]", "A quotation with no paragraph given.")
      .find("[data-testid=hub-clipping-locator]")
      .should("have.text", "—");
  });

  it("keeps what was typed when the Note cannot be written", () => {
    openSourceAsNote();
    cy.answer("create_document", () => Promise.reject("disk full"));
    cy.get(TEXT).type("An idea the disk refused.");
    title().type("Refused");
    locator().type("par. 3");
    submit();
    cy.get("[data-sonner-toast]").should("contain", "disk full");
    cy.get(TEXT).should("contain", "An idea the disk refused.");
    title().should("have.value", "Refused");
    locator().should("have.value", "par. 3");
    focusedInBox();
  });
});
