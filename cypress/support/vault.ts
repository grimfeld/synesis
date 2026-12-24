/// <reference types="cypress" />

/**
 * The full path of `rel`, a path inside the test Vault. Call it from a hook or
 * a test: the `before` hook in `e2e.ts` sets the Vault, after specs are loaded.
 */
export function vaultFile(rel: string): string {
  return `${Cypress.expose("vault")}/${rel}`;
}
