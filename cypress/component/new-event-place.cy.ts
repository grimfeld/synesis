// The New Event dialog's Place is picked as on a Hub: the same field and the
// same Place picker (`PlaceField`, `PlacePicker`), in a Popover, or a bottom
// Sheet on a phone (cypress/component/locales.ts). Nothing is written to the
// Event before Create.
import { realWheel } from "../support/realInput";
import { vaultFile } from "../support/vault";

const add = "[data-testid=new-place-add]";
const row = "[data-testid=new-place-row]";
const remove = "[data-testid=new-place-remove]";
const picker = "[data-testid=new-place-picker]";
const search = "[data-testid=tie-picker-input]";

const newEvent = (title: string) => {
  cy.runCommand("New Event");
  cy.get("[data-testid=new-doc-title]").type(title);
};
const create = (title: string) => {
  cy.get("[data-testid=submit-doc]").click();
  cy.hubTitle(title);
};
const written = (title: string) =>
  cy.docByTitle(title).then((d) => cy.task<string>("file:read", vaultFile(d.path)));

describe("The New Event dialog's Place", () => {
  beforeEach(() => {
    cy.viewport(1280, 800);
    cy.openApp();
  });

  it("picks one of the Vault's Places with the Hub's picker, changes it, and links it at Create", () => {
    newEvent("Cy riot");
    cy.get(row).should("not.exist");
    cy.get(add).should("contain", "Add Place").click();
    cy.get(picker).should("have.attr", "data-shell", "popover");
    cy.get(search).should("have.focus").type("Ephesus");
    cy.get(`${picker} [data-testid=picker-option]`).contains("Ephesus").click();
    cy.get(picker).should("not.exist");
    cy.get(row).should("contain", "Ephesus");
    cy.get(add).should("contain", "Change Place").and("have.focus").click();
    cy.get(search).type("Corinth");
    cy.get(`${picker} [data-testid=picker-option]`).contains("Corinth").click();
    cy.get(row).should("have.length", 1).and("contain", "Corinth");
    create("Cy riot");
    written("Cy riot").should("contain", "[[Corinth]]").and("not.contain", "Ephesus");
  });

  it("works from the keyboard: Enter picks, Escape closes the picker alone, × gives the focus to Add Place", () => {
    newEvent("Cy keys");
    cy.get(add).focus().click();
    cy.get(search).type("{esc}");
    cy.get(picker).should("not.exist");
    cy.get("[data-testid=new-doc-form]").should("be.visible");
    cy.get(add).should("have.focus").click();
    cy.get(search).type("Ephesus{enter}");
    cy.get(row).should("contain", "Ephesus");
    // Enter picked the Place: it did not send the dialog.
    cy.get("[data-testid=new-doc-form]").should("be.visible");
    cy.get(remove).focus().click();
    cy.get(row).should("not.exist");
    cy.get(add).should("have.focus");
    create("Cy keys");
    written("Cy keys").should("contain", 'place: ""');
  });

  it("offers the Bible places the Vault lacks, and makes a Place of a name nothing matches", () => {
    newEvent("Cy landing");
    cy.get(add).click();
    cy.get(search).type("Miletus");
    cy.get(`${picker} [data-testid=picker-extra]`).contains("Miletus").click();
    cy.get(row).should("contain", "Miletus");
    cy.docByTitle("Miletus").its("type").should("equal", "place");
    cy.get(add).click();
    cy.get(search).type("Cy harbour");
    cy.get(`${picker} [data-testid=picker-create]`).click();
    cy.get(row).should("contain", "Cy harbour");
    create("Cy landing");
    written("Cy landing").should("contain", "[[Cy harbour]]");
  });

  it("links the very Place picked when two share a title (spec #455)", () => {
    cy.bridge("create_document", { docType: "place", title: "Ephesus", fields: {}, body: "" });
    cy.openApp();
    newEvent("Cy shared");
    cy.get(add).click();
    cy.get(search).type("Ephesus");
    cy.docByTitle("Ephesus").then((picked) => {
      cy.get(`${picker} [data-testid=picker-option][data-id=${picked.id}]`).click();
      cy.get(row).should("have.attr", "data-id", picked.id);
      create("Cy shared");
      written("Cy shared").should("contain", `[[${picked.path.replace(/\.md$/, "")}|Ephesus]]`);
    });
  });

  // The dialog locks the page's scroll, and the Popover stands outside it.
  it("scrolls the picker's list with the wheel", () => {
    cy.viewport(1000, 640);
    newEvent("Cy long list");
    cy.get(add).click();
    cy.get(search).type("an");
    cy.get(`${picker} [data-testid=picker-extra]`).should("exist");
    const list = () =>
      cy.get(`${picker} *`).filter((_, e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight);
    list().then(($l) => realWheel($l[0], 60));
    list().should(($l) => expect($l[0].scrollTop).to.be.greaterThan(0));
  });
});
