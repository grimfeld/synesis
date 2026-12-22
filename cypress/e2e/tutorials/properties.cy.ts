// Walks the Properties & Dates Tutorial (docs/tutorials/properties.en.md)
// step by step, doing what each step says, so a change to typed Properties,
// Dates, the Date pickers or the Timeline that outdates the Tutorial fails here (PLAN §25.13).
/**
 * Open a document from the sidebar's Search button rather than ⌘K, which
 * Cypress cannot press on macOS (#115).
 */
function openByTitle(title: string) {
  cy.searchDoc(title);
}

/** Today as the calendar picker writes it. */
function todayIso() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

describe("Tutorial: Properties & Dates", () => {
  beforeEach(() => cy.openApp());

  it("can be followed to the end", () => {
    // A Place's page lists this Tutorial.
    openByTitle("Ephesus");
    cy.hubTitle("Ephesus");
    cy.openTutorial("properties");

    // 1. Properties near the foot of the page, each with a widget for its type.
    cy.tutorialStep(0);
    cy.get("[data-testid=hub-properties] [data-testid=property-lat]").should("have.attr", "data-prop-type", "number");
    cy.get("[data-testid=property-lat] input").should("have.attr", "type", "number");
    cy.get("[data-testid=property-modern_name]").should("have.attr", "data-prop-type", "text");
    cy.tutorialNext();

    // 2. A new name asks for a type once; the Vault then knows it. A Date
    //    added here opens its field under Dates, written once it holds a value.
    cy.tutorialStep(1);
    // A name is kept as typed, spaces included, and labelled with a capital
    // first letter; its tooltip keeps the key as the file has it.
    cy.get("[data-testid=add-property-input]").type("city walls{enter}");
    cy.get("[data-testid='property-city walls']")
      .should("have.attr", "data-prop-type", "text")
      .find("[data-testid=property-label]")
      .should("have.text", "City walls");
    cy.get("[data-testid='property-city walls'] [title^='city walls · ']").should("exist");
    // A character the file would read as syntax is refused, and named.
    cy.get("[data-testid=add-property-input]").type("walls: north{enter}");
    cy.get("[data-testid=add-property-error]").should("contain", "“:”");
    cy.get("[data-testid='property-walls: north']").should("not.exist");
    cy.get("[data-testid=add-property-input]").clear();
    openByTitle("Corinth");
    cy.hubTitle("Corinth");
    // Another page knows the name's type, whatever its case.
    cy.get("[data-testid=add-property-input]").type("City Walls");
    cy.get("[data-testid=add-property]").should("contain", "Text");
    cy.get("[data-testid=add-property] button[aria-label='Property type']").should("not.exist");
    cy.get("[data-testid=add-property-input]").clear();
    // The label opens the menu that retypes or removes a Property.
    cy.get("[data-testid=property-modern_name] [data-testid=property-label]").click();
    cy.get("[data-testid=remove-property-modern_name]").should("contain", "Remove property");
    cy.get("body").type("{esc}");
    cy.get("[data-testid=remove-property-modern_name]").should("not.exist");
    // Radix keeps pointer events off for a moment after a menu closes.
    cy.wait(500);
    openByTitle("Ephesus");
    cy.hubTitle("Ephesus");
    // A Date on a Place's page opens an empty field under Dates, ready to type
    // in, and is not in Properties.
    cy.get("[data-testid=add-property-input]").type("founded");
    cy.get("[data-testid=add-property] button[aria-label='Property type']").click();
    cy.get("[role=option]").contains("Date (Bible)").click();
    cy.get("[data-testid=add-property-input]").type("{enter}");
    cy.focused().should("have.attr", "data-testid", "date-input-founded").and("have.value", "");
    cy.get("[data-testid=hub-dates] [data-testid=date-input-founded]").should("exist");
    cy.get("[data-testid=hub-properties] [data-testid=property-founded]").should("not.exist");
    // Nothing written yet, not even the name's type.
    cy.bridge<{ types: Record<string, string> }>("property_schema").then((sc) => {
      expect(sc.types.founded).to.equal(undefined);
    });
    // Its label under Dates opens the same menu as a Property's.
    cy.get("[data-testid=date-founded] [data-testid=property-label]").click();
    cy.get("[data-testid=remove-property-founded]").should("contain", "Remove property");
    cy.get("body").type("{esc}");
    cy.get("[data-testid=remove-property-founded]").should("not.exist");
    // Radix keeps pointer events off for a moment after a menu closes.
    cy.wait(500);
    cy.tutorialNext();

    // 3. A Date written as a reader says it is read, kept as typed, and shown under Dates.
    cy.tutorialStep(2);
    // Still on Ephesus, where `founded` waits under Dates for its first value.
    // Two Dates in one value are not a Date: the preview says a Span is two.
    cy.get("[data-testid=date-input-founded]").should("have.attr", "placeholder", "c. 1513 BCE").type("1050–1000 BCE");
    cy.get("[data-testid=date-preview-founded]").should("have.attr", "data-error", "span_in_one_value");
    cy.get("[data-testid=date-input-founded]").clear().type("c. 1050 BCE");
    // Read as typed, before it is saved.
    cy.get("[data-testid=date-preview-founded]").should("contain", "c. 1050 BCE · year");
    // Requeried: the Hub can re-render the field while it is typed into.
    cy.get("[data-testid=date-input-founded]").blur();
    cy.get("[data-testid=hub-dates] [data-testid=date-founded]", { timeout: 10000 })
      .should("have.attr", "data-valid", "true");
    cy.get("[data-testid=date-input-founded]").should("have.value", "c. 1050 BCE");
    // Its first value recorded its type, for the whole Vault.
    cy.bridge<{ types: Record<string, string> }>("property_schema").then((sc) => {
      expect(sc.types.founded).to.equal("date");
    });
    cy.tutorialNext();

    // 4. The Date picker writes the Date into the field, keeping its era words and note;
    //    a calendar date has a calendar that writes ISO.
    cy.tutorialStep(3);
    cy.get("[data-testid=date-input-founded]").clear().type("c. 1050 BC (Acts 19)").blur();
    cy.get("[data-testid=hub-date-picker-founded-open]").click();
    // It opens on the Date the field holds.
    cy.get("[data-testid=hub-date-picker-founded-year]").should("have.value", "1050");
    cy.get("[data-testid=hub-date-picker-founded-certainty-approximate]").should("have.attr", "data-state", "on");
    cy.get("[data-testid=hub-date-picker-founded-era-bce]").should("have.attr", "data-state", "on").and("contain", "BC");
    // A Hebrew month and a day; the day waits for the month.
    cy.get("[data-testid=hub-date-picker-founded-day]").should("be.disabled");
    cy.get("[data-testid=hub-date-picker-founded-calendar-hebrew]").click();
    cy.get("[data-testid=hub-date-picker-founded-month]").click();
    cy.get("[data-testid=hub-date-picker-founded-month-nisan]").click();
    cy.get("[data-testid=hub-date-picker-founded-day]").click();
    cy.get("[data-testid=hub-date-picker-founded-day-14]").click();
    cy.get("[data-testid=hub-date-picker-founded-year]").clear().type("1040{enter}");
    cy.get("[data-testid=date-input-founded]").should("have.value", "c. 14 Nisan 1040 BC (Acts 19)");
    cy.get("[data-testid=date-preview-founded]").should("have.attr", "data-ok", "true");
    cy.get("body").type("{esc}");
    cy.get("[data-testid=hub-date-picker-founded]").should("not.exist");
    cy.get("[data-testid=hub-dates] [data-testid=date-founded]", { timeout: 10000 }).should("have.attr", "data-valid", "true");
    cy.get("[data-testid=date-input-founded]").should("have.value", "c. 14 Nisan 1040 BC (Acts 19)");
    // A calendar date: Today writes the day as ISO.
    cy.get("[data-testid=add-property-input]").type("visited");
    cy.get("[data-testid=add-property] button[aria-label='Property type']").click();
    cy.get("[role=option]").contains("Calendar date").click();
    cy.get("[data-testid=add-property-input]").type("{enter}");
    cy.get("[data-testid=property-visited]").should("have.attr", "data-prop-type", "calendar");
    cy.get("[data-testid=calendar-picker-visited-open]").click();
    cy.get("[data-testid=calendar-picker-visited-today]").click();
    cy.get("[data-testid=property-visited] input").should("have.value", todayIso());
    cy.tutorialNext();

    // 5. Add Date offers the kind's pair, only its missing half, and a named Date.
    cy.tutorialStep(4);
    cy.get("[data-testid=hub-dates] [data-testid=add-date]").click();
    cy.get("[data-testid=add-date-pair]").should("contain", "Add Span").click();
    cy.focused().should("have.attr", "data-testid", "date-input-start");
    cy.get("[data-testid=date-input-end]").should("have.value", "");
    // Radix keeps pointer events off for a moment after a menu closes.
    cy.wait(500);
    cy.get("[data-testid=add-date]").click();
    cy.get("[data-testid=add-date-pair]").should("not.exist");
    cy.get("[data-testid=add-date-named]").click();
    // A name the Vault types otherwise is refused.
    cy.get("[data-testid=date-name-input]").type("modern_name{enter}");
    cy.get("[data-testid=date-name-error]").should("contain", "Text");
    cy.get("[data-testid=date-name-input]").clear().type("{esc}");
    cy.get("[data-testid=date-name-form]").should("not.exist");
    cy.tutorialNext();

    // 6. Do it once: a Character's lifespan, added from Add Date, typed and picked, makes a Span on the Timeline.
    cy.tutorialStep(5);
    cy.tutorialCommand("create.character");
    cy.get("[data-testid=new-doc-form]").should("contain", "Character");
    cy.get("[data-testid=new-doc-title]").type("Caleb");
    cy.get("[data-testid=submit-doc]").click();
    cy.hubTitle("Caleb");
    cy.get("[data-testid=hub-dates] [data-testid=add-date]").click();
    cy.get("[data-testid=add-date-pair]").should("contain", "Add lifespan").click();
    cy.focused().type("c. 1553 BCE").blur();
    cy.get("[data-testid=hub-date-picker-died-open]").click();
    cy.get("[data-testid=hub-date-picker-died-certainty-approximate]").click();
    cy.get("[data-testid=hub-date-picker-died-year]").type("1450");
    cy.get("[data-testid=hub-date-picker-died-era-bce]").click();
    cy.get("[data-testid=date-input-died]").should("have.value", "c. 1450 BCE");
    cy.get("body").type("{esc}");
    cy.get("[data-testid=date-born]").should("have.attr", "data-valid", "true");
    cy.get("[data-testid=date-died]").should("have.attr", "data-valid", "true");
    cy.tutorialCommand("nav.timeline");
    cy.get("h1").should("contain", "Timeline");
    cy.get("[data-testid=tl-search]").type("Caleb");
    cy.docByTitle("Caleb").then((d) => {
      // One Lane of its own, and the Span drawn on it as a bar.
      cy.get(`[data-testid=tl-lane][data-lane=${d.id}]`).should("have.attr", "data-type", "character").and("contain", "Caleb");
      cy.get(`[data-testid=tl-lane][data-lane=${d.id}] [data-testid=tl-mark][data-doc=${d.id}] rect`).should("exist");
    });
    cy.get("[data-testid=tl-search]").clear();
    cy.tutorialDone();
  });
});
