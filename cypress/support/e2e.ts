/// <reference types="cypress" />
import "./commands";
import { openFreshVault } from "./vault";

// No `keystrokeDelay` here: a pause is a timer per key, and Chromium at times
// slows timers to one a second, which leaves a test typing until it times out.

// Each spec gets a fresh copy of the demo vault opened through the engine's
// dev bridge; the vault that was open before the spec is reopened afterwards.
let original: string | null = null;
let originalLang = "en";
type MapFilters = { books: number[]; mentionedOnly: boolean; colorBy: string };
const NO_MAP_FILTERS: MapFilters = { books: [], mentionedOnly: false, colorBy: "kind" };
let originalMap: MapFilters = NO_MAP_FILTERS;
type TimelineFilters = { hiddenTypes: string[]; inView: boolean; eventLines: boolean };
const NO_TIMELINE_FILTERS: TimelineFilters = { hiddenTypes: [], inView: true, eventLines: true };
let originalTimeline: TimelineFilters = NO_TIMELINE_FILTERS;

before(() => {
  // A phone draws its scrollbars over the page. Here they would take 10 px of
  // its width on some systems, and a view that fits a phone would not fit.
  cy.then(() =>
    Cypress.automation("remote:debugger:protocol", {
      command: "Emulation.setScrollbarsHidden",
      params: { hidden: true },
    }),
  );
  cy.bridge<{
    vault_path: string | null;
    lang: string;
    map_books?: number[];
    map_mentioned_only?: boolean;
    map_color_by?: string;
    timeline_hidden_types?: string[];
    timeline_in_view?: boolean;
    timeline_event_lines?: boolean;
  }>("get_settings").then((s) => {
    original = s.vault_path;
    originalLang = s.lang;
    originalMap = { books: s.map_books ?? [], mentionedOnly: s.map_mentioned_only ?? false, colorBy: s.map_color_by ?? "kind" };
    originalTimeline = {
      hiddenTypes: s.timeline_hidden_types ?? [],
      inView: s.timeline_in_view ?? true,
      eventLines: s.timeline_event_lines ?? true,
    };
  });
  // The Map's filters are Device settings, kept outside the vault: a Book
  // filter left set (by the reader, or a spec that stopped halfway) shows a
  // few of the demo Places and fails every spec that counts pins.
  cy.bridge("set_map_filters", NO_MAP_FILTERS);
  // The Timeline's kinds, in-view mode and Event lines are Device settings too:
  // a kind one spec turned off (Events, say) would take its Lanes from the next.
  cy.bridge("set_timeline_filters", NO_TIMELINE_FILTERS);
  // Specs assert English strings; the app may have been left in another language.
  cy.bridge("set_language", { lang: "en" });
  openFreshVault();
});

after(() => {
  // The editor and the Board save on a debounce (700 ms): a spec that ends
  // right after typing would have that save land in a vault already closed.
  cy.wait(1000);
  // Leave the page: one still reading a Vault that closes under it logs an error.
  cy.window().then((win) => {
    win.location.href = "about:blank";
  });
  cy.location("href").should("equal", "about:blank");
  cy.bridge("set_language", { lang: originalLang });
  cy.bridge("set_map_filters", originalMap);
  cy.bridge("set_timeline_filters", originalTimeline);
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
    // Set location's Leaflet tile fetches are blocked offline; not an app error.
    if (/tile\.openstreetmap\.org|Failed to load resource/.test(text)) return;
    throw new Error("console.error: " + text);
  });
});
