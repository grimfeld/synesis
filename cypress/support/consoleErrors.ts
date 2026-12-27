/// <reference types="cypress" />

/**
 * Let the page now open log the console errors containing one of `expected`,
 * for a test that makes a write fail: the app logs the failure, and the guard
 * in `e2e.ts` fails a test for any console error. Every other one still
 * fails. Call it after `cy.openApp()`: a reload brings the full guard back.
 */
export function expectConsoleErrors(...expected: string[]) {
  cy.window().then((win) => {
    const guard = win.console.error;
    win.console.error = (...args: unknown[]) => {
      const text = args.map(String).join(" ");
      if (!expected.some((e) => text.includes(e))) guard(...args);
    };
  });
}
