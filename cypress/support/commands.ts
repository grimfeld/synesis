/// <reference types="cypress" />
import { until } from "./until";

declare global {
  namespace Cypress {
    interface Chainable {
      /** Call an engine command through the dev bridge (Node side, no CORS). */
      bridge<T = unknown>(cmd: string, args?: Record<string, unknown>): Chainable<T>;
      /** Ask the index a question, the way the app does (`engine::query`). */
      query<T = unknown>(q: Record<string, unknown>): Chainable<T>;
      /** Open the app on Home with the seeded vault loaded. */
      openApp(): Chainable<void>;
      /** Open the Command Palette (Ctrl/⌘K) and type a query. */
      palette(query: string): Chainable<JQuery<HTMLElement>>;
      /**
       * Navigate to a document by title through the palette. By default the
       * first hit containing `title` is clicked; `exact` clicks only a hit
       * whose name is `title` itself, so "Jacob" never lands on "Judah (son of
       * Jacob)" however the hits are ranked.
       */
      openDoc(title: string, opts?: { exact?: boolean }): Chainable<void>;
      /**
       * Open a document by title from the sidebar's Search button, which
       * works where ⌘K cannot be pressed (Cypress on macOS, #115).
       */
      searchDoc(title: string): Chainable<void>;
      /** Run a Command by its palette title. */
      runCommand(title: string): Chainable<void>;
      /** Press a shortcut on the body: "{ctrl}k", "{ctrl}e"… */
      shortcut(keys: string): Chainable<void>;
      /** Assert the Hub header shows this title (input for editable pages, heading for Scripture). */
      hubTitle(title: string): Chainable<void>;
      /**
       * Wait until a menu just used is gone. Until then Radix keeps pointer
       * events off the page and still means to move the focus.
       */
      menuClosed(): Chainable<void>;
      /**
       * Escape out of the open popover, and wait until it is gone: as it goes
       * it hands the focus back to its button, which closes one opened since.
       */
      closePopover(): Chainable<void>;
      /** Open a Tutorial from the current view's "?" (through its list when the view has several). */
      openTutorial(id: string): Chainable<void>;
      /** Assert the Tutorial panel is on this step (0-based). */
      tutorialStep(index: number): Chainable<void>;
      /** Go to the next step of the open Tutorial. */
      tutorialNext(): Chainable<void>;
      /** Click a Command link in the current step, by Command id. */
      tutorialCommand(id: string): Chainable<void>;
      /** Say the last step is done, and check the Tutorial is finished. */
      tutorialDone(): Chainable<void>;
      /**
       * Answer the Skin gallery's commands from the repo's own `skins/` folder,
       * so no spec reaches GitHub (PLAN §26.11). `fail` makes the index fetch fail.
       */
      stubSkinGallery(opts?: { fail?: boolean }): Chainable<void>;
      /**
       * Start the Timeline unfiltered: the kinds, the cull, Event lines and the
       * folded sections are Device settings, and the open Vault's hidden Lanes
       * are kept per Vault.
       */
      resetTimelineFilters(): Chainable<void>;
      /**
       * Narrow the Timeline to the titles holding `text`, as a user does: type
       * it in the search, then "Show only matches for '…'" (PLAN §48).
       */
      showOnlyMatches(text: string): Chainable<void>;
      /** Undo `showOnlyMatches`: Clear filters, so the Timeline's other filters go too. */
      clearTimelineFilters(): Chainable<void>;
      /** Find a document summary by title in the engine. */
      docByTitle<T = { id: string; path: string; title: string; type: string }>(title: string): Chainable<T>;
      /** Wait until the document with this title is the file at `path`: a move is written a moment after the click or drop. */
      docAt(title: string, path: string): Chainable<void>;
    }
  }
}

const bridge = Cypress.expose("bridge") as string;

const invoke = (cmd: string, args: Record<string, unknown> = {}) =>
  cy.request({ method: "POST", url: `${bridge}/invoke/${cmd}`, body: args, headers: { "content-type": "application/json" } }).then((r) => r.body);

/**
 * The commands the support hooks run around a spec, before the test copy is
 * open and after it is let go (cypress/support/e2e.ts). They touch settings,
 * not a Vault's files; every other command is refused unless a test copy is
 * the open Vault.
 */
const AROUND_A_SPEC = new Set([
  "get_settings",
  "set_language",
  "set_map_filters",
  "set_map_type",
  "set_timeline_filters",
  "set_timeline_folded_sections",
  "open_vault",
  "close_vault",
  "forget_vault",
]);

/**
 * Fail the run at once unless the open Vault is a marked test copy
 * (scripts/test-vaults.mjs). The dev app shares the installed app's settings:
 * if it restarts mid-run it reopens the developer's own Vault, and a spec must
 * never write to, or even drive the UI over, one of those. With `orNone`, no
 * Vault open at all also passes (the onboarding wizard's specs close it).
 */
function refuseUnlessTestVault(orNone = false) {
  return invoke("get_settings").then((s: { vault_path: string | null }) =>
    cy.task<string[]>("vault:testVaults", s.vault_path ? [s.vault_path] : []).then((test) => {
      if (test.length > 0 || (orNone && !s.vault_path)) return;
      // Stop the whole run, not only this test: every later spec would meet
      // the same Vault.
      (Cypress as unknown as { stop?: () => void }).stop?.();
      throw new Error(
        `Refusing to run: the open Vault is not a test copy (${s.vault_path ?? "none"}).`,
      );
    }),
  );
}

Cypress.Commands.add("bridge", (cmd, args = {}) => {
  if (AROUND_A_SPEC.has(cmd)) return invoke(cmd, args);
  return refuseUnlessTestVault(true).then(() => invoke(cmd, args));
});

// Every read goes through the one `query` command, so a spec asks the same way
// the app does; `Answer` is a tagged union and the value is what the caller wants.
Cypress.Commands.add("query", (q) =>
  cy.bridge<{ kind: string; value: unknown }>("query", { query: q }).then((a) => a.value),
);

Cypress.Commands.add("resetTimelineFilters", () => {
  cy.bridge("set_timeline_filters", { hiddenTypes: [], inView: true, eventLines: false });
  cy.bridge("set_timeline_folded_sections", { kinds: [] });
  cy.bridge<{ meta: { id: string } }>("vault_info").then((info) =>
    cy.bridge("set_timeline_hidden_lanes", { vaultId: info.meta.id, ids: [] }),
  );
});

Cypress.Commands.add("openApp", () => {
  refuseUnlessTestVault();
  cy.visit("/");
  cy.get("[data-testid=home-recent]", { timeout: 15000 }).should("exist");
  // Once more with the page up: the app may have restarted while it loaded.
  refuseUnlessTestVault();
});

/** A popup on its way out. As it goes it hands the focus back to its button. */
const CLOSING = ["dialog", "sheet", "popover", "dropdown-menu", "select"]
  .map((p) => `[data-slot=${p}-content][data-state=closed]`)
  .join(", ");

Cypress.Commands.add("palette", (query) => {
  // The palette would lose the focus to a popup still closing, and close.
  cy.get(CLOSING).should("not.exist");
  cy.get("body").type("{ctrl}k");
  cy.get("[data-testid=palette]").should("be.visible");
  return cy.get("[data-testid=palette] input[cmdk-input]").clear().type(query);
});

/**
 * Click the document hit with this title. Only document hits, not any item:
 * the "New · <query>" item holds the typed title too and shows before the
 * search answers, so a plain `[cmdk-item]` match could land on it.
 */
function pickDoc(title: string, exact = false) {
  if (exact)
    cy.get("[data-testid=palette] [data-testid=palette-doc-name]")
      .filter((_, el) => el.textContent?.trim() === title)
      .first()
      .click();
  else cy.contains("[data-testid=palette] [data-testid=palette-doc]", title).click();
  cy.get("[data-testid=palette]").should("not.exist");
}

Cypress.Commands.add("openDoc", (title, opts) => {
  cy.palette(title);
  pickDoc(title, opts?.exact);
});

Cypress.Commands.add("searchDoc", (title) => {
  cy.get("[data-testid=sidebar-search]").click();
  cy.get("[data-testid=palette] input[cmdk-input]").type(title);
  pickDoc(title);
});

Cypress.Commands.add("runCommand", (title) => {
  cy.palette(">" + title);
  cy.get("[data-testid=palette] [cmdk-item]").contains(title).click();
  cy.get("[data-testid=palette]").should("not.exist");
});

Cypress.Commands.add("shortcut", (keys) => {
  cy.get("body").type(keys);
});

Cypress.Commands.add("menuClosed", () => {
  cy.get("[role=menu]").should("not.exist");
  cy.get("body").should("not.have.css", "pointer-events", "none");
});

Cypress.Commands.add("closePopover", () => {
  cy.get("body").type("{esc}");
  cy.get("[data-slot=popover-content]").should("not.exist");
});

Cypress.Commands.add("showOnlyMatches", (text) => {
  cy.get("[data-testid=tl-search]").clear().type(text);
  cy.get("[data-testid=tl-search-only]").click();
  cy.get("[data-testid=tl-search]").should("have.value", "");
});

Cypress.Commands.add("clearTimelineFilters", () => {
  cy.get("[data-testid=tl-filter]").click();
  cy.get("[data-testid=tl-filter-clear]").click();
  cy.closePopover();
});

Cypress.Commands.add("hubTitle", (title) => {
  cy.get("[data-testid=hub-header]").should(($h) => {
    const input = $h.find("[data-testid=doc-title]");
    if (input.length) expect(input.val()).to.equal(title);
    else expect($h.find("h1").text()).to.contain(title);
  });
});

Cypress.Commands.add("docByTitle", (title) =>
  cy.query<{ id: string; path: string; title: string; type: string }[]>({ kind: "list", docType: null }).then((docs) => {
    const d = docs.find((x) => x.title === title);
    expect(d, `document "${title}"`).to.exist;
    // `T` is the caller's to name, so what is found is unknown here.
    return d as unknown;
  }),
);

Cypress.Commands.add("docAt", (title, path) => {
  until(`"${title}" at ${path}`, () => cy.docByTitle(title), (d) => d.path === path);
});

export {};

Cypress.Commands.add("openTutorial", (id) => {
  cy.get("[data-testid=tutorial-button]").first().click();
  cy.get("[data-testid=tutorial-panel]").should("be.visible");
  cy.get("[data-testid=tutorial-panel]").then(($p) => {
    if ($p.find("[data-testid=tutorial-list]").length) cy.get(`[data-testid=tutorial-list-item][data-id="${id}"]`).click();
  });
  cy.get("[data-testid=tutorial-body]").should("have.attr", "data-id", id);
});

Cypress.Commands.add("tutorialStep", (index) => {
  cy.get(`[data-testid=tutorial-step][data-index=${index}]`).should("have.attr", "data-current", "true");
});

Cypress.Commands.add("tutorialNext", () => {
  cy.get("[data-testid=tutorial-next]").click();
});

Cypress.Commands.add("tutorialCommand", (id) => {
  cy.get(`[data-testid=tutorial-step][data-current=true] [data-testid=command-link][data-command="${id}"]`).first().should("have.attr", "data-available", "true").click();
});

Cypress.Commands.add("tutorialDone", () => {
  cy.get("[data-testid=tutorial-done]").click();
  cy.get("[data-testid=tutorial-again]").should("exist");
});

Cypress.Commands.add("stubSkinGallery", (opts = {}) => {
  if (opts.fail) {
    cy.intercept("POST", "**/invoke/skin_gallery", { statusCode: 500, body: { error: "offline" } }).as("skinGallery");
    return;
  }
  cy.readFile<{ skins: { file: string }[] }>("skins/index.json").then((index) => {
    const files: Record<string, unknown> = {};
    for (const s of index.skins) cy.readFile(`skins/${s.file}`).then((skin) => (files[s.file] = skin));
    cy.intercept("POST", "**/invoke/skin_gallery", { body: index }).as("skinGallery");
    cy.intercept("POST", "**/invoke/gallery_skin", (req) => {
      const skin = files[(req.body as { file: string }).file];
      req.reply(skin ? { body: skin } : { statusCode: 500, body: { error: "not in the gallery" } });
    }).as("gallerySkin");
  });
});
