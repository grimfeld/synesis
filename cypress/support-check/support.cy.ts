// Run by `npm run test:cypress-support` only (cypress.support-check.config.ts).
// Getting here at all means the support files loaded and their `before` hook
// ran; what is left is that a spec sees what they set up.
import { vaultFile } from "../support/vault";

describe("Cypress support files", () => {
  it("give a spec the bridge and its own copy of the demo Vault", () => {
    const vault = Cypress.expose("vault") as string;
    expect(vault).to.be.a("string").and.not.equal("");
    cy.bridge<{ vault_path: string }>("get_settings").its("vault_path").should("equal", vault);
    cy.task<string[]>("vault:testVaults", [vault]).should("deep.equal", [vault]);
    cy.task<string>("file:read", vaultFile("Notes/endurance in trials.md")).should("contain", "Endurance");
    cy.visit("/");
    cy.contains("support check");
  });
});
