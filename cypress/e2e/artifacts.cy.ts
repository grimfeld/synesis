// An Artifact with its picture (spec #668, ticket #677), the main user task
// on the real app, engine and files: make an Artifact, give it a picture from
// this device, close the page, and find it again with its picture. The native
// file dialog is answered here with the fixture's path; the engine copies the
// file into the test Vault for real.
import { vaultFile, writtenMatches } from "../support/vault";

const pic = (part = "") => `[data-testid=hub-artifact-picture${part ? `-${part}` : ""}]`;

/** Answer the native Open dialog with `path`, for this page load only. */
function answerOpenDialog(path: string) {
  cy.window().then((win) => {
    const internals = (win as unknown as { __TAURI_INTERNALS__: { invoke: (c: string, a?: unknown) => Promise<unknown> } })
      .__TAURI_INTERNALS__;
    const real = internals.invoke.bind(internals);
    internals.invoke = (cmd, args) => (cmd === "plugin:dialog|open" ? Promise.resolve(path) : real(cmd, args));
  });
}

describe("An Artifact with its picture", () => {
  beforeEach(() => cy.openApp());

  it("is made with a picture from this device, and found again with it after the page is closed", () => {
    cy.runCommand("New Artifact");
    cy.get("[data-testid=new-doc-title]").type("Pilate Stone");
    cy.get("[data-testid=submit-doc]").click();
    cy.hubTitle("Pilate Stone");
    cy.get(pic()).should("not.exist");

    answerOpenDialog(`${Cypress.config("projectRoot")}/cypress/fixtures/athens.png`);
    cy.get(pic("add")).click();
    cy.get(pic("device")).click();
    cy.get(pic("image")).should("be.visible").and(($img) => {
      expect(($img[0] as HTMLImageElement).naturalWidth).to.eq(64);
    });
    cy.get(pic("change")).should("have.focus");
    writtenMatches("Pilate Stone", /^cover: ["']?Attachments\/pilate stone\.png["']?$/m);
    cy.task<boolean>("file:exists", vaultFile("Attachments/pilate stone.png")).should("eq", true);

    // Close the page, then find the Artifact again in the sidebar: its
    // picture is read back from the Vault.
    cy.openApp();
    cy.get("[data-testid=group-artifact]").click();
    cy.get("[data-testid=group-artifact]")
      .closest("[data-slot=collapsible]")
      .contains("[data-testid=doc-item]", "Pilate Stone")
      .click();
    cy.hubTitle("Pilate Stone");
    cy.get(pic("image"))
      .should("be.visible")
      .and("have.attr", "src")
      .and("match", /^data:image\/png;base64,/);
    cy.get(pic("open")).click();
    cy.get(pic("fullscreen-image")).should("be.visible");
    cy.press(Cypress.Keyboard.Keys.ESC);
    cy.get(pic("fullscreen")).should("not.exist");
    cy.get(pic("open")).should("have.focus");
  });
});
