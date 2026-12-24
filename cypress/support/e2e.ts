/// <reference types="cypress" />
import "./commands";
import { openFreshVault } from "./vault";

// Cypress 16 types with no pause between keys, faster than the app can draw a
// frame; 10 ms is what it waited before, and still faster than anyone types.
Cypress.Keyboard.defaults({ keystrokeDelay: 10 });

// Each spec gets a fresh copy of the demo vault opened through the engine's
// dev bridge; the vault that was open before the spec is reopened afterwards.
let original: string | null = null;
let originalLang = "en";
type MapFilters = { books: number[]; mentionedOnly: boolean; colorBy: string };
const NO_MAP_FILTERS: MapFilters = { books: [], mentionedOnly: false, colorBy: "kind" };
let originalMap: MapFilters = NO_MAP_FILTERS;

before(() => {
  cy.bridge<{ vault_path: string | null; lang: string; map_books?: number[]; map_mentioned_only?: boolean; map_color_by?: string }>(
    "get_settings",
  ).then((s) => {
    original = s.vault_path;
    originalLang = s.lang;
    originalMap = { books: s.map_books ?? [], mentionedOnly: s.map_mentioned_only ?? false, colorBy: s.map_color_by ?? "kind" };
  });
  // The Map's filters are Device settings, kept outside the vault: a Book
  // filter left set (by the reader, or a spec that stopped halfway) shows a
  // few of the demo Places and fails every spec that counts pins.
  cy.bridge("set_map_filters", NO_MAP_FILTERS);
  // Specs assert English strings; the app may have been left in another language.
  cy.bridge("set_language", { lang: "en" });
  openFreshVault();
});

after(() => {
  // The editor and the Board save on a debounce (700 ms): a spec that ends
  // right after typing would have that save land in a vault already closed.
  cy.wait(1000);
  cy.bridge("set_language", { lang: originalLang });
  cy.bridge("set_map_filters", originalMap);
  // Let go of the copy first: its index cannot be removed while it is open.
  // `vault:testVaults` (cypress.config.ts) tells a copy `vault:seed` made from
  // a real Vault that merely has a similar name.
  cy.task<string[]>("vault:testVaults", original ? [original] : []).then((test) => {
    if (original && test.length === 0) cy.bridge("open_vault", { path: original });
    else cy.bridge("close_vault");
  });
  // Every copy the app has listed, this spec's and any a crashed run left
  // (a spec's second copy, the onboarding's wizard-vault inside one): forget
  // it, so the vault list holds the user's vaults only, and remove it.
  cy.bridge<{ vaults: { id: string; path: string }[] }>("get_settings").then((s) => {
    cy.task<string[]>("vault:testVaults", s.vaults.map((v) => v.path)).then((test) => {
      for (const path of test) {
        for (const v of s.vaults.filter((v) => v.path === path)) cy.bridge("forget_vault", { id: v.id });
        cy.task("vault:remove", path);
      }
    });
  });
  cy.task("vault:remove", Cypress.expose("vault"));
});

// The app forwards console errors to the terminal; fail fast on any of them.
Cypress.on("window:before:load", (win) => {
  cy.stub(win.console, "error").callsFake((...args: unknown[]) => {
    const text = args.map(String).join(" ");
    // Leaflet tile fetches are blocked offline; not an app error.
    if (/tile\.openstreetmap\.org|Failed to load resource/.test(text)) return;
    throw new Error("console.error: " + text);
  });
});
