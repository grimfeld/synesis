// The mouse-wheel click (spec #643, ticket #652): wherever Cmd/Ctrl-click
// opens the other Pane, a wheel click opens a new tab at the end, behind, the
// tab in use staying shown. It never pastes (Linux's middle-click paste in the
// editor) nor starts auto-scroll: the browser does both unless the press is
// cancelled, so that is what is asserted. Where tabs aren't available, the
// wheel click is left as it was.
import { en } from "../../src/i18n/en";

const pane = (i: 0 | 1) => `[data-testid=pane][data-pane=${i}]`;
const tab = (i: number) => `[data-testid=tab-row] [data-testid=tab][data-tab=${i}]`;
const tabs = "[data-testid=tab-row] [data-testid=tab]";
const link = `${pane(0)} .cm-content [data-link="Undeserved kindness in Romans"]`;

type Cancelled = { mousedown?: boolean; mouseup?: boolean; auxclick?: boolean };

/** Press and release the wheel on `sel`; yields which of its events were cancelled. */
function wheelClick(sel: string): Cypress.Chainable<Cancelled> {
  const cancelled: Cancelled = {};
  cy.document().then((doc) => {
    for (const type of ["mousedown", "mouseup", "auxclick"] as const)
      doc.addEventListener(type, (e) => (cancelled[type] = e.defaultPrevented), { once: true });
  });
  const opts = { button: 1, buttons: 4, eventConstructor: "MouseEvent" } as const;
  // Each on its own: the editor may redraw a link between them.
  cy.get(sel).first().trigger("mousedown", opts);
  cy.get(sel).first().trigger("mouseup", { ...opts, buttons: 0 });
  cy.get(sel).first().trigger("auxclick", { ...opts, buttons: 0 });
  return cy.wrap(cancelled);
}

describe("The mouse-wheel click", () => {
  beforeEach(() => cy.openApp());

  it("opens a sidebar item in a new tab behind, with no auto-scroll", () => {
    cy.openDoc("Endurance in trials");
    wheelClick("[data-testid=nav-timeline]").should("deep.equal", { mousedown: true, mouseup: false, auxclick: true });
    cy.get(tabs).should("have.length", 2);
    cy.get(tab(0)).should("have.attr", "aria-selected", "true");
    cy.get(tab(1)).should("have.attr", "aria-selected", "false").and("have.attr", "aria-label", en.views.timeline);
    cy.get(`${pane(0)} [data-testid=doc-title]`).should("have.value", "Endurance in trials");
    // A second one goes at the end, still behind.
    wheelClick("[data-testid=nav-map]");
    cy.get(tabs).should("have.length", 3);
    cy.get(tab(2)).should("have.attr", "aria-label", en.views.map);
    cy.get(tab(0)).should("have.attr", "aria-selected", "true");
    cy.get(tab(2)).click();
    cy.get(`${pane(0)} [data-testid=map]`).should("exist");
  });

  it("opens an editor link in a new tab behind, pasting nothing", () => {
    cy.openDoc("Endurance in trials");
    cy.get(`${pane(0)} .cm-content`).invoke("text").as("text");
    wheelClick(link).should("deep.equal", { mousedown: true, mouseup: true, auxclick: true });
    cy.get(tabs).should("have.length", 2);
    cy.get(tab(0)).should("have.attr", "aria-selected", "true");
    cy.get(tab(1)).should("have.attr", "aria-selected", "false").and("have.attr", "aria-label", "Undeserved kindness in Romans");
    cy.get(`${pane(0)} [data-testid=doc-title]`).should("have.value", "Endurance in trials");
    cy.get("@text").then((text) => cy.get(`${pane(0)} .cm-content`).invoke("text").should("equal", text));
  });

  it("opens a view button's view in a new tab behind", () => {
    cy.openDoc("Endurance in trials");
    wheelClick(`${pane(0)} [data-testid=open-local-graph]`);
    cy.get(tabs).should("have.length", 2);
    cy.get(tab(0)).should("have.attr", "aria-selected", "true");
    cy.get(tab(1)).click();
    cy.get(`${pane(0)} [data-testid=graph-search]`).should("exist");
  });

  it("opens a Dashboard from the Dashboards list in a new tab behind", () => {
    cy.get("[data-testid=nav-dashboards]").click();
    wheelClick("[data-testid=dashboards-row]").should("deep.equal", { mousedown: true, mouseup: false, auxclick: true });
    cy.get(tabs).should("have.length", 2);
    cy.get(tab(0)).should("have.attr", "aria-selected", "true");
    cy.get(`${pane(0)} [data-testid=dashboards]`).should("be.visible");
    cy.get(tab(1)).should("have.attr", "aria-selected", "false").and("have.attr", "aria-label", "The night in Gethsemane");
  });

  it("leaves a plain click and Cmd/Ctrl-click as they were", () => {
    cy.openDoc("Endurance in trials");
    cy.get(link).first().click({ ctrlKey: true });
    cy.get("[data-testid=panes]").should("have.attr", "data-count", "2");
    cy.get("[data-testid=tab-row]").should("not.exist");
    cy.get("[data-testid=nav-timeline]").click();
    cy.get("[data-testid=tab-row]").should("not.exist");
    cy.get(`[data-testid=pane][data-last-used=true] [data-testid=timeline]`).should("exist");
  });

  it("is left as it was where tabs aren't available", () => {
    cy.viewport(560, 800);
    cy.openDoc("Endurance in trials");
    wheelClick(link).should("deep.equal", { mousedown: false, mouseup: false, auxclick: false });
    cy.get(`${pane(0)} [data-testid=doc-title]`).should("have.value", "Endurance in trials");
    cy.viewport(1400, 900);
    cy.get("[data-testid=tab-row]").should("not.exist");
  });
});
