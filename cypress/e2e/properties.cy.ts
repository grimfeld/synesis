// Typed Properties (ADR 0006): one type per name, vault-wide, widgets by type,
// new names declared with a type the first time they are used.
import type { PropertyType } from "../../src/lib/api";
import { storedText } from "../support/drag";
import { pickLane } from "../support/timeline";
import { vaultFile } from "../support/vault";

// "Add Date" in a Hub's Dates area: the kind's Span pair, its missing half, or
// a Date the user names (CONTEXT.md, Span).
describe("Add Date", () => {
  beforeEach(() => cy.openApp());

  /** The selector of a document in its row, with the Timeline searched for it. */
  const timelineLane = (title: string) => {
    cy.runCommand("Timeline");
    cy.get("[data-testid=tl-search]").clear().type(title);
    return cy.docByTitle(title).then((d) => `[data-testid=tl-subject][data-subject=${d.id}]`);
  };

  it("adds a lifespan on a Character and draws it on the Timeline", () => {
    cy.bridge("create_document", { docType: "character", title: "Othniel", fields: {} });
    cy.openApp();
    cy.openDoc("Othniel");
    cy.get("[data-testid=hub-dates] [data-testid=add-date]").click();
    cy.get("[data-testid=add-date-pair]").should("contain", "Add lifespan").click();
    // Focus moves straight into the new field.
    cy.focused().should("have.attr", "data-testid", "date-input-born").type("c. 1450 BCE");
    // Asked for again: the save may have drawn the field anew since.
    cy.focused().blur();
    cy.get("[data-testid=date-born]").should("have.attr", "data-valid", "true");
    // Both halves are there, added or filled: the pair is no longer offered.
    cy.get("[data-testid=add-date]").click();
    cy.get("[data-testid=add-date-pair]").should("not.exist");
    cy.get("[data-testid=add-date-half]").should("not.exist");
    cy.get("body").type("{esc}");
    cy.menuClosed();
    cy.get("[data-testid=date-input-died]").type("c. 1370 BCE").blur();
    cy.get("[data-testid=date-died]").should("have.attr", "data-valid", "true");
    timelineLane("Othniel").then((lane) => {
      cy.get(`${lane} [data-testid=tl-mark] rect`).should("exist");
    });
  });

  it("offers only the missing half of a pair already half there", () => {
    cy.bridge("create_document", {
      docType: "character",
      title: "Rahab",
      fields: { born: "c. 1500 BCE" },
    });
    cy.openApp();
    cy.openDoc("Rahab");
    cy.get("[data-testid=hub-dates] [data-testid=add-date]").click();
    cy.get("[data-testid=add-date-pair]").should("not.exist");
    cy.get("[data-testid=add-date-half]").should("have.attr", "data-name", "died").click();
    cy.focused().should("have.attr", "data-testid", "date-input-died");
  });

  it("shows a new Event's empty Span as fields, and offers no half of it", () => {
    // A new Event's file starts with `start: ""` and `end: ""`.
    cy.bridge("create_document", {
      docType: "event",
      title: "Siege of Jericho",
      fields: { start: "c. 1473 BCE" },
    });
    cy.openApp();
    cy.openDoc("Siege of Jericho");
    cy.get("[data-testid=date-input-end]").should("have.value", "");
    cy.get("[data-testid=hub-dates] [data-testid=add-date]").click();
    cy.get("[data-testid=add-date-pair]").should("not.exist");
    cy.get("[data-testid=add-date-half]").should("not.exist");
    cy.get("[data-testid=add-date-named]").should("exist");
    cy.get("body").type("{esc}");
  });

  it("adds a Span on a Place and shows it on the Timeline, running on with start only", () => {
    cy.bridge("create_document", { docType: "place", title: "Nineveh", fields: {} });
    cy.openApp();
    cy.openDoc("Nineveh");
    cy.get("[data-testid=hub-dates] [data-testid=add-date]").click();
    cy.get("[data-testid=add-date-pair]").should("contain", "Add Span").click();
    cy.focused().should("have.attr", "data-testid", "date-input-start").type("c. 2000 BCE");
    cy.focused().blur();
    cy.get("[data-testid=date-start]").should("have.attr", "data-valid", "true");
    // Start alone: the city still stands, drawn running on.
    cy.get("[data-testid=hub-minitimeline] [data-testid=mini-mark][data-runs-on=true]").should("exist");
    timelineLane("Nineveh").then((lane) => {
      cy.get(`${lane} [data-testid=tl-mark][data-runs-on=true] rect`).should("exist");
    });
    cy.openDoc("Nineveh");
    // A page opened afresh shows only what it has, and offers the other half.
    cy.get("[data-testid=date-input-end]").should("not.exist");
    cy.get("[data-testid=add-date]").click();
    cy.get("[data-testid=add-date-half]").should("have.attr", "data-name", "end").click();
    cy.focused().type("612 BCE");
    cy.focused().blur();
    cy.get("[data-testid=date-end]").should("have.attr", "data-valid", "true");
    timelineLane("Nineveh").then((lane) => {
      cy.get(`${lane} [data-testid=tl-mark] rect`).should("exist");
      cy.get(`${lane} [data-testid=tl-mark][data-runs-on=true]`).should("not.exist");
    });
  });

  it("names a Date, and refuses a name the vault types otherwise", () => {
    cy.openDoc("Ephesus");
    cy.get("[data-testid=hub-dates] [data-testid=add-date]").click();
    cy.get("[data-testid=add-date-named]").click();
    cy.focused().should("have.attr", "data-testid", "date-name-input");
    cy.get("[data-testid=date-name-input]").type("modern_name{enter}");
    cy.get("[data-testid=date-name-error]").should("contain", "modern_name");
    cy.get("[data-testid=date-name-input]").clear().type("destroyed_by_goths{enter}");
    cy.get("[data-testid=date-name-form]").should("not.exist");
    // Named but not yet written: nothing is recorded vault-wide.
    cy.bridge<{ types: Record<string, string> }>("property_schema").then((s) => {
      expect(s.types.destroyed_by_goths).to.equal(undefined);
    });
    cy.focused()
      .should("have.attr", "data-testid", "date-input-destroyed_by_goths")
      .type("262 CE")
      .blur();
    cy.get("[data-testid=date-destroyed_by_goths]").should("have.attr", "data-valid", "true");
    cy.bridge<{ types: Record<string, string> }>("property_schema").then((s) => {
      expect(s.types.destroyed_by_goths).to.equal("date");
    });
    // Written, it stays an editable field under Dates, the one place it is
    // edited: the Properties section does not offer it again.
    cy.get("[data-testid=date-input-destroyed_by_goths]").should("have.value", "262 CE");
    cy.get("[data-testid=hub-date-picker-destroyed_by_goths-open]").should("exist");
    cy.get("[data-testid=hub-properties] [data-testid=property-destroyed_by_goths]").should(
      "not.exist",
    );
  });

  it("edits a named Date in place, and removes it once emptied", () => {
    cy.bridge("set_property_type", { name: "rebuilt", propType: "date" });
    cy.bridge("create_document", {
      docType: "place",
      title: "Jericho Again",
      fields: { rebuilt: "c. 870 BCE" },
    });
    cy.openApp();
    cy.openDoc("Jericho Again");
    cy.get("[data-testid=date-rebuilt]").should("have.attr", "data-valid", "true");
    cy.get("[data-testid=date-input-rebuilt]").clear().type("c. 860 BCE").blur();
    cy.docByTitle("Jericho Again").then((d) => {
      const path = vaultFile(d.path);
      // Saving is debounced.
      cy.wait(800);
      cy.task<string>("file:read", path).should("contain", "rebuilt: c. 860 BCE\n");
      cy.get("[data-testid=date-input-rebuilt]").clear().blur();
      cy.wait(800);
      cy.task<string>("file:read", path).should("not.contain", "rebuilt");
    });
    cy.get("[data-testid=date-rebuilt]").should("not.exist");
    // Its type stays the Vault's.
    cy.bridge<{ types: Record<string, string> }>("property_schema").then((s) => {
      expect(s.types.rebuilt).to.equal("date");
    });
  });

  it("shows a Date with no value as an empty field, and writes nothing for it", () => {
    cy.bridge("set_property_type", { name: "walls_built", propType: "date" });
    cy.bridge<{ summary: { path: string } }>("create_document", {
      docType: "place",
      title: "Lystra",
      fields: {},
    }).then((d) => {
      const path = vaultFile(d.summary.path);
      cy.task<string>("file:read", path).then((text) => {
        cy.task("file:write", {
          path,
          text: text.replace(/^type: place$/m, 'type: place\nwalls_built:\nend: ""'),
        });
      });
      cy.openApp();
      cy.openDoc("Lystra");
      for (const name of ["walls_built", "end"]) {
        cy.get(`[data-testid=date-input-${name}]`)
          .should("have.value", "")
          .and("not.have.class", "border-destructive");
        cy.get(`[data-testid=date-preview-${name}]`).should("not.exist");
        cy.get(`[data-testid=hub-properties] [data-testid=property-${name}]`).should("not.exist");
      }
      cy.get("[data-testid=date-input-end]").focus().blur();
      cy.get("[data-testid=date-input-walls_built]").focus().blur();
      cy.wait(800);
      cy.task<string>("file:read", path).should("match", /^walls_built:$/m).and("contain", 'end: ""');
      // Add Date offers only the half that is missing.
      cy.get("[data-testid=hub-dates] [data-testid=add-date]").click();
      cy.get("[data-testid=add-date-pair]").should("not.exist");
      cy.get("[data-testid=add-date-half]").should("have.attr", "data-name", "start");
      cy.get("body").type("{esc}");
    });
  });

  it("leaves every Date its Dates section shows out of a Hub's Properties", () => {
    cy.bridge("set_property_type", { name: "consecrated", propType: "date" });
    cy.bridge("set_property_type", { name: "sightings", propType: "date" });
    const kinds = ["character", "event", "journey", "place", "concept"] as const;
    for (const docType of kinds) {
      cy.bridge("create_document", {
        docType,
        title: `Dated ${docType}`,
        fields: { consecrated: "33 CE", sightings: ["33 CE", "34 CE"] },
      });
    }
    cy.bridge("create_document", {
      docType: "source",
      title: "Dated source",
      fields: { kind: "book", consecrated: "33 CE" },
    });
    cy.openApp();
    for (const docType of kinds) {
      cy.openDoc(`Dated ${docType}`);
      cy.get("[data-testid=hub-dates] [data-testid=date-input-consecrated]").should("have.value", "33 CE");
      cy.get("[data-testid=hub-properties] [data-testid=property-consecrated]").should("not.exist");
      // A list is not one Date: it stays in Properties.
      cy.get("[data-testid=date-input-sightings]").should("not.exist");
      cy.get("[data-testid=hub-properties] [data-testid=property-sightings]").should("exist");
    }
    // A Source's Hub has no Dates section: its Dates stay in Properties, with their picker.
    cy.openDoc("Dated source");
    cy.get("[data-testid=hub-dates]").should("not.exist");
    cy.get("[data-testid=hub-properties] [data-testid=property-consecrated]").should(
      "have.attr",
      "data-prop-type",
      "date",
    );
    cy.get("[data-testid=date-picker-consecrated-open]").should("exist");
  });

  it("leaves a Span half no longer typed Date to Properties", () => {
    cy.bridge("create_document", {
      docType: "place",
      title: "Ur",
      fields: { start: "c. 2100 BCE" },
    });
    cy.bridge("set_property_type", { name: "start", propType: "text" });
    cy.openApp();
    cy.openDoc("Ur");
    cy.get("[data-testid=date-input-start]").should("not.exist");
    cy.get("[data-testid=hub-properties] [data-testid=property-start]").should(
      "have.attr",
      "data-prop-type",
      "text",
    );
    // The Vault is shared by this spec's tests: `start` is a Date again.
    cy.bridge("set_property_type", { name: "start", propType: "date" });
  });

  it("keeps a named Date's own words in the file, and labels it from them", () => {
    cy.bridge("create_document", { docType: "character", title: "Jehoash", fields: {} });
    cy.openApp();
    cy.openDoc("Jehoash");
    cy.get("[data-testid=hub-dates] [data-testid=add-date]").click();
    cy.get("[data-testid=add-date-named]").click();
    cy.get("[data-testid=date-name-input]").type("  anointed king {enter}");
    // Trimmed, and nothing else: its space is kept.
    cy.focused()
      .should("have.attr", "data-testid", "date-input-anointed king")
      .type("c. 835 BCE")
      .blur();
    cy.get("[data-testid='date-anointed king']")
      .should("have.attr", "data-valid", "true")
      .find("span[title='anointed king']")
      .should("have.text", "Anointed king");
    // Accents and spaces in a second name are kept the same way.
    cy.get("[data-testid=hub-dates] [data-testid=add-date]").click();
    cy.get("[data-testid=add-date-named]").click();
    cy.get("[data-testid=date-name-input]").type("entrée à Jérusalem{enter}");
    cy.focused().type("c. 600 BCE");
    cy.focused().blur();
    cy.get("[data-testid='date-entrée à Jérusalem'] span[title='entrée à Jérusalem']").should(
      "have.text",
      "Entrée à Jérusalem",
    );
    // Read back once saved.
    cy.get("[data-testid='date-entrée à Jérusalem']").should("have.attr", "data-valid", "true");
    cy.docByTitle("Jehoash").then((d) => {
      cy.task<string>("file:read", vaultFile(d.path)).then((text) => {
        expect(text).to.contain("anointed king: c. 835 BCE\n");
        expect(text).to.contain("entrée à Jérusalem: c. 600 BCE\n");
      });
    });
    // The marks on the Hub's mini Timeline and on the Character's Lane, picked
    // from its row, read the same.
    cy.get("[data-testid=hub-minitimeline] [data-lane=own] title").should(($t) =>
      expect($t.text()).to.contain("Anointed king · "),
    );
    timelineLane("Jehoash").then((lane) => {
      cy.get(`${lane} [data-testid=tl-subject-name]`).click();
      cy.get(`${pickLane} [data-testid=tl-pick-mark] title`).should(($t) => {
        expect($t.text()).to.contain("Anointed king · ");
        expect($t.text()).to.contain("Entrée à Jérusalem · ");
        expect($t.text()).to.contain("(anointed king)");
      });
    });
  });

  it("takes a name the vault knows apart from case or accents as that name", () => {
    cy.bridge("create_document", { docType: "character", title: "Jehoiada", fields: {} });
    cy.openApp();
    cy.openDoc("Jehoiada");
    // `Born` is the built-in `born`, the half of a lifespan.
    cy.get("[data-testid=hub-dates] [data-testid=add-date]").click();
    cy.get("[data-testid=add-date-named]").click();
    cy.get("[data-testid=date-name-input]").type("Born{enter}");
    cy.focused().should("have.attr", "data-testid", "date-input-born");
    cy.get("[data-testid=date-input-Born]").should("not.exist");
    // `Anointed` is the demo vault's `anointed`.
    cy.get("[data-testid=hub-dates] [data-testid=add-date]").click();
    cy.get("[data-testid=add-date-named]").click();
    cy.get("[data-testid=date-name-input]").type("Anointed{enter}");
    cy.focused().should("have.attr", "data-testid", "date-input-anointed");
    // A case-only match of a name of another type is taken.
    cy.get("[data-testid=hub-dates] [data-testid=add-date]").click();
    cy.get("[data-testid=add-date-named]").click();
    cy.get("[data-testid=date-name-input]").type("Modern_Name{enter}");
    cy.get("[data-testid=date-name-error]").should("contain", "modern_name").and("contain", "Text");
  });

  it("refuses a name YAML would read as syntax or as a value, writing nothing", () => {
    cy.openDoc("Ephesus");
    cy.get("[data-testid=hub-dates] [data-testid=add-date]").click();
    cy.get("[data-testid=add-date-named]").click();
    cy.get("[data-testid=date-name-input]").type("taken: by Goths{enter}");
    cy.get("[data-testid=date-name-error]").should("contain", "can’t contain “:”");
    cy.get("[data-testid=date-name-input]").clear().type("@harbour{enter}");
    cy.get("[data-testid=date-name-error]").should("contain", "can’t start with “@”");
    cy.get("[data-testid=date-name-input]").clear().type("NULL{enter}");
    cy.get("[data-testid=date-name-error]").should("contain", "reads as a value");
    // The error wraps under the field rather than widening the row.
    cy.get("[data-testid=date-name-form]").then(($form) => {
      const form = $form[0].getBoundingClientRect();
      const error = $form.find("[data-testid=date-name-error]")[0].getBoundingClientRect();
      expect(error.right).to.be.at.most(form.right + 0.5);
    });
    cy.get("[data-testid=date-name-form]").should("exist");
    cy.bridge<{ types: Record<string, string> }>("property_schema").then((s) => {
      expect(Object.keys(s.types)).not.to.include.members(["taken: by Goths", "@harbour", "NULL"]);
    });
  });

  it("records nothing when a named Date is left empty", () => {
    cy.openDoc("Ephesus");
    cy.get("[data-testid=hub-dates] [data-testid=add-date]").click();
    cy.get("[data-testid=add-date-named]").click();
    cy.get("[data-testid=date-name-input]").type("abandoned_moment{enter}");
    cy.get("[data-testid=date-input-abandoned_moment]").should("be.visible");
    cy.openDoc("Paul");
    cy.openDoc("Ephesus");
    cy.get("[data-testid=date-input-abandoned_moment]").should("not.exist");
    cy.bridge<{ types: Record<string, string> }>("property_schema").then((s) => {
      expect(s.types.abandoned_moment).to.equal(undefined);
    });
  });

  it("says why a named Date under Dates is not one, and is corrected there", () => {
    cy.bridge("set_property_type", { name: "rebuilt", propType: "date" });
    cy.bridge("create_document", {
      docType: "place",
      title: "Jericho Rebuilt",
      fields: { rebuilt: "c. 870" },
    });
    cy.openApp();
    cy.openDoc("Jericho Rebuilt");
    cy.get("[data-testid=date-rebuilt]").should("have.attr", "data-valid", "false");
    cy.get("[data-testid=date-input-rebuilt]").should("have.class", "border-destructive");
    // A screen reader is told too: the field is invalid, the preview says why.
    cy.get("[data-testid=date-input-rebuilt]")
      .should("have.attr", "aria-invalid", "true")
      .invoke("attr", "aria-describedby")
      .then((id) => cy.get(`[id="${id}"]`).should("have.attr", "data-testid", "date-preview-rebuilt"));
    cy.get("[data-testid=date-preview-rebuilt]").should("have.attr", "data-error", "no_era");
    cy.get("[data-testid=date-input-rebuilt]").clear().type("c. 870 BCE").blur();
    cy.get("[data-testid=date-rebuilt]").should("have.attr", "data-valid", "true");
    cy.get("[data-testid=date-input-rebuilt]").should("not.have.class", "border-destructive");
    cy.get("[data-testid=date-input-rebuilt]").should("not.have.attr", "aria-invalid");
  });

  it("opens the Properties menu from a named Date's label, and none from a Span half", () => {
    cy.bridge("set_property_type", { name: "crowned", propType: "date" });
    cy.bridge("create_document", {
      docType: "character",
      title: "Joash",
      fields: { born: "c. 840 BCE", crowned: "c. 835 BCE" },
    });
    cy.openApp();
    cy.openDoc("Joash");
    // Hovering either label shows the stored name.
    cy.get("[data-testid=date-born] [title=born]").should("exist");
    cy.get("[data-testid=date-crowned] [title=crowned]").should("exist");
    cy.get("[data-testid=date-born] [data-testid=property-label]").should("not.exist");
    cy.get("[data-testid=date-crowned] [data-testid=property-label]").click();
    cy.get("[role=menuitemradio]").should("have.length.at.least", 2);
    cy.get("[data-testid=property-type-date]").should("have.attr", "data-state", "checked");
    cy.get("[data-testid=remove-property-crowned]").should("exist");
    cy.get("body").type("{esc}");
  });

  it("moves a Date retyped under Dates to Properties, and back, at once", () => {
    cy.bridge("set_property_type", { name: "sealed", propType: "date" });
    cy.bridge("set_property_type", { name: "forsaken", propType: "text" });
    cy.bridge("create_document", {
      docType: "place",
      title: "Shiloh",
      fields: { sealed: "c. 1050 BCE", forsaken: "c. 586 BCE" },
    });
    cy.openApp();
    cy.openDoc("Shiloh");
    cy.get("[data-testid=date-sealed] [data-testid=property-label]").click();
    cy.get("[data-testid=property-type-text]").click();
    cy.get("[data-testid=date-sealed]").should("not.exist");
    cy.get("[data-testid=hub-properties] [data-testid=property-sealed]").should(
      "have.attr",
      "data-prop-type",
      "text",
    );
    cy.menuClosed();
    cy.get(
      "[data-testid=hub-properties] [data-testid=property-sealed] [data-testid=property-label]",
    ).click();
    cy.get("[data-testid=property-type-date]").click();
    cy.get("[data-testid=hub-dates] [data-testid=date-input-sealed]").should(
      "have.value",
      "c. 1050 BCE",
    );
    cy.get("[data-testid=hub-properties] [data-testid=property-sealed]").should("not.exist");
    // A Property that was not a Date when the page opened is read as one at once.
    cy.menuClosed();
    cy.get(
      "[data-testid=hub-properties] [data-testid=property-forsaken] [data-testid=property-label]",
    ).click();
    cy.get("[data-testid=property-type-date]").click();
    cy.get("[data-testid=date-forsaken]").should("have.attr", "data-valid", "true");
    // A type change rewrites no document.
    cy.docByTitle("Shiloh").then((d) => {
      cy.task<string>("file:read", vaultFile(d.path)).should(
        "contain",
        "sealed: c. 1050 BCE\n",
      );
    });
  });

  it("shows a Date added on the page once, after it is retyped or emptied", () => {
    cy.bridge("create_document", { docType: "place", title: "Mizpah", fields: {} });
    cy.openApp();
    cy.openDoc("Mizpah");
    const addDate = (name: string) => {
      cy.get("[data-testid=add-date]").click();
      cy.get("[data-testid=add-date-named]").click();
      cy.get("[data-testid=date-name-input]").type(`${name}{enter}`);
      cy.focused().should("have.attr", "data-testid", `date-input-${name}`);
    };
    const toText = (name: string) => {
      cy.get(`[data-testid=date-${name}] [data-testid=property-label]`).click();
      cy.get("[data-testid=property-type-text]").click();
      cy.get(`[data-testid=date-${name}]`).should("not.exist");
      cy.menuClosed();
    };
    // Written, then retyped: in Properties, and only there.
    addDate("raised");
    cy.focused().type("33 CE");
    cy.focused().blur();
    cy.get("[data-testid=date-raised]").should("have.attr", "data-valid", "true");
    toText("raised");
    cy.get("[data-testid=hub-properties] [data-testid=property-raised]").should("have.length", 1);
    // Retyped before anything is written: nowhere, the file holds nothing.
    addDate("unwritten");
    toText("unwritten");
    cy.get("[data-testid=hub-properties] [data-testid=property-unwritten]").should("not.exist");
    // Written, then emptied: the row goes, as for a Date the page opened with.
    addDate("lowered");
    cy.focused().type("34 CE");
    cy.focused().blur();
    cy.get("[data-testid=date-lowered]").should("have.attr", "data-valid", "true");
    cy.get("[data-testid=date-input-lowered]").clear().blur();
    cy.get("[data-testid=date-lowered]").should("not.exist");
  });

  it("removes a named Date from its label menu under Dates", () => {
    cy.bridge("set_property_type", { name: "burned", propType: "date" });
    cy.bridge("create_document", {
      docType: "place",
      title: "Gibeon",
      fields: { burned: "c. 1000 BCE", start: "c. 1200 BCE" },
    });
    cy.openApp();
    cy.openDoc("Gibeon");
    cy.get("[data-testid=date-burned] [data-testid=property-label]").click();
    cy.get("[data-testid=remove-property-burned]").click();
    cy.get("[data-testid=date-burned]").should("not.exist");
    cy.get("[data-testid=hub-properties] [data-testid=property-burned]").should("not.exist");
    cy.wait(800);
    cy.docByTitle("Gibeon").then((d) => {
      cy.task<string>("file:read", vaultFile(d.path)).then((text) => {
        expect(text).not.to.contain("burned");
        // Only that line went.
        expect(text).to.contain("start: c. 1200 BCE\n");
      });
    });
    // Removing a value leaves its Vault-wide type alone.
    cy.bridge<{ types: Record<string, string> }>("property_schema").then((s) => {
      expect(s.types.burned).to.equal("date");
    });
  });
});

describe("Properties", () => {
  beforeEach(() => cy.openApp());

  /**
   * Ephesus's Hub with all its sections in. Properties come last, so one that
   * loads later pushes them down, and an open label menu goes off the screen.
   */
  const openEphesus = () => {
    cy.openDoc("Ephesus");
    for (const section of ["hub-dates", "hub-events", "hub-ties", "unlinked-mentions"])
      cy.get(`[data-testid=${section}]`).should("exist");
  };

  it("built-in names get their widget: lat is a number, source a link", () => {
    cy.openDoc("Ephesus");
    cy.get("[data-testid=property-lat]").should(
      "have.attr",
      "data-prop-type",
      "number",
    );
    cy.get("[data-testid=property-lat] input").should(
      "have.attr",
      "type",
      "number",
    );
    cy.get("[data-testid=property-modern_name]").should(
      "have.attr",
      "data-prop-type",
      "text",
    );
    cy.openDoc("Endurance in trials");
    cy.get("[data-testid=property-source]").should(
      "have.attr",
      "data-prop-type",
      "link",
    );
    cy.get("[data-testid=property-source-open]").should("exist");
  });

  it("hands a new Date to the Dates section, focused, and records it with its first value", () => {
    cy.openDoc("Ephesus");
    cy.get("[data-testid=add-property-input]").type("founded");
    cy.get(
      "[data-testid=add-property] button[aria-label='Property type']",
    ).click();
    cy.get("[role=option]").contains("Date (Bible)").click();
    cy.get("[data-testid=add-property-input]").type("{enter}");
    // An empty field under Dates, ready to type in, as Add Date opens one.
    cy.focused()
      .should("have.attr", "data-testid", "date-input-founded")
      .and("have.value", "")
      .and("have.attr", "placeholder", "c. 1513 BCE");
    cy.get("[data-testid=hub-dates] [data-testid=date-input-founded]").should("exist");
    cy.get("[data-testid=hub-properties] [data-testid=property-founded]").should("not.exist");
    cy.get("[data-testid=add-property-input]").should("have.value", "");
    // Nothing is written until it holds a value: not the page, not the schema.
    cy.wait(800);
    cy.docByTitle("Ephesus").then((d) => {
      cy.task<string>("file:read", vaultFile(d.path)).then((text) => {
        expect(text).not.to.match(/^founded:/m);
      });
    });
    cy.bridge<{ types: Record<string, string> }>("property_schema").then((s) => {
      expect(s.types.founded).to.equal(undefined);
    });
    cy.focused().type("c. 1050 BCE");
    cy.focused().blur();
    cy.get("[data-testid=date-founded]", { timeout: 10000 }).should("have.attr", "data-valid", "true");
    // Declared with its first value: the schema file records it and another
    // page knows the name, whose Date goes under Dates there too.
    cy.task<string>(
      "file:read",
      vaultFile(".bible-study/properties.json"),
    ).then((text) => {
      expect(JSON.parse(text).types.founded).to.equal("date");
    });
    cy.openDoc("Corinth");
    cy.get("[data-testid=add-property-input]").type("Founded");
    cy.get("[data-testid=add-property]").should("contain", "Date (Bible)");
    cy.get("[data-testid=add-property-input]").type("{enter}");
    cy.focused().should("have.attr", "data-testid", "date-input-founded");
    cy.get("[data-testid=hub-properties] [data-testid=property-founded]").should("not.exist");
  });

  it("hands a Date name the Vault knows, Born included, to Dates, and an abandoned one leaves no trace", () => {
    cy.bridge("create_document", { docType: "character", title: "Ehud", fields: {} });
    cy.openApp();
    cy.openDoc("Ehud");
    cy.get("[data-testid=add-property-input]").type("Born");
    cy.get("[data-testid=add-property]").should("contain", "Date (Bible)");
    cy.get("[data-testid=add-property-input]").type("{enter}");
    cy.focused().should("have.attr", "data-testid", "date-input-born").and("have.value", "");
    cy.get("[data-testid=hub-properties] [data-testid=property-born]").should("not.exist");
    // Left empty: the page is never written, and the field goes with the page.
    cy.focused().blur();
    cy.wait(800);
    cy.docByTitle("Ehud").then((d) => {
      cy.task<string>("file:read", vaultFile(d.path)).then((text) => {
        expect(text).not.to.match(/^born:/m);
      });
    });
    cy.openDoc("Paul");
    cy.openDoc("Ehud");
    cy.get("[data-testid=date-input-born]").should("not.exist");
  });

  it("records nothing for a new Date added from Properties and left empty", () => {
    cy.openDoc("Ephesus");
    cy.get("[data-testid=add-property-input]").type("forgotten_moment");
    cy.get(
      "[data-testid=add-property] button[aria-label='Property type']",
    ).click();
    cy.get("[role=option]").contains("Date (Bible)").click();
    cy.get("[data-testid=add-property-input]").type("{enter}");
    cy.get("[data-testid=date-input-forgotten_moment]").should("be.visible");
    cy.openDoc("Paul");
    cy.openDoc("Ephesus");
    cy.get("[data-testid=date-input-forgotten_moment]").should("not.exist");
    cy.bridge<{ types: Record<string, string> }>("property_schema").then((s) => {
      expect(s.types.forgotten_moment).to.equal(undefined);
    });
  });

  it("a new name is saved as typed and labelled from it", () => {
    cy.openDoc("Ephesus");
    cy.get("[data-testid=add-property-input]").type("modern capital{enter}");
    cy.get("[data-testid='property-modern capital']")
      .should("have.attr", "data-prop-type", "text")
      .find("[data-testid=property-label]")
      .should("have.text", "Modern capital");
    cy.get("[data-testid='property-modern capital'] input").type("Selçuk").blur();
    cy.wait(800);
    cy.docByTitle("Ephesus").then((d) => {
      cy.task<string>("file:read", vaultFile(d.path)).then((text) => {
        expect(text).to.contain("modern capital: Selçuk\n");
      });
    });
  });

  it("a name the page already holds in another spelling keeps its value", () => {
    cy.openDoc("Moses");
    cy.get("[data-testid=add-property-input]").type("Born{enter}");
    cy.get("[data-testid=add-property-input]").should("have.value", "");
    cy.wait(800);
    cy.docByTitle("Moses").then((d) => {
      cy.task<string>("file:read", vaultFile(d.path)).then((text) => {
        expect(text).to.contain('born: "1593 BCE"\n');
        expect(text).not.to.match(/^Born:/m);
      });
    });
  });

  it("a name YAML would misread is refused, with the character, and nothing is written", () => {
    cy.openDoc("Ephesus");
    cy.get("[data-testid=add-property-input]").type("temple #2{enter}");
    cy.get("[data-testid=add-property-error]").should("contain", "can’t contain “#”");
    cy.get("[data-testid='property-temple #2']").should("not.exist");
    cy.get("[data-testid=add-property-input]").clear();
    // Editing the name clears the message.
    cy.get("[data-testid=add-property-error]").should("not.exist");
    cy.get("[data-testid=add-property-input]").type("true{enter}");
    cy.get("[data-testid=add-property-error]").should("contain", "reads as a value");
    cy.wait(800);
    cy.docByTitle("Ephesus").then((d) => {
      cy.task<string>("file:read", vaultFile(d.path)).then((text) => {
        expect(text).not.to.contain("temple #2");
        expect(text).not.to.match(/^true:/m);
      });
    });
  });

  it("number values are written bare and a name can be retyped from its label", () => {
    openEphesus();
    cy.get("[data-testid=property-lat] input").clear().type("38.5").blur();
    cy.wait(800);
    cy.docByTitle("Ephesus").then((d) => {
      cy.task<string>("file:read", vaultFile(d.path)).then(
        (text) => {
          expect(text).to.contain("lat: 38.5\n");
        },
      );
    });
    cy.get(
      "[data-testid=property-modern_name] [data-testid=property-label]",
    ).click();
    cy.get("[data-testid=property-type-link]").click();
    cy.get("[data-testid=property-modern_name]").should(
      "have.attr",
      "data-prop-type",
      "link",
    );
    cy.menuClosed();
    cy.get(
      "[data-testid=property-modern_name] [data-testid=property-label]",
    ).click();
    cy.get("[data-testid=property-type-text]").click();
    cy.get("[data-testid=property-modern_name]").should(
      "have.attr",
      "data-prop-type",
      "text",
    );
  });

  it("a Property can be removed from its label menu, and leaves the file", () => {
    openEphesus();
    cy.get("[data-testid=property-modern_name]").should("exist");
    cy.get(
      "[data-testid=property-modern_name] [data-testid=property-label]",
    ).click();
    cy.get("[data-testid=remove-property-modern_name]").click();
    cy.get("[data-testid=property-modern_name]").should("not.exist");
    cy.wait(800);
    cy.docByTitle("Ephesus").then((d) => {
      cy.task<string>("file:read", vaultFile(d.path)).then(
        (text) => {
          expect(text).not.to.contain("modern_name:");
          // Only that line went: its neighbours are untouched (ADR 0003).
          expect(text).to.contain("lat:");
          expect(text).to.contain("lon:");
        },
      );
    });
  });
});

// A Note's `source` Property is the Source picker (spec #326, F): picking
// writes the link at once, typing alone never writes, Remove empties it, and
// a value that is not one link keeps the plain field.
describe("A Note's Source in Properties", () => {
  const ROW = "[data-testid=property-source]";
  const PICKER = "[data-testid=property-source-picker]";

  beforeEach(() => cy.openApp());

  /** A Note holding `source`, opened, its file read by `then`. */
  const note = (title: string, source: unknown) => {
    cy.bridge("create_document", { docType: "note", title, fields: { source }, body: "Body.\n" });
    cy.openApp();
    cy.openDoc(title);
  };
  const fileOf = (title: string) =>
    cy.docByTitle(title).then((d) => cy.task<string>("file:read", vaultFile(d.path)));

  it("picks another Source, written at once, and its open button opens it", () => {
    note("Picked note", "[[Keep Enduring with Joy]]");
    cy.get(ROW).should("have.attr", "data-source-state", "source");
    cy.get(PICKER).should("have.value", "Keep Enduring with Joy");
    cy.get(PICKER).clear().type("Insight: Eph");
    cy.contains("[data-testid=picker-option]", "Insight: Ephesus").click();
    // No blur, no Save: the pick is the edit.
    cy.get(PICKER).should("have.value", "Insight: Ephesus");
    cy.wait(800);
    fileOf("Picked note").then((text) => {
      expect(text).to.contain('source: "[[Insight: Ephesus]]"');
      expect(text).not.to.contain("Keep Enduring with Joy");
    });
    cy.get("[data-testid=property-source-open]").click();
    cy.hubTitle("Insight: Ephesus");
  });

  it("links a Source whose title is shared by its path", () => {
    cy.bridge("create_document", { docType: "source", title: "Introduction", fields: { kind: "chapter" }, body: "" });
    cy.bridge<{ summary: { path: string } }>("create_document", {
      docType: "source",
      title: "Introduction",
      fields: { kind: "article" },
      body: "",
    }).then(({ summary }) => {
      note("Shared title note", "");
      cy.get(PICKER).type("Introduction");
      cy.get("[data-testid=picker-option]").should("have.length.at.least", 2);
      cy.contains("[data-testid=picker-option]", "Article").click();
      cy.wait(800);
      fileOf("Shared title note").then((text) => {
        const stem = summary.path.replace(/\.md$/, "");
        expect(text).to.contain(`source: "[[${stem}|Introduction]]"`);
      });
    });
  });

  it("writes nothing when a name is typed and left without a pick", () => {
    note("Typed note", "[[Keep Enduring with Joy]]");
    cy.get(PICKER).clear().type("Something never picked");
    cy.get("[data-testid=add-property-input]").click();
    // Left without a pick, the box shows the Source the file still holds.
    cy.get(PICKER).should("have.value", "Keep Enduring with Joy");
    cy.wait(800);
    fileOf("Typed note").then((text) => {
      expect(text).to.contain('source: "[[Keep Enduring with Joy]]"');
    });
    // Emptied and left, likewise.
    cy.get(PICKER).clear();
    cy.get("[data-testid=add-property-input]").click();
    cy.get(PICKER).should("have.value", "Keep Enduring with Joy");
  });

  it("keeps the focus in the box after a keyboard pick", () => {
    note("Keyboard note", "[[Keep Enduring with Joy]]");
    cy.get(PICKER).clear().type("Insight: Eph");
    cy.contains("[data-testid=picker-option]", "Insight: Ephesus").should("exist");
    cy.get(PICKER).type("{downArrow}{enter}");
    cy.get(ROW).should("have.attr", "data-source-state", "source");
    cy.get(PICKER).should("have.value", "Insight: Ephesus").and("have.focus");
    cy.wait(800);
    fileOf("Keyboard note").then((text) => expect(text).to.contain('source: "[[Insight: Ephesus]]"'));
    cy.get(PICKER).should("have.focus");
  });

  it("creates a Source from the panel, an article by default, and Back leaves no file", () => {
    note("Created note", "");
    cy.get(PICKER).type("A Source made from Properties");
    cy.get("[data-testid=picker-create]").click();
    cy.get("[data-testid=property-source-picker-kind-article]").should("have.attr", "aria-checked", "true");
    cy.get("[data-testid=property-source-picker-back]").click();
    cy.wait(800);
    cy.query<{ title: string }[]>({ kind: "list", docType: "source" }).then((docs) => {
      expect(docs.map((d) => d.title)).not.to.contain("A Source made from Properties");
    });
    fileOf("Created note").then((text) => expect(text).to.match(/^source: ""$/m));
    cy.get(PICKER).focus();
    cy.get("[data-testid=picker-create]").click();
    cy.get("[data-testid=property-source-picker-confirm]").click();
    cy.get(PICKER).should("have.value", "A Source made from Properties");
    // The panel's Create button goes with the panel: the focus stays in the box.
    cy.get(PICKER).should("have.focus");
    cy.wait(800);
    fileOf("Created note").then((text) => {
      expect(text).to.contain('source: "[[A Source made from Properties]]"');
    });
    fileOf("A Source made from Properties").then((text) => expect(text).to.match(/^kind: article$/m));
  });

  it("Back from the create panel puts the focus in the box, and leaving shows the stored Source", () => {
    note("Back note", "[[Keep Enduring with Joy]]");
    cy.get(PICKER).clear().type("A Source never made");
    cy.get("[data-testid=picker-create]").click();
    cy.get("[data-testid=property-source-picker-back]").click();
    cy.get("[data-testid=property-source-picker-panel]").should("not.exist");
    cy.get(PICKER).should("have.focus");
    cy.get("[data-testid=add-property-input]").click();
    cy.get(PICKER).should("have.value", "Keep Enduring with Joy");
    cy.wait(800);
    fileOf("Back note").then((text) => expect(text).to.contain('source: "[[Keep Enduring with Joy]]"'));
  });

  it("keeps the create panel and the typed name when focus leaves for elsewhere", () => {
    note("Panel kept note", "[[Keep Enduring with Joy]]");
    cy.get(PICKER).clear().type("A Source being made");
    cy.get("[data-testid=picker-create]").click();
    cy.get("[data-testid=add-property-input]").click();
    cy.get("[data-testid=property-source-picker-panel]").should("exist");
    cy.get(PICKER).should("have.value", "A Source being made");
  });

  it("keeps a half-typed search when the window loses focus", () => {
    note("Window note", "[[Keep Enduring with Joy]]");
    cy.get(PICKER).clear().type("Half typ");
    // Switching windows: a blur with no relatedTarget, the box still focused.
    cy.get(PICKER).then(($box) => {
      const Focus = $box[0].ownerDocument.defaultView!.FocusEvent;
      $box[0].dispatchEvent(new Focus("blur", { relatedTarget: null }));
      $box[0].dispatchEvent(new Focus("focusout", { bubbles: true, relatedTarget: null }));
    });
    // Give a reset the moment it would take to show.
    cy.wait(300);
    cy.get(PICKER).should("have.focus").and("have.value", "Half typ");
  });

  it("Remove empties source and keeps the picker to choose again", () => {
    note("Removed note", "[[Keep Enduring with Joy]]");
    cy.get("[data-testid=property-source-remove]").click();
    cy.get(ROW).should("have.attr", "data-source-state", "empty");
    cy.get(PICKER).should("have.value", "").and("have.focus");
    cy.get("[data-testid=property-source-remove]").should("not.exist");
    cy.wait(800);
    fileOf("Removed note").then((text) => {
      // Emptied, not deleted: the Property stays, as on a new Note.
      expect(text).to.match(/^source: ""$/m);
    });
    cy.get(PICKER).type("Keep Enduring");
    cy.contains("[data-testid=picker-option]", "Keep Enduring with Joy").click();
    cy.wait(800);
    fileOf("Removed note").then((text) => expect(text).to.contain('source: "[[Keep Enduring with Joy]]"'));
  });

  it("shows a source naming a Character as written, and rewrites nothing until a pick", () => {
    note("Character note", "[[Paul]]");
    cy.get(ROW).should("have.attr", "data-source-state", "elsewhere");
    cy.get("[data-testid=property-source-elsewhere]")
      .should("contain", "[[Paul]]")
      .and("contain", "Not a Source in this Vault");
    cy.get(PICKER).should("have.value", "");
    cy.wait(800);
    fileOf("Character note").then((text) => expect(text).to.contain('source: "[[Paul]]"'));
    cy.get(PICKER).type("Insight: Eph");
    cy.contains("[data-testid=picker-option]", "Insight: Ephesus").click();
    cy.get(ROW).should("have.attr", "data-source-state", "source");
    cy.get("[data-testid=property-source-elsewhere]").should("not.exist");
    cy.wait(800);
    fileOf("Character note").then((text) => expect(text).to.contain('source: "[[Insight: Ephesus]]"'));
  });

  it("keeps the plain field for a list or plain text", () => {
    note("Listed note", ["[[Keep Enduring with Joy]]", "[[Insight: Ephesus]]"]);
    cy.get(ROW).should("not.have.attr", "data-source-state");
    cy.get(PICKER).should("not.exist");
    cy.get(`${ROW} input`).should("have.value", "[[Keep Enduring with Joy]], [[Insight: Ephesus]]");
    note("Plain text note", "page 4 of a pamphlet");
    cy.get(PICKER).should("not.exist");
    cy.get(`${ROW} input`).should("have.value", "page 4 of a pamphlet");
  });

  it("shows the Source and its open button in Reading mode, nothing to change", () => {
    cy.window().then((w) => w.localStorage.removeItem("synesis.readingMode"));
    note("Read note", "[[Keep Enduring with Joy]]");
    cy.get("[data-testid=reading-toggle]").click();
    cy.get("[data-testid=reading-toggle]").should("have.attr", "aria-pressed", "true");
    cy.get("[data-testid=property-source-value]").should("have.text", "Keep Enduring with Joy");
    cy.get(PICKER).should("not.exist");
    cy.get("[data-testid=property-source-remove]").should("not.exist");
    cy.get(`${ROW} input`).should("not.exist");
    // Cypress never sends a click to anything inside a disabled fieldset, a
    // link included, though the browser does: click it as the browser would.
    cy.get("[data-testid=property-source-open]").then(($a) => $a[0].click());
    cy.hubTitle("Keep Enduring with Joy");
    // A Hub has no Reading toggle: forget the mode for the next test.
    cy.window().then((w) => w.localStorage.removeItem("synesis.readingMode"));
  });
});

// A Clipping's `source` row is the same picker, without Remove: a Clipping
// always has a Source (spec #326). Its label menu still retypes it.
describe("A Clipping's Source in Properties", () => {
  const ROW = "[data-testid=property-source]";
  const PICKER = "[data-testid=property-source-picker]";

  beforeEach(() => cy.openApp());

  /** A Clipping of `words` citing `source`, opened from the Clippings view; yields its path. */
  const clipping = (words: string, source: string) =>
    cy
      .bridge<{ summary: { path: string } }>("create_document", {
        docType: "clipping",
        title: "",
        fields: { source, locator: "p. 1" },
        body: `> ${words}\n`,
      })
      .then(({ summary }) => {
        cy.openApp();
        cy.runCommand("Go to Clippings");
        cy.get("[data-testid=clipping-card]").contains(words).click();
        cy.get(ROW).should("exist");
        return cy.wrap(summary.path);
      });

  const openMenu = (name: string) => cy.get(`[data-testid=property-${name}] [data-testid=property-label]`).click();
  const closeMenu = () => {
    cy.get("body").type("{esc}");
    // Radix keeps pointer events off for a moment after a menu closes.
    cy.wait(500);
  };

  it("picks another Source, written at once, with no Remove", () => {
    clipping("Picked from Properties.", "[[Keep Enduring with Joy]]").then((path) => {
      cy.get(ROW).should("have.attr", "data-source-state", "source");
      cy.get(PICKER).should("have.value", "Keep Enduring with Joy");
      cy.get("[data-testid=property-source-remove]").should("not.exist");
      cy.get(PICKER).clear().type("Insight: Eph");
      cy.contains("[data-testid=picker-option]", "Insight: Ephesus").click();
      cy.get(PICKER).should("have.value", "Insight: Ephesus");
      cy.get("[data-testid=property-source-remove]").should("not.exist");
      cy.wait(800);
      cy.task<string>("file:read", vaultFile(path)).then((text) => {
        expect(text).to.contain('source: "[[Insight: Ephesus]]"');
      });
      cy.get("[data-testid=property-source-open]").click();
      cy.hubTitle("Insight: Ephesus");
    });
  });

  it("shows its Source again when the box is emptied and left", () => {
    clipping("Emptied in Properties.", "[[Keep Enduring with Joy]]").then((path) => {
      cy.get(PICKER).clear();
      cy.get("[data-testid=property-locator] input").click();
      cy.get(PICKER).should("have.value", "Keep Enduring with Joy");
      cy.wait(800);
      cy.task<string>("file:read", vaultFile(path)).then((text) => {
        expect(text).to.contain('source: "[[Keep Enduring with Joy]]"');
      });
    });
  });

  it("leaves Remove property out of its Source's menu, and keeps it everywhere else", () => {
    clipping("Kept in its menu.", "[[Keep Enduring with Joy]]");
    openMenu("source");
    cy.get("[data-testid=property-type-link]").should("be.visible");
    cy.get("[data-testid=remove-property-source]").should("not.exist");
    closeMenu();
    // The Clipping's other Properties can still be removed.
    openMenu("locator");
    cy.get("[data-testid=remove-property-locator]").should("be.visible");
    closeMenu();
    // A Note's Source too.
    cy.bridge("create_document", {
      docType: "note",
      title: "Menu note",
      fields: { source: "[[Keep Enduring with Joy]]" },
      body: "Body.\n",
    });
    cy.openApp();
    cy.openDoc("Menu note");
    openMenu("source");
    cy.get("[data-testid=remove-property-source]").should("be.visible");
    closeMenu();
  });

  it("shows its Source and open button in Reading mode, nothing to change", () => {
    cy.window().then((w) => w.localStorage.removeItem("synesis.readingMode"));
    clipping("Read from Properties.", "[[Keep Enduring with Joy]]");
    cy.get("[data-testid=reading-toggle]").click();
    cy.get("[data-testid=reading-toggle]").should("have.attr", "aria-pressed", "true");
    cy.get("[data-testid=property-source-value]").should("have.text", "Keep Enduring with Joy");
    cy.get(PICKER).should("not.exist");
    cy.get("[data-testid=property-source-open]").should("be.visible");
    cy.get("[data-testid=reading-toggle]").click();
    cy.window().then((w) => w.localStorage.removeItem("synesis.readingMode"));
  });

  it("still changes its Source's type from the label menu", () => {
    clipping("Retyped from its menu.", "[[Keep Enduring with Joy]]");
    openMenu("source");
    cy.get("[data-testid=property-type-text]").click();
    cy.get(ROW).should("have.attr", "data-prop-type", "text");
    cy.wait(500);
    openMenu("source");
    cy.get("[data-testid=property-type-link]").click();
    cy.get(ROW).should("have.attr", "data-prop-type", "link");
  });
});

// A Property's text outlives a retype: a widget that cannot show the value gives
// way to a text field, and a field only visited never writes to the file.
describe("Retyped Properties keep their text", () => {
  const TEXT = "c. 1050 BCE";

  /** A Place with `name: value`, opened. */
  const open = (title: string, name: string, value: string) => {
    cy.bridge("create_document", { docType: "place", title, fields: { [name]: value } });
    cy.openApp();
    cy.openDoc(title);
  };

  const retype = (name: string, type: PropertyType) => {
    cy.get(`[data-testid=property-${name}] [data-testid=property-label]`).click();
    cy.get(`[data-testid=property-type-${type}]`).click();
    cy.get(`[data-testid=property-${name}]`).should("have.attr", "data-prop-type", type);
    cy.menuClosed();
    // The menu gives the focus back to its label last of all; a field focused
    // before that would lose it.
    cy.get(`[data-testid=property-${name}] [data-testid=property-label]`).should("have.focus");
  };

  /** Focus and leave the field, and check the file is the same to the byte. */
  const visitChangesNothing = (title: string, name: string) => {
    storedText(title).then((before) => {
      cy.get(`[data-testid=property-${name}] input`).focus().blur();
      cy.wait(800);
      storedText(title).should("equal", before);
    });
  };

  it("as a Number, text stays visible and is not blanked by a visit", () => {
    open("Gibeah Fort", "settled", TEXT);
    retype("settled", "number");
    visitChangesNothing("Gibeah Fort", "settled");
    cy.get("[data-testid=property-settled] input").should("have.value", TEXT);
    // Edited into a number, it is written bare and gets the number field.
    cy.get("[data-testid=property-settled] input").clear().type("1050").blur();
    cy.get("[data-testid=property-settled] input").should("have.attr", "type", "number");
    cy.wait(800);
    storedText("Gibeah Fort").should("contain", "settled: 1050\n");
    visitChangesNothing("Gibeah Fort", "settled");
  });

  it("as a Checkbox, text stays visible instead of a box that would replace it", () => {
    open("Mizpah Fort", "walled", TEXT);
    retype("walled", "checkbox");
    visitChangesNothing("Mizpah Fort", "walled");
    cy.get("[data-testid=property-walled] input")
      .should("have.attr", "type", "text")
      .and("have.value", TEXT);
    // Edited into a boolean, it is written bare and gets the box.
    cy.get("[data-testid=property-walled] input").clear().type("true").blur();
    cy.get("[data-testid=property-walled] input").should("have.attr", "type", "checkbox").and("be.checked");
    cy.wait(800);
    storedText("Mizpah Fort").should("contain", "walled: true\n");
  });

  it("as a Number, a half-typed number is put back instead of blanking the value", () => {
    open("Geba Fort", "settled", "1050");
    retype("settled", "number");
    const field = "[data-testid=property-settled] input";
    cy.get(field).should("have.attr", "type", "number");
    storedText("Geba Fort").then((before) => {
      // "1050e" is not a number yet: the browser reports the field as empty.
      // Typed through the browser itself, since `type` only simulates the keys
      // and never leaves a number field holding text it cannot read.
      cy.get(field).focus().type("{end}");
      cy.then(() =>
        Cypress.automation("remote:debugger:protocol", {
          command: "Input.insertText",
          params: { text: "e" },
        }),
      );
      cy.get(field).should(($i) => {
        expect(($i[0] as HTMLInputElement).validity.badInput).to.equal(true);
      });
      cy.get(field).blur();
      cy.wait(800);
      cy.get(field).should("have.value", "1050");
      storedText("Geba Fort").should("equal", before);
    });
    // Emptied on purpose, the value goes.
    cy.get(field).clear().blur();
    cy.wait(800);
    storedText("Geba Fort").should("contain", 'settled: ""\n');
  });

  it("names each field after its Property, whichever control it gets", () => {
    const named = () =>
      cy.get("[data-testid=property-paved]").then(($row) => {
        const label = $row.find("[data-testid=property-label]").text();
        expect(label).to.not.equal("");
        cy.wrap($row.find("input")).should("have.attr", "aria-label", label);
      });
    open("Beeroth Fort", "paved", "true");
    cy.get("[data-testid=property-paved] input").should("have.attr", "type", "text");
    named();
    retype("paved", "checkbox");
    cy.get("[data-testid=property-paved] input").should("have.attr", "type", "checkbox");
    named();
  });

  it("text over several lines is not joined by a visit", () => {
    open("Ramah Fort", "remarks", "PLACEHOLDER");
    cy.docByTitle("Ramah Fort").then((d) => {
      const path = vaultFile(d.path);
      cy.task<string>("file:read", path).then((text) => {
        cy.task("file:write", {
          path,
          text: text.replace("remarks: PLACEHOLDER", "remarks: |-\n  first line\n  second line"),
        });
      });
    });
    // Let the watcher index the outside edit, then load the page from it.
    cy.wait(1500);
    cy.openApp();
    cy.openDoc("Ramah Fort");
    cy.get("[data-testid=property-remarks] input").should("have.value", "first linesecond line");
    visitChangesNothing("Ramah Fort", "remarks");
  });
});

// The live Date preview (ADR 0005): under each Date field, how the engine reads
// the value as typed, or why it is not a Date. The text itself is never touched.
describe("Date preview", () => {
  beforeEach(() => cy.openApp());

  it("reads a value as you type, before it is saved", () => {
    cy.openDoc("David");
    cy.get("[data-testid=date-preview-born]")
      .should("have.attr", "data-ok", "true")
      .and("contain", "c. 1107 BCE · year");
    cy.get("[data-testid=date-input-born]").clear().type("14 nisan 33 c.e.");
    cy.get("[data-testid=date-preview-born]")
      .should("have.attr", "data-ok", "true")
      .and("contain", "14 Nisan 33 CE · day");
    // As typed, not rewritten to the preview's spelling.
    cy.get("[data-testid=date-input-born]").should("have.value", "14 nisan 33 c.e.");
    cy.get("[data-testid=date-input-born]").clear().type("1107");
    cy.get("[data-testid=date-preview-born]")
      .should("have.attr", "data-error", "no_era")
      .and("contain", "BCE or CE");
    cy.get("[data-testid=date-input-born]").type("{esc}");
  });

  it("tells you a Span typed in one value is two Dates", () => {
    cy.openDoc("David");
    cy.get("[data-testid=date-input-born]").clear().type("1107–1037 BCE");
    cy.get("[data-testid=date-preview-born]")
      .should("have.attr", "data-ok", "false")
      .and("have.attr", "data-error", "span_in_one_value")
      .and("contain", "A Span is two Dates");
    cy.get("[data-testid=date-input-born]").should("have.value", "1107–1037 BCE");
    cy.get("[data-testid=date-input-born]").type("{esc}");
  });

  it("shows under a Date in the Properties panel too", () => {
    // Beside a Writing there is no Dates section: its Dates are edited in the
    // panel, as they always were.
    cy.openDoc("Endurance in trials");
    cy.get("[data-testid=add-property-input]").type("dedicated");
    cy.get(
      "[data-testid=add-property] button[aria-label='Property type']",
    ).click();
    cy.get("[role=option]").contains("Date (Bible)").click();
    cy.get("[data-testid=add-property-input]").type("{enter}");
    // Written at once, empty, as it always was.
    cy.get("[data-testid=property-dedicated]").should("have.attr", "data-prop-type", "date");
    cy.wait(800);
    cy.docByTitle("Endurance in trials").then((d) => {
      cy.task<string>("file:read", vaultFile(d.path)).then((text) => {
        expect(text).to.match(/^dedicated:( ""| '')?$/m);
      });
    });
    cy.get("[data-testid=property-dedicated] input").type("c. 1000 BCE");
    cy.get("[data-testid=date-preview-dedicated]").should(
      "contain",
      "c. 1000 BCE · year",
    );
    cy.get("[data-testid=property-dedicated] input").clear().type("1000 to 900 BCE");
    cy.get("[data-testid=date-preview-dedicated]").should(
      "have.attr",
      "data-error",
      "span_in_one_value",
    );
  });
});
