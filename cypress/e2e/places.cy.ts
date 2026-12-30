import { liveWebGL2AtMost, trackWebGL2 } from "../support/map";
import { freshVaultEachTest, vaultFile } from "../support/vault";

// Place lookup (PLAN §14.6): bundled gazetteer in the New Place dialog and a
// Set-location dialog on the Place hub (pick from the gazetteer or click the map).
describe("Places", () => {
  beforeEach(() => cy.openApp());
  // One test switches to French; the rest assert English strings.
  afterEach(() => cy.bridge("set_language", { lang: "en" }));

  it("New Place: picking a gazetteer hit fills title, Alias, coordinates and modern name", () => {
    cy.runCommand("New Place");
    cy.get("[data-testid=new-doc-form]").should("contain", "Place");
    cy.get("[data-testid=gazetteer] input").type("Eph");
    cy.get("[data-testid=gazetteer-option]").contains("Ephesus").click();
    cy.get("[data-testid=new-doc-title]").should("have.value", "Ephesus");
    // Its name in the app's other language is an Alias; its modern name never (PLAN §43).
    cy.get("[data-testid=new-doc-alias]").should("have.length", 1).and("have.value", "Éphèse");
    cy.get("[data-testid=new-doc-form] input[placeholder='31.7683']").should(
      "have.value",
      "37.9391",
    );
    cy.get("[data-testid=new-doc-form] input[placeholder='35.2137']").should(
      "have.value",
      "27.3407",
    );
    cy.get("[data-testid=new-doc-title]").clear().type("Ephesus (test)");
    cy.get("[data-testid=new-doc-form]").contains("button", "Create").click();
    cy.get("[data-testid=hub-header]").should("contain", "Place");
    cy.get("[data-testid=hub-map]").should("exist");
    cy.get("[data-testid=property-modern_name] input").should(
      "have.value",
      "Ephesus",
    );
    // The entry's ID is in the file, and the Properties panel leaves it out (ADR 0029).
    cy.get("[data-testid=property-bible_place]").should("not.exist");
    cy.docByTitle("Ephesus (test)").then((d) => {
      cy.task<string>("file:read", vaultFile(d.path)).then((text) => {
        expect(text).to.match(/^bible_place: a5feb15$/m);
        expect(text).to.contain("Éphèse");
      });
    });
  });

  it("New Place: a pick under a title typed by hand keeps the pick's own name as an Alias (PLAN §43)", () => {
    cy.runCommand("New Place");
    cy.get("[data-testid=new-doc-title]").type("Lystre");
    cy.get("[data-testid=gazetteer] input").type("Lystra");
    cy.get("[data-testid=gazetteer-option]").contains("Lystra").click();
    cy.get("[data-testid=new-doc-title]").should("have.value", "Lystre");
    cy.get("[data-testid=new-doc-form]").contains("button", "Create").click();
    cy.hubTitle("Lystre");
    cy.docByTitle("Lystre").then((d) =>
      cy.task<string>("file:read", vaultFile(d.path)).then((text) => {
        expect(text).to.match(/^aliases:(\s*-\s*|\s*\[\s*)"?Lystra"?\s*\]?$/m);
      }),
    );
  });

  it("New Place: a Bible place is picked with the keyboard, and Escape closes only the list", () => {
    cy.runCommand("New Place");
    cy.get("[data-testid=gazetteer] input").type("Antioch");
    cy.get("[data-testid=gazetteer-option]").should("have.length.at.least", 2);
    cy.get("[data-testid=gazetteer] input").should("have.attr", "role", "combobox").type("{downarrow}{downarrow}");
    // The second row is the one pointed at, and the box says so.
    cy.get("[data-testid=gazetteer-option]")
      .eq(1)
      .should("have.attr", "aria-selected", "true")
      .invoke("attr", "id")
      .then((id) => {
        cy.get("[data-testid=gazetteer] input").should("have.attr", "aria-activedescendant", id);
      });
    cy.get("[data-testid=gazetteer] input").type("{enter}");
    // The second, Antioch in Pisidia, is the less mentioned: it says which it is (PLAN §43).
    cy.get("[data-testid=new-doc-title]").should("have.value", "Antioch (of Pisidia)");
    cy.get("[data-testid=new-doc-form] input[placeholder='31.7683']").should("not.have.value", "");
    // Escape on an open list closes the list; the dialog stays.
    cy.get("[data-testid=gazetteer] input").type("Ephesus");
    cy.get("[data-testid=gazetteer-option]").should("exist");
    cy.get("[data-testid=gazetteer] input").type("{esc}");
    cy.get("[data-testid=gazetteer-option]").should("not.exist");
    cy.get("[data-testid=new-doc-form]").should("exist");
  });

  it("New Place in French: a Bible place is found, shown and titled by its French name (PLAN §40)", () => {
    cy.bridge("set_language", { lang: "fr" });
    cy.openApp();
    // The page says it is French, so a screen reader reads it with a French voice.
    cy.get("html").should("have.attr", "lang", "fr");
    cy.palette(">place");
    cy.get("[data-testid=palette] [cmdk-item][data-value='create.place']").first().click();
    for (const q of ["Ephesus", "Éphèse"]) {
      cy.get("[data-testid=gazetteer] input").clear().type(q);
      cy.get("[data-testid=gazetteer-option] [data-testid=place-row-name]").first().should("have.text", "Éphèse");
    }
    // Its modern name comes from the English source and says so.
    cy.get("[data-testid=gazetteer-option] [data-testid=place-row-modern]").first().should("have.attr", "lang", "en");
    cy.get("[data-testid=gazetteer-option]").first().click();
    cy.get("[data-testid=new-doc-title]").should("have.value", "Éphèse");
    cy.get("[data-testid=new-doc-alias]").should("have.length", 1).and("have.value", "Ephesus");
    // Two Antioches read apart by their French notes, in French.
    cy.get("[data-testid=gazetteer] input").type("Antioche");
    cy.get("[data-testid=gazetteer-option] [data-testid=place-row-note]")
      .contains("de Pisidie")
      .should("not.have.attr", "lang");
    cy.get("[data-testid=gazetteer-option] [data-testid=place-row-note]").contains("de Syrie");
  });

  it("New Place: a Passage lists the places it names, in verse order (PLAN §40, by Passage)", () => {
    cy.runCommand("New Place");
    const names = () => cy.get("[data-testid=gazetteer-option] [data-testid=place-row-name]");
    cy.get("[data-testid=gazetteer] input").type("Acts 13");
    // Acts 13:1 names Antioch in Syria and Cyrene, 13:4 Cyprus and Seleucia, 13:5 Salamis.
    names().should((els) =>
      expect([...els].slice(0, 5).map((el) => el.textContent)).to.deep.equal(["Antioch", "Cyrene", "Cyprus", "Seleucia", "Salamis"]),
    );
    cy.get("[data-testid=gazetteer-option]").first().find("[data-testid=place-row-note]").should("have.text", "in Syria");
    cy.get("[data-testid=gazetteer-option]").first().find("[data-testid=place-row-verses]").should("contain", "Acts 13:1");
    // The picker's usual limit.
    cy.get("[data-testid=gazetteer-option]").should("have.length", 8);
    // In French, and a range of verses.
    cy.get("[data-testid=gazetteer] input").clear().type("Actes 13:4-14");
    names().first().should("have.text", "Cyprus");
    names().should("not.contain", "Cyrene");
    // A bare Book name is a name: "Dan" finds the place, "Dan 5" the Chapter.
    cy.get("[data-testid=gazetteer] input").clear().type("Dan");
    names().first().should("have.text", "Dan");
    cy.get("[data-testid=gazetteer] input").clear().type("Dan 5");
    names().should("contain", "Babylon").and("not.contain", "Dannah");
    // Picking one makes the Place, as by name.
    names().contains(/^Babylon$/).click();
    cy.get("[data-testid=new-doc-title]").should("have.value", "Babylon");
  });

  it("New Place: two places of one name read differently (PLAN §40, rows)", () => {
    cy.runCommand("New Place");
    cy.get("[data-testid=gazetteer] input").type("Antioch");
    cy.get("[data-testid=gazetteer-option]")
      .filter(":has([data-testid=place-row-note]:contains('in Pisidia'))")
      .should("have.length", 1)
      .within(() => {
        cy.get("[data-testid=place-row-name]").should("have.text", "Antioch");
        cy.get("[data-testid=place-row-verses]").should("have.text", "Acts 13:14, 14:19, 14:21");
        cy.get("[data-testid=place-row-count]").should("have.text", "4 verses");
      });
    cy.get("[data-testid=gazetteer-option]")
      .filter(":has([data-testid=place-row-note]:contains('in Syria'))")
      .should("have.length", 1)
      .within(() => {
        cy.get("[data-testid=place-row-name]").should("have.text", "Antioch");
        cy.get("[data-testid=place-row-verses]").should("have.text", "Acts 6:5, 11:19, 11:20");
        cy.get("[data-testid=place-row-count]").should("have.text", "18 verses");
      });
    // Picking the less mentioned titles the Place with what tells it apart.
    cy.get("[data-testid=gazetteer-option]")
      .filter(":has([data-testid=place-row-note]:contains('in Pisidia'))")
      .click();
    cy.get("[data-testid=new-doc-title]").should("have.value", "Antioch (of Pisidia)");
  });

  it("New Place: both Antiochs in one Vault, the existing one not renamed (PLAN §43)", () => {
    // The demo Vault holds Antioch in Syria as "Antioch".
    cy.docByTitle("Antioch").then((syria) => {
      cy.runCommand("New Place");
      cy.get("[data-testid=gazetteer] input").type("Antioch");
      cy.get("[data-testid=gazetteer-option]")
        .filter(":has([data-testid=place-row-note]:contains('in Pisidia'))")
        .click();
      cy.get("[data-testid=new-doc-title]").should("have.value", "Antioch (of Pisidia)");
      // The plain name, then the French one.
      cy.get("[data-testid=new-doc-alias]").should(($a) =>
        expect([...$a].map((e) => (e as HTMLInputElement).value)).to.deep.equal(["Antioch", "Antioche"]),
      );
      // Removed before creating: the focus goes to the Alias before it.
      cy.get("[data-testid=new-doc-alias-remove]").eq(1).click();
      cy.get("[data-testid=new-doc-alias]").should("have.length", 1).first().should("have.focus");
      // An Alias is edited like any field.
      cy.get("[data-testid=new-doc-alias]").clear().type("Pisidian Antioch");
      // The last one removed: the focus goes to the title.
      cy.get("[data-testid=new-doc-alias-remove]").click();
      cy.get("[data-testid=new-doc-aliases]").should("not.exist");
      cy.get("[data-testid=new-doc-title]").should("have.focus");
      cy.get("[data-testid=gazetteer] input").type("Antioch");
      cy.get("[data-testid=gazetteer-option]")
        .filter(":has([data-testid=place-row-note]:contains('in Pisidia'))")
        .click();
      cy.get("[data-testid=new-doc-alias]").eq(1).clear().type("Antioche de Pisidie");
      cy.get("[data-testid=new-doc-form]").contains("button", "Create").click();
      cy.hubTitle("Antioch (of Pisidia)");
      cy.docByTitle("Antioch (of Pisidia)").then((pisidia) => {
        cy.task<string>("file:read", vaultFile(pisidia.path)).then((text) => {
          expect(text).to.match(/^bible_place: a6c704a$/m);
          expect(text).to.contain("Antioche de Pisidie");
        });
      });
      // The Antioch the Vault had keeps its title and its file.
      cy.docByTitle("Antioch").its("path").should("equal", syria.path);
    });
  });

  // Recognition in the pickers (PLAN §43): by bible_place ID, else by name and
  // position. Each test on its own copy, so a Place another test made is not recognized.
  describe("pickers recognize a Place the Vault already has", () => {
    freshVaultEachTest();
    beforeEach(() => cy.openApp());

    const stopPicker = (q: string) => {
      cy.openDoc("Paul's second missionary journey");
      cy.get("[data-testid=journey-add-stop]").click();
      cy.get("[data-testid=journey-stop-input]").type(q);
    };
    const stopOption = "[data-testid=journey-stop-option]";

    it("Pickers: the Vault's Antioch is the user's own, and the other Antioch is still offered (PLAN §43)", () => {
      // The demo Vault holds Antioch in Syria as "Antioch", with its ID.
      stopPicker("Antioch");
      cy.get(stopOption).first().should("have.attr", "data-kind", "place").and("have.attr", "data-recognized");
      cy.get(stopOption).first().find("[data-testid=place-row-name]").should("have.text", "Antioch");
      cy.get(stopOption).first().find("[data-testid=place-row-note]").should("have.text", "in Syria");
      cy.get(stopOption).first().find("[data-testid=place-row-tag]").should("have.text", "In your Vault");
      // Antioch in Pisidia is offered as new; Antioch in Syria is not offered twice.
      cy.get(`${stopOption}[data-kind=gazetteer][data-id=a6c704a]`).should("exist");
      cy.get(`${stopOption}[data-kind=gazetteer][data-id=ae41ab4]`).should("not.exist");
      // The shared Place picker likewise.
      cy.openDoc("Paul in Ephesus");
      cy.get("[data-testid=hub-event-place-add]").click();
      cy.get("[data-testid=tie-picker-input]").type("Antioch");
      cy.get("[data-testid=hub-event-place-picker] [data-testid=picker-option][data-recognized]")
        .should("have.length", 1)
        .find("[data-testid=place-row-note]")
        .should("have.text", "in Syria");
      cy.get("[data-testid=hub-event-place-picker] [data-testid=picker-extra]:not([data-recognized]) [data-testid=place-row-note]").should(
        ($n) => expect([...$n].map((e) => e.textContent)).to.include("in Pisidia").and.not.include("in Syria"),
      );
    });

    it("Pickers: no second Ephesus in French, where the Vault's is named in English (PLAN §43)", () => {
      cy.bridge("set_language", { lang: "fr" });
      cy.openApp();
      // An Event whose Place is not Ephesus, which the picker would leave out.
      cy.openDoc("Paul in Rome");
      cy.get("[data-testid=hub-event-place-add]").click();
      cy.get("[data-testid=tie-picker-input]").type("Éphèse");
      // Found by its ID: the Vault's "Ephesus", marked as the user's own.
      cy.get("[data-testid=hub-event-place-picker] [data-testid=picker-extra][data-recognized]")
        .should("have.length", 1)
        .find("[data-testid=place-row-name]")
        .should("have.text", "Ephesus");
      cy.get("[data-testid=hub-event-place-picker]").should(($p) =>
        expect(
          $p.find("[data-testid=picker-extra]:not([data-recognized]) [data-testid=place-row-name]").filter((_, e) => e.textContent === "Éphèse"),
        ).to.have.length(0),
      );
      cy.get("[data-testid=tie-picker-input]").type("{esc}");
      stopPicker("Éphèse");
      cy.get(`${stopOption}[data-recognized]`).should("have.length", 1).and("contain", "Ephesus");
      cy.get(`${stopOption}[data-kind=gazetteer][data-id=a5feb15]`).should("not.exist");
    });

    it("Pickers: a Place of the name with no position shows beside the list's, with its verses (PLAN §43)", () => {
      cy.bridge("create_document", { docType: "place", title: "Lystra", fields: {}, body: "Where Paul was stoned.\n" });
      cy.docByTitle("Lystra").then((d) => {
        cy.task<string>("file:read", vaultFile(d.path)).then((before) => {
          cy.openApp();
          stopPicker("Lystra");
          cy.get(`${stopOption}[data-kind=place][data-id=${d.id}]`).should("not.have.attr", "data-recognized");
          cy.get(`${stopOption}[data-kind=gazetteer]`)
            .first()
            .within(() => {
              cy.get("[data-testid=place-row-name]").should("have.text", "Lystra");
              // The verse the Journey's Passage (Ac 15:36–18:22) names leads, then the first ones (PLAN §40).
              cy.get("[data-testid=place-row-verses]").should("have.text", "Acts 16:1, 14:6, 14:8");
            });
          // Recognition writes nothing.
          cy.task<string>("file:read", vaultFile(d.path)).should("equal", before);
        });
      });
    });

    it("Pickers: a Place near both Jerichos asks which one it is, showing their verses (PLAN §43)", () => {
      cy.bridge("create_document", { docType: "place", title: "Jericho", fields: { lat: 31.86, lon: 35.44 }, body: "" });
      cy.docByTitle("Jericho").then((jericho) => {
        cy.task<string>("file:read", vaultFile(jericho.path)).then((before) => {
          cy.openApp();
          stopPicker("Jericho");
          // Not recognized: both Jerichos are offered, and the user's own.
          cy.get(`${stopOption}[data-kind=place][data-id=${jericho.id}]`).should("exist");
          cy.get(`${stopOption}[data-kind=gazetteer][data-id=aaf03fa]`).should("exist");
          cy.get(`${stopOption}[data-kind=gazetteer][data-id=a231f80]`).click();
          cy.get("[data-testid=place-question]").should("contain", "Jericho");
          cy.get("[data-testid=place-question-option]").should("have.length", 2);
          cy.get("[data-testid=place-question-option] [data-testid=place-row-verses]").should("have.length", 2);
          cy.get("[data-testid=place-question-option]").first().should("have.focus");
          // Typing drops the question for good: deleting the letter does not bring it back.
          cy.get("[data-testid=journey-stop-input]").type("x");
          cy.get("[data-testid=place-question]").should("not.exist");
          cy.get("[data-testid=journey-stop-input]").type("{backspace}").should("have.value", "Jericho").and("have.focus");
          cy.get(`${stopOption}[data-kind=gazetteer][data-id=a231f80]`).should("exist");
          cy.get("[data-testid=place-question]").should("not.exist");
          cy.get(`${stopOption}[data-kind=gazetteer][data-id=a231f80]`).click();
          cy.get("[data-testid=place-question-option]").first().should("have.focus");
          // Cancel: nothing added, the focus back in the search box.
          cy.get("[data-testid=place-question-cancel]").click();
          cy.get("[data-testid=place-question]").should("not.exist");
          cy.get("[data-testid=journey-stop-input]").should("have.focus");
          // Their Jericho is the one picked: the Stop links to it, no new Place.
          cy.get("[data-testid=journey-stop]").its("length").then((n) => {
            cy.get(`${stopOption}[data-kind=gazetteer][data-id=a231f80]`).click();
            cy.get("[data-testid=place-question-option][data-id=a231f80]").click();
            cy.get("[data-testid=journey-stop]").should("have.length", n + 1).last().should("have.attr", "data-status", "ok");
            cy.get("[data-testid=journey-stop-input]").should("have.focus");
            cy.docByTitle("Paul's second missionary journey").then((j) =>
              cy.task<string>("file:read", vaultFile(j.path)).should("match", /"\[\[Jericho\]\]"\]/),
            );
            // Neither: the picked one is made as a new Place, saying which it is.
            cy.get("[data-testid=journey-stop-input]").type("Jericho");
            cy.get(`${stopOption}[data-kind=gazetteer][data-id=a231f80]`).click();
            cy.get("[data-testid=place-question-neither]").click();
            cy.get("[data-testid=journey-stop]").should("have.length", n + 2);
            cy.docByTitle("Jericho (Tell es Sultan)").then((d) =>
              cy.task<string>("file:read", vaultFile(d.path)).should("match", /^bible_place: a231f80$/m),
            );
          });
          // The user's Jericho is untouched.
          cy.task<string>("file:read", vaultFile(jericho.path)).should("equal", before);
        });
      });
    });

    it("Pickers: an Event's Place picker asks which Jericho, and links or makes it (PLAN §43)", () => {
      cy.bridge("create_document", { docType: "place", title: "Jericho", fields: { lat: 31.86, lon: 35.44 }, body: "" });
      cy.docByTitle("Jericho").then((jericho) => {
        cy.task<string>("file:read", vaultFile(jericho.path)).then((before) => {
          cy.openApp();
          const picker = "[data-testid=hub-event-place-picker]";
          const search = "[data-testid=tie-picker-input]";
          const sultan = `${picker} [data-testid=picker-extra]:not([data-recognized])`;
          const openPicker = () => {
            cy.get("[data-testid=hub-event-place-add]").click();
            cy.get(search).type("Jericho");
            cy.get(sultan).filter(":contains('Tell es Sultan')").first().click();
            cy.get("[data-testid=place-question]").should("contain", "Jericho");
            cy.get("[data-testid=place-question-option]").should("have.length", 2).first().should("have.focus");
          };
          cy.openDoc("Paul in Ephesus");
          openPicker();
          // Escape closes the question only: the picker stays, the focus back in its search.
          cy.focused().type("{esc}");
          cy.get("[data-testid=place-question]").should("not.exist");
          cy.get(picker).should("exist");
          cy.get(search).should("have.focus").and("have.value", "Jericho");
          // Typing drops it for good: deleting the letter does not bring it back.
          cy.get(sultan).filter(":contains('Tell es Sultan')").first().click();
          cy.get("[data-testid=place-question]").should("exist");
          cy.get(search).type("x");
          cy.get("[data-testid=place-question]").should("not.exist");
          cy.get(search).type("{backspace}").should("have.value", "Jericho");
          cy.get(sultan).should("exist");
          cy.get("[data-testid=place-question]").should("not.exist");
          cy.get(search).should("have.focus");
          // Cancel: nothing written, the focus back in the search.
          cy.get(sultan).filter(":contains('Tell es Sultan')").first().click();
          cy.get("[data-testid=place-question-cancel]").click();
          cy.get("[data-testid=place-question]").should("not.exist");
          cy.get(search).should("have.focus");
          // Their Jericho is the one picked: the Event's Place is their Jericho.
          cy.get(sultan).filter(":contains('Tell es Sultan')").first().click();
          cy.get("[data-testid=place-question-option][data-id=a231f80]").click();
          cy.get(picker).should("not.exist");
          cy.get("[data-testid=hub-event-place-row]").should("have.length", 1).and("have.attr", "data-id", jericho.id);
          // Neither: the picked one is made as a new Place, saying which it is.
          openPicker();
          cy.get("[data-testid=place-question-neither]").click();
          cy.get(picker).should("not.exist");
          cy.docByTitle("Jericho (Tell es Sultan)").then((d) => {
            cy.task<string>("file:read", vaultFile(d.path)).should("match", /^bible_place: a231f80$/m);
            cy.get("[data-testid=hub-event-place-row]").should("have.length", 1).and("have.attr", "data-id", d.id);
          });
          // The user's Jericho is untouched.
          cy.task<string>("file:read", vaultFile(jericho.path)).should("equal", before);
        });
      });
    });
  });

  // The New Place dialog's notice (PLAN §43): each on its own copy, so a Place another test made is not known.
  describe("the New Place dialog says when the Vault has the Place", () => {
    freshVaultEachTest();
    beforeEach(() => cy.openApp());

    const lookup = "[data-testid=gazetteer] input";
    const notice = "[data-testid=place-known]";

    it("New Place: every name known for a Place says the Vault has it, and opens it (PLAN §43)", () => {
      // An Alias of a Place the list does not know.
      cy.bridge("create_document", { docType: "place", title: "Grandma's house", fields: { aliases: ["Nana's"] }, body: "" });
      cy.openApp();
      cy.runCommand("New Place");
      // The live region is exposed while empty, so its message is announced when it comes.
      cy.get(notice).should("have.attr", "role", "status").and("not.have.css", "display", "none");
      // Its title, the other language, a modern name, another Bible spelling, an Alias.
      for (const [typed, title] of [
        ["Ephesus", "Ephesus"],
        ["Éphèse", "Ephesus"],
        ["Alexandria Troas", "Troas"],
        ["Bethlehem Ephrathah", "Bethlehem"],
        ["nana's", "Grandma's house"],
      ]) {
        cy.get(lookup).clear().type(typed);
        cy.get(`${notice} [data-testid=place-known-place]`).should("have.length", 1).and("have.text", `You already have this Place: ${title}Open it`);
      }
      // A name the typed one only starts says nothing.
      cy.get(lookup).clear().type("Eph");
      cy.get("[data-testid=gazetteer-option]").should("exist");
      cy.get(`${notice} [data-testid=place-known-place]`).should("not.exist");
      // The title typed is checked too, while nothing is searched.
      cy.get(lookup).clear();
      cy.get("[data-testid=new-doc-title]").type("Corinth");
      cy.get(`${notice} [data-testid=place-known-place]`).should("contain", "Corinth");
      // Its button opens the Place, the focus on its title.
      cy.get("[data-testid=new-doc-title]").clear().type("Ephesus");
      cy.get("[data-testid=place-known-open]").click();
      cy.get("[data-testid=new-doc-form]").should("not.exist");
      cy.hubTitle("Ephesus");
      cy.get("[data-testid=hub-header] [data-testid=doc-title]").should("have.focus");
    });

    it("New Place: a second Ephesus can still be created, the list's row saying the Vault has it (PLAN §43)", () => {
      cy.runCommand("New Place");
      cy.get(lookup).type("Ephesus");
      cy.get("[data-testid=gazetteer-option][data-id=a5feb15][data-recognized]")
        .find("[data-testid=place-row-tag]")
        .should("have.text", "In your Vault");
      cy.get("[data-testid=gazetteer-option][data-id=a5feb15]").click();
      // Picked, the title is checked: still the notice.
      cy.get("[data-testid=new-doc-title]").should("have.value", "Ephesus");
      cy.get(`${notice} [data-testid=place-known-place]`).should("contain", "Ephesus");
      cy.get("[data-testid=new-doc-form]").contains("button", "Create").click();
      cy.get("[data-testid=new-doc-form]").should("not.exist");
      cy.query<{ title: string; type: string }[]>({ kind: "list", docType: null }).then((docs) =>
        expect(docs.filter((d) => d.type === "place" && d.title === "Ephesus")).to.have.length(2),
      );
    });

    it("New Place: Bible places sharing the name, the notice says the Vault has one, the others stay pickable (PLAN §43)", () => {
      cy.runCommand("New Place");
      cy.get(lookup).type("Antioch");
      cy.get(`${notice} [data-testid=place-known-place]`)
        .should("have.length", 1)
        .and("contain", "You already have one of the places of this name: Antioch");
      // The Vault's is marked; Antioch in Pisidia says which it is, shows its verses, and is picked.
      cy.get("[data-testid=gazetteer-option][data-id=ae41ab4][data-recognized]").should("exist");
      cy.get("[data-testid=gazetteer-option][data-id=a6c704a]:not([data-recognized])")
        .within(() => {
          cy.get("[data-testid=place-row-note]").should("have.text", "in Pisidia");
          cy.get("[data-testid=place-row-verses]").should("have.text", "Acts 13:14, 14:19, 14:21");
        })
        .click();
      cy.get("[data-testid=new-doc-title]").should("have.value", "Antioch (of Pisidia)");
      // Its own title is not the Vault's.
      cy.get(`${notice} [data-testid=place-known-place]`).should("not.exist");
    });

    it("New Place in French at phone width: the notice wraps inside the dialog (PLAN §43)", () => {
      cy.bridge("set_language", { lang: "fr" });
      cy.viewport(360, 740);
      cy.openApp();
      cy.palette(">place");
      cy.get("[data-testid=palette] [cmdk-item][data-value='create.place']").first().click();
      cy.get(lookup).type("Antioche");
      cy.get(`${notice} [data-testid=place-known-place]`).should("contain", "Vous avez déjà l’un des lieux de ce nom");
      cy.get("[data-testid=new-doc-form]").then(($form) => {
        const box = $form[0].getBoundingClientRect();
        cy.get(`${notice}, ${notice} *`).each(($el) => {
          const r = $el[0].getBoundingClientRect();
          expect(r.right, $el.attr("data-testid") ?? $el[0].tagName).to.be.at.most(box.right + 1);
        });
      });
      // Its button opens the Place and the focus lands on its title.
      cy.get("[data-testid=place-known-open]").click();
      cy.hubTitle("Antioch");
      cy.get("[data-testid=hub-header] [data-testid=doc-title]").should("have.focus");
    });
  });

  describe("a Place made from a link to a missing page", () => {
    freshVaultEachTest();
    beforeEach(() => cy.openApp());

    const lookup = "[data-testid=create-link] [data-testid=gazetteer] input";
    const missing = (target: string) => {
      cy.bridge("create_document", { docType: "note", title: "On the road", fields: {}, body: `Paul came to [[${target}]].\n` });
      cy.openApp();
      cy.get("[data-testid=group-unresolved]").click();
      cy.get("[data-testid=unresolved-item]").contains(target).click();
      cy.get("[data-testid=create-link]").should("exist");
      cy.get("[data-testid=new-doc-type-place]").click();
    };

    it("Missing page: the Bible places list gives the Place its position and ID, and the link resolves to it (PLAN §43)", () => {
      missing("Lystra");
      // The list is offered for the link's own name.
      cy.get(lookup).should("have.value", "Lystra").and("have.focus");
      cy.get("[data-testid=gazetteer-option]").contains("Lystra").click();
      cy.get("[data-testid=create-link-place]").should("contain", "Lystra");
      cy.get("[data-testid=create-link-create]").click();
      cy.get("[data-testid=create-link]").should("not.exist");
      cy.hubTitle("Lystra");
      cy.get("[data-testid=hub-map]").should("exist");
      // The link the Note has always had now resolves to the new page.
      cy.get("[data-testid=backlinks]").should("contain", "On the road");
      cy.docByTitle("Lystra").then((d) => {
        expect(d.type).to.equal("place");
        cy.task<string>("file:read", vaultFile(d.path)).then((text) => {
          expect(text).to.match(/^bible_place: \w+$/m);
          expect(text).to.match(/^lat: /m);
          expect(text).to.match(/^lon: /m);
        });
      });
      // The Note is not rewritten.
      cy.docByTitle("On the road").then((d) =>
        cy.task<string>("file:read", vaultFile(d.path)).should("contain", "Paul came to [[Lystra]]."),
      );
    });

    it("Missing page: a pick under another name keeps the link's title, the Bible names becoming Aliases (PLAN §43)", () => {
      missing("Pisidian Antioch");
      cy.get(lookup).clear().type("Antioch");
      cy.get("[data-testid=gazetteer-option][data-id=a6c704a]").click();
      cy.get("[data-testid=create-link-create]").click();
      cy.hubTitle("Pisidian Antioch");
      cy.get("[data-testid=backlinks]").should("contain", "On the road");
      cy.docByTitle("Pisidian Antioch").then((d) =>
        cy.task<string>("file:read", vaultFile(d.path)).then((text) => {
          expect(text).to.match(/^bible_place: a6c704a$/m);
          expect(text).to.contain("Antioch");
        }),
      );
    });

    it("Missing page: a pick under its other-language name keeps the pick's own name as an Alias (PLAN §43)", () => {
      missing("Lystre");
      cy.get("[data-testid=gazetteer-option]").contains("Lystra").click();
      cy.get("[data-testid=create-link-create]").click();
      cy.hubTitle("Lystre");
      cy.docByTitle("Lystre").then((d) =>
        cy.task<string>("file:read", vaultFile(d.path)).then((text) => {
          // A list of one, inline or a block: "Lystra", the name the pick is known by.
          expect(text).to.match(/^aliases:(\s*-\s*|\s*\[\s*)"?Lystra"?\s*\]?$/m);
        }),
      );
    });

    it("Missing page: the dialog grows to hold the Bible places list, none of it cut off (PLAN §43)", () => {
      missing("Lystra");
      cy.get(lookup).clear().type("Acts 13");
      cy.get("[data-testid=gazetteer-option]").should("have.length", 8);
      // The list is in the dialog's flow: its box ends inside the dialog's.
      cy.get("[data-testid=create-link] [role=listbox]").should(($list) => {
        const dialog = $list[0].closest("[role=dialog]")!.getBoundingClientRect();
        expect($list[0].getBoundingClientRect().bottom).to.be.at.most(dialog.bottom);
      });
    });

    it("Missing page: a wrong pick is removed, the focus back in the lookup (PLAN §43)", () => {
      missing("Lystra");
      cy.get("[data-testid=gazetteer-option]").contains("Lystra").click();
      cy.get("[data-testid=create-link-place-remove]").should("have.attr", "aria-label", "Remove the pick: Lystra").click();
      cy.get("[data-testid=create-link-place]").should("not.exist");
      cy.get(lookup).should("have.focus");
      // Nothing picked: a plain Place, as before.
      cy.get("[data-testid=create-link-create]").click();
      cy.hubTitle("Lystra");
      cy.docByTitle("Lystra").then((d) =>
        cy.task<string>("file:read", vaultFile(d.path)).should("not.contain", "bible_place"),
      );
    });

    it("Missing page: a name the Vault has says so, and opens that Place (PLAN §43)", () => {
      missing("Éphèse");
      cy.get("[data-testid=create-link] [data-testid=place-known-place]").should("contain", "You already have this Place: Ephesus");
      cy.get("[data-testid=place-known-open]").click();
      cy.get("[data-testid=create-link]").should("not.exist");
      cy.hubTitle("Ephesus");
      cy.get("[data-testid=hub-header] [data-testid=doc-title]").should("have.focus");
    });

    it("Missing page in French at phone width: the list and the notice stay inside the dialog (PLAN §43)", () => {
      cy.bridge("set_language", { lang: "fr" });
      // Opened from the sidebar's list, which a phone hides; the dialog is then laid out at phone width.
      missing("Antioche");
      cy.viewport(360, 740);
      cy.get("[data-testid=create-link] [data-testid=place-known-place]").should("exist");
      // Measured against the dialog, the box that clips it: its footer reaches the dialog's edges by design.
      cy.get("[role=dialog]").then(($box) => {
        const box = $box[0].getBoundingClientRect();
        cy.get("[data-testid=create-link] *").each(($el) => {
          const r = $el[0].getBoundingClientRect();
          expect(r.right, $el.attr("data-testid") ?? $el[0].tagName).to.be.at.most(box.right + 1);
        });
      });
    });
  });

  // Merge (ADR 0032): one Place made of two, previewed, written, then undone.
  describe("merging two pages of one place", () => {
    freshVaultEachTest();
    beforeEach(() => cy.openApp());

    const TROAS = "Places/troas.md";
    const OTHER = "Places/alexandria troas.md";
    const NOTE = "Notes/the harbour of troas.md";
    const JOURNEY = "Journeys/paul's second missionary journey.md";
    const read = (rel: string) => cy.task<string | null>("file:read", vaultFile(rel));
    const exists = (rel: string) => cy.task<boolean>("file:exists", vaultFile(rel));

    it("Merge: the kept page takes the other's text, names and position, its links follow, and Undo brings every file back (PLAN §49)", () => {
      cy.bridge("create_document", {
        docType: "place",
        title: "Alexandria Troas",
        fields: { lat: 39.75, lon: 26.16 },
        body: "Ruins on the coast of the Troad.",
      });
      cy.bridge("create_document", {
        docType: "note",
        title: "The harbour of Troas",
        fields: {},
        body: "Paul sailed from [[Places/alexandria troas]] (Ac 16:11).\n",
      });
      cy.openApp();
      read(TROAS).then((troas) =>
        read(NOTE).then((note) =>
          read(JOURNEY).then((journey) => {
            cy.openDoc("Troas", { exact: true });
            cy.hubTitle("Troas");
            cy.get("[data-testid=merge-place]").click();
            cy.get("[data-testid=merge-other]").should("have.focus").type("Alexandria");
            cy.contains("[data-testid=picker-option]", "Alexandria Troas").click();
            // Troas, the page opened, is kept by default. The preview names each file.
            cy.get("[data-testid=merge-keep-this]").should("have.attr", "data-state", "on");
            cy.get("[data-testid=merge-file][data-change=kept]").should("contain", "Troas");
            cy.get("[data-testid=merge-file][data-change=removed]").should("contain", "Alexandria Troas");
            cy.get("[data-testid=merge-file][data-change=links]").should("contain", "The harbour of Troas");
            // Nothing is written before Merge.
            exists(OTHER).should("equal", true);
            cy.get("[data-testid=merge-confirm]").click();
            cy.get("[data-testid=merge-dialog]").should("not.exist");
            cy.hubTitle("Troas");
            cy.get("[data-testid=merge-place]").should("have.focus");
            cy.get("[data-sonner-toast]").should("contain", "Merged Alexandria Troas into Troas.");
            exists(OTHER).should("equal", false);
            read(TROAS)
              .should("contain", "Ruins on the coast of the Troad.")
              .and("contain", "Alexandria Troas")
              .and("match", /^lat: 39\.75$/m);
            // Its text after the kept page's own.
            read(TROAS).then((t) =>
              expect(t!.indexOf("Macedonian man")).to.be.lessThan(t!.indexOf("Ruins on the coast")),
            );
            cy.get("[data-testid=chips-aliases] [data-testid=chip]").should("contain", "Alexandria Troas");
            // The path link names the kept page, the words shown unchanged.
            read(NOTE).should("contain", "[[Places/troas|Alexandria Troas]]");
            // A plain link to Troas was right already.
            read(JOURNEY).should("equal", journey);
            // Undo, from the message: both pages and every file as they were.
            cy.get("[data-sonner-toast] button[data-button]").first().click();
            cy.get("[data-sonner-toast]").should("contain", "Undone.");
            exists(OTHER).should("equal", true);
            read(TROAS).should("equal", troas);
            read(NOTE).should("equal", note);
            cy.docByTitle("Alexandria Troas").should("exist");
          }),
        ),
      );
    });
  });

  it("Set location: the Antioch the page's Passage names comes first, with that verse (PLAN §40)", () => {
    cy.bridge("create_document", { docType: "place", title: "Where Paul preached", fields: {}, body: "Paul stood up in the synagogue, Acts 13:14.\n" });
    cy.bridge("create_document", { docType: "place", title: "Where the prophets met", fields: {}, body: "Prophets and teachers, Acts 13:1.\n" });
    cy.bridge("create_document", { docType: "place", title: "Somewhere quiet", fields: {}, body: "No Scripture here.\n" });
    cy.openApp();
    const note = (i: number) => cy.get("[data-testid=gazetteer-option]").eq(i).find("[data-testid=place-row-note]");
    const verses = (i: number) => cy.get("[data-testid=gazetteer-option]").eq(i).find("[data-testid=place-row-verses]");
    const antiochs = () =>
      cy
        .get("[data-testid=gazetteer-option]")
        .filter(":has([data-testid=place-row-name]:contains('Antioch'))")
        .find("[data-testid=place-row-note]");
    const lookUp = (title: string) => {
      cy.openDoc(title);
      cy.get("button[aria-label='Set location']").click();
      cy.get("[data-testid=gazetteer] input").type("Antioch");
    };
    lookUp("Where Paul preached");
    note(0).should("have.text", "in Pisidia");
    verses(0).should("contain.text", "Acts 13:14");
    antiochs().then((n) => expect([...n].map((e) => e.textContent)).to.deep.equal(["in Pisidia", "in Syria"]));
    // Nothing is chosen for the user.
    cy.get("[data-testid=set-location-coords]").should("not.have.value", "38.3061, 31.1892");
    cy.contains("[role=dialog] button", "Cancel").click();
    cy.get("[data-testid=set-location]").should("not.exist");

    lookUp("Where the prophets met");
    note(0).should("have.text", "in Syria");
    verses(0).should("contain.text", "Acts 13:1");
    cy.contains("[role=dialog] button", "Cancel").click();
    cy.get("[data-testid=set-location]").should("not.exist");

    // A page that cites no Scripture: the most-mentioned first, as before.
    lookUp("Somewhere quiet");
    note(0).should("have.text", "in Syria");
    verses(0).should("have.text", "Acts 6:5, 11:19, 11:20");
  });

  it("New Place: over a page citing Acts 13:14 Antioch in Pisidia comes first; over no page, as before (PLAN §40)", () => {
    cy.bridge("create_document", { docType: "note", title: "In the synagogue", fields: {}, body: "Paul stood up, Acts 13:14.\n" });
    cy.openApp();
    const first = () => cy.get("[data-testid=gazetteer-option]").first();
    // No page open behind the dialog: the most-mentioned Antioch first.
    cy.runCommand("New Place");
    cy.get("[data-testid=gazetteer] input").type("Antioch");
    first().find("[data-testid=place-row-note]").should("have.text", "in Syria");
    cy.contains("[role=dialog] button", "Cancel").click();
    cy.get("[data-testid=new-doc-form]").should("not.exist");

    cy.openDoc("In the synagogue");
    cy.runCommand("New Place");
    cy.get("[data-testid=gazetteer] input").type("Antioch");
    first().find("[data-testid=place-row-note]").should("have.text", "in Pisidia");
    first().find("[data-testid=place-row-verses]").should("contain.text", "Acts 13:14");
  });

  it("Set location on a Place hub: gazetteer pick, then a click on the map", () => {
    cy.openDoc("Corinth");
    cy.get("[data-testid=property-lat] input").should("have.value", "37.9058");
    cy.get("button[aria-label='Set location']").click();
    cy.get("[data-testid=set-location]").should("be.visible");
    cy.get("[data-testid=gazetteer] input").type("Jerusalem");
    cy.get("[data-testid=gazetteer-option]")
      .contains("[data-testid=place-row-name]", /^Jerusalem$/)
      .click();
    // The field shows the position the lookup picked.
    cy.get("[data-testid=set-location-coords]").should(
      "have.value",
      "31.7767, 35.2342",
    );
    cy.contains("button", "Use this location").click();
    cy.get("[data-testid=set-location]").should("not.exist");
    cy.get("[data-testid=property-lat] input").should("have.value", "31.7767");
    cy.get("[data-testid=property-lon] input").should("have.value", "35.2342");
    // Clicking the map moves the marker; the position changes. The map is
    // the Map's base map in the chosen map type.
    cy.get("button[aria-label='Set location']").click();
    cy.get("[data-testid=set-location-map]")
      .should("have.attr", "data-map-type", "atlas")
      .and("have.attr", "data-ready", "true");
    cy.get("[data-testid=set-location-pin]").should("exist");
    cy.get("[data-testid=set-location-map]").click(80, 60);
    // ...and the field shows where.
    cy.get("[data-testid=set-location-coords]")
      .should("not.have.value", "31.7767, 35.2342")
      .invoke("val")
      .should("match", /^-?\d+\.\d{4}, -?\d+\.\d{4}$/);
    cy.contains("button", "Use this location").click();
    cy.get("[data-testid=property-lat] input").should(
      "not.have.value",
      "31.7767",
    );
  });

  it("Set location: opening and closing it many times never leaves its map blank", () => {
    cy.openDoc("Corinth");
    trackWebGL2();
    for (let i = 0; i < 20; i++) {
      cy.get("[data-testid=set-location-open]").click();
      cy.get("[data-testid=set-location-map]").should("have.attr", "data-ready", "true");
      cy.get("[role=dialog]").contains("button", "Cancel").click();
      cy.get("[data-testid=set-location]").should("not.exist");
    }
    liveWebGL2AtMost(1);
  });

  describe("Link my Places to the Bible places list (PLAN §50)", () => {
    freshVaultEachTest();
    beforeEach(() => cy.openApp());

    type Doc = { id: string; path: string; title: string };
    const read = (d: Doc) => cy.task<string>("file:read", vaultFile(d.path));
    const row = (title: string) => cy.contains("[data-testid=link-place]", title);
    const tick = (title: string) => row(title).find("[data-testid=link-place-tick]");

    it("reviews every Place without an ID, links the picks, and Undo puts every file back", () => {
      // The demo Vault's Places all have an ID: two made before the list.
      cy.bridge("create_document", { docType: "place", title: "Hebron", fields: { lat: 31.53, lon: 35.1 } });
      cy.bridge("create_document", { docType: "place", title: "Bethel", fields: {} });
      cy.openApp();
      cy.docByTitle<Doc>("Hebron").then((hebron) => {
        cy.docByTitle<Doc>("Bethel").then((bethel) => {
          read(hebron).then((hebronBefore) => {
            read(bethel).then((bethelBefore) => {
              // From Hebron's Hub, which offers to link it alone.
              cy.openDoc("Hebron");
              cy.get("[data-testid=hub-place-link]").should("exist");
              cy.runCommand("Link my Places to the Bible places list");
              // Every match is shown first: the sure one ticked, the doubt not.
              cy.get("[data-testid=link-place]").should("have.length", 2);
              tick("Hebron").should("be.checked");
              tick("Bethel").should("not.be.checked");
              cy.get("[data-testid=link-places-count]").should("contain", "2 Places").and("contain", "1 ticked");
              row("Bethel")
                .find("[data-testid=link-place-choice]")
                .should("have.length", 2)
                .first()
                .then(($c) => {
                  const picked = $c.attr("data-id");
                  cy.wrap($c).click();
                  tick("Bethel").should("be.checked");
                  cy.get("[data-testid=link-places-confirm]").should("contain", "Link 2 Places").click();
                  cy.get("[data-testid=link-places]").should("not.exist");
                  cy.contains("[data-sonner-toast]", "2 Places linked").should("be.visible");
                  read(hebron).should("match", /^bible_place: a85151a$/m).and("contain", "Hébron").and("contain", "lat: 31.53");
                  read(bethel).should("match", new RegExp(`^bible_place: ${picked}$`, "m")).and("match", /^lat: /m);
                  // The Hub knows it at once: no more offer to link it.
                  cy.get("[data-testid=hub-place-link]").should("not.exist");
                  cy.contains("[data-sonner-toast] button", "Undo").click();
                  cy.contains("[data-sonner-toast]", "Undone").should("be.visible");
                  read(hebron).should("equal", hebronBefore);
                  read(bethel).should("equal", bethelBefore);
                  cy.get("[data-testid=hub-place-link]").should("exist");
                  // Undone, both are offered again.
                  cy.runCommand("Link my Places to the Bible places list");
                  cy.get("[data-testid=link-place]").should("have.length", 2);
                  cy.get("[data-testid=link-places-cancel]").click();
                });
            });
          });
        });
      });
    });
  });
});
