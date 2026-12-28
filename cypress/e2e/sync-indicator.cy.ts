// The sync indicator (spec #299). One machine cannot pair with itself, so
// this spec plays the engine: the Pairing status command is answered with
// `cy.intercept`, and a change is announced as the engine does, with a
// `pairing:event` `sync_state` (`window.__devEmit`, src/lib/devbridge.ts).
type Member = { node: number[]; device_id: string; name: string; platform: string };
type Status =
  | { state: "not_paired" }
  | { state: "starting" }
  | { state: "damaged"; message: string }
  | {
      state: "running";
      node: string;
      relay: null;
      connected: string[];
      pending: Member[];
      members: Member[];
      joining: boolean;
      round_started: number;
      round_ended: Record<string, number>;
    };

const hex = (byte: number) => byte.toString(16).padStart(2, "0").repeat(32);
const member = (byte: number, name: string, platform = "linux"): Member => ({ node: Array(32).fill(byte), device_id: `dev${byte}`, name, platform });

/**
 * This Device (0x01) with Paul's iPhone (0x02) and a desktop (0x03); `online`
 * are the others online now. `started` is the last Round started, `ended` the
 * last Round that ended with each Device, by its byte.
 */
function running(online: number[], started = 0, ended: Record<number, number> = {}): Status {
  return {
    state: "running",
    node: hex(1),
    relay: null,
    connected: online.map(hex),
    pending: [],
    members: [member(1, "Laptop"), member(2, "Paul's iPhone", "ios"), member(3, "Study desktop")],
    joining: false,
    round_started: started,
    round_ended: Object.fromEntries(Object.entries(ended).map(([b, r]) => [hex(Number(b)), r])),
  };
}

/** What the played engine answers the Pairing status command with. */
let current: Status = { state: "not_paired" };

/** Answer the Pairing status command with whatever `current` holds. Before `cy.openApp()`. */
function playEngine(first: Status) {
  current = first;
  cy.intercept("POST", "**/invoke/pairing_status", (req) => req.reply(current));
}

/** "Sync now": the played engine answers with the status as it is at the press. */
function playSyncNow() {
  cy.intercept("POST", "**/invoke/pairing_sync_now", (req) => req.reply(current)).as("syncNow");
}

/** The engine's sync state changes to `next`, and it says so. */
function announce(next: Status) {
  cy.then(() => {
    current = next;
  });
  cy.window().then((win) => {
    (win as unknown as { __devEmit: (e: string, p: unknown) => void }).__devEmit("pairing:event", { kind: "sync_state" });
  });
}

const sizes = [
  { name: "desktop", width: 1280, height: 800 },
  { name: "phone", width: 390, height: 844 },
] as const;

for (const size of sizes) {
  describe(`Sync indicator (${size.name})`, () => {
    const phone = size.name === "phone";
    beforeEach(() => cy.viewport(size.width, size.height));

    /** The sidebar footer: on a phone the sidebar is a sheet, opened first. */
    const footer = () => {
      if (phone) {
        cy.get("body").then(($b) => {
          if ($b.find("[data-sidebar=sidebar][data-mobile=true]").length === 0) cy.get("[data-sidebar=trigger]").first().click();
        });
        cy.get("[data-sidebar=sidebar][data-mobile=true]").should("be.visible");
      }
      return cy.get("[data-sidebar=footer]");
    };

    it("shows nothing when this Device is not paired", () => {
      playEngine({ state: "not_paired" });
      cy.openApp();
      footer().find("[data-testid=nav-settings]").should("be.visible");
      footer().find("[data-testid=sync-indicator]").should("not.exist");
    });

    it("says Connecting… while Pairing starts, then the Devices online once it runs", () => {
      playEngine({ state: "starting" });
      cy.openApp();
      footer().find("[data-testid=sync-indicator]").should("contain", "Connecting…");
      announce(running([2, 3]));
      footer().find("[data-testid=sync-indicator]").should("contain", "Synced · 2 devices");
      announce(running([2]));
      footer().find("[data-testid=sync-indicator]").should("contain", "Synced · 1 device");
      announce(running([]));
      footer().find("[data-testid=sync-indicator]").should("contain", "No device online");
      announce({ state: "not_paired" });
      footer().find("[data-testid=sync-indicator]").should("not.exist");
    });

    it("a Window opened later gets the whole state from the status command: Sync paused for damaged Pairing data", () => {
      playEngine({ state: "damaged", message: "The Pairing data of this Vault could not be read." });
      cy.openApp();
      footer().find("[data-testid=sync-indicator]").should("contain", "Sync paused");
      // Settings keeps showing the explanation.
      footer().find("[data-testid=sync-indicator]").click();
      cy.get("[data-testid=pairing-error]").should("contain", "could not be read");
    });

    it("tapping it opens Settings with the Sync card in view", () => {
      playEngine(running([2, 3]));
      cy.openApp();
      footer().find("[data-testid=sync-indicator]").click();
      if (phone) cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
      cy.get("[data-testid=settings-sync]").should(($card) => {
        const r = $card[0].getBoundingClientRect();
        expect(r.top, "the card's top is on screen").to.be.within(0, size.height / 2);
      });
      // Under the Devices, the indicator's words beside "Sync now".
      cy.get("[data-testid=pairing-activity]").within(() => {
        cy.get("[data-testid=pairing-activity-words]").should("contain", "Synced · 2 devices");
        cy.get("[data-testid=pairing-sync-now]").should("be.visible");
      });
      announce(running([]));
      cy.get("[data-testid=pairing-activity-words]").should("contain", "No device online");
    });

    it("Sync now spins until a Round started after the press has ended with every Device online (#312)", () => {
      // Round 5, with the desktop, is under way at the press.
      playEngine(running([2, 3], 5, { 2: 4, 3: 3 }));
      playSyncNow();
      cy.openApp();
      footer().find("[data-testid=sync-indicator]").click();
      cy.get("[data-testid=pairing-sync-now]").should("have.attr", "data-sync-now", "idle").click();
      cy.wait("@syncNow");
      const spinning = () => cy.get("[data-testid=pairing-sync-now]").should("have.attr", "data-sync-now", "syncing").find(".animate-spin").should("exist");
      spinning();
      // The Round under way ends: it started before the press, so it does not count.
      announce(running([2, 3], 5, { 2: 4, 3: 5 }));
      spinning();
      // The press's Rounds: the iPhone's (6) ends, the desktop's (7) is still going.
      announce(running([2, 3], 7, { 2: 6, 3: 5 }));
      spinning();
      announce(running([2, 3], 7, { 2: 6, 3: 7 }));
      cy.get("[data-testid=pairing-sync-now]").should("have.attr", "data-sync-now", "idle").and("contain", "Sync now").find(".animate-spin").should("not.exist");
    });

    it("Sync now with no Device online says so at once and does not spin (#312)", () => {
      playEngine(running([]));
      playSyncNow();
      cy.openApp();
      footer().find("[data-testid=sync-indicator]").click();
      cy.get("[data-testid=pairing-sync-now]").click();
      cy.get("[data-testid=pairing-sync-now]").should("have.attr", "data-sync-now", "none").and("contain", "No device online");
      cy.get("[data-testid=pairing-sync-now] .animate-spin").should("not.exist");
    });

    it("tapping it with Settings already open still brings the Sync card into view", () => {
      playEngine(running([2]));
      cy.openApp();
      if (phone) footer();
      cy.get("[data-testid=nav-settings]").click();
      if (phone) cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
      cy.get("[data-testid=settings-about]").scrollIntoView();
      footer().find("[data-testid=sync-indicator]").click();
      cy.get("[data-testid=settings-sync]").should(($card) => {
        expect($card[0].getBoundingClientRect().top).to.be.within(0, size.height / 2);
      });
    });
  });
}

/** The compact form in the top bar of the Pane `pane` (any Pane when omitted). */
const compact = (pane?: 0 | 1) =>
  cy.get(pane === undefined ? "[data-testid=sync-indicator-compact]" : `[data-testid=pane][data-pane=${pane}] [data-testid=sync-indicator-compact]`);

/** Hold the engine's answer for the next document read for `ms`, so the page shows its loading state. */
function slowDocument(ms = 4000) {
  cy.intercept("POST", "**/invoke/get_document", (req) => {
    req.on("response", (res) => {
      res.setDelay(ms);
    });
  });
}

/** The top bar holding the compact form keeps everything in its width (a phone has little room). */
function fitsTopBar() {
  cy.get("[data-testid=sync-indicator-compact]").closest("header").should(($h) => {
    expect($h[0].scrollWidth, "the top bar's content width").to.be.at.most($h[0].clientWidth);
  });
}

/** Start the next test on one Pane: the layout is kept per Device. */
function forgetPanes() {
  cy.window().then((w) => {
    for (const k of Object.keys(w.localStorage)) if (k.startsWith("synesis.panes:")) w.localStorage.removeItem(k);
  });
}

for (const size of sizes) {
  describe(`Sync indicator, compact form in the top bar (${size.name})`, () => {
    const phone = size.name === "phone";
    beforeEach(() => cy.viewport(size.width, size.height));

    /** Hide the sidebar: a phone never shows it beside the page; a computer collapses it. */
    const hideSidebar = () => {
      if (!phone) {
        cy.get("[data-testid=pane] header [data-sidebar=trigger]").first().click();
        cy.get("[data-slot=sidebar][data-state=collapsed]").should("exist");
      }
    };

    it("sits in the top bar only while the sidebar is hidden", () => {
      playEngine(running([2, 3]));
      cy.openApp();
      if (!phone) {
        // The sidebar shows the full form, so the top bar shows none.
        cy.get("[data-testid=sync-indicator]").should("be.visible");
        compact().should("not.exist");
      }
      hideSidebar();
      cy.get("[data-testid=home-recent]").closest("[data-testid=pane]").find("header [data-testid=sync-indicator-compact]").should("be.visible");
      if (!phone) {
        cy.get("[data-testid=pane] header [data-sidebar=trigger]").first().click();
        compact().should("not.exist");
      }
    });

    it("shows each state as an icon whose label is the full text", () => {
      playEngine({ state: "starting" });
      cy.openApp();
      hideSidebar();
      compact().should("have.attr", "data-sync-state", "connecting").and("have.attr", "aria-label", "Connecting…");
      announce(running([2, 3]));
      compact().should("have.attr", "data-sync-state", "synced").and("have.attr", "aria-label", "Synced · 2 devices");
      announce(running([]));
      compact().should("have.attr", "data-sync-state", "offline").and("have.attr", "aria-label", "No device online");
      announce({ state: "damaged", message: "The Pairing data of this Vault could not be read." });
      compact().should("have.attr", "data-sync-state", "damaged").and("have.attr", "aria-label", "Sync paused");
      announce({ state: "not_paired" });
      compact().should("not.exist");
    });

    it("is in the top bar of a document's page and a Hub page, their loading states included", () => {
      playEngine(running([2]));
      cy.openApp();
      hideSidebar();
      slowDocument();
      cy.openDoc("Endurance in trials");
      cy.get("[data-testid=doc-loading] header [data-testid=sync-indicator-compact]").should("be.visible");
      cy.get("[data-testid=doc-title]", { timeout: 10000 }).should("have.value", "Endurance in trials");
      cy.get("[data-testid=doc-loading]").should("not.exist");
      cy.get("[data-testid=talk]").closest("[data-testid=pane]").find("header [data-testid=sync-indicator-compact]").should("be.visible").and("have.attr", "aria-label", "Synced · 1 device");
      fitsTopBar();
      slowDocument();
      cy.openDoc("Paul");
      cy.get("[data-testid=hub-loading] header [data-testid=sync-indicator-compact]").should("be.visible");
      cy.hubTitle("Paul");
      cy.get("[data-testid=hub-loading]").should("not.exist");
      cy.get("[data-testid=hub-header]").closest("[data-testid=pane]").find("header [data-testid=sync-indicator-compact]").should("be.visible");
      fitsTopBar();
      // A whole-pane view's shared header has it too.
      cy.runCommand("Go to Library");
      cy.get("[data-testid=pane] header [data-testid=sync-indicator-compact]").should("be.visible");
    });

    it("tapping it opens Settings with the Sync card in view", () => {
      playEngine(running([2, 3]));
      cy.openApp();
      hideSidebar();
      compact().click();
      cy.get("[data-testid=settings-sync]").should(($card) => {
        expect($card[0].getBoundingClientRect().top, "the card's top is on screen").to.be.within(0, size.height / 2);
      });
      // Settings' own header keeps it.
      compact().should("be.visible");
    });

    it("shows none anywhere when this Device is not paired", () => {
      playEngine({ state: "not_paired" });
      cy.openApp();
      hideSidebar();
      cy.get("[data-testid=pane] header [data-sidebar=trigger]").should("be.visible");
      compact().should("not.exist");
      cy.openDoc("Endurance in trials");
      cy.get("[data-testid=doc-title]").should("have.value", "Endurance in trials");
      compact().should("not.exist");
    });

    it("shows none in the full-screen Delivery view", () => {
      playEngine(running([2, 3]));
      cy.openApp();
      hideSidebar();
      cy.openDoc("Talk on endurance");
      compact().should("be.visible");
      cy.get("[data-testid=deliver]").click();
      cy.get("[data-testid=delivery]").should("be.visible");
      compact().should("not.exist");
      cy.get("[data-testid=sync-indicator]").should("not.exist");
      cy.get("[data-testid=delivery-exit]").click();
      compact().should("be.visible");
    });
  });
}

describe("Sync indicator with two Panes", () => {
  beforeEach(() => cy.viewport(1400, 900));
  afterEach(forgetPanes);

  it("is in the first Pane's bar only", () => {
    playEngine(running([2, 3]));
    cy.openApp();
    forgetPanes();
    cy.openDoc("Endurance in trials");
    cy.get("[data-testid=pane][data-pane=0] .cm-content [data-link=\"Undeserved kindness in Romans\"]").first().click({ ctrlKey: true });
    cy.get("[data-testid=panes]").should("have.attr", "data-count", "2");
    // The sidebar shows the full form: no compact one in either bar.
    compact().should("not.exist");
    cy.get("[data-testid=pane][data-pane=0] header [data-sidebar=trigger]").click();
    compact(0).should("have.length", 1).and("be.visible");
    compact(1).should("not.exist");
    compact().should("have.length", 1);
    // The second Pane used last does not move it.
    cy.get("[data-testid=pane][data-pane=1] .cm-content").click();
    cy.get("[data-testid=pane][data-pane=1]").should("have.attr", "data-last-used", "true");
    compact(0).should("be.visible");
    compact(1).should("not.exist");
    // Closing the first Pane leaves one, which shows it.
    cy.get("[data-testid=pane][data-pane=0] [data-testid=pane-close]").click();
    cy.get("[data-testid=panes]").should("have.attr", "data-count", "1");
    compact().should("have.length", 1).and("be.visible");
  });
});

describe("Sync indicator in French", () => {
  it("speaks the app language", () => {
    playEngine(running([2, 3]));
    cy.openApp();
    cy.bridge("set_language", { lang: "fr" });
    cy.reload();
    cy.get("[data-testid=sync-indicator]", { timeout: 15000 }).should("contain", "Synchronisé · 2 appareils");
    cy.bridge("set_language", { lang: "en" });
  });
});
