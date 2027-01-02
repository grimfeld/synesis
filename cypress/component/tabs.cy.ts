// Tabs (spec #642, ticket #646): on a computer, several arrangements of Panes
// open in a Window, one shown. The row shows from the second tab on; a new tab
// opens on Home at the end and is shown at once; switching back brings the
// pages back as they were, with what was typed and where they were scrolled.
import { en } from "../../src/i18n/en";

const pane = (i: 0 | 1) => `[data-testid=pane][data-pane=${i}]`;
const tab = (i: number) => `[data-testid=tab-row] [data-testid=tab][data-tab=${i}]`;

describe("Tabs", () => {
  beforeEach(() => cy.openApp());

  it("shows no row with one tab, and the row once a second tab opens from the sidebar", () => {
    cy.openDoc("Endurance in trials");
    cy.get("[data-testid=tab-row]").should("not.exist");
    cy.get("[data-testid=sidebar-new-tab]").should("have.attr", "aria-label", en.tab_new).click();
    cy.get("[data-testid=tab-row]").should("have.attr", "role", "tablist");
    cy.get("[data-testid=tab-row] [data-testid=tab]").should("have.length", 2);
    cy.get(tab(1)).should("have.attr", "role", "tab").and("have.attr", "aria-selected", "true");
    cy.get(tab(0)).should("have.attr", "aria-selected", "false").and("have.attr", "aria-label", "Endurance in trials");
    cy.get(`${pane(0)} [data-testid=home-recent]`).should("exist");
    // Back to the first tab: its page again.
    cy.get(tab(0)).click();
    cy.get(tab(0)).should("have.attr", "aria-selected", "true");
    cy.get(`${pane(0)} [data-testid=talk]`).should("exist");
    cy.get(`${pane(0)} [data-testid=home-recent]`).should("not.exist");
  });

  it("opens each new tab at the end, shown at once: with +, the Command and Ctrl+T", () => {
    cy.get("[data-testid=sidebar-new-tab]").click();
    cy.get(tab(0)).click();
    cy.get("[data-testid=tab-new]").should("have.attr", "aria-label", en.tab_new).click();
    cy.get("[data-testid=tab-row] [data-testid=tab]").should("have.length", 3);
    cy.get(tab(2)).should("have.attr", "aria-selected", "true");
    cy.get(tab(0)).click();
    cy.runCommand(en.tab_new);
    cy.get("[data-testid=tab-row] [data-testid=tab]").should("have.length", 4);
    cy.get(tab(3)).should("have.attr", "aria-selected", "true");
    cy.shortcut("{ctrl}t");
    cy.get("[data-testid=tab-row] [data-testid=tab]").should("have.length", 5);
    cy.get(tab(4)).should("have.attr", "aria-selected", "true");
    // The focus is not left on the page: the new tab's Pane has it.
    cy.focused().should("not.match", "body");
  });

  it("names a tab with two Panes after both, and brings back its last-used Pane", () => {
    cy.openDoc("Endurance in trials");
    cy.get("[data-testid=nav-timeline]").click({ ctrlKey: true });
    cy.get("[data-testid=panes]").should("have.attr", "data-count", "2");
    cy.get(`${pane(0)} [data-testid=talk]`).click();
    cy.get(pane(0)).should("have.attr", "data-last-used", "true");
    cy.get("[data-testid=tab-new]").should("not.exist");
    cy.runCommand(en.tab_new);
    cy.get(tab(0)).should("have.attr", "aria-label", `Endurance in trials | ${en.views.timeline}`);
    cy.get("[data-testid=panes]").should("have.attr", "data-count", "1");
    cy.get(tab(0)).click();
    cy.get("[data-testid=panes]").should("have.attr", "data-count", "2");
    cy.get(pane(0)).should("have.attr", "data-last-used", "true");
    cy.get(`${pane(1)} [data-testid=timeline]`).should("exist");
  });

  it("keeps what was typed and where the page was scrolled when switching back", () => {
    cy.viewport(1400, 420);
    cy.openDoc("Endurance in trials");
    cy.get(`${pane(0)} .cm-content`).click().type("{ctrl}{end}");
    // Apart: a modifier stays held to the end of the text it is typed with.
    cy.get(`${pane(0)} .cm-content`).type("{enter}A line typed here".repeat(25) + "{enter}The last line typed");
    cy.get(`${pane(0)} [data-testid=talk]`)
      .should(($t) => expect($t[0].scrollHeight).to.be.greaterThan($t[0].clientHeight + 200))
      .then(($t) => $t[0].scrollTo(0, 240));
    cy.get(`${pane(0)} [data-testid=talk]`).should(($t) => expect($t[0].scrollTop).to.equal(240));
    cy.runCommand(en.tab_new);
    cy.get(`${pane(0)} [data-testid=home-recent]`).should("exist");
    cy.get(tab(0)).click();
    cy.get(`${pane(0)} .cm-content`).should("contain.text", "The last line typed");
    cy.get(`${pane(0)} [data-testid=talk]`).should(($t) => expect($t[0].scrollTop).to.equal(240));
  });

  it("moves between tabs with the arrow keys, the shown tab holding the focus", () => {
    cy.runCommand(en.tab_new);
    cy.runCommand(en.tab_new);
    cy.get(tab(2)).focus().type("{leftarrow}");
    cy.get(tab(1)).should("have.attr", "aria-selected", "true").and("have.focus");
    cy.focused().type("{home}");
    cy.get(tab(0)).should("have.attr", "aria-selected", "true").and("have.focus");
    cy.focused().type("{end}");
    cy.get(tab(2)).should("have.attr", "aria-selected", "true").and("have.focus");
    // Past either end, the arrows go round.
    cy.focused().type("{rightarrow}");
    cy.get(tab(0)).should("have.attr", "aria-selected", "true").and("have.focus");
    cy.focused().type("{leftarrow}");
    cy.get(tab(2)).should("have.attr", "aria-selected", "true").and("have.focus");
    cy.get(tab(2)).should("have.attr", "tabindex", "0");
    cy.get(tab(0)).should("have.attr", "tabindex", "-1");
  });

  it("closes a tab with its ×: the one after it is shown and holds the focus, else the one before", () => {
    cy.openDoc("Endurance in trials");
    cy.runCommand(en.tab_new);
    cy.runCommand(en.tab_new);
    cy.get("[data-testid=nav-timeline]").click();
    cy.get(tab(1)).click();
    cy.get(`${tab(1)} ~ [data-testid=tab-close]`).should("have.attr", "aria-label", en.tab_close_named(en.views.home));
    cy.get(`${tab(1)} ~ [data-testid=tab-close]`).click();
    cy.get("[data-testid=tab-row] [data-testid=tab]").should("have.length", 2);
    cy.get(tab(1))
      .should("have.attr", "aria-selected", "true")
      .and("have.attr", "aria-label", en.views.timeline)
      .and("have.focus");
    cy.get(`${pane(0)} [data-testid=timeline]`).should("exist");
    // The last tab closes: the one before is shown. One tab left, no row: its Pane has the focus.
    cy.get(`${tab(1)} ~ [data-testid=tab-close]`).click();
    cy.get("[data-testid=tab-row]").should("not.exist");
    cy.get(`${pane(0)} [data-testid=talk]`).should("exist");
    cy.focused().parents(pane(0)).should("have.length", 1);
  });

  it("closes a tab that is not shown with its ×, keeping the one shown", () => {
    cy.openDoc("Endurance in trials");
    cy.runCommand(en.tab_new);
    cy.get(`${tab(0)} ~ [data-testid=tab-close]`).click();
    cy.get("[data-testid=tab-row]").should("not.exist");
    cy.get(`${pane(0)} [data-testid=home-recent]`).should("exist");
  });

  it("closes the tab in use with Ctrl+W, the focus landing in the tab shown; with one tab, Ctrl+W does nothing", () => {
    cy.openDoc("Endurance in trials");
    cy.runCommand(en.tab_new);
    cy.get("[data-testid=nav-timeline]").click();
    cy.runCommand(en.tab_new);
    cy.runCommand(en.tab_new);
    cy.get(tab(0)).click();
    // From its page: the focus goes into the Pane of the tab shown.
    cy.get(`${pane(0)} .cm-content`).click().type("{ctrl}w");
    cy.get("[data-testid=tab-row] [data-testid=tab]").should("have.length", 3);
    cy.get(tab(0)).should("have.attr", "aria-selected", "true").and("have.attr", "aria-label", en.views.timeline);
    cy.get(`${pane(0)} [data-testid=timeline]`).should("exist");
    cy.focused().parents(pane(0)).should("have.length", 1);
    // From a tab in the row: the focus stays in the row, on the tab shown.
    cy.get(tab(1)).click().type("{ctrl}w");
    cy.get("[data-testid=tab-row] [data-testid=tab]").should("have.length", 2);
    cy.get(tab(1)).should("have.attr", "aria-selected", "true").and("have.focus");
    // The last one but one: no row left, the focus goes into the Pane.
    cy.focused().type("{ctrl}w");
    cy.get("[data-testid=tab-row]").should("not.exist");
    cy.get(`${pane(0)} [data-testid=timeline]`).should("exist");
    cy.focused().parents(pane(0)).should("have.length", 1);
    // One tab left: Ctrl+W does nothing.
    cy.shortcut("{ctrl}w");
    cy.get(`${pane(0)} [data-testid=timeline]`).should("exist");
    cy.get("[data-testid=sidebar-new-tab]").should("exist");
  });

  it("goes round the tabs with Ctrl+Tab and Ctrl+Shift+Tab, even from the editor", () => {
    // Ctrl on every system, ⌘ never: a keydown on what holds the focus, as the key sends.
    const press = (shiftKey = false) =>
      cy.focused().trigger("keydown", {
        eventConstructor: "KeyboardEvent",
        key: "Tab",
        code: "Tab",
        ctrlKey: true,
        shiftKey,
      });
    cy.openDoc("Endurance in trials");
    cy.get(`${pane(0)} .cm-content`).click();
    // One tab: the key is left alone.
    press();
    cy.get("[data-testid=tab-row]").should("not.exist");
    cy.get(`${pane(0)} .cm-content`).should("have.focus");
    cy.runCommand(en.tab_new);
    cy.runCommand(en.tab_new);
    cy.get(tab(0)).click();
    cy.get(`${pane(0)} .cm-content`).click();
    press();
    cy.get(tab(1)).should("have.attr", "aria-selected", "true");
    // The focus goes into the Pane of the tab shown, never to the page.
    cy.focused().should("not.match", "body").closest(pane(0)).should("exist");
    press();
    cy.get(tab(2)).should("have.attr", "aria-selected", "true");
    press();
    cy.get(tab(0)).should("have.attr", "aria-selected", "true");
    press(true);
    cy.get(tab(2)).should("have.attr", "aria-selected", "true");
    press(true);
    cy.get(tab(1)).should("have.attr", "aria-selected", "true");
    cy.focused().should("not.match", "body");
  });

  it("keeps a title being typed when the tab changes from the keyboard", () => {
    cy.openDoc("Endurance in trials");
    cy.runCommand(en.tab_new);
    cy.get(tab(0)).click();
    cy.get(`${pane(0)} [data-testid=doc-title]`).clear().type("Endurance renamed");
    // Ctrl+Tab from the title itself: the tab changes before the title loses the focus.
    cy.get(`${pane(0)} [data-testid=doc-title]`).trigger("keydown", {
      eventConstructor: "KeyboardEvent",
      key: "Tab",
      code: "Tab",
      ctrlKey: true,
    });
    cy.get(tab(1)).should("have.attr", "aria-selected", "true");
    cy.get(tab(0)).should("have.attr", "aria-label", "Endurance renamed").click();
    cy.get(`${pane(0)} [data-testid=doc-title]`).should("have.value", "Endurance renamed");
  });

  it("hides the row and the button where two Panes don't fit, losing no tab", () => {
    cy.openDoc("Endurance in trials");
    cy.runCommand(en.tab_new);
    cy.get("[data-testid=tab-row] [data-testid=tab]").should("have.length", 2);
    cy.viewport(560, 800);
    cy.get("[data-testid=tab-row]").should("not.exist");
    cy.get(`${pane(0)} [data-testid=home-recent]`).should("exist");
    cy.get("[data-testid=sidebar-new-tab]").should("not.exist");
    cy.viewport(1400, 900);
    cy.get("[data-testid=tab-row] [data-testid=tab]").should("have.length", 2);
    cy.get(tab(1)).should("have.attr", "aria-selected", "true");
  });
});
