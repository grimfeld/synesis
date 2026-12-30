/// <reference types="cypress" />
// What the e2e suite and the component tests both ask of the page.

/**
 * A phone draws its scrollbars over the page. Here they would take 10 px of
 * its width on some systems, and a view that fits a phone would not fit.
 */
export function hideScrollbars() {
  cy.then(() =>
    Cypress.automation("remote:debugger:protocol", {
      command: "Emulation.setScrollbarsHidden",
      params: { hidden: true },
    }),
  );
}

/**
 * Fail the spec when the browser has no WebGL2: the Map would show its page
 * of Places instead, and a case that only looks at what is around it would
 * pass. Only in the runs the scripts judge, so a spec without the Map still
 * runs by hand in any browser.
 */
export function needWebGL2() {
  if (!Cypress.expose("needsWebGL2")) return;
  before(() => {
    if (!document.createElement("canvas").getContext("webgl2")) throw new Error("this browser has no WebGL2, so no spec can draw the Map");
  });
}

/** Fail a test on any console error: the app forwards them to the terminal. */
export function failOnConsoleErrors() {
  Cypress.on("window:before:load", (win) => {
    cy.stub(win.console, "error").callsFake((...args: unknown[]) => {
      const text = args.map(String).join(" ");
      // Set location's Leaflet tile fetches are blocked offline; not an app error.
      if (/tile\.openstreetmap\.org|Failed to load resource/.test(text)) return;
      throw new Error("console.error: " + text);
    });
  });
}

/**
 * Run part of a slow spec by title:
 *
 *   npm run test:component -- locales.fr --cases "Timeline+Pairing"
 *   npx cypress run --spec cypress/e2e/events.cy.ts --expose cases="Date picker"
 *
 * runs the cases whose full title holds one of the texts, whatever the letter
 * case, and skips the rest. (`+` between them: Cypress splits on a comma.) A
 * text no title holds fails the run, where Cypress would pass one of no test.
 */
export function onlyChosenCases() {
  const cases = Cypress.expose("cases") as unknown;
  if (cases === undefined) return;
  const texts = String(cases).split("+").map((t) => t.trim().toLowerCase());
  const unmatched = new Set(texts);
  beforeEach(function () {
    const title = this.currentTest!.fullTitle().toLowerCase();
    const held = texts.filter((t) => t !== "" && title.includes(t));
    for (const t of held) unmatched.delete(t);
    if (held.length === 0) this.skip();
  });
  after(() => {
    if (unmatched.size > 0) throw new Error(`cases: no title holds "${[...unmatched].join('", "')}"`);
  });
}
