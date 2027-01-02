// The Translations around the app (spec #685, ticket #691): their group in
// the sidebar, and their own section on the Timeline, below the others, which
// folds and can be hidden under Kinds.
import { fitAll, laneOf, ownMark } from "../support/timeline";

type Doc = { id: string; title: string };

const group = "[data-testid=group-translation]";
const section = "[data-testid=tl-section][data-kind=translation]";
const title = `${section} [data-testid=tl-section-title]`;
const OTHERS = ["character", "place", "journey", "concept"];

describe("The sidebar's Translations group", () => {
  beforeEach(() => {
    cy.bridge("create_document", { docType: "translation", title: "Vulgate", fields: { language: "Latin" } });
    cy.bridge("create_document", { docType: "translation", title: "Septuagint", fields: { language: "Greek" } });
    cy.openApp();
  });

  it("lists the Translations under their own group, with their count, and opens one", () => {
    cy.get(group).should("contain", "Translations").and("contain", "2").click();
    cy.get(group)
      .closest("[data-sidebar=group]")
      .find("[data-testid=doc-item]")
      .should("have.length", 2)
      .and("contain", "Vulgate")
      .and("contain", "Septuagint");
    cy.get(group).closest("[data-sidebar=group]").find("[data-testid=doc-item]").contains("Vulgate").click();
    cy.hubTitle("Vulgate");
  });

  it("comes after the Events group", () => {
    cy.get("[data-testid^=group-]").then(($g) => {
      const ids = [...$g].map((g) => g.getAttribute("data-testid"));
      expect(ids.indexOf("group-translation"), "after Events").to.equal(ids.indexOf("group-event") + 1);
    });
  });
});

describe("The Timeline's Translations section", () => {
  beforeEach(() => {
    cy.bridge("create_document", { docType: "translation", title: "Vulgate", fields: { start: "382 CE", end: "405 CE" } });
    cy.bridge("create_document", { docType: "translation", title: "Septuagint", fields: { start: "250–150 BCE" } });
    cy.bridge("create_document", { docType: "translation", title: "Undated", fields: {} });
    // The other kinds folded, so the Translations' rows are in sight.
    cy.bridge("set_timeline_folded_sections", { kinds: OTHERS });
    cy.openApp();
    cy.get("[data-testid=nav-timeline]").click();
    cy.get(section).should("exist");
  });
  // The folded sections and the kinds are Device settings, which outlive a test.
  afterEach(() => {
    cy.bridge("set_timeline_folded_sections", { kinds: [] });
    cy.resetTimelineFilters();
  });

  it("sits below every other section, titled Translations, holding each dated Translation and no undated one", () => {
    cy.get("[data-testid=tl-section]").last().should("have.attr", "data-kind", "translation");
    cy.get(title).should("have.text", "Translations");
    // Every Subject its rows hold, drawn or off screen.
    const held = () =>
      cy.get(`${section} [data-testid=tl-row]`).then(($rows) =>
        [...$rows].flatMap((r) => r.getAttribute("data-subjects")!.split(" ")),
      );
    cy.docByTitle<Doc>("Vulgate").then((vulgate) => {
      cy.docByTitle<Doc>("Septuagint").then((septuagint) => {
        held().should("have.members", [vulgate.id, septuagint.id]);
        // A start that is a range draws as one (spec #657); a start and an end, as a bar.
        fitAll();
        cy.get(ownMark(septuagint.id)).should("have.attr", "data-range", "true");
        cy.get(ownMark(vulgate.id)).should("not.have.attr", "data-range");
        cy.get(ownMark(vulgate.id)).find("circle").should("not.exist");
      });
    });
  });

  it("folds to its title with its count, the focus kept on it", () => {
    cy.get(title).should("have.attr", "aria-expanded", "true").click();
    cy.get(title).should("have.text", "Translations · 2").and("have.attr", "aria-expanded", "false").and("have.focus");
    cy.get(`${section} [data-testid=tl-subject]`).should("not.exist");
    cy.bridge<{ timeline_folded_sections?: string[] }>("get_settings")
      .its("timeline_folded_sections")
      .should("deep.equal", [...OTHERS, "translation"]);
  });

  it("is hidden when Translations are turned off under Kinds, and back when turned on", () => {
    cy.get("[data-testid=tl-kinds]").click();
    cy.get("[data-testid=tl-filter-kinds] [data-value=translation]")
      .should("contain", "Translations")
      .click();
    cy.closePopover();
    cy.get(section).should("not.exist");
    cy.get("[data-testid=tl-filter-row] [data-entry='kind:translation']").should("contain", "Translations hidden");
    cy.get("[data-testid=tl-kinds]").click();
    cy.get("[data-testid=tl-filter-kinds] [data-value=translation]").click();
    cy.closePopover();
    cy.get(section).should("exist");
  });
});
