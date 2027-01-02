// Open in other Pane on every whole-pane view (spec #580, ticket #605): the
// view's header has the button documents have, where two Panes fit, and a
// Cmd/Ctrl-click on a view in the sidebar (Settings included) opens it in the
// other Pane. A plain click opens in the last-used Pane; where two Panes
// don't fit, the button is gone and Cmd/Ctrl-click opens in place.
import { en } from "../../src/i18n/en";
import { VIEW_KINDS } from "../../src/lib/views";

const paneAt = (i: 0 | 1) => `[data-testid=pane][data-pane=${i}]`;

/** Open the sidebar where a narrow window has closed it. */
const showSidebar = () =>
  cy.get("[data-slot=sidebar]").then(($s) => {
    if ($s.attr("data-state") === "collapsed") cy.get("[data-sidebar=trigger]").first().click();
    cy.get("[data-slot=sidebar]").should("have.attr", "data-state", "expanded");
  });

describe("Opening a view in the other Pane", () => {
  beforeEach(() => cy.openApp());

  // The layout is kept per Device: leave one Pane for the next test.
  afterEach(() => {
    cy.get("body").then(($b) => {
      if ($b.find("[data-testid=pane-close]").length) cy.get("[data-testid=pane-close]").first().click();
    });
    cy.get("[data-testid=panes]").should("have.attr", "data-count", "1");
  });

  it("opens the Map in the other Pane from the Map's header, the focus moving with it", () => {
    cy.get("[data-testid=nav-map]").click();
    cy.get(`${paneAt(0)} [data-testid=map]`).should("exist");
    cy.get(`${paneAt(0)} [data-testid=pane-open-other]`)
      .should("have.attr", "aria-label", en.pane_open_other)
      .click();
    cy.get("[data-testid=panes]").should("have.attr", "data-count", "2");
    cy.get(`${paneAt(0)} [data-testid=map]`).should("exist");
    cy.get(`${paneAt(1)} [data-testid=map]`).should("exist");
    cy.get(paneAt(1)).should("have.attr", "data-last-used", "true");
    // The focus goes to the Pane just opened, not left behind in the first one.
    cy.focused().should("not.match", "body");
    cy.focused().closest("[data-testid=pane]").should("have.attr", "data-pane", "1");
  });

  it("opens a document in the other Pane from its header, the focus moving with it", () => {
    cy.openDoc("Endurance in trials");
    cy.get(`${paneAt(0)} [data-testid=pane-open-other]`).click();
    cy.get("[data-testid=panes]").should("have.attr", "data-count", "2");
    cy.get(paneAt(1)).should("have.attr", "data-last-used", "true");
    cy.focused().should("not.match", "body");
    cy.focused().closest("[data-testid=pane]").should("have.attr", "data-pane", "1");
  });

  it("the Open in other Pane Command moves the focus to the Pane it opened, as the button does", () => {
    cy.get("[data-testid=nav-map]").click();
    cy.get(`${paneAt(0)} [data-testid=map]`).should("exist");
    cy.runCommand("Open in other Pane");
    cy.get("[data-testid=panes]").should("have.attr", "data-count", "2");
    cy.get(paneAt(1)).should("have.attr", "data-last-used", "true");
    cy.focused().should("not.match", "body");
    cy.focused().closest("[data-testid=pane]").should("have.attr", "data-pane", "1");
  });

  // The header has its own stacking level, over the view's content only.
  it("keeps the Pane divider and the sidebar's rail above the view headers they overlap", () => {
    cy.get("[data-testid=nav-map]").click();
    cy.get(`${paneAt(0)} [data-testid=pane-open-other]`).click();
    cy.get("[data-testid=panes]").should("have.attr", "data-count", "2");
    showSidebar();
    /** What is on top `dx` px from the element's right edge, level with the first header. */
    const onTop = (selector: string, dx: number) =>
      cy.get(selector).should(($e) => {
        const doc = $e[0].ownerDocument;
        const header = doc.querySelector("header")!.getBoundingClientRect();
        const x = $e[0].getBoundingClientRect().right + dx;
        const hit = doc.elementFromPoint(x, header.top + header.height / 2);
        expect(hit, selector).to.equal($e[0]);
      });
    onTop("[data-testid=pane-divider]", 3);
    onTop("[data-sidebar=rail]", -3);
  });

  it("shows Open in other Pane on each view's header", () => {
    for (const kind of VIEW_KINDS) {
      cy.get(`[data-testid=nav-${kind}]`).click();
      cy.get(`${paneAt(0)} header [data-testid=pane-open-other]`).should("be.visible");
    }
  });

  it("Cmd-click on Map in the sidebar opens it in the other Pane, the view in use staying", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.get(`${paneAt(0)} [data-testid=timeline]`).should("exist");
    cy.get("[data-testid=nav-map]").click({ metaKey: true });
    cy.get(`${paneAt(1)} [data-testid=map]`).should("exist");
    cy.get(`${paneAt(0)} [data-testid=timeline]`).should("exist");
    cy.get(paneAt(1)).should("have.attr", "data-last-used", "true");
    // The sidebar's entry stays where it was and keeps the focus.
    cy.get("[data-testid=nav-map]").should("have.focus");
  });

  it("Ctrl-click on Settings opens it in the other Pane", () => {
    cy.get("[data-testid=nav-settings]").click({ ctrlKey: true });
    cy.get("[data-testid=panes]").should("have.attr", "data-count", "2");
    cy.get(`${paneAt(1)} [data-testid=settings-language]`).should("exist");
    cy.get(`${paneAt(0)} [data-testid=home-recent]`).should("exist");
    cy.get("[data-testid=nav-settings]").should("have.focus");
  });

  it("a plain click on a sidebar view opens it in the last-used Pane", () => {
    cy.get("[data-testid=nav-map]").click({ metaKey: true });
    cy.get(`${paneAt(1)} [data-testid=map]`).should("exist");
    // The right Pane is last used: a plain click replaces its Map.
    cy.get("[data-testid=nav-timeline]").click();
    cy.get(`${paneAt(1)} [data-testid=timeline]`).should("exist");
    cy.get(`${paneAt(0)} [data-testid=home-recent]`).should("exist");
    // The left Pane used: a plain click goes there.
    cy.get(`${paneAt(0)} [data-testid=home-recent]`).click();
    cy.get(paneAt(0)).should("have.attr", "data-last-used", "true");
    cy.get("[data-testid=nav-settings]").click();
    cy.get(`${paneAt(0)} [data-testid=settings-language]`).should("exist");
    cy.get(`${paneAt(1)} [data-testid=timeline]`).should("exist");
  });

  it("where two Panes don't fit, hides the button and Cmd/Ctrl-click opens in place", () => {
    cy.viewport(800, 700);
    cy.openApp();
    showSidebar();
    cy.get("[data-testid=nav-settings]").click({ ctrlKey: true });
    cy.get(`${paneAt(0)} [data-testid=settings-language]`).should("exist");
    cy.get("[data-testid=pane]").should("have.length", 1);
    cy.get("[data-testid=home-recent]").should("not.exist");
    cy.get("[data-testid=view-back]").should("be.visible");
    cy.get("[data-testid=pane-open-other]").should("not.exist");
    showSidebar();
    cy.get("[data-testid=nav-map]").click({ metaKey: true });
    cy.get(`${paneAt(0)} [data-testid=map]`).should("exist");
    cy.get("[data-testid=pane]").should("have.length", 1);
    cy.get("[data-testid=pane-open-other]").should("not.exist");
  });

  it("on a phone never shows Open in other Pane", () => {
    cy.viewport(390, 844);
    cy.get("[data-sidebar=trigger]").first().click();
    cy.get("[data-testid=nav-map]").click();
    cy.get("[data-testid=map]").should("exist");
    cy.get("[data-testid=pane-open-other]").should("not.exist");
  });
});
