// Artifacts around the app (spec #667, ticket #673): the sidebar lists them,
// the Graph draws them in their own colour and its filter hides and shows
// them, the palette's `type:` narrows to them; an Artifact never makes a pin
// on the Map. On the Timeline (spec #669, ticket #679) they have their own
// section, below the others, which folds and hides under Kinds: Made is drawn
// and Found, being text, is not. The demo Vault holds a few.
import { drawnIds, mapFitted, mapSettled } from "../support/map";
import { laneOf, pickByName, pickLane, pressEscape, subjects } from "../support/timeline";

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

  it("the sidebar lists the Artifacts in one group, after the Concepts, grouped by kind", () => {
    cy.bridge("create_document", { docType: "artifact", title: "Pilate Stone", fields: { kind: "inscription" } });
    cy.bridge("create_document", { docType: "artifact", title: "Widow's Mite", fields: { kind: "Coin" } });
    cy.bridge("create_document", { docType: "artifact", title: "Gezer Calendar", fields: { kind: "" } });
    cy.bridge("create_document", { docType: "artifact", title: "Lachish Ostracon", fields: { kind: "ostracon" } });
    cy.openApp();
    artifacts().then((list) => {
      expect(list.length, "the demo Vault's and the new ones").to.be.greaterThan(4);
      cy.get("[data-testid=group-artifact]").should("contain", "Artifacts").and("contain", String(list.length)).click();
    });
    const group = () => cy.get("[data-testid=group-artifact]").closest("[data-slot=collapsible]");
    // One group per kind in use, in the picker's order, then those without a
    // kind (another word among them); Object is in no use, so it has none.
    group()
      .find("[data-testid=artifact-kind-group]")
      .then(($f) => {
        expect([...$f].map((el) => el.dataset.kind)).to.deep.equal(["manuscript", "inscription", "seal", "coin", "none"]);
        expect([...$f].map((el) => el.textContent!.trim())).to.deep.equal([
          "Manuscripts",
          "Inscriptions",
          "Seals",
          "Coins",
          "Without a kind",
        ]);
      });
    // Folded at first, with each group's count beside it.
    group().find("[data-testid=doc-item]").should("not.exist");
    const kindGroup = (kind: string) => group().find(`[data-testid=artifact-kind-group][data-kind=${kind}]`);
    kindGroup("manuscript").should("have.attr", "aria-expanded", "false").parent().should("contain", "3");
    kindGroup("none").parent().should("contain", "2");
    kindGroup("manuscript").click().should("have.attr", "aria-expanded", "true");
    kindGroup("manuscript")
      .parent()
      .find("[data-testid=doc-item]")
      .then(($items) => {
        expect([...$items].map((el) => el.textContent!.trim())).to.deep.equal([
          "Codex Sinaiticus",
          "Qumran Isaiah Scroll",
          "Rylands Papyrus P52",
        ]);
      });
    kindGroup("none").click();
    kindGroup("none")
      .parent()
      .find("[data-testid=doc-item]")
      .then(($items) => {
        expect([...$items].map((el) => el.textContent!.trim())).to.deep.equal(["Gezer Calendar", "Lachish Ostracon"]);
      });
    kindGroup("inscription").click();
    kindGroup("inscription").parent().contains("[data-testid=doc-item]", "Pilate Stone").click();
    cy.hubTitle("Pilate Stone");
    // In the sidebar's order: after the Concepts, before the People.
    cy.get("[data-testid^=group-]").then(($g) => {
      const order = [...$g].map((el) => el.dataset.testid);
      expect(order.indexOf("group-artifact")).to.equal(order.indexOf("group-concept") + 1);
    });
  });

  it("the sidebar's groups of Artifacts are in French too, and unfold to the Artifact opened", () => {
    cy.bridge("create_document", { docType: "artifact", title: "Gezer Calendar", fields: { kind: "" } });
    cy.bridge("set_language", { lang: "fr" });
    cy.openApp();
    cy.get("[data-testid=group-artifact]").click();
    cy.get("[data-testid=artifact-kind-group]").then(($f) => {
      expect([...$f].map((el) => el.textContent!.trim())).to.deep.equal([
        "Manuscrits",
        "Inscriptions",
        "Sceaux",
        "Sans genre",
      ]);
    });
    cy.openDoc("Qumran Isaiah Scroll");
    cy.get("[data-testid=artifact-kind-group][data-kind=manuscript]").should("have.attr", "aria-expanded", "true");
    cy.get("[data-testid=artifact-kind-group][data-kind=seal]").should("have.attr", "aria-expanded", "false");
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

  describe("on the Timeline", () => {
    const section = (kind: string) => `[data-testid=tl-section][data-kind=${kind}]`;
    const title = `${section("artifact")} [data-testid=tl-section-title]`;
    // The kinds and the folded sections are Device settings, which outlive a test.
    afterEach(() => cy.resetTimelineFilters());

    it("draws an Artifact's Made and a Date the user added in their own section, below the others, and not its Found", () => {
      cy.bridge("set_property_type", { name: "restored", propType: "date" });
      cy.bridge("create_document", {
        docType: "artifact",
        title: "Ketef Hinnom scrolls",
        fields: { made: "c. 600 BCE", found: "1979 CE", restored: "c. 200 BCE" },
      });
      cy.bridge("create_document", { docType: "translation", title: "Old Latin", fields: { start: "c. 150 CE" } });
      cy.openApp();
      cy.get("[data-testid=nav-timeline]").click();
      cy.get(section("artifact")).should("exist");
      cy.get("[data-testid=tl-section]").then(($s) => {
        const kinds = [...$s].map((s) => s.getAttribute("data-kind"));
        expect(kinds.slice(-2), "the Artifacts below every other section").to.deep.equal(["translation", "artifact"]);
      });
      cy.get(title).should("have.text", "Artifacts");
      cy.docByTitle("Ketef Hinnom scrolls").then((a) => {
        // Its row draws its earliest Date alone, as any Subject's but a Person's.
        cy.get(`${section("artifact")} ${laneOf(a.id)} [data-testid=tl-mark][data-mark$=":made"]`).should("exist");
        // Its Lane, once picked, draws every Date it has: Made and the user's own, never Found.
        pickByName(a.id);
        cy.get(`${pickLane} [data-testid=tl-pick-mark][data-mark$=":made"]`).should("exist");
        cy.get(`${pickLane} [data-testid=tl-pick-mark][data-mark$=":restored"]`).should("exist");
        cy.get(`${pickLane} [data-testid=tl-pick-mark][data-mark$=":found"]`).should("not.exist");
        pressEscape();
      });
      // The Timeline's search finds it, as any Subject it draws.
      cy.get("[data-testid=tl-search]").type("Ketef");
      cy.get("[data-testid=tl-search-option]").should("contain", "Ketef Hinnom scrolls");
    });

    it("folds the Artifacts section to its title with its count, and hides it under Kinds", () => {
      cy.openApp();
      cy.get("[data-testid=nav-timeline]").click();
      cy.get(`${section("artifact")} [data-testid=tl-subject]`).then(($s) => {
        cy.get(title).should("have.attr", "aria-expanded", "true").click();
        cy.get(title)
          .should("have.text", `Artifacts · ${$s.length}`)
          .and("have.attr", "aria-expanded", "false")
          .and("have.focus");
        cy.get(`${section("artifact")} [data-testid=tl-subject]`).should("not.exist");
        cy.get(title).click().should("have.attr", "aria-expanded", "true");
      });
      cy.get("[data-testid=tl-kinds]").click();
      cy.get("[data-testid=tl-filter-kinds] [data-value=artifact]").should("contain", "Artifacts").click();
      cy.get(section("artifact")).should("not.exist");
      cy.get(subjects("character")).should("have.length.greaterThan", 0);
      cy.get("[data-testid=tl-filter-kinds] [data-value=artifact]").click();
      cy.get(section("artifact")).should("exist");
    });
  });
});
