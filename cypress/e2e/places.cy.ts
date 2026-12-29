import { vaultFile } from "../support/vault";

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
    // Its name in the app's other language is an Alias; its modern name never (PLAN §41).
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
    // The second, Antioch in Pisidia, is the less mentioned: it says which it is (PLAN §41).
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

  it("New Place: both Antiochs in one Vault, the existing one not renamed (PLAN §41)", () => {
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
    cy.get("[data-testid=set-location-pos]").should("not.contain", "38.3061");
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
    cy.get("[data-testid=set-location-pos]").should(
      "contain",
      "31.7767, 35.2342",
    );
    cy.contains("button", "Use this location").click();
    cy.get("[data-testid=set-location]").should("not.exist");
    cy.get("[data-testid=property-lat] input").should("have.value", "31.7767");
    cy.get("[data-testid=property-lon] input").should("have.value", "35.2342");
    // Clicking the map moves the marker; the position changes.
    cy.get("button[aria-label='Set location']").click();
    cy.get("[data-testid=set-location-map]").click(80, 60);
    cy.get("[data-testid=set-location-pos]").should(
      "not.contain",
      "31.7767, 35.2342",
    );
    cy.contains("button", "Use this location").click();
    cy.get("[data-testid=property-lat] input").should(
      "not.have.value",
      "31.7767",
    );
  });
});
