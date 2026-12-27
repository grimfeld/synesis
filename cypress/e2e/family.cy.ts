// A Character's Family section (PLAN §32; ADR 0024): Kinship stored once, on
// the child or on one spouse, and read the other way on the Hub. Reading
// changes no file; "Editing Kinship" below writes only by a pick, a clear, a
// remove or Add child (#152), each checked on disk through the bridge.
import { freshVaultEachTest } from "../support/vault";

// Every test starts from the demo's families, whatever the ones before gave them.
freshVaultEachTest();

/** The chips of one Family row, by their titles. */
const kin = (row: string) => cy.get(`[data-testid=hub-family] [data-testid=family-${row}] [data-testid=family-kin]`);

describe("Family section", () => {
  beforeEach(() => cy.openApp());

  it("shows Jacob's father, mother, spouses, children by mother, and siblings", () => {
    cy.openDoc("Jacob", { exact: true });
    cy.get("[data-testid=hub-family]").should("be.visible");
    kin("father").should("have.length", 1).and("contain", "Isaac");
    kin("mother").should("have.length", 1).and("contain", "Rebekah");
    kin("spouses").then(($c) =>
      expect([...$c].map((c) => c.textContent?.trim())).to.deep.equal(["Leah", "Rachel", "Bilhah", "Zilpah"]),
    );
    // Children under the mother each names, in the order of the spouses.
    cy.get("[data-testid=family-children] [data-testid=family-child-group-heading]").then(($h) =>
      expect([...$h].map((h) => h.textContent?.trim())).to.deep.equal([
        "With Leah",
        "With Rachel",
        "With Bilhah",
        "With Zilpah",
      ]),
    );
    cy.contains("[data-testid=family-child-group]", "With Rachel")
      .find("[data-testid=family-kin]")
      .should("contain", "Joseph")
      .and("contain", "Benjamin");
    cy.contains("[data-testid=family-child-group]", "With Leah").should("contain", "Judah (son of Jacob)");
    // Esau shares both parents with him.
    cy.contains("[data-testid=family-sibling-group]", "Through Isaac and Rebekah").should("contain", "Esau");
    // A chip opens that Character's Hub.
    kin("father").click();
    cy.hubTitle("Isaac");
  });

  it("lists Isaac's children although his file names neither, and leaves it unchanged", () => {
    cy.docByTitle("Isaac").then((isaac) =>
      cy.bridge<{ text: string }>("get_document", { id: isaac.id }).then(({ text: before }) => {
        expect(before).not.to.contain("Jacob");
        cy.openDoc("Isaac", { exact: true });
        kin("children").should("contain", "Jacob").and("contain", "Esau");
        cy.get("[data-testid=family-children] [data-testid=family-child-group-heading]").should(
          "contain",
          "With Rebekah",
        );
        // Rebekah names him; Isaac's file names no one.
        kin("spouses").should("have.length", 1).and("contain", "Rebekah");
        // Half-brother through Abraham alone.
        cy.contains("[data-testid=family-sibling-group]", "Through Abraham").should("contain", "Ishmael");
        cy.bridge<{ text: string }>("get_document", { id: isaac.id }).its("text").should("equal", before);
      }),
    );
  });

  it("lists Jacob as Leah's spouse although only Jacob names her", () => {
    cy.openDoc("Leah", { exact: true });
    kin("spouses").should("have.length", 1).and("contain", "Jacob");
    // Her children stand under the father each names.
    cy.get("[data-testid=family-children] [data-testid=family-child-group-heading]").should("contain", "With Jacob");
    // Nothing named: an empty slot, and the empty rows hidden.
    cy.get("[data-testid=family-father] [data-testid=family-empty]").should("exist");
    cy.get("[data-testid=family-mother] [data-testid=family-empty]").should("exist");
    cy.get("[data-testid=family-siblings]").should("not.exist");
    cy.get("[data-testid=family-warning]").should("not.exist");
  });

  it("reports bad Kinship data on the Hub and never rewrites the file", () => {
    // A father that is a Place, and two fathers, written to the test copy.
    cy.bridge("create_document", {
      docType: "character",
      title: "Nahor",
      fields: { father: "[[Jerusalem]]" },
      body: "",
    });
    cy.bridge("create_document", {
      docType: "character",
      title: "Lot",
      fields: { father: ["[[Abraham]]", "[[Nahor]]"] },
      body: "",
    });
    // Each is the other's father: a cycle.
    cy.bridge("create_document", { docType: "character", title: "Cain", fields: { father: "[[Enoch]]" }, body: "" });
    cy.bridge("create_document", { docType: "character", title: "Enoch", fields: { father: "[[Cain]]" }, body: "" });
    cy.openApp();

    cy.openDoc("Nahor", { exact: true });
    cy.get("[data-testid=family-warning][data-kind=not_a_character]")
      .should("contain", "Father")
      .and("contain", "Jerusalem");
    cy.get("[data-testid=family-father] [data-testid=family-empty]").should("exist");

    cy.docByTitle("Lot").then((lot) =>
      cy.bridge<{ text: string }>("get_document", { id: lot.id }).then(({ text: before }) => {
        cy.openDoc("Lot", { exact: true });
        cy.get("[data-testid=family-warning][data-kind=two_values]")
          .should("contain", "Abraham")
          .and("contain", "Nahor");
        // Neither is shown, and the file stays as written.
        cy.get("[data-testid=family-father] [data-testid=family-empty]").should("exist");
        cy.bridge<{ text: string }>("get_document", { id: lot.id }).its("text").should("equal", before);
      }),
    );

    cy.openDoc("Cain", { exact: true });
    cy.get("[data-testid=family-warning][data-kind=cycle]").should("contain", "Cain → Enoch → Cain");
    cy.get("[data-testid=family-father] [data-testid=family-empty]").should("exist");
  });
});

/** A Character's file as it stands on disk in the test copy. */
const characterFile = (title: string) =>
  cy.docByTitle(title).then((d) => cy.bridge<{ text: string }>("get_document", { id: d.id }).its("text"));

/** In the open Character picker, type `name` and pick the row for `title`. */
function pickCharacter(name: string, title = name) {
  cy.get("[data-testid=family-picker-input]").type(name);
  cy.contains("[data-testid=picker-option]", title).click();
}

describe("Editing Kinship", () => {
  beforeEach(() => cy.openApp());

  it("sets a Father with the picker, found by an Alias, and hides the Kinship Property rows", () => {
    cy.openDoc("Paul", { exact: true });
    cy.get("[data-testid=family-father] [data-testid=family-empty]").should("exist");
    cy.get("[data-testid=family-father-choose]").click();
    cy.get("[data-testid=family-picker]").should("be.visible");
    // Abraham's Alias.
    pickCharacter("Abram", "Abraham");
    cy.get("[data-testid=family-picker]").should("not.exist");
    kin("father").should("have.length", 1).and("contain", "Abraham");
    characterFile("Paul").should("match", /^father: "\[\[Abraham\]\]"$/m);
    // Kinship is edited here, never as raw rows: not on Paul's Hub, nor on Jacob's, who has all three.
    cy.get("[data-testid=hub-properties] [data-testid=property-father]").should("not.exist");
    cy.openDoc("Jacob", { exact: true });
    kin("spouses").should("have.length", 4);
    cy.get("[data-testid=hub-properties]").should("exist");
    for (const p of ["father", "mother", "spouses"])
      cy.get(`[data-testid=hub-properties] [data-testid=property-${p}]`).should("not.exist");
  });

  it("creates a Character from the picker and sets the link", () => {
    cy.openDoc("Paul", { exact: true });
    cy.get("[data-testid=family-mother-choose]").click();
    cy.get("[data-testid=family-picker-input]").type("Eunice");
    cy.get("[data-testid=picker-create]").should("contain", "Create Character “Eunice”").click();
    kin("mother").should("contain", "Eunice");
    characterFile("Paul").should("match", /^mother: "\[\[Eunice\]\]"$/m);
    // Made the way any new Character is: no Kinship fields of its own.
    characterFile("Eunice").should("match", /^type: character$/m).and("not.match", /^(father|mother|spouses):/m);
  });

  it("clears a Father and removes a Spouse, from that Character's file only", () => {
    characterFile("Isaac").then((isaacBefore) => {
      cy.openDoc("Jacob", { exact: true });
      cy.get("[data-testid=family-father-clear]").click();
      cy.get("[data-testid=family-father] [data-testid=family-empty]").should("exist");
      characterFile("Jacob").should("not.match", /^father:/m).and("match", /^mother: "\[\[Rebekah\]\]"$/m);
      // Isaac's file never named Jacob, and is left as it was.
      characterFile("Isaac").should("equal", isaacBefore);
    });
    // Leah is named in Jacob's own spouses: removable here.
    cy.contains("[data-testid=family-spouses] [data-testid=family-kin]", "Leah")
      .parent()
      .find("[data-testid=family-remove]")
      .click();
    kin("spouses").should("have.length", 3).and("not.contain", "Leah");
    characterFile("Jacob").should("match", /^spouses: \["\[\[Rachel\]\]", "\[\[Bilhah\]\]", "\[\[Zilpah\]\]"\]$/m);
    // Isaac names no one, Rebekah names him: no remove on Isaac's Hub for her.
    cy.openDoc("Isaac", { exact: true });
    kin("spouses").should("contain", "Rebekah");
    cy.get("[data-testid=family-spouses] [data-testid=family-remove]").should("not.exist");
  });

  it("adds a spouse at the end of the list", () => {
    cy.openDoc("Paul", { exact: true });
    cy.get("[data-testid=family-spouses]").should("not.exist");
    cy.get("[data-testid=family-add-spouse]").click();
    pickCharacter("Hagar");
    kin("spouses").should("have.length", 1).and("contain", "Hagar");
    characterFile("Paul").should("match", /^spouses: \["\[\[Hagar\]\]"\]$/m);
  });

  it("shows empty slots and the Add buttons on a Character with no kin", () => {
    cy.openDoc("Paul", { exact: true });
    cy.get("[data-testid=family-father] [data-testid=family-father-choose]").should("be.visible");
    cy.get("[data-testid=family-mother] [data-testid=family-mother-choose]").should("be.visible");
    cy.get("[data-testid=family-spouses]").should("not.exist");
    cy.get("[data-testid=family-children]").should("not.exist");
    cy.get("[data-testid=family-add-spouse]").should("be.visible");
    cy.get("[data-testid=family-add-child]").should("be.visible");
  });

  it("Add child asks father or mother the first time, then not again", () => {
    characterFile("Paul").then((paulBefore) => {
      cy.openDoc("Paul", { exact: true });
      cy.get("[data-testid=family-add-child]").click();
      pickCharacter("Timothy");
      cy.get("[data-testid=family-role-question]").should("contain", "Paul").and("contain", "Timothy");
      cy.get("[data-testid=family-role-father]").click();
      cy.get("[data-testid=family-picker]").should("not.exist");
      kin("children").should("contain", "Timothy");
      characterFile("Timothy").should("match", /^father: "\[\[Paul\]\]"$/m);
      // Nothing is written on the parent.
      characterFile("Paul").should("equal", paulBefore);
    });
    // Paul is now someone's father: no question.
    cy.get("[data-testid=family-add-child]").click();
    pickCharacter("Peter");
    cy.get("[data-testid=family-picker]").should("not.exist");
    cy.get("[data-testid=family-role-question]").should("not.exist");
    kin("children").should("contain", "Peter");
    characterFile("Peter").should("match", /^father: "\[\[Paul\]\]"$/m);
  });

  it("Add child does not ask a Character already the father of another child", () => {
    cy.openDoc("Isaac", { exact: true });
    cy.get("[data-testid=family-add-child]").click();
    cy.get("[data-testid=family-picker-input]").type("Edom");
    cy.get("[data-testid=picker-create]").click();
    cy.get("[data-testid=family-role-question]").should("not.exist");
    kin("children").should("contain", "Edom");
    characterFile("Edom").should("match", /^father: "\[\[Isaac\]\]"$/m);
  });

  it("refuses Add child for a child who already has another father, naming him", () => {
    characterFile("Jacob").then((jacobBefore) => {
      cy.openDoc("Abraham", { exact: true });
      cy.get("[data-testid=family-add-child]").click();
      pickCharacter("Jacob");
      cy.get("[data-testid=family-refused]").should("contain", "Isaac");
      cy.get("[data-testid=family-picker]").should("be.visible");
      characterFile("Jacob").should("equal", jacobBefore);
    });
  });

  it("offers no Create for an existing Character the picker leaves out", () => {
    cy.openDoc("Isaac", { exact: true });
    cy.get("[data-testid=family-add-child]").click();
    // Esau is already Isaac's child: not offered, and not to be made twice.
    cy.get("[data-testid=family-picker-input]").type("Esau");
    cy.get("[data-testid=picker-excluded]").should("be.visible").and("contain", "Esau");
    cy.get("[data-testid=picker-option]").should("not.exist");
    cy.get("[data-testid=picker-create]").should("not.exist");
    cy.get("[data-testid=family-picker-input]").type("{enter}");
    cy.query<{ title: string }[]>({ kind: "list", docType: null }).then((docs) =>
      expect(docs.filter((d) => d.title.startsWith("Esau"))).to.have.length(1),
    );
  });

  it("picks the second match with ArrowDown and Enter", () => {
    cy.openDoc("Paul", { exact: true });
    cy.get("[data-testid=family-add-spouse]").click();
    cy.get("[data-testid=family-picker-input]").type("Jo");
    cy.get("[data-testid=picker-option]").should("have.length.greaterThan", 1);
    cy.get("[data-testid=picker-option]")
      .eq(1)
      .invoke("attr", "data-id")
      .then((second) => {
        cy.get("[data-testid=family-picker-input]").type("{downarrow}{downarrow}");
        cy.get("[data-testid=picker-option]").eq(1).should("have.attr", "aria-selected", "true");
        cy.get("[data-testid=family-picker-input]")
          .invoke("attr", "aria-activedescendant")
          .then((active) => cy.get("[data-testid=picker-option]").eq(1).should("have.attr", "id", active));
        cy.get("[data-testid=family-picker-input]").type("{enter}");
        cy.get("[data-testid=family-picker]").should("not.exist");
        kin("spouses").should("have.length", 1).and("have.attr", "data-id", second);
      });
  });

  it("Enter with several matches and no exact title creates nothing", () => {
    characterFile("Paul").then((paulBefore) => {
      cy.openDoc("Paul", { exact: true });
      cy.get("[data-testid=family-add-spouse]").click();
      cy.get("[data-testid=family-picker-input]").type("Jo");
      cy.get("[data-testid=picker-option]").should("have.length.greaterThan", 1);
      cy.get("[data-testid=picker-create]").should("exist");
      cy.get("[data-testid=family-picker-input]").type("{enter}");
      cy.get("[data-testid=family-picker]").should("be.visible");
      cy.query<{ title: string }[]>({ kind: "list", docType: null }).then((docs) =>
        expect(docs.map((d) => d.title)).not.to.include("Jo"),
      );
      characterFile("Paul").should("equal", paulBefore);
    });
  });
});

// Ancestors (#350; ADR 0027): written once, in the descendant's
// `ancestors`, from either Hub. Add ancestor writes this file; Add
// descendant writes the picked Character's. Each checked on disk.
describe("Ancestors and Descendants", () => {
  beforeEach(() => cy.openApp());

  /** The Ancestors chip for `title` and its ×. */
  const removeAncestor = (title: string) =>
    cy.contains("[data-testid=family-ancestors] [data-testid=family-kin]", title).parent().find("[data-testid=family-remove]");

  it("shows David's ancestor, and David under Judah's Descendants with no ×", () => {
    cy.openDoc("David", { exact: true });
    kin("ancestors").should("have.length", 1).and("contain", "Judah (son of Jacob)");
    cy.openDoc("Judah (son of Jacob)", { exact: true });
    kin("descendants").should("contain", "David");
    cy.get("[data-testid=family-descendants] [data-testid=family-remove]").should("not.exist");
    // Judah names no ancestor: the row is absent, the buttons stay.
    cy.get("[data-testid=family-ancestors]").should("not.exist");
    cy.get("[data-testid=family-add-ancestor]").should("be.visible");
    cy.get("[data-testid=family-add-descendant]").should("be.visible");
  });

  it("Add ancestor writes this file's ancestors, a second after the first, and leaves the ancestor's file", () => {
    characterFile("Abraham").then((abrahamBefore) => {
      cy.openDoc("Paul", { exact: true });
      cy.get("[data-testid=family-ancestors]").should("not.exist");
      cy.get("[data-testid=family-add-ancestor]").click();
      cy.get("[data-testid=family-add-ancestor-picker]").should("be.visible");
      pickCharacter("Abraham");
      cy.get("[data-testid=family-picker]").should("not.exist");
      kin("ancestors").should("have.length", 1).and("contain", "Abraham");
      characterFile("Paul").should("match", /^ancestors: \["\[\[Abraham\]\]"\]$/m);
      cy.get("[data-testid=family-add-ancestor]").click();
      pickCharacter("Moses");
      // Asked again until the second save shows.
      kin("ancestors").should(($c) => {
        expect([...$c].map((c) => c.textContent?.trim())).to.deep.equal(["Abraham", "Moses"]);
      });
      characterFile("Paul").should("match", /^ancestors: \["\[\[Abraham\]\]", "\[\[Moses\]\]"\]$/m);
      // Not a Relation, nor a raw Property row.
      cy.get("[data-testid=hub-properties] [data-testid=property-ancestors]").should("not.exist");
      characterFile("Abraham").should("equal", abrahamBefore);
      cy.openDoc("Abraham", { exact: true });
      kin("descendants").should("contain", "Paul");
    });
  });

  it("Add descendant writes the picked or created Character's ancestors, after any there, and leaves this file", () => {
    characterFile("Moses").then((mosesBefore) => {
      cy.openDoc("Moses", { exact: true });
      cy.get("[data-testid=family-add-descendant]").click();
      cy.get("[data-testid=family-add-descendant-picker]").should("be.visible");
      pickCharacter("David");
      // No father-or-mother question.
      cy.get("[data-testid=family-role-question]").should("not.exist");
      cy.get("[data-testid=family-picker]").should("not.exist");
      kin("descendants").should("contain", "David");
      characterFile("David").should("match", /^ancestors: \["\[\[Judah \(son of Jacob\)\]\]", "\[\[Moses\]\]"\]$/m);
      cy.get("[data-testid=family-add-descendant]").click();
      cy.get("[data-testid=family-picker-input]").type("Gershom");
      cy.get("[data-testid=picker-create]").click();
      kin("descendants").should("contain", "Gershom");
      characterFile("Gershom").should("match", /^ancestors: \["\[\[Moses\]\]"\]$/m);
      characterFile("Moses").should("equal", mosesBefore);
    });
  });

  it("removes an ancestor with its ×, keeping the others, and the Property with the last", () => {
    cy.bridge("create_document", {
      docType: "character",
      title: "Elizabeth",
      fields: { ancestors: ["[[Abraham]]", "[[Moses]]"] },
      body: "",
    });
    cy.openApp();
    cy.openDoc("Elizabeth", { exact: true });
    removeAncestor("Abraham").click();
    kin("ancestors").should("have.length", 1).and("contain", "Moses");
    characterFile("Elizabeth").should("match", /^ancestors: \["\[\[Moses\]\]"\]$/m);
    removeAncestor("Moses").click();
    cy.get("[data-testid=family-ancestors]").should("not.exist");
    characterFile("Elizabeth").should("not.match", /^ancestors:/m);
  });

  it("warns about an entry that is not a Character or closes a circle, and removes it from the warning", () => {
    cy.bridge("create_document", {
      docType: "character",
      title: "Elizabeth",
      fields: { ancestors: ["[[Jerusalem]]", "[[Elizabeth]]", "[[Moses]]"] },
      body: "",
    });
    cy.openApp();
    cy.openDoc("Elizabeth", { exact: true });
    kin("ancestors").should("have.length", 1).and("contain", "Moses");
    cy.get("[data-testid=family-warning][data-kind=not_a_character]").should("contain", "Jerusalem");
    cy.get("[data-testid=family-warning][data-kind=cycle]").should("contain", "Elizabeth → Elizabeth");
    cy.get("[data-testid=family-warning][data-kind=not_a_character] [data-testid=family-warning-remove]").click();
    cy.get("[data-testid=family-warning][data-kind=not_a_character]").should("not.exist");
    characterFile("Elizabeth").should("match", /^ancestors: \["\[\[Elizabeth\]\]", "\[\[Moses\]\]"\]$/m);
    cy.get("[data-testid=family-warning][data-kind=cycle] [data-testid=family-warning-remove]").click();
    cy.get("[data-testid=family-warning]").should("not.exist");
    characterFile("Elizabeth").should("match", /^ancestors: \["\[\[Moses\]\]"\]$/m);
  });

  it("leaves out the Character, linked ones, parents, children and anyone making a circle", () => {
    /** Type `name` in the open picker: it is left out, and offered no Create. */
    const leftOut = (name: string) => {
      cy.get("[data-testid=family-picker-input]").clear().type(name);
      cy.get("[data-testid=picker-excluded]").should("be.visible").and("contain", name);
      cy.get("[data-testid=picker-create]").should("not.exist");
    };
    cy.openDoc("Jacob", { exact: true });
    cy.get("[data-testid=family-add-ancestor]").click();
    // Himself, his father, his son, and David, below him through Judah.
    for (const name of ["Jacob", "Isaac", "Joseph", "David"]) leftOut(name);
    cy.get("body").type("{esc}");
    cy.openDoc("Judah (son of Jacob)", { exact: true });
    cy.get("[data-testid=family-add-descendant]").click();
    // His father, his grandfather above him, and David, already his descendant.
    for (const name of ["Jacob", "Abraham", "David"]) leftOut(name);
    cy.get("[data-testid=family-picker-input]").clear().type("Paul");
    cy.contains("[data-testid=picker-option]", "Paul").should("be.visible");
  });

  it("writes nothing when ancestors holds a value it cannot write back, and says so", () => {
    cy.bridge("create_document", { docType: "character", title: "Ruth", fields: {}, body: "" });
    cy.docByTitle("Ruth").then((ruth) =>
      cy.bridge<{ text: string }>("get_document", { id: ruth.id }).then(({ text }) => {
        // A map entry the app cannot rewrite unchanged.
        const unsafe = text.replace(/^---\n/, '---\nancestors:\n  - "[[Moses]]"\n  - line: "[[Abraham]]"\n');
        cy.bridge("save_document", { id: ruth.id, text: unsafe });
        cy.openApp();
        cy.openDoc("Ruth", { exact: true });
        cy.get("[data-testid=family-add-ancestor]").click();
        pickCharacter("Paul");
        cy.get("[data-sonner-toast]").should("contain", "nothing was written");
        characterFile("Ruth").should("equal", unsafe);
        // Nor from the other side.
        cy.openDoc("Paul", { exact: true });
        cy.get("[data-testid=family-add-descendant]").click();
        pickCharacter("Ruth");
        cy.get("[data-sonner-toast]").should("contain", "nothing was written");
        characterFile("Ruth").should("equal", unsafe);
      }),
    );
  });
});

// Relations (#153; CONTEXT.md, Relation): a link Property between Characters
// that is not Kinship, shown on both Hubs in the Property's own word. Read
// from the files as written; nothing is written.
const relations = () => cy.get("[data-testid=hub-relations] [data-testid=hub-relation]");

describe("Relations section", () => {
  beforeEach(() => cy.openApp());

  it("shows Elisha's mentor on both Hubs and leaves both files unchanged", () => {
    characterFile("Elisha").then((elishaBefore) =>
      characterFile("Elijah").then((elijahBefore) => {
        expect(elijahBefore).not.to.contain("Elisha");
        cy.openDoc("Elisha", { exact: true });
        relations()
          .should("have.length", 1)
          .first()
          .should("have.attr", "data-direction", "out")
          .and("contain", "Mentor:")
          .and("contain", "Elijah");
        // Named only on Elisha's side, read the other way on Elijah's.
        relations().first().find("button").click();
        cy.hubTitle("Elijah");
        relations()
          .should("have.length", 1)
          .first()
          .should("have.attr", "data-direction", "in")
          .and("contain", "Mentor of:")
          .and("contain", "Elisha");
        characterFile("Elisha").should("equal", elishaBefore);
        characterFile("Elijah").should("equal", elijahBefore);
      }),
    );
  });

  it("leaves out Kinship and a link to a Place", () => {
    // A servant whose father and home are links, beside one Relation.
    cy.bridge("create_document", {
      docType: "character",
      title: "Gehazi",
      fields: {
        father: "[[Elijah]]",
        home: "[[Jerusalem]]",
        master: "[[Elisha]]",
      },
      body: "",
    });
    cy.openApp();
    cy.openDoc("Gehazi", { exact: true });
    relations().should("have.length", 1).and("contain", "Master:").and("contain", "Elisha");
    cy.get("[data-testid=hub-relation][data-property=father]").should("not.exist");
    cy.get("[data-testid=hub-relation][data-property=home]").should("not.exist");
    // The father is Kinship: shown in the Family section instead.
    kin("father").should("contain", "Elijah");
    cy.openDoc("Elisha", { exact: true });
    cy.get("[data-testid=hub-relation][data-direction=in]").should("contain", "Master of:").and("contain", "Gehazi");
    cy.openDoc("Elijah", { exact: true });
    cy.get("[data-testid=hub-relation][data-property=father]").should("not.exist");
    relations().should("have.length", 1).and("contain", "Mentor of:");
    // A Place's Hub has no Relations, and a Character without any shows none.
    cy.openDoc("Jerusalem", { exact: true });
    cy.get("[data-testid=hub-relations]").should("not.exist");
    cy.openDoc("Jacob", { exact: true });
    cy.get("[data-testid=hub-family]").should("be.visible");
    cy.get("[data-testid=hub-relations]").should("not.exist");
  });
});

// The Family tree view (#154): every family at once, from the same Kinship.
describe("Family tree", () => {
  beforeEach(() => cy.openApp());

  const person = (id: string) => cy.get(`[data-testid=family-tree-person][data-id="${id}"]`);
  const ids = (...titles: string[]) =>
    cy
      .query<{ id: string; title: string }[]>({ kind: "list", docType: "character" })
      .then((docs) => titles.map((t) => docs.find((d) => d.title === t)!.id));

  it("Go to Family tree draws every Character with kin once, in rows by generation", () => {
    cy.runCommand("Go to Family tree");
    cy.get("[data-testid=family-tree]").should("be.visible").and("have.attr", "data-families", "1");
    // No Character is drawn twice.
    cy.get("[data-testid=family-tree-person]").then(($p) => {
      const all = [...$p].map((p) => p.getAttribute("data-id"));
      expect(new Set(all).size).to.equal(all.length);
    });
    ids("Terah", "Abraham", "Sarah", "Jacob", "Rachel", "Joseph", "Paul").then(
      ([terah, abraham, sarah, jacob, rachel, joseph, paul]) => {
        // Abraham and Sarah, half-siblings through Terah and spouses: once each,
        // a line from Terah to both, side by side in one row.
        person(abraham).should("have.length", 1).and("have.attr", "data-generation", "1");
        person(sarah).should("have.length", 1).and("have.attr", "data-generation", "1");
        person(terah).should("have.attr", "data-generation", "0");
        cy.get(`[data-testid=family-tree-line][data-child="${abraham}"]`).should("have.attr", "data-parents", terah);
        cy.get(`[data-testid=family-tree-line][data-child="${sarah}"]`).should("have.attr", "data-parents", terah);
        cy.get("[data-testid=family-tree-bar]")
          .filter((_, e) => [e.dataset.a, e.dataset.b].sort().join() === [abraham, sarah].sort().join())
          .should("have.length", 1);
        // Joseph hangs from the bar of Jacob and Rachel.
        cy.get(`[data-testid=family-tree-line][data-child="${joseph}"]`).should(
          "have.attr",
          "data-parents",
          `${jacob} ${rachel}`,
        );
        // A Character with no kin is not drawn.
        person(paul).should("not.exist");
      },
    );
    cy.get("[data-testid=family-tree-counts]").should("contain", "Characters").and("contain", "1 family");
  });

  it("joins David to Judah by a dotted line, David below, in one family (#352)", () => {
    cy.runCommand("Go to Family tree");
    cy.get("[data-testid=family-tree]").should("be.visible").and("have.attr", "data-families", "1");
    ids("David", "Judah (son of Jacob)").then(([david, judah]) => {
      // David's only tie is his ancestor Judah: he is in the tree all the same.
      person(david).should("have.length", 1);
      cy.get(`[data-testid=family-tree-ancestor-line][data-ancestor="${judah}"][data-descendant="${david}"]`)
        .should("have.length", 1)
        .and("have.attr", "stroke-dasharray");
      // Never a parent: no solid line comes down to him.
      cy.get(`[data-testid=family-tree-line][data-child="${david}"]`).should("not.exist");
      person(judah).invoke("attr", "data-generation").then((g) =>
        person(david).invoke("attr", "data-generation").then((d) => expect(Number(d)).to.be.greaterThan(Number(g))),
      );
      person(judah).should("have.attr", "data-family").then((f) => person(david).should("have.attr", "data-family", f));
    });
    // His Hub offers the tree.
    cy.openDoc("David", { exact: true });
    cy.get("[data-testid=hub-family-tree]").should("be.visible");
  });

  it("opens from the sidebar, and a double-click on a person opens their Hub", () => {
    cy.get("[data-testid=nav-family-tree]").click();
    cy.get("[data-testid=family-tree]").should("be.visible");
    ids("Jacob").then(([jacob]) => person(jacob).dblclick());
    cy.hubTitle("Jacob");
  });

  it("draws an unrelated family as its own tree, side by side", () => {
    cy.bridge("create_document", { docType: "character", title: "Elkanah", fields: { spouses: ["[[Hannah]]"] }, body: "" });
    cy.bridge("create_document", { docType: "character", title: "Hannah", fields: {}, body: "" });
    cy.bridge("create_document", {
      docType: "character",
      title: "Samuel",
      fields: { father: "[[Elkanah]]", mother: "[[Hannah]]" },
      body: "",
    });
    cy.openApp();
    cy.runCommand("Go to Family tree");
    cy.get("[data-testid=family-tree]").should("have.attr", "data-families", "2");
    cy.get("[data-testid=family-tree-person][data-family=0]").then(($a) =>
      cy.get("[data-testid=family-tree-person][data-family=1]").then(($b) => {
        const right = Math.max(...[...$a].map((e) => e.getBoundingClientRect().right));
        const left = Math.min(...[...$b].map((e) => e.getBoundingClientRect().left));
        expect(left).to.be.greaterThan(right);
        expect([...$b].map((e) => e.getAttribute("data-generation")).sort()).to.deep.equal(["0", "0", "1"]);
      }),
    );
  });

  it("pans and zooms, and hides the names far out", () => {
    cy.runCommand("Go to Family tree");
    cy.get("[data-testid=family-tree]").invoke("attr", "data-zoom").then((before) => {
      cy.get("[data-testid=family-tree]").trigger("wheel", { deltaY: -400 });
      cy.get("[data-testid=family-tree]").should("not.have.attr", "data-zoom", before);
    });
    for (let i = 0; i < 8; i++) cy.get("[data-testid=family-tree-zoom-out]").click();
    cy.get("[data-testid=family-tree]").should("have.attr", "data-names", "hidden");
    cy.get("[data-testid=family-tree-name]").should("not.exist");
    cy.get("[data-testid=family-tree-person]").should("have.length.greaterThan", 10);
    cy.get("[data-testid=family-tree-fit]").click();
    cy.get("[data-testid=family-tree]").should("have.attr", "data-names", "shown");
    // A drag moves the drawing and opens no one.
    cy.get("[data-testid=family-tree-person]").first().then(($p) => {
      const x0 = $p[0].getBoundingClientRect().left;
      cy.get("[data-testid=family-tree]")
        .trigger("pointerdown", 20, 20, { pointerId: 1, button: 0, pointerType: "mouse" })
        .trigger("pointermove", 80, 40, { pointerId: 1, pointerType: "mouse" })
        .trigger("pointermove", 140, 60, { pointerId: 1, pointerType: "mouse" })
        .trigger("pointerup", 140, 60, { pointerId: 1, pointerType: "mouse" });
      cy.get("[data-testid=family-tree-person]")
        .first()
        .should(($q) => expect($q[0].getBoundingClientRect().left).to.be.closeTo(x0 + 120, 2));
    });
    cy.get("[data-testid=family-tree]").should("be.visible");
  });

  // #154 opened the Hub on Enter; since #155 Enter opens the card, as a click does.
  it("opens a person's card with Enter after the drawing was dragged", () => {
    cy.runCommand("Go to Family tree");
    cy.get("[data-testid=family-tree]")
      .trigger("pointerdown", 20, 20, { pointerId: 1, button: 0, pointerType: "mouse" })
      .trigger("pointermove", 60, 30, { pointerId: 1, pointerType: "mouse" })
      .trigger("pointermove", 100, 40, { pointerId: 1, pointerType: "mouse" })
      .trigger("pointerup", 100, 40, { pointerId: 1, pointerType: "mouse" });
    // The drag ended no click, and the keyboard is no drag.
    ids("Jacob").then(([jacob]) => {
      person(jacob).focus();
      cy.focused().should("have.attr", "data-id", jacob);
    });
    cy.press(Cypress.Keyboard.Keys.ENTER);
    ids("Jacob").then(([jacob]) => cy.get("[data-testid=family-tree-card]").should("have.attr", "data-id", jacob));
    cy.get("[data-testid=family-tree-card-open]").click();
    cy.hubTitle("Jacob");
  });

  it("brings a person reached by Tab into view", () => {
    cy.runCommand("Go to Family tree");
    // Close in, so that most of the drawing is out of the box.
    for (let i = 0; i < 4; i++) cy.get("[data-testid=family-tree-zoom-in]").click();
    cy.get("[data-testid=family-tree]").then(($c) => {
      const box = $c[0].getBoundingClientRect();
      const inside = (r: DOMRect) =>
        r.left >= box.left - 1 && r.right <= box.right + 1 && r.top >= box.top - 1 && r.bottom <= box.bottom + 1;
      cy.get("[data-testid=family-tree-person]").then(($p) => {
        const all = [...$p];
        const target = all.findIndex((e, i) => i > 0 && !inside(e.getBoundingClientRect()));
        expect(target, "a person out of view").to.be.greaterThan(0);
        const id = all[target].getAttribute("data-id")!;
        cy.wrap(all[target - 1]).focus();
        cy.press(Cypress.Keyboard.Keys.TAB);
        cy.focused().should("have.attr", "data-id", id);
        person(id).should(($q) => {
          const r = $q[0].getBoundingClientRect();
          expect(inside(r), `${id} in view: ${JSON.stringify(r)} / ${JSON.stringify(box)}`).to.equal(true);
        });
      });
    });
  });

  it("skips a cycle and draws the rest", () => {
    cy.bridge("create_document", { docType: "character", title: "Cain", fields: { father: "[[Enoch]]" }, body: "" });
    cy.bridge("create_document", { docType: "character", title: "Enoch", fields: { father: "[[Cain]]" }, body: "" });
    cy.openApp();
    cy.runCommand("Go to Family tree");
    ids("Cain", "Enoch", "Jacob").then(([cain, enoch, jacob]) => {
      person(jacob).should("have.length", 1);
      // The cycle's ties are left out: no line between the two.
      cy.get(`[data-testid=family-tree-line][data-child="${cain}"]`).should("not.exist");
      cy.get(`[data-testid=family-tree-line][data-child="${enoch}"]`).should("not.exist");
    });
  });

  it("shows an empty state with the Tutorial in a Vault where no Character has kin", () => {
    // The engine's answer for such a Vault: no edge, no warning, no Relation.
    cy.intercept("POST", "**/invoke/query", (req) => {
      if (req.body?.query?.kind === "kinship")
        req.reply({ body: { kind: "kinship", value: { edges: [], warnings: [], relations: [] } } });
      else req.continue();
    });
    cy.runCommand("Go to Family tree");
    cy.get("[data-testid=family-tree-empty]").should("be.visible");
    cy.get("[data-testid=family-tree]").should("not.exist");
    cy.get("[data-testid=family-tree-empty-tutorial]").click();
    cy.get("[data-testid=tutorial-body]").should("have.attr", "data-id", "family-tree");
  });
});

// The Family tree focused on one Character (#155): ancestors above,
// descendants below, spouses beside, 3 generations each way by default.
describe("Family tree focused on a Character", () => {
  beforeEach(() => cy.openApp());

  const person = (id: string) => cy.get(`[data-testid=family-tree-person][data-id="${id}"]`);
  const ids = (...titles: string[]) =>
    cy
      .query<{ id: string; title: string }[]>({ kind: "list", docType: "character" })
      .then((docs) => titles.map((t) => docs.find((d) => d.title === t)!.id));
  const drawn = () =>
    cy.get("[data-testid=family-tree-person]").then(($p) => [...$p].map((p) => p.getAttribute("data-id")!));
  const choose = (which: "up" | "down", value: string) => {
    cy.get(`[data-testid=family-tree-${which}]`).click();
    cy.get(`[data-testid=family-tree-${which}-${value}]`).click();
  };

  it("opens from the Hub's button on Jacob's line, 3 up and 3 down", () => {
    cy.openDoc("Jacob", { exact: true });
    cy.get("[data-testid=hub-family-tree]").click();
    ids("Jacob", "Isaac", "Abraham", "Terah", "Joseph", "Leah", "Esau", "Ishmael").then(
      ([jacob, isaac, abraham, terah, joseph, leah, esau, ishmael]) => {
        cy.get("[data-testid=family-tree]")
          .should("have.attr", "data-focus", jacob)
          .and("have.attr", "data-up", "3")
          .and("have.attr", "data-down", "3");
        person(jacob).should("have.attr", "data-focus", "true");
        // Ancestors above, descendants below, spouses beside.
        for (const id of [isaac, abraham, terah, joseph, leah]) person(id).should("have.length", 1);
        person(isaac).invoke("attr", "data-generation").then((g) =>
          person(jacob).should("have.attr", "data-generation", String(Number(g) + 1)),
        );
        person(leah).invoke("attr", "data-generation").then((g) => person(jacob).should("have.attr", "data-generation", g));
        // Not his line: a brother, an uncle.
        person(esau).should("not.exist");
        person(ishmael).should("not.exist");
      },
    );
  });

  it("changes the generations each way, and Everyone returns to the global view", () => {
    cy.openDoc("Jacob", { exact: true });
    cy.get("[data-testid=hub-family-tree]").click();
    ids("Isaac", "Abraham", "Terah", "Joseph").then(([isaac, abraham, terah, joseph]) => {
      choose("up", "1");
      cy.get("[data-testid=family-tree]").should("have.attr", "data-up", "1");
      person(isaac).should("exist");
      person(abraham).should("not.exist");
      choose("down", "1");
      person(joseph).should("exist");
      choose("up", "all");
      cy.get("[data-testid=family-tree]").should("have.attr", "data-up", "all");
      person(terah).should("exist");
      // Generations change the view in place: Back leaves the tree for the Hub.
      cy.runCommand("Back");
      cy.hubTitle("Jacob");
      cy.runCommand("Forward");
      cy.get("[data-testid=family-tree]").should("have.attr", "data-up", "all").and("have.attr", "data-down", "1");
    });
    cy.get("[data-testid=family-tree-everyone]").click();
    cy.get("[data-testid=family-tree]").should("not.have.attr", "data-focus");
    cy.get("[data-testid=family-tree-up]").should("not.exist");
    cy.get("[data-testid=family-tree-counts]").should("contain", "1 family");
  });

  it("counts David's dotted line to Judah as one generation: at Ancestors 1, Judah is drawn (#353)", () => {
    cy.openDoc("David", { exact: true });
    cy.get("[data-testid=hub-family-tree]").click();
    ids("David", "Judah (son of Jacob)", "Jacob").then(([david, judah, jacob]) => {
      cy.get("[data-testid=family-tree]").should("have.attr", "data-focus", david);
      choose("up", "1");
      cy.get("[data-testid=family-tree]").should("have.attr", "data-up", "1");
      person(judah).should("have.length", 1);
      cy.get(`[data-testid=family-tree-ancestor-line][data-ancestor="${judah}"][data-descendant="${david}"]`).should(
        "have.length",
        1,
      );
      // Judah's father is a second generation up.
      person(jacob).should("not.exist");
      choose("up", "2");
      person(jacob).should("have.length", 1);
    });
  });

  it("Show in Family tree focuses on the Character, and Back returns to the previous focus", () => {
    cy.openDoc("Joseph", { exact: true });
    cy.runCommand("Show in Family tree");
    ids("Joseph", "Jacob").then(([joseph, jacob]) => {
      cy.get("[data-testid=family-tree]").should("have.attr", "data-focus", joseph);
      // The card's Focus here moves the focus, a new step of history.
      person(jacob).click();
      cy.get("[data-testid=family-tree-card]").should("have.attr", "data-id", jacob);
      cy.get("[data-testid=family-tree-card-name]").should("have.text", "Jacob");
      cy.get("[data-testid=family-tree-card-focus]").click();
      cy.get("[data-testid=family-tree]").should("have.attr", "data-focus", jacob);
      cy.get("[data-testid=family-tree-card]").should("not.exist");
      cy.runCommand("Back");
      cy.get("[data-testid=family-tree]").should("have.attr", "data-focus", joseph);
    });
  });

  it("offers no Family tree on a Character with no kin, button or Command", () => {
    // First on Jacob, both offered: Kinship has been read, so the absences
    // below are answers, not a query still on its way.
    cy.openDoc("Jacob", { exact: true });
    cy.get("[data-testid=hub-family-tree]").should("be.visible");
    cy.palette(">Show in Family tree");
    cy.get("[data-testid=palette] [cmdk-item]").should("contain.text", "Show in Family tree");
    cy.get("body").type("{esc}");
    cy.get("[data-testid=palette]").should("not.exist");
    cy.openDoc("Paul", { exact: true });
    cy.hubTitle("Paul");
    cy.get("[data-testid=hub-family]").should("be.visible");
    cy.get("[data-testid=hub-family-tree]").should("not.exist");
    // One rule for both: the Command is not offered either.
    cy.palette(">Show in Family tree");
    // No Command matches at all, so the palette has no row to look inside.
    cy.get("[data-testid=palette] [cmdk-empty]").should("be.visible");
    cy.get("[data-testid=palette] [cmdk-item]").should("not.exist");
  });

  it("says why a focused tree is empty when its Character's kin were removed since", () => {
    cy.bridge("create_document", { docType: "character", title: "Shelah", fields: { father: "[[Judah (son of Jacob)]]" }, body: "" });
    cy.openApp();
    cy.openDoc("Shelah", { exact: true });
    cy.get("[data-testid=hub-family-tree]").click();
    cy.get("[data-testid=family-tree]").should("be.visible");
    // Back on the Hub, clear the one tie, and return to the tree as history has it.
    cy.runCommand("Back");
    cy.hubTitle("Shelah");
    cy.get("[data-testid=family-father-clear]").click();
    characterFile("Shelah").should("not.match", /^father:/m);
    cy.get("[data-testid=hub-family-tree]").should("not.exist");
    cy.runCommand("Forward");
    cy.get("[data-testid=family-tree-no-kin]").should("contain", "Shelah");
    cy.get("[data-testid=family-tree-everyone]").click();
    cy.get("[data-testid=family-tree]").should("be.visible");
  });

  it("moves the focus into a card opened by Enter, and back to the person on Escape", () => {
    cy.runCommand("Go to Family tree");
    ids("Jacob").then(([jacob]) => {
      person(jacob).focus();
      cy.press(Cypress.Keyboard.Keys.ENTER);
      cy.get("[data-testid=family-tree-card]").should("have.attr", "data-id", jacob);
      cy.focused().should("have.attr", "data-testid", "family-tree-card-focus");
      cy.press(Cypress.Keyboard.Keys.ESC);
      cy.get("[data-testid=family-tree-card]").should("not.exist");
      cy.focused().should("have.attr", "data-id", jacob);
      // Escape on the person, the card left open, closes it too.
      cy.press(Cypress.Keyboard.Keys.ENTER);
      cy.get("[data-testid=family-tree-card]").should("exist");
      person(jacob).focus();
      cy.press(Cypress.Keyboard.Keys.ESC);
      cy.get("[data-testid=family-tree-card]").should("not.exist");
      // Enter again on the person of a card already open, the focus gone out
      // of it (cy.press takes no Shift, so the focus is moved by hand): the
      // card takes the focus again.
      cy.press(Cypress.Keyboard.Keys.ENTER);
      cy.focused().should("have.attr", "data-testid", "family-tree-card-focus");
      person(jacob).focus();
      cy.get("[data-testid=family-tree-card]").should("have.attr", "data-id", jacob);
      cy.press(Cypress.Keyboard.Keys.ENTER);
      cy.focused().should("have.attr", "data-testid", "family-tree-card-focus");
    });
  });

  it("refocuses with Enter on Focus here, the focus on the new focus's box", () => {
    cy.openDoc("Jacob", { exact: true });
    cy.get("[data-testid=hub-family-tree]").click();
    ids("Joseph").then(([joseph]) => {
      person(joseph).focus();
      cy.press(Cypress.Keyboard.Keys.ENTER);
      cy.focused().should("have.attr", "data-testid", "family-tree-card-focus");
      // Through the browser itself, which clicks a button on Enter: `cy.press`
      // sends no click, and the one `type` sends does not bubble to React.
      for (const type of ["keyDown", "keyUp"])
        cy.then(() =>
          Cypress.automation("remote:debugger:protocol", {
            command: "Input.dispatchKeyEvent",
            params: {
              type,
              key: "Enter",
              code: "Enter",
              windowsVirtualKeyCode: 13,
              ...(type === "keyDown" && { text: "\r" }),
            },
          }),
        );
      cy.get("[data-testid=family-tree]").should("have.attr", "data-focus", joseph);
      cy.get("[data-testid=family-tree-card]").should("not.exist");
      cy.focused().should("have.attr", "data-id", joseph);
    });
  });

  it("opens a card with the name, the Span and the actions; Open Hub opens the Hub", () => {
    cy.runCommand("Go to Family tree");
    ids("Isaac").then(([isaac]) => {
      person(isaac).click();
      cy.get("[data-testid=family-tree-card]").should("have.attr", "data-id", isaac);
      cy.get("[data-testid=family-tree-card-name]").should("have.text", "Isaac");
      // Every demo Character is dated: the Span as written.
      cy.get("[data-testid=family-tree-card-span]").should("contain", "–");
      cy.get("[data-testid=family-tree-card-close]").click();
      cy.get("[data-testid=family-tree-card]").should("not.exist");
      person(isaac).click();
      cy.get("[data-testid=family-tree-card-open]").click();
      cy.hubTitle("Isaac");
    });
  });

  it("draws an undated Character like a dated one, with no Span on the card", () => {
    cy.bridge("create_document", { docType: "character", title: "Shelah", fields: { father: "[[Judah (son of Jacob)]]" }, body: "" });
    cy.openApp();
    cy.runCommand("Go to Family tree");
    ids("Shelah", "Judah (son of Jacob)").then(([shelah, judah]) => {
      person(shelah).should("have.length", 1);
      cy.get(`[data-testid=family-tree-line][data-child="${shelah}"]`).should("have.attr", "data-parents", judah);
      person(shelah).find("rect").invoke("attr", "height").then((h) => person(judah).find("rect").should("have.attr", "height", h));
      person(shelah).click();
      cy.get("[data-testid=family-tree-card-name]").should("have.text", "Shelah");
      cy.get("[data-testid=family-tree-card-span]").should("not.exist");
      cy.get("[data-testid=family-tree-card-focus]").should("be.visible");
    });
  });

  it("opens the card with a tap at phone width", () => {
    cy.viewport(390, 844);
    cy.openDoc("Jacob", { exact: true });
    cy.get("[data-testid=hub-family-tree]").click();
    ids("Joseph").then(([joseph]) => {
      person(joseph).click();
      cy.get("[data-testid=family-tree-card]").should("be.visible").and("have.attr", "data-id", joseph);
      cy.get("[data-testid=family-tree-card]").then(($c) => {
        const r = $c[0].getBoundingClientRect();
        expect(r.left).to.be.at.least(0);
        expect(r.right).to.be.at.most(390);
      });
      cy.get("[data-testid=family-tree-card-focus]").click();
      cy.get("[data-testid=family-tree]").should("have.attr", "data-focus", joseph);
    });
  });

  it("centres the view on the Character chosen in the search box", () => {
    cy.runCommand("Go to Family tree");
    ids("Benjamin").then(([benjamin]) => {
      cy.get("[data-testid=family-tree-search]").type("benj");
      cy.get(`[data-testid=family-tree-search-result][data-id="${benjamin}"]`).click();
      cy.get("[data-testid=family-tree-card]").should("have.attr", "data-id", benjamin);
      cy.get("[data-testid=family-tree]").then(($t) => {
        const box = $t[0].getBoundingClientRect();
        person(benjamin).should(($p) => {
          const r = $p[0].getBoundingClientRect();
          expect(r.left + r.width / 2).to.be.closeTo(box.left + box.width / 2, 2);
          expect(r.top + r.height / 2).to.be.closeTo(box.top + box.height / 2, 2);
        });
      });
      cy.get("[data-testid=family-tree-search]").type("Nobody here");
      cy.get("[data-testid=family-tree-search-none]").should("be.visible");
    });
  });

  it("picks the second search match with ArrowDown and Enter", () => {
    cy.runCommand("Go to Family tree");
    cy.get("[data-testid=family-tree-search]").type("a");
    cy.get("[data-testid=family-tree-search]").should("have.attr", "aria-expanded", "true");
    cy.get("[data-testid=family-tree-search-status]").should("contain", "matches");
    cy.get("[data-testid=family-tree-search-result]")
      .should("have.length.at.least", 2)
      .eq(1)
      .invoke("attr", "data-id")
      .then((second) => {
        cy.press(Cypress.Keyboard.Keys.DOWN);
        cy.press(Cypress.Keyboard.Keys.DOWN);
        cy.get("[data-testid=family-tree-search-result]").eq(1).should("have.attr", "aria-selected", "true");
        cy.get("[data-testid=family-tree-search]").should("have.attr", "aria-activedescendant");
        cy.press(Cypress.Keyboard.Keys.ENTER);
        cy.get("[data-testid=family-tree-card]").should("have.attr", "data-id", second!);
        cy.get("[data-testid=family-tree-search]").should("have.value", "");
      });
  });
});
