// Back and Forward on every whole-pane view (spec #580, ticket #603): the
// shared view header carries the same buttons as a document's page. Back goes
// back in the Pane it is in, as Alt+← does there; on a phone only Back shows.
import { VIEW_KINDS } from "../../src/lib/views";
import { en } from "../../src/i18n/en";

const pane = (i: 0 | 1) => `[data-testid=pane][data-pane=${i}]`;

describe("Back and Forward on a view", () => {
  beforeEach(() => cy.openApp());

  it("shows Back and Forward on each of the nine views, disabled with nothing to go to", () => {
    // Home, the first view of the visit: nothing behind it, nothing ahead.
    cy.get("[data-testid=view-back]").should("be.visible").and("be.disabled");
    cy.get("[data-testid=view-forward]").should("be.visible").and("be.disabled");
    for (const kind of VIEW_KINDS.filter((k) => k !== "home")) {
      cy.get(`[data-testid=nav-${kind}]`).click();
      cy.get(`${pane(0)} [data-testid=view-back]`).should("be.visible").and("not.be.disabled");
      cy.get(`${pane(0)} [data-testid=view-forward]`).should("be.visible").and("be.disabled");
    }
  });

  it("goes back from a view and forward again", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.get("[data-testid=timeline]").should("exist");
    cy.get("[data-testid=view-back]").should("have.attr", "aria-label", en.back).click();
    cy.get("[data-testid=home-recent]").should("exist");
    cy.get("[data-testid=view-back]").should("be.disabled");
    cy.get("[data-testid=view-forward]").should("have.attr", "aria-label", en.forward).click();
    cy.get("[data-testid=timeline]").should("exist");
    cy.get("[data-testid=view-forward]").should("be.disabled");
  });

  it("pressed from the keyboard, Back and Forward keep the focus on the new view's buttons", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.get("[data-testid=timeline]").should("exist");
    cy.get("[data-testid=nav-map]").click();
    cy.get("[data-testid=map]").should("exist");
    // Map → Timeline: the Timeline draws its own header, and its Back takes the focus.
    cy.get(`${pane(0)} [data-testid=view-back]`).focus();
    cy.press(Cypress.Keyboard.Keys.SPACE);
    cy.get("[data-testid=timeline]").should("exist");
    cy.get(`${pane(0)} [data-testid=view-back]`).should("have.focus");
    // Back to the first entry: Back turns disabled, so Forward takes the focus.
    cy.press(Cypress.Keyboard.Keys.SPACE);
    cy.get("[data-testid=home-recent]").should("exist");
    cy.get(`${pane(0)} [data-testid=view-back]`).should("be.disabled");
    cy.get(`${pane(0)} [data-testid=view-forward]`).should("have.focus");
    // Forward to the Timeline: its Forward is enabled and keeps the focus.
    cy.press(Cypress.Keyboard.Keys.SPACE);
    cy.get("[data-testid=timeline]").should("exist");
    cy.get(`${pane(0)} [data-testid=view-forward]`).should("have.focus");
  });

  it("from a Source's page to the Map, Back shows the Source's page again", () => {
    cy.openDoc("Insight on the Scriptures");
    cy.hubTitle("Insight on the Scriptures");
    cy.get("[data-testid=nav-map]").click();
    cy.get("[data-testid=map]").should("exist");
    cy.get("[data-testid=view-back]").click();
    cy.hubTitle("Insight on the Scriptures");
    cy.get("[data-testid=map]").should("not.exist");
  });

  it("goes back in the Pane its button is in, not in the last-used one", () => {
    cy.openDoc("Bethlehem");
    cy.hubTitle("Bethlehem");
    cy.get(`${pane(0)} [data-testid=pane-open-other]`).click();
    cy.get("[data-testid=panes]").should("have.attr", "data-count", "2");
    // The right Pane goes to the Map, then the left one to the Timeline.
    cy.get(pane(1)).should("have.attr", "data-last-used", "true");
    cy.get("[data-testid=nav-map]").click();
    cy.get(`${pane(1)} [data-testid=map]`).should("exist");
    cy.get(`${pane(0)} [data-testid=hub-header]`).click();
    cy.get(pane(0)).should("have.attr", "data-last-used", "true");
    cy.get("[data-testid=nav-timeline]").click();
    cy.get(`${pane(0)} [data-testid=timeline]`).should("exist");
    // Back on the Map, in the Pane not used last: that Pane goes back.
    cy.get(`${pane(1)} [data-testid=view-back]`).click();
    cy.get(pane(1)).within(() => cy.hubTitle("Bethlehem"));
    cy.get(`${pane(0)} [data-testid=timeline]`).should("exist");
  });

  it("on a phone shows Back without Forward, and leaves out the view's icon", () => {
    cy.viewport(390, 844);
    cy.get("[data-sidebar=trigger]").first().click();
    cy.get("[data-testid=nav-map]").click();
    cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
    cy.get("[data-testid=view-back]").should("be.visible").and("not.be.disabled");
    cy.get("[data-testid=view-forward]").should("not.exist");
    cy.get("[data-testid=view-icon]").should("not.exist");
    cy.get("[data-testid=view-back]").click();
    cy.get("[data-testid=home-recent]").should("exist");
  });

  it("names the Timeline's curved arrow Undo zoom or move, apart from the page's Back", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.get("[data-testid=tl-undo]").should("have.attr", "aria-label", "Undo zoom or move").and("be.disabled");
    cy.get("[data-testid=tl-zoom-in]").click();
    cy.get("[data-testid=tl-undo]").click();
    cy.get("[data-testid=tl-undo]").should("be.disabled");
    // Undoing a zoom stays on the Timeline; the page's Back still leads home.
    cy.get("[data-testid=timeline]").should("exist");
    cy.get("[data-testid=view-back]").should("not.be.disabled");
    cy.get("[data-testid=timeline]").closest("[data-testid=pane]").find("header button[aria-label]").then(($bs) => {
      const names = [...$bs].map((b) => b.getAttribute("aria-label"));
      expect(new Set(names).size, `no two buttons named alike: ${names.join(", ")}`).to.equal(names.length);
    });
  });
});
