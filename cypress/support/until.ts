/// <reference types="cypress" />

/**
 * Ask until the answer is `ok`, and yield it: the bridge and `cy.task` answer
 * once, where the app or its watcher needs a moment. Gives up after `tries`
 * more questions, 250 ms apart, saying `what` it was waiting for.
 */
export function until<T>(
  what: string,
  ask: () => Cypress.Chainable<T>,
  ok: (answer: T) => boolean,
  tries = 30,
): Cypress.Chainable<T> {
  return ask().then((answer): Cypress.Chainable<T> => {
    if (ok(answer)) return cy.wrap(answer, { log: false });
    if (tries <= 0) throw new Error(`gave up waiting for ${what}`);
    return cy.wait(250).then(() => until(what, ask, ok, tries - 1));
  });
}
