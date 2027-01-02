// Carries (spec #688, ticket #699): on an Artifact's page, the Translations
// it carries, added with a Translation picker and removed, a link to no page
// shown as a tie section shows one; on a Translation's page, the Artifacts
// that carry it, oldest first, or a few words when none does; those Artifacts
// are not listed again among its backlinks. On the demo vault's Septuagint,
// carried by its Codex Sinaiticus, beside the Artifacts each test writes.
import { writtenMatches } from "../support/vault";

const carries = "[data-testid=hub-artifact-carries]";
const row = `${carries} [data-testid=hub-artifact-carries-row]`;
const remove = `${carries} [data-testid=hub-artifact-carries-remove]`;
const add = `${carries} [data-testid=hub-artifact-carries-add]`;
const picker = "[data-testid=carries-picker-input]";
const carriedBy = "[data-testid=translation-carried-by]";
const carriedByRow = `${carriedBy} [data-testid=translation-carried-by-row]`;
const carriedByEmpty = `${carriedBy} [data-testid=translation-carried-by-empty]`;

const artifact = (title: string, fields: Record<string, unknown> = {}) =>
  cy.bridge("create_document", { docType: "artifact", title, fields });

function open(title: string) {
  cy.openApp();
  cy.openDoc(title);
  cy.hubTitle(title);
}

describe("Carries", () => {
  beforeEach(() => cy.viewport(1280, 800));

  it("offers Add on an Artifact that carries nothing, and adds a Translation, the focus on it", () => {
    artifact("Codex Alexandrinus");
    open("Codex Alexandrinus");
    cy.get(row).should("not.exist");
    cy.get(add).should("be.visible").and("contain", "Add Translation");
    // Its own section holds it: Properties does not offer it again.
    cy.get("[data-testid=hub-properties] [data-testid=property-carries]").should("not.exist");
    cy.get(add).click();
    cy.get(picker).should("have.focus").type("Septua");
    cy.get("[data-testid=picker-option]").contains("Septuagint").click();
    cy.get(row).should("have.length", 1).and("contain", "Septuagint");
    cy.get(`${row} [data-focus-entry="[[Septuagint]]"]`).first().should("have.focus");
    // An ordinary list of links, stored once, on the Artifact.
    writtenMatches("Codex Alexandrinus", /^carries:[\s\S]*\[\[Septuagint\]\]/m);
    writtenMatches("Septuagint", /Codex Alexandrinus/, { not: true });
    // A Translation already carried is not offered again.
    cy.get(add).click();
    cy.get(picker).type("Septua");
    cy.get("[data-testid=picker-option]").should("not.exist");
  });

  it("removes a Translation, the focus going to the next ×, then to Add", () => {
    artifact("Codex Alexandrinus", { carries: ["[[Septuagint]]", "[[Vulgate]]"] });
    open("Codex Alexandrinus");
    cy.get(row).should("have.length", 2);
    cy.get(remove).first().click();
    cy.get(row).should("have.length", 1).and("contain", "Vulgate");
    cy.get(remove).first().should("have.focus");
    writtenMatches("Codex Alexandrinus", /Septuagint/, { not: true });
    cy.get(remove).first().click();
    cy.get(row).should("not.exist");
    cy.get(add).should("have.focus");
    writtenMatches("Codex Alexandrinus", /Vulgate/, { not: true });
  });

  it("shows a link to no page as written, and one to a page that is not a Translation", () => {
    artifact("Codex Alexandrinus", { carries: ["[[Septuagint]]", "[[Old Latin]]", "[[Egypt]]"] });
    open("Codex Alexandrinus");
    cy.get(row).should("have.length", 3);
    cy.get(row).eq(0).should("contain", "Septuagint").and("not.have.attr", "data-problem");
    cy.get(row).eq(1).should("contain", "[[Old Latin]]").and("have.attr", "data-problem", "no_page");
    cy.get(row).eq(2).should("contain", "[[Egypt]]").and("have.attr", "data-problem", "wrong_type");
    cy.get(row).eq(2).should("contain", "Not a Translation");
  });

  it("lists on a Translation's page the Artifacts that carry it, oldest first, each opening its page", () => {
    artifact("Codex Alexandrinus", { made: "c. 420 CE", carries: ["[[Septuagint]]"] });
    artifact("Chester Beatty Papyri", { made: "c. 200 CE", carries: ["[[Septuagint]]"] });
    open("Septuagint");
    cy.get(carriedByEmpty).should("not.exist");
    cy.get(carriedByRow).then(($r) => {
      expect([...$r].map((el) => el.textContent!.trim())).to.deep.equal([
        "Chester Beatty Papyri",
        "Codex Sinaiticus",
        "Codex Alexandrinus",
      ]);
    });
    cy.get(carriedByRow).contains("Codex Alexandrinus").click();
    cy.hubTitle("Codex Alexandrinus");
  });

  it("says in a few words that no Artifact carries a Translation", () => {
    open("Vulgate");
    cy.get(carriedByRow).should("not.exist");
    cy.get(carriedByEmpty).should("be.visible").and("have.text", "No Artifact carries it yet.");
  });

  it("does not list again among a Translation's backlinks the Artifacts that carry it", () => {
    artifact("Codex Alexandrinus", { carries: ["[[Vulgate]]"] });
    cy.bridge("create_document", { docType: "note", title: "Reading the Vulgate", body: "On the [[Vulgate]].\n" });
    open("Vulgate");
    cy.get(carriedByRow).should("contain", "Codex Alexandrinus");
    cy.get("[data-testid=backlinks] [data-testid=backlink-row]").should("contain", "Reading the Vulgate");
    cy.get("[data-testid=backlinks]").should("not.contain", "Codex Alexandrinus");
  });
});
