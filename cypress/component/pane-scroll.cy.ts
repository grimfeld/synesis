// A Pane is never focusable itself: a click in a view's text leaves the keys
// that scroll (PageDown, the arrows, Space) to the view's own scroller. Where
// the focus goes when what held it is gone (`src/lib/focusPane.ts`) is the
// scroller, which then scrolls with the keys too. Real input through the
// DevTools protocol: a synthetic key event never scrolls.
import { cdp, realClick } from "../support/realInput";

/** Some text in `scroller` in view, in nothing that takes the focus. */
function visibleText(scroller: HTMLElement): HTMLElement {
  const box = scroller.getBoundingClientRect();
  // Inside the scroller: the scroller itself may be focusable for a moment.
  const focusable = (el: Element | null) => el !== null && el !== scroller && scroller.contains(el);
  const text = [...scroller.querySelectorAll<HTMLElement>("p, span, div")].find((el) => {
    const r = el.getBoundingClientRect();
    return (
      el.childElementCount === 0 &&
      el.textContent!.trim() !== "" &&
      !focusable(el.closest("a, button, input, textarea, select, label, [contenteditable], [tabindex], [role]")) &&
      r.width > 0 &&
      r.top >= box.top &&
      r.bottom <= box.bottom
    );
  });
  expect(text, "text in view").to.exist;
  return text!;
}

function realPageDown() {
  const key = { key: "PageDown", code: "PageDown", windowsVirtualKeyCode: 34, nativeVirtualKeyCode: 34 };
  cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", ...key });
  cdp("Input.dispatchKeyEvent", { type: "keyUp", ...key });
}

/** The Hub's scroller: the part of the page below its header. */
const scroller = () =>
  cy
    .get("[data-testid=pane] [data-testid=hub-header]")
    .parents()
    .filter((_, el) => getComputedStyle(el).overflowY === "auto")
    .first();

describe("Scrolling a view with the keys", () => {
  beforeEach(() => {
    cy.viewport(1000, 420);
    cy.openApp();
    cy.openDoc("Bethlehem");
    cy.hubTitle("Bethlehem");
  });

  it("scrolls the Hub with PageDown after a click in its text, the Pane never taking the focus", () => {
    scroller().should(($s) => expect($s[0].scrollHeight).to.be.greaterThan($s[0].clientHeight + 100));
    cy.get("[data-testid=pane]").first().should("not.have.attr", "tabindex");
    scroller().then(($s) => realClick(visibleText($s[0])));
    cy.get("[data-testid=pane]").first().should("not.have.focus");
    realPageDown();
    scroller().should(($s) => expect($s[0].scrollTop).to.be.greaterThan(0));
  });

  it("scrolls with the keys from where the focus goes when what held it is gone", () => {
    // A dialog opened from the Command list and cancelled: the view in use takes the focus.
    cy.runCommand("Link my Places to the Bible places list");
    cy.get("[data-testid=link-places-cancel]").click();
    scroller().should("have.focus").and("have.attr", "tabindex", "-1");
    realPageDown();
    scroller().should(($s) => expect($s[0].scrollTop).to.be.greaterThan(0));
    // Focusable only while it holds the focus, so never a Tab stop: the focus
    // moving on to the title takes that away.
    cy.get("[data-testid=doc-title]").focus();
    scroller().should("not.have.focus").and("not.have.attr", "tabindex");
  });
});
