// The Timeline's packed rows (spec #384, ADR 0031): the dated Subjects share
// rows in sections by kind, each named on its row, with no margin of names;
// Hide is in the picked Lane, and Filter lists what is hidden.
import {
  laneOf,
  pickByName,
  pickLane,
  PLOT_LEFT,
  plot,
  subjects,
} from "../support/timeline";

const KINDS = ["character", "place", "journey", "concept"];

/** The rows shown, each as the ids of every Subject it holds, drawn or off screen. */
const rowsShown = () =>
  cy
    .get("[data-testid=tl-row]")
    .then(($rows) => [...$rows].map((r) => r.getAttribute("data-subjects")).sort());

/** One section, by kind, and its title. */
const section = (kind: string) => `[data-testid=tl-section][data-kind=${kind}]`;
const titleOf = (kind: string) => `${section(kind)} [data-testid=tl-section-title]`;

describe("Timeline rows", () => {
  beforeEach(() => {
    cy.openApp();
    cy.get("[data-testid=nav-timeline]").click();
    cy.get(subjects()).should("have.length.greaterThan", 1);
  });
  // The folded sections are a Device setting, which outlives a test.
  afterEach(() => {
    cy.bridge("set_timeline_folded_sections", { kinds: [] });
  });

  it("draws the Subjects in packed rows, in titled sections by kind, every one named", () => {
    cy.get("[data-testid=tl-section]").then(($s) => {
      const kinds = [...$s].map((s) => s.getAttribute("data-kind"));
      // In kind order, each once: a kind with nothing to show has none.
      expect(kinds, "sections in kind order").to.deep.equal(
        KINDS.filter((k) => kinds.includes(k)),
      );
      expect(kinds).to.include("character");
    });
    cy.get(
      "[data-testid=tl-section][data-kind=character] [data-testid=tl-section-title]",
    ).should("have.text", "Characters");
    // The names' margin is gone: no hide button beside a name.
    cy.get("[data-testid=tl-lane-hide]").should("not.exist");
    cy.get("[data-testid=tl-subject]").each(($s) => {
      expect(
        $s.find("[data-testid=tl-subject-name]").text().trim(),
        "named",
      ).not.to.equal("");
      expect($s.find("[data-testid=tl-mark]"), "one mark").to.have.length(1);
    });
    // Some row is shared, and no two Subjects in a row overlap, bars or names.
    cy.get("[data-testid=tl-row]").then(($rows) => {
      const shared = [...$rows].filter(
        (r) => r.querySelectorAll("[data-testid=tl-subject]").length > 1,
      );
      expect(
        shared.length,
        "rows shared by several Subjects",
      ).to.be.greaterThan(0);
      for (const r of shared) {
        const boxes = [...r.querySelectorAll("[data-testid=tl-subject]")]
          .map((s) => s.getBoundingClientRect())
          .sort((a, b) => a.left - b.left);
        for (let i = 1; i < boxes.length; i++)
          expect(boxes[i].left, "apart in their row").to.be.gte(
            boxes[i - 1].right,
          );
      }
    });
  });

  it("keeps every row while moving through the years", () => {
    cy.get("[data-testid=tl-zoom-in]").click();
    cy.get("[data-testid=tl-filter]").click();
    cy.get("[data-testid=tl-in-view]").uncheck();
    cy.get("body").type("{esc}");
    cy.get(plot).then(($svg) => {
      const from = $svg.attr("data-from");
      rowsShown().then((before) => {
        cy.get("[data-testid=timeline]").focus().type("{rightarrow}{rightarrow}");
        cy.get(plot).should("not.have.attr", "data-from", from);
        rowsShown().should("deep.equal", before);
      });
    });
  });

  it("leaves out the rows with nothing on screen, moving none, and brings them back when off", () => {
    // Zoomed in, so much of the Vault is off screen; the rows are packed at
    // this zoom whether the cull is on or off.
    cy.get("[data-testid=tl-zoom-in]").click().click().click();
    cy.get("[data-testid=tl-filter]").click();
    cy.get("[data-testid=tl-in-view]").should("be.checked");
    rowsShown().then((culled) => {
      cy.get("[data-testid=tl-in-view]").uncheck();
      cy.get("[data-testid=tl-row]").should("have.length.greaterThan", culled.length);
      // What stayed is whole rows of the same packing: no Subject moved.
      rowsShown().then((full) => {
        for (const r of culled) expect(full, "the same row").to.include(r);
      });
      cy.get("[data-testid=tl-in-view]").check();
      rowsShown().should("deep.equal", culled);
    });
  });

  it("keeps the name of a bar begun left of the screen in sight at the edge", () => {
    cy.docByTitle("David").then((david) => {
      pickByName(david.id);
      cy.get("[data-testid=tl-pick-zoom]").click();
      cy.get("[data-testid=tl-zoom-in]").click().click();
      cy.get(`${laneOf(david.id)} [data-testid=tl-mark] rect`).should(($r) => {
        const svg = ($r[0] as unknown as SVGGraphicsElement).ownerSVGElement!.getBoundingClientRect();
        expect(
          $r[0].getBoundingClientRect().left,
          "bar starts left of the plot",
        ).to.be.lessThan(svg.left + PLOT_LEFT);
      });
      cy.get(`${laneOf(david.id)} [data-testid=tl-subject-name]`).should(
        ($n) => {
          const svg = (
            $n[0] as unknown as SVGGraphicsElement
          ).ownerSVGElement!.getBoundingClientRect();
          expect($n[0].getBoundingClientRect().left, "name in sight").to.be.gte(
            svg.left + PLOT_LEFT,
          );
        },
      );
    });
  });

  it("hides a Subject from its picked Lane, and Filter lists it with Show and Show all", () => {
    cy.docByTitle("David").then((david) => {
      pickByName(david.id);
      cy.get(`${pickLane} [data-testid=tl-pick-hide]`).click();
      cy.get(laneOf(david.id)).should("not.exist");
      cy.get(pickLane).should("not.exist");
      // The focus goes back to the Timeline, never to nowhere.
      cy.get("[data-testid=timeline]").should("have.focus");
      cy.get("[data-testid=tl-filter]").click();
      cy.get(`[data-testid=tl-hidden-lane][data-id=${david.id}]`)
        .find("[data-testid=tl-hidden-show]")
        .click();
      cy.get(laneOf(david.id)).should("exist");
      cy.get("body").type("{esc}");
      pickByName(david.id);
      cy.get(`${pickLane} [data-testid=tl-pick-hide]`).click();
      cy.get(laneOf(david.id)).should("not.exist");
      cy.get("[data-testid=tl-filter]").click();
      cy.get("[data-testid=tl-hidden-show-all]").click();
      cy.get(laneOf(david.id)).should("exist");
    });
  });

  it("folds a section to its title with its count from the title's button, keeps the focus there, and remembers it", () => {
    cy.get(`${section("character")} [data-testid=tl-row]`).then(($rows) => {
      // Every Character the filters leave, in rows on screen or not.
      const count = [...$rows]
        .map((r) => r.getAttribute("data-subjects")!.split(" ").length)
        .reduce((a, b) => a + b, 0);
      cy.get(titleOf("character"))
        .should("match", "button")
        .and("have.attr", "aria-expanded", "true")
        .click();
      cy.get(titleOf("character"))
        .should("have.text", `Characters · ${count}`)
        .and("have.attr", "aria-expanded", "false")
        .and("have.focus");
      cy.get(`${section("character")} [data-testid=tl-row]`).should("not.exist");
      cy.get(`${section("character")} [data-testid=tl-subject]`).should("not.exist");
      // The other sections stay open.
      cy.get("[data-testid=tl-row]").should("have.length.greaterThan", 0);
      cy.bridge<{ timeline_folded_sections?: string[] }>("get_settings")
        .its("timeline_folded_sections")
        .should("deep.equal", ["character"]);
      // Still folded after a reload.
      cy.reload();
      cy.get("[data-testid=nav-timeline]").click();
      cy.get(titleOf("character")).should("have.text", `Characters · ${count}`);
      cy.get(`${section("character")} [data-testid=tl-row]`).should("not.exist");
      // And open again from the same button, the focus still on it.
      cy.get(titleOf("character")).click();
      cy.get(titleOf("character"))
        .should("have.text", "Characters")
        .and("have.attr", "aria-expanded", "true")
        .and("have.focus");
      cy.get(`${section("character")} [data-testid=tl-row]`).should("have.length", $rows.length);
      cy.bridge<{ timeline_folded_sections?: string[] }>("get_settings")
        .its("timeline_folded_sections")
        .should("deep.equal", []);
    });
  });

  it("shows every section's title with all of them folded, and no empty message", () => {
    // Without the Events Lane, the folded titles are all there is.
    cy.get("[data-testid=tl-filter]").click();
    cy.get("[data-testid=tl-filter-kinds] [data-value=event]").click();
    cy.get("body").type("{esc}");
    cy.get("[data-testid=tl-lane][data-lane=events]").should("not.exist");
    cy.get("[data-testid=tl-section]").then(($s) => {
      const kinds = [...$s].map((s) => s.getAttribute("data-kind")!);
      for (const k of kinds) cy.get(titleOf(k)).click();
      cy.get("[data-testid=tl-row]").should("not.exist");
      cy.get("[data-testid=tl-section-title]").should("have.length", kinds.length);
      for (const k of kinds) cy.get(titleOf(k)).should("contain.text", " · ").and("be.visible");
      cy.get("[data-testid=tl-empty]").should("not.exist");
    });
    // The Events back, as the next test expects them.
    cy.get("[data-testid=tl-filter]").click();
    cy.get("[data-testid=tl-filter-kinds] [data-value=event]").click();
    cy.get("body").type("{esc}");
    cy.get("[data-testid=tl-lane][data-lane=events]").should("exist");
  });
});
