/// <reference types="cypress" />

/**
 * The full path of `rel`, a path inside the test Vault. Call it from a hook or
 * a test: the `before` hook in `e2e.ts` sets the Vault, after specs are loaded.
 */
export function vaultFile(rel: string): string {
  return `${Cypress.expose("vault")}/${rel}`;
}

/** Open a new copy of the demo Vault and make it the test Vault. */
export function openFreshVault() {
  cy.task<string>("vault:seed").then((dir) => {
    Cypress.expose("vault", dir);
    cy.bridge("open_vault", { path: dir });
  });
}

/**
 * Give every test of the `describe` this is called in its own copy of the demo
 * Vault. A spec's tests otherwise share one, so what a test writes, or leaves
 * half done by failing, is there for the next. Call it before the block's own
 * hooks. The copies left behind are removed with the spec's (e2e.ts).
 */
export function freshVaultEachTest() {
  beforeEach(openFreshVault);
}

/**
 * Until the file of the page titled `title` matches `re` (with `not`, until
 * it no longer does): the save is not instant. Fails after about six seconds.
 */
export function writtenMatches(title: string, re: RegExp, { not = false }: { not?: boolean } = {}) {
  return cy.docByTitle(title).then((d) => {
    const check = (tries: number): Cypress.Chainable =>
      cy.task<string>("file:read", vaultFile(d.path)).then((text) => {
        if (re.test(text) !== not || tries === 0) {
          if (not) expect(text).not.to.match(re);
          else expect(text).to.match(re);
          return;
        }
        cy.wait(200);
        return check(tries - 1);
      });
    return check(30);
  });
}
