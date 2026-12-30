/// <reference types="cypress" />
import "./commands";
import { hideScrollbars, needWebGL2, onlyChosenCases } from "./page";
import { openFreshVault } from "./vault";

// No `keystrokeDelay` here: a pause is a timer per key, and Chromium at times
// slows timers to one a second, which leaves a test typing until it times out.

onlyChosenCases();
needWebGL2();

// Each spec gets a fresh copy of the demo vault opened through the engine's
// dev bridge; the vault that was open before the spec is reopened afterwards.
let original: string | null = null;
let originalLang = "en";
type MapFilters = { books: number[]; mentionedOnly: boolean; colorBy: string };
const NO_MAP_FILTERS: MapFilters = { books: [], mentionedOnly: false, colorBy: "kind" };
let originalMap: MapFilters = NO_MAP_FILTERS;
let originalMapType = "atlas";
type TimelineFilters = { hiddenTypes: string[]; inView: boolean; eventLines: boolean };
// Event lines off: only the Event pointed at or picked draws its line (spec #384).
const NO_TIMELINE_FILTERS: TimelineFilters = { hiddenTypes: [], inView: true, eventLines: false };
let originalTimeline: TimelineFilters = NO_TIMELINE_FILTERS;
let originalFolded: string[] = [];

before(() => {
  hideScrollbars();
  cy.bridge<{
    vault_path: string | null;
    lang: string;
    map_books?: number[];
    map_mentioned_only?: boolean;
    map_color_by?: string;
    map_type?: string;
    timeline_hidden_types?: string[];
    timeline_in_view?: boolean;
    timeline_all_event_lines?: boolean;
    timeline_folded_sections?: string[];
  }>("get_settings").then((s) => {
    original = s.vault_path;
    originalLang = s.lang;
    originalMap = { books: s.map_books ?? [], mentionedOnly: s.map_mentioned_only ?? false, colorBy: s.map_color_by ?? "kind" };
    originalMapType = s.map_type ?? "atlas";
    originalTimeline = {
      hiddenTypes: s.timeline_hidden_types ?? [],
      inView: s.timeline_in_view ?? true,
      eventLines: s.timeline_all_event_lines ?? false,
    };
    originalFolded = s.timeline_folded_sections ?? [];
  });
  // The Map's filters are Device settings, kept outside the vault: a Book
  // filter left set (by the reader, or a spec that stopped halfway) shows a
  // few of the demo Places and fails every spec that counts pins.
  cy.bridge("set_map_filters", NO_MAP_FILTERS);
  // The map type too (ADR 0030): every spec starts on Atlas, the default.
  cy.bridge("set_map_type", { mapType: "atlas" });
  // The Timeline's kinds, in-view mode and Event lines are Device settings too:
  // a kind one spec turned off (Events, say) would take its Lanes from the next.
  cy.bridge("set_timeline_filters", NO_TIMELINE_FILTERS);
  // And its folded sections (spec #384): a folded section has no rows to find.
  cy.bridge("set_timeline_folded_sections", { kinds: [] });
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
  cy.bridge("set_map_type", { mapType: originalMapType });
  cy.bridge("set_timeline_filters", originalTimeline);
  cy.bridge("set_timeline_folded_sections", { kinds: originalFolded });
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
// Stricter than failOnConsoleErrors (./page), which the component tests use:
// here only the Leaflet tile fetches are let through.
Cypress.on("window:before:load", (win) => {
  cy.stub(win.console, "error").callsFake((...args: unknown[]) => {
    const text = args.map(String).join(" ");
    // Set location's small Leaflet map still fetches OpenStreetMap tiles past
    // zoom 7 (until #412's part 3), blocked offline: not an app error. Only
    // those: the Map asks nothing of the network (ADR 0030), so any other
    // failed request is one.
    if (/tile\.openstreetmap\.org/.test(text)) return;
    throw new Error("console.error: " + text);
  });
});
