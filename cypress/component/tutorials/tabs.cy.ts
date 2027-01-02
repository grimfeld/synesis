// Walks the Tabs Tutorial (docs/tutorials/tabs.en.md) step by step on the demo
// vault's "Endurance in trials", so a change to tabs that outdates the
// Tutorial fails here (PLAN §25.13, spec #642).
const pane = (i: 0 | 1) => `[data-testid=pane][data-pane=${i}]`;
const tab = (i: number) => `[data-testid=tab-row] [data-testid=tab][data-tab=${i}]`;
const tabs = "[data-testid=tab-row] [data-testid=tab]";

describe("Tutorial: Tabs", () => {
  beforeEach(() => cy.openApp());

  it("can be followed to the end", () => {
    // Tabs need the room for two Panes: beside the Tutorial panel and the side
    // panel, once the sidebar is out of the way, as the Tutorial says.
    cy.openDoc("Endurance in trials");
    cy.get("[data-sidebar=trigger]").first().click();
    cy.openTutorial("tabs");

    // 1. Open a Note with Search, then a new tab: on Home, at the end, shown.
    cy.tutorialStep(0);
    cy.get("[data-testid=tab-row]").should("not.exist");
    cy.tutorialCommand("nav.search");
    cy.get("[data-testid=palette] input[cmdk-input]").type("endurance in trials");
    cy.get("[data-testid=palette] [cmdk-item]").first().should("contain", "Endurance in trials");
    cy.get("[data-testid=palette] input[cmdk-input]").type("{enter}");
    cy.get(`${pane(0)} [data-testid=doc-title]`).should("have.value", "Endurance in trials");
    cy.tutorialCommand("tab.new");
    cy.get(tabs).should("have.length", 2);
    cy.get(tab(1)).should("have.attr", "aria-selected", "true");
    cy.get(`${pane(0)} [data-testid=home-recent]`).should("exist");
    cy.get("[data-testid=tab-new]").should("be.visible");
    cy.tutorialNext();

    // 2. The first tab brings the Note back; Open in new tab takes it along,
    // at the end, shown; a wheel click on a link opens it at the end, behind;
    // Next and Previous go round.
    cy.tutorialStep(1);
    cy.get(tab(0)).click();
    cy.get(`${pane(0)} [data-testid=doc-title]`).should("have.value", "Endurance in trials");
    cy.tutorialCommand("tab.open_new");
    cy.get(tabs).should("have.length", 3);
    cy.get(tab(2)).should("have.attr", "aria-selected", "true");
    cy.get(`${pane(0)} [data-testid=doc-title]`).should("have.value", "Endurance in trials");
    cy.get(tab(2)).should("have.attr", "aria-label", "Endurance in trials");
    // A wheel click, each event on its own: the editor may redraw the link.
    for (const type of ["mousedown", "mouseup", "auxclick"])
      cy.get(`${pane(0)} .cm-content [data-link="Undeserved kindness in Romans"]`)
        .first()
        .trigger(type, { button: 1, eventConstructor: "MouseEvent" });
    cy.get(tabs).should("have.length", 4);
    cy.get(tab(3)).should("have.attr", "aria-label", "Undeserved kindness in Romans");
    cy.get(tab(2)).should("have.attr", "aria-selected", "true");
    cy.tutorialCommand("tab.next");
    cy.get(tab(3)).should("have.attr", "aria-selected", "true");
    cy.tutorialCommand("tab.previous");
    cy.get(tab(2)).should("have.attr", "aria-selected", "true");
    cy.tutorialCommand("tab.previous");
    cy.get(tab(1)).should("have.attr", "aria-selected", "true");
    cy.get(tab(1)).focus().type("{leftarrow}");
    cy.get(tab(0)).should("have.attr", "aria-selected", "true").and("have.focus");
    cy.tutorialNext();

    // 3. A second Pane in a tab: named after both, both brought back.
    cy.tutorialStep(2);
    cy.get(`${pane(0)} .cm-content [data-link="Undeserved kindness in Romans"]`).first().click({ ctrlKey: true });
    cy.get("[data-testid=panes]").should("have.attr", "data-count", "2");
    cy.get(tab(0)).should("have.attr", "aria-label", "Endurance in trials | Undeserved kindness in Romans");
    cy.get(tab(1)).click();
    cy.get("[data-testid=panes]").should("have.attr", "data-count", "1");
    cy.get(tab(0)).click();
    cy.get("[data-testid=panes]").should("have.attr", "data-count", "2");
    cy.get(pane(1)).should("have.attr", "data-last-used", "true");
    cy.tutorialNext();

    // 4. Close the tab in use: the one after it shows; the × on the last, the
    // one before.
    cy.tutorialStep(3);
    cy.get(tab(0)).click();
    cy.tutorialCommand("tab.close");
    cy.get(tabs).should("have.length", 3);
    cy.get(tab(0)).should("have.attr", "aria-selected", "true");
    cy.get(`${pane(0)} [data-testid=home-recent]`).should("exist");
    cy.get(tab(2)).click();
    cy.get(`${tab(2)} ~ [data-testid=tab-close]`).click();
    cy.get(tabs).should("have.length", 2);
    cy.get(tab(1)).should("have.attr", "aria-selected", "true");
    cy.get(`${pane(0)} [data-testid=doc-title]`).should("have.value", "Endurance in trials");
    cy.get(`${tab(1)} ~ [data-testid=tab-close]`).click();
    cy.get("[data-testid=tab-row]").should("not.exist");
    cy.get(`${pane(0)} [data-testid=home-recent]`).should("exist");
    cy.tutorialNext();

    // 5. Do it once: a new tab to look something up, closed to come back.
    cy.tutorialStep(4);
    cy.openDoc("Endurance in trials");
    cy.tutorialCommand("tab.new");
    cy.get(tabs).should("have.length", 2);
    cy.get(`${pane(0)} [data-testid=home-recent]`).should("exist");
    cy.tutorialCommand("tab.close");
    cy.get("[data-testid=tab-row]").should("not.exist");
    cy.get(`${pane(0)} [data-testid=doc-title]`).should("have.value", "Endurance in trials");
    cy.tutorialDone();
  });
});
