// Artifacts around the app (spec #667, ticket #673): the sidebar lists them,
// the Graph draws them in their own colour and its filter hides and shows
// them, the palette's `type:` narrows to them; an Artifact never makes a pin
// on the Map, and until #669 draws no Lane on the Timeline. The demo Vault
// holds a few.
import { drawnIds, mapFitted, mapSettled } from "../support/map";
import { laneOf, subjects } from "../support/timeline";

type Doc = { id: string; title: string; type: string };
const artifacts = () =>
  cy.query<Doc[]>({ kind: "list", docType: null }).then((docs) => docs.filter((d) => d.type === "artifact"));

/** The Graph's node and edge counts, as its badge shows them. */
const counts = () =>
  cy
    .get("[data-testid=graph-counts]")
    .invoke("text")
    .then((text) => text.split("·").map((x) => parseInt(x.trim(), 10)));

describe("Artifacts around the app", () => {
  beforeEach(() => cy.viewport(1280, 800));

  it("the sidebar lists the Artifacts in one group, after the Concepts", () => {
    cy.bridge("create_document", { docType: "artifact", title: "Pilate Stone", fields: { kind: "inscription" } });
    cy.openApp();
    artifacts().then((list) => {
      expect(list.length, "the demo Vault's and the new one").to.be.greaterThan(1);
      cy.get("[data-testid=group-artifact]").should("contain", "Artifacts").and("contain", String(list.length)).click();
      cy.get("[data-testid=group-artifact]")
        .closest("[data-slot=collapsible]")
        .find("[data-testid=doc-item]")
        .should("have.length", list.length)
        .then(($items) => {
          const shown = [...$items].map((el) => el.textContent!.trim());
          expect(shown).to.deep.equal([...shown].sort((a, b) => a.localeCompare(b)));
          expect(shown).to.include("Pilate Stone");
          expect(shown).to.include("Qumran Isaiah Scroll");
        });
      cy.get("[data-testid=group-artifact]")
        .closest("[data-slot=collapsible]")
        .contains("[data-testid=doc-item]", "Pilate Stone")
        .click();
      cy.hubTitle("Pilate Stone");
    });
    // In the sidebar's order: after the Concepts, before the People.
    cy.get("[data-testid^=group-]").then(($g) => {
      const order = [...$g].map((el) => el.dataset.testid);
      expect(order.indexOf("group-artifact")).to.equal(order.indexOf("group-concept") + 1);
    });
  });

  it("the Graph's filter hides the Artifacts and shows them again", () => {
    cy.openApp();
    cy.get("[data-testid=nav-graph]").click();
    cy.get("[data-testid=graph-type-artifact]")
      .should("contain", "Artifacts")
      .and("have.attr", "data-state", "on");
    artifacts().then((list) => {
      counts().then(([nodes]) => {
        expect(nodes).to.be.greaterThan(list.length);
        cy.get("[data-testid=graph-type-artifact]").click().should("have.attr", "data-state", "off");
        counts().should(([n]) => expect(n).to.equal(nodes - list.length));
        cy.get("[data-testid=graph-type-artifact]").click().should("have.attr", "data-state", "on");
        counts().should(([n]) => expect(n).to.equal(nodes));
      });
    });
  });

  it("the palette's type: narrows the search to Artifacts", () => {
    cy.openApp();
    cy.palette("type:artifact Isaiah");
    cy.get("[data-testid=palette-type-artifact]").should("have.attr", "aria-pressed", "true").and("contain", "Artifacts");
    // Not the Book of Isaiah, nor the Notes on it: the Qumran Scroll alone.
    cy.get("[data-testid=palette-doc-name]").should("have.length", 1).and("have.text", "Qumran Isaiah Scroll");
  });

  it("makes no pin on the Map, even found at a Place and written with a position", () => {
    cy.bridge("create_document", {
      docType: "artifact",
      title: "Siloam Inscription",
      fields: { kind: "inscription", found_at: "[[Jerusalem]]", made_at: "[[Jerusalem]]", lat: 31.77, lon: 35.23 },
    });
    cy.openApp();
    cy.runCommand("Go to Map");
    mapFitted();
    mapSettled();
    cy.query<Doc[]>({ kind: "list", docType: "place" }).then((places) => {
      const placeIds = new Set(places.map((p) => p.id));
      cy.docByTitle("Jerusalem").then((j) => drawnIds().should("include", j.id));
      drawnIds().then((ids) => {
        expect(ids.length).to.be.greaterThan(0);
        for (const id of ids) expect(placeIds.has(id), `${id} is a Place`).to.equal(true);
      });
      cy.docByTitle("Siloam Inscription").then((a) => drawnIds().should("not.include", a.id));
    });
  });

  it("draws no Lane for an Artifact on the Timeline, beside a Person of the same years", () => {
    cy.bridge("create_document", { docType: "artifact", title: "Ketef Hinnom scrolls", fields: { made: "c. 600 BCE" } });
    cy.bridge("create_document", { docType: "character", title: "Baruch", fields: { born: "c. 630 BCE", died: "c. 570 BCE" } });
    cy.openApp();
    cy.get("[data-testid=nav-timeline]").click();
    cy.docByTitle("Baruch").then((b) => cy.get(laneOf(b.id)).should("exist"));
    cy.docByTitle("Ketef Hinnom scrolls").then((a) => cy.get(laneOf(a.id)).should("not.exist"));
    cy.get(subjects("artifact")).should("not.exist");
    cy.get("[data-testid=tl-search]").type("Ketef");
    cy.get("[data-testid=tl-search-option]").should("not.exist");
  });
});
