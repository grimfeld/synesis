/// <reference types="cypress" />
// Support file of the component tests (cypress.component.config.ts). The
// commands are the e2e suite's own (commands.ts), so a case moves between the
// two with few changes; the ones that go through the dev bridge are replaced.
import "./commands";
import { failOnConsoleErrors, hideScrollbars, needWebGL2, onlyChosenCases } from "./page";
import { answerCommand, emitEvent, engineCall, fileTask, installInvoke, startEngine, VAULT, type Answer } from "./engine";

declare global {
  namespace Cypress {
    interface Chainable {
      /** Load the app without waiting for Home (the wizard, no Vault open). */
      loadApp(): Chainable<void>;
      /** Start the engine again, with these files (text by path) added to the demo Vault. */
      restartEngine(files?: Record<string, string>): Chainable<void>;
      /** Answer a command in the engine's place until the test ends: Pairing, the network, a failure. */
      answer(cmd: string, answer: Answer): Chainable<void>;
      /** Send the app an engine event, as the watcher or Pairing would. */
      engineEvent(event: string, payload: unknown): Chainable<void>;
    }
  }
}

Cypress.Commands.add("loadApp", () => {
  cy.visit("/");
});
Cypress.Commands.add("restartEngine", (files) => {
  cy.then(() => startEngine(files));
});
Cypress.Commands.add("answer", (cmd, answer) => {
  cy.then(() => answerCommand(cmd, answer));
});
Cypress.Commands.add("engineEvent", (event, payload) => {
  cy.then(() => emitEvent(event, payload));
});

Cypress.Commands.overwrite("bridge", (_http, cmd: string, args?: Record<string, unknown>) =>
  cy.wrap(engineCall(cmd, args), { log: false }),
);
Cypress.Commands.overwrite("task", (task, event: string, arg?: unknown, options?: Partial<Cypress.Loggable>) =>
  /^(file|dir):/.test(event) ? cy.wrap(fileTask(event, arg), { log: false }) : task(event, arg, options),
);
Cypress.Commands.overwrite("openApp", () => {
  cy.loadApp();
  cy.get("[data-testid=home-recent]").should("exist");
});

// A plain reload runs the page before it is given the engine; a visit does not.
Cypress.Commands.overwrite("reload", () => cy.visit("/"));

Cypress.Commands.overwrite("stubSkinGallery", (_http, opts: { fail?: boolean } = {}) => {
  const offline = () => Promise.reject("offline");
  if (opts.fail) return void cy.answer("skin_gallery", offline);
  cy.readFile<{ skins: { file: string }[] }>("skins/index.json").then((index) => {
    const files: Record<string, unknown> = {};
    for (const s of index.skins) cy.readFile(`skins/${s.file}`).then((skin) => (files[s.file] = skin));
    cy.answer("skin_gallery", () => index);
    cy.answer("gallery_skin", ({ file }) => files[file as string] ?? Promise.reject("not in the gallery"));
  });
});

onlyChosenCases();
needWebGL2();
before(hideScrollbars);
// For a spec's own `before`, which asks the engine something ahead of any test.
before(() => {
  cy.then(() => startEngine());
});
beforeEach(() => {
  cy.then(() => startEngine());
});

// Where `vaultFile` (vault.ts) finds the test's Vault.
Cypress.expose("vault", VAULT);
Cypress.on("window:before:load", installInvoke);
failOnConsoleErrors();
