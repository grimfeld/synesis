// A Date may be a range (ADR 0036, #661): the line under a Date field says a
// range is one moment between its years, not a Span, and says when it is
// approximate or a guess; a range of days and a backwards range are refused,
// each with its own message. The Date picker offers no range: opened on one,
// it says so, its segments empty but for the range's era, and it writes
// nothing until a year is entered. The wording itself is tested in
// datePreview.test.ts, the picker's rules in datePick.test.ts.
import { en } from "../../src/i18n/en";
import { fr } from "../../src/i18n/fr";

/** Each test its own Note: titles stay apart in the palette. */
let title = "";
let made = 0;

const field = "[data-testid=right-panel] [data-testid=property-born] input";
const preview = "[data-testid=date-preview-born]";
const at = (suffix = "") => `[data-testid=date-picker-born${suffix}]`;

/** A Note with one `born` Date, open with the right panel showing it. */
function noteWithBorn(born: string, lang: "en" | "fr" = "en") {
  title = `Ranged ${String.fromCharCode(65 + made++)}`;
  cy.bridge("set_language", { lang });
  cy.bridge("create_document", { docType: "note", title, fields: { born } });
  cy.viewport(1280, 800);
  cy.openApp();
  cy.openDoc(title);
  cy.get("[data-testid=right-panel] [data-testid=property-born]").should(
    "have.attr",
    "data-prop-type",
    "date",
  );
}

/** The `born` line of the Note's file. */
function bornInFile() {
  return cy.docByTitle(title).then((d) =>
    cy
      .bridge<{ text: string }>("get_document", { id: d.id })
      .then((full) => full.text.split("\n").find((l) => l.startsWith("born:")) ?? ""),
  );
}

/** Type `text` into the field, in place of what it held. */
const typeDate = (text: string) => cy.get(field).clear().type(text);

describe("The line under a Date field, on a range", () => {
  afterEach(() => cy.bridge("set_language", { lang: "en" }));

  it("says a range is one moment, and when it is approximate or a guess", () => {
    noteWithBorn("");
    typeDate("1513–1473 BCE");
    cy.get(preview)
      .should("have.attr", "data-ok", "true")
      .and("have.text", "One moment between 1513 and 1473 BCE. For a start and an end, use two Dates.");
    typeDate("100 BCE – 50 CE");
    cy.get(preview).should(
      "have.text",
      "One moment between 100 BCE and 50 CE. For a start and an end, use two Dates.",
    );
    typeDate("c. 850–800 BCE");
    cy.get(preview).should(
      "have.text",
      "Approximate: one moment between 850 and 800 BCE. For a start and an end, use two Dates.",
    );
    typeDate("3rd century BCE?");
    cy.get(preview).should(
      "have.text",
      "A guess: one moment between 300 and 201 BCE. For a start and an end, use two Dates.",
    );
    // The text stays as typed.
    cy.get(field).should("have.value", "3rd century BCE?");
  });

  it("refuses a range of days and a backwards range, each saying why", () => {
    noteWithBorn("");
    typeDate("14-15 Nisan 33 CE");
    cy.get(preview)
      .should("have.attr", "data-error", "range_of_days")
      .and("have.text", en.date_errors.range_of_days);
    typeDate("100–180 BCE");
    cy.get(preview)
      .should("have.attr", "data-error", "backwards_range")
      .and("have.text", en.date_errors.backwards_range);
    cy.get(field).should("have.value", "100–180 BCE");
  });

  it("says the same in French", () => {
    noteWithBorn("", "fr");
    typeDate("1513–1473 av. n. è.");
    cy.get(preview).should(
      "have.text",
      "Un moment entre 1513 et 1473 av. n. è. Pour un début et une fin, utilisez deux Dates.",
    );
    typeDate("c. 180 – c. 100 av. n. è.");
    cy.get(preview).should(
      "have.text",
      "Approximative : un moment entre 180 et 100 av. n. è. Pour un début et une fin, utilisez deux Dates.",
    );
    typeDate("IIIe siècle av. n. è. ?");
    cy.get(preview).should(
      "have.text",
      "Supposition : un moment entre 300 et 201 av. n. è. Pour un début et une fin, utilisez deux Dates.",
    );
    typeDate("14-15 Nissan 33 de n. è.");
    cy.get(preview).should("have.text", fr.date_errors.range_of_days);
    typeDate("100–180 av. n. è.");
    cy.get(preview).should("have.text", fr.date_errors.backwards_range);
  });
});

describe("The Date picker on a range", () => {
  afterEach(() => cy.bridge("set_language", { lang: "en" }));

  it("says it is a range, writes nothing until a year is entered, then replaces it", () => {
    noteWithBorn("180–100 BCE (Kenyon)");
    cy.get(at("-open")).click();
    cy.get(at("-range")).should("have.text", en.date_picker.range);
    cy.get(at("-year")).should("have.value", "");
    // A screen reader hears the note with the year it asks for.
    cy.get(at("-range"))
      .invoke("attr", "id")
      .then((noteId) => {
        expect(noteId).to.be.a("string").and.not.be.empty;
        cy.get(at("-year"))
          .invoke("attr", "aria-describedby")
          .then((ids) => expect(String(ids).split(" ")).to.include(noteId));
      });
    cy.get(at("-era-bce")).should("have.attr", "data-state", "on");
    cy.get(at("-month")).should("contain", en.date_picker.no_month);
    // Tapping a segment writes nothing while there is no year: one tap on
    // Approximate must not turn the range into a single year.
    cy.get(at("-certainty-approximate")).click();
    cy.get(at("-certainty-approximate")).should("have.attr", "data-state", "on").and("have.focus");
    cy.get(at("-era-ce")).click();
    cy.get(at("-era-bce")).click().should("have.focus");
    cy.wait(500);
    cy.get(field).should("have.value", "180–100 BCE (Kenyon)");
    bornInFile().should("contain", "180–100 BCE (Kenyon)");
    cy.get(at("-range")).should("be.visible");
    // A year replaces the range, with what was tapped, keeping the note.
    cy.get(at("-year")).type("150{enter}");
    cy.get(field).should("have.value", "c. 150 BCE (Kenyon)");
    cy.get(at("-range")).should("not.exist");
    cy.get(at("-year")).should("have.focus");
    bornInFile().should("contain", "c. 150 BCE (Kenyon)");
  });

  it("keeps the range's own era, and says so in French", () => {
    noteWithBorn("50–100 CE");
    cy.get(at("-open")).click();
    cy.get(at("-range")).should("be.visible");
    cy.get(at("-era-ce")).should("have.attr", "data-state", "on");
    cy.get("body").type("{esc}");
    cy.get(at()).should("not.exist");
    cy.get(field).should("have.value", "50–100 CE");

    noteWithBorn("180–100 av. n. è.", "fr");
    cy.get(at("-open")).click();
    cy.get(at("-range")).should("have.text", fr.date_picker.range);
    cy.get(at("-year")).should("have.value", "");
    cy.get(at("-era-bce")).should("have.attr", "data-state", "on");
  });
});
