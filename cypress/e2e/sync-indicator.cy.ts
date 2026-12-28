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
      progress: Progress | null;
      paused: string[];
    };
type Progress = { sync: number; done: number; total: number; bytes_done: number; bytes_total: number };

const MB = 1_000_000;
/** The sync's counts (#310): changes done and in all, bytes of pictures done and in all. */
const counts = (done: number, total: number, bytes_done = 0, bytes_total = 0): Progress => ({ sync: 1, done, total, bytes_done, bytes_total });

const hex = (byte: number) => byte.toString(16).padStart(2, "0").repeat(32);
const member = (byte: number, name: string, platform = "linux"): Member => ({ node: Array(32).fill(byte), device_id: `dev${byte}`, name, platform });

/**
 * This Device (0x01) with Paul's iPhone (0x02) and a desktop (0x03); `online`
 * are the others online now. `started` is the last Round started, `ended` the
 * last Round that ended with each Device, by its byte. `progress` is how far
 * the sync has got (#310), null for nothing to sync. `paused` are the
 * Devices that went offline with changes still to sync (#313), by byte.
 */
function running(online: number[], started = 0, ended: Record<number, number> = {}, progress: Progress | null = null, paused: number[] = []): Status {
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
    progress,
    paused: paused.map(hex),
  };
}

/** The iPhone (0x02) went offline with changes still to sync (#313); the desktop is online. */
const paused = (progress: Progress | null = null) => running([3], 0, {}, progress, [2]);

/** Both Devices online, syncing with these counts. */
const syncing = (p: Progress) => running([2, 3], 0, {}, p);

/** Record every `data-sync-state` the indicators take from now on, in `window.__syncStates`. */
function recordStates() {
  cy.window().then((win) => {
    const w = win as unknown as { __syncStates: string[] };
    w.__syncStates = [];
    new win.MutationObserver((records) => {
      for (const r of records) {
        const el = r.target as Element;
        const state = el.getAttribute?.("data-sync-state");
        if (state) w.__syncStates.push(state);
        if (r.type === "childList") r.addedNodes.forEach((n) => n instanceof win.Element && n.querySelectorAll("[data-sync-state]").forEach((e) => w.__syncStates.push(e.getAttribute("data-sync-state") ?? "")));
      }
    }).observe(win.document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-sync-state"] });
  });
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
      // The status is there before it fills, so a screen reader hears it.
      cy.get("[data-testid=pairing-sync-now-status]").should("have.attr", "role", "status").and("have.text", "");
      cy.get("[data-testid=pairing-sync-now]").click();
      cy.get("[data-testid=pairing-sync-now]").should("have.attr", "data-sync-now", "none").and("contain", "No device online");
      cy.get("[data-testid=pairing-sync-now-status]").should("have.text", "No device online");
      cy.get("[data-testid=pairing-sync-now] .animate-spin").should("not.exist");
    });

    it("Sync now spins from the press, before the engine has answered (#299 review F8)", () => {
      playEngine(running([2], 5, { 2: 5 }));
      cy.intercept("POST", "**/invoke/pairing_sync_now", (req) => req.reply({ body: current, delay: 1500 })).as("syncNow");
      cy.openApp();
      footer().find("[data-testid=sync-indicator]").click();
      cy.get("[data-testid=pairing-sync-now]").click();
      cy.get("[data-testid=pairing-sync-now]", { timeout: 800 }).should("have.attr", "data-sync-now", "syncing").and("be.disabled");
      cy.wait("@syncNow");
      cy.get("[data-testid=pairing-sync-now]").should("have.attr", "data-sync-now", "syncing");
      announce(running([2], 6, { 2: 6 }));
      cy.get("[data-testid=pairing-sync-now]").should("have.attr", "data-sync-now", "idle");
      // With no Device online there is nothing to wait for the answer for.
      announce(running([], 6));
      cy.get("[data-testid=pairing-activity-words]").should("contain", "No device online");
      cy.get("[data-testid=pairing-sync-now]").click();
      cy.get("[data-testid=pairing-sync-now]", { timeout: 800 }).should("have.attr", "data-sync-now", "none");
    });

    it("keeps a failed Round's error in Settings until the next Sync now (#299 review F3, F12)", () => {
      playEngine(running([2], 5, { 2: 5 }));
      playSyncNow();
      cy.openApp();
      footer().find("[data-testid=sync-indicator]").click();
      cy.get("[data-testid=pairing-sync-now]").should("be.visible");
      cy.window().then((win) => {
        const emit = (win as unknown as { __devEmit: (e: string, p: unknown) => void }).__devEmit;
        emit("pairing:event", { kind: "error", message: "iPhone: unexpected reply" });
      });
      cy.get("[data-testid=pairing-activity]").should("contain", "unexpected reply");
      // What the engine announces next, as it does after every Round, and
      // another Device coming online.
      announce(running([2], 6, { 2: 6 }));
      cy.window().then((win) => {
        const emit = (win as unknown as { __devEmit: (e: string, p: unknown) => void }).__devEmit;
        emit("pairing:event", { kind: "peer", node: "03".repeat(32), connected: true });
      });
      cy.wait(300);
      cy.get("[data-testid=pairing-activity]").should("contain", "unexpected reply");
      cy.get("[data-testid=pairing-sync-now]").click();
      cy.get("[data-testid=pairing-activity]").should("not.contain", "unexpected reply");
      announce(running([2], 7, { 2: 7 }));
      // A press that fails says why, and only until one that works.
      cy.intercept("POST", "**/invoke/pairing_sync_now", { statusCode: 500, body: { error: "no Vault is open" } });
      cy.get("[data-testid=pairing-sync-now]").should("have.attr", "data-sync-now", "idle").click();
      cy.get("[data-testid=pairing-error]").should("contain", "no Vault is open");
      cy.get("[data-testid=pairing-sync-now]").should("have.attr", "data-sync-now", "idle");
      playSyncNow();
      cy.get("[data-testid=pairing-sync-now]").click();
      cy.get("[data-testid=pairing-error]").should("not.exist");
    });

    it("while changes sync, shows the counts and a bar that never moves back, and the pictures' size (#310)", () => {
      playEngine(running([2, 3]));
      cy.openApp();
      footer().find("[data-testid=sync-indicator]").should("contain", "Synced · 2 devices");
      announce(syncing(counts(37, 120, 12 * MB, 48 * MB)));
      footer().find("[data-testid=sync-indicator]").should("have.attr", "data-sync-state", "syncing");
      footer().find("[data-testid=sync-indicator-words]").should("have.text", "Syncing 37 of 120 changes");
      footer().find("[data-testid=sync-indicator-bytes]").should("have.text", "12 of 48 MB");
      footer().find("[data-testid=sync-progress]").should("have.attr", "role", "progressbar").and("have.attr", "aria-valuenow", "31");
      // Beside the button, not in it, so it is exposed as a progress bar.
      footer().find("[data-testid=sync-indicator] [data-testid=sync-progress]").should("not.exist");
      // A screen reader hears the state, not each step.
      cy.get("[data-testid=sync-indicator-status]").should("have.attr", "role", "status").and("have.text", "Syncing…");
      // Another Device's lists come: the total grows, the bar holds still.
      announce(syncing(counts(38, 200, 13 * MB, 48 * MB)));
      footer().find("[data-testid=sync-indicator-words]").should("have.text", "Syncing 38 of 200 changes");
      footer().find("[data-testid=sync-progress]").should("have.attr", "aria-valuenow", "31");
      cy.get("[data-testid=sync-indicator-status]").should("have.text", "Syncing…");
      // Past it, the bar moves on; once every picture is in, the size goes.
      announce(syncing(counts(150, 200, 48 * MB, 48 * MB)));
      footer().find("[data-testid=sync-progress]").should("have.attr", "aria-valuenow", "75");
      footer().find("[data-testid=sync-indicator-bytes]").should("not.exist");
      // Settings → Sync shows the same words.
      footer().find("[data-testid=sync-indicator]").click();
      cy.get("[data-testid=pairing-activity-words]").should("have.text", "Syncing 150 of 200 changes");
      // Over.
      announce(running([2, 3]));
      cy.get("[data-testid=pairing-activity-words]").should("have.text", "Synced · 2 devices");
      footer().find("[data-testid=sync-indicator]").should("have.attr", "data-sync-state", "synced");
      footer().find("[data-testid=sync-progress]").should("not.exist");
    });

    it("a sync over within half a second does not flash (#310)", () => {
      playEngine(running([2, 3]));
      cy.openApp();
      footer().find("[data-testid=sync-indicator]").should("contain", "Synced · 2 devices");
      recordStates();
      announce(syncing(counts(1, 3)));
      cy.wait(200);
      announce(running([2, 3]));
      cy.wait(1000);
      footer().find("[data-testid=sync-indicator]").should("have.attr", "data-sync-state", "synced");
      cy.window().its("__syncStates").should("not.include", "syncing");
    });

    it("when a Device goes offline with changes still to sync, says Sync paused with its name, no dialog, no retry (#313)", () => {
      playEngine(running([2, 3]));
      cy.openApp();
      footer().find("[data-testid=sync-indicator]").should("have.attr", "data-sync-state", "synced");
      announce(paused());
      footer().find("[data-testid=sync-indicator]").should("have.attr", "data-sync-state", "paused");
      footer().find("[data-testid=sync-indicator-words]").should("have.text", "Sync paused — Paul's iPhone went offline");
      footer().find("[data-testid=sync-indicator-device]").should("have.text", "Paul's iPhone");
      footer().find("[data-testid=sync-indicator]").should("have.attr", "data-sync-icon", "paused");
      cy.get("[data-testid=sync-indicator-status]").should("have.text", "Sync paused — Paul's iPhone went offline");
      footer().find("[data-testid=sync-indicator] button").should("not.exist");
      cy.get("[role=dialog]:not([data-mobile=true]), [role=alertdialog]").should("not.exist");
      // Settings → Sync shows the same words.
      footer().find("[data-testid=sync-indicator]").click();
      cy.get("[data-testid=pairing-activity-words]").should("have.text", "Sync paused — Paul's iPhone went offline");
      // Back, and a Round with it completes: it clears by itself.
      announce(running([2, 3]));
      cy.get("[data-testid=pairing-activity-words]").should("have.text", "Synced · 2 devices");
      footer().find("[data-testid=sync-indicator]").should("have.attr", "data-sync-state", "synced");
    });

    it("syncing wins over paused, paused over idle; removing the Device clears it (#313)", () => {
      playEngine(paused());
      cy.openApp();
      footer().find("[data-testid=sync-indicator]").should("have.attr", "data-sync-state", "paused");
      // Another Device syncs meanwhile: syncing shows, then paused again once it is over.
      announce(paused(counts(3, 9)));
      footer().find("[data-testid=sync-indicator]").should("have.attr", "data-sync-state", "syncing");
      footer().find("[data-testid=sync-indicator-words]").should("have.text", "Syncing 3 of 9 changes");
      announce(paused());
      footer().find("[data-testid=sync-indicator]").should("have.attr", "data-sync-state", "paused");
      // The iPhone is removed: it is no longer a member, nothing is paused.
      cy.then(() => {
        const s = paused();
        if (s.state === "running") s.members = s.members.filter((m) => m.node[0] !== 2);
        announce(s);
      });
      footer().find("[data-testid=sync-indicator]").should("have.attr", "data-sync-state", "synced").and("contain", "Synced · 1 device");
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
      announce(paused());
      compact().should("have.attr", "data-sync-state", "paused").and("have.attr", "aria-label", "Sync paused — Paul's iPhone went offline");
      compact().should("have.attr", "data-sync-icon", "paused");
      fitsTopBar();
      announce({ state: "damaged", message: "The Pairing data of this Vault could not be read." });
      compact().should("have.attr", "data-sync-state", "damaged").and("have.attr", "aria-label", "Sync paused");
      announce({ state: "not_paired" });
      compact().should("not.exist");
    });

    it("while syncing, is a ring that fills, labelled with the full text (#310)", () => {
      playEngine(running([2, 3]));
      cy.openApp();
      hideSidebar();
      compact().should("have.attr", "data-sync-state", "synced");
      announce(syncing(counts(37, 120, 12 * MB, 48 * MB)));
      compact().should("have.attr", "data-sync-state", "syncing").and("have.attr", "aria-label", "Syncing 37 of 120 changes · 12 of 48 MB");
      compact().find("[data-testid=sync-ring]").should("have.attr", "data-value", "0.308");
      announce(syncing(counts(90, 120)));
      compact().should("have.attr", "aria-label", "Syncing 90 of 120 changes");
      compact().find("[data-testid=sync-ring]").should("have.attr", "data-value", "0.750");
      fitsTopBar();
      // All counted so far is done, but the sync still runs: the ring keeps a
      // gap that can be seen, which round ends would cover.
      announce(syncing(counts(120, 120)));
      compact().should("have.attr", "aria-label", "Syncing 120 of 120 changes");
      compact()
        .find("[data-testid=sync-ring] circle")
        .last()
        .should("have.attr", "stroke-linecap", "butt")
        .and(($c) => {
          const [drawn, whole] = $c.attr("stroke-dasharray")!.split(" ").map(Number);
          expect(drawn / whole, "how much of the ring is drawn").to.be.at.most(0.951);
        });
      announce(running([2, 3]));
      compact().should("have.attr", "data-sync-state", "synced").find("[data-testid=sync-ring]").should("not.exist");
    });

    it("opening another page mid-sync keeps it syncing, its ring where it got, and a screen reader hears the state", () => {
      playEngine(running([2, 3]));
      cy.openApp();
      hideSidebar();
      // The sidebar is not mounted beside the page on a phone, collapsed on a computer.
      if (phone) cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
      announce(syncing(counts(37, 120)));
      compact().should("have.attr", "data-sync-state", "syncing").find("[data-testid=sync-ring]").should("have.attr", "data-value", "0.308");
      cy.get("[data-testid=sync-indicator-status]").should("have.attr", "role", "status").and("have.text", "Syncing…");
      // Another Device's lists come: the total grows, the ring holds still.
      announce(syncing(counts(38, 200)));
      compact().should("have.attr", "aria-label", "Syncing 38 of 200 changes").find("[data-testid=sync-ring]").should("have.attr", "data-value", "0.308");
      recordStates();
      cy.openDoc("Endurance in trials");
      cy.get("[data-testid=doc-title]").should("have.value", "Endurance in trials");
      cy.get("[data-testid=talk]").closest("[data-testid=pane]").find("header [data-testid=sync-indicator-compact]").should("have.attr", "data-sync-state", "syncing");
      compact().find("[data-testid=sync-ring]").should("have.attr", "data-value", "0.308");
      cy.window().its("__syncStates").should("not.include", "synced");
      cy.get("[data-testid=sync-indicator-status]").should("have.text", "Syncing…");
      if (phone) cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
      // Over: the status says so.
      announce(running([2, 3]));
      compact().should("have.attr", "data-sync-state", "synced");
      cy.get("[data-testid=sync-indicator-status]").should("have.text", "Synced · 2 devices");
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
      if (phone) cy.get("[data-testid=doc-more]").click();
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
