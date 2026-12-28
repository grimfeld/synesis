// Walks the Pairing Tutorial (docs/tutorials/pairing.en.md) as far as one
// Device can: showing the Invite and reading the list of Devices. The sync
// indicator and "Sync now" need another Device, so that step plays the engine
// as cypress/e2e/sync-indicator.cy.ts does. Joining needs a second Device, so
// the last step is only marked done (PLAN §25.13); cypress/e2e/pairing.cy.ts
// covers the approval dialog.

const hex = (byte: number) => byte.toString(16).padStart(2, "0").repeat(32);
const member = (byte: number, name: string) => ({ node: Array(32).fill(byte), device_id: `dev${byte}`, name, platform: "ios" });

/** This Device with Paul's iPhone; `online` whether the iPhone is, `paused` whether it went offline owing changes. */
const running = (online: boolean, paused = false) => ({
  state: "running",
  node: hex(1),
  relay: null,
  connected: online ? [hex(2)] : [],
  pending: [],
  members: [member(1, "Laptop"), member(2, "Paul's iPhone")],
  joining: false,
  round_started: 0,
  round_ended: {},
  progress: null,
  paused: paused ? [hex(2)] : [],
});
describe("Tutorial: Pairing", () => {
  beforeEach(() => cy.openApp());

  afterEach(() => {
    cy.bridge("pairing_stop");
  });

  it("can be followed to the end", () => {
    cy.get("[data-testid=nav-settings]").click();
    cy.get("h1").should("contain", "Settings");
    cy.openTutorial("pairing");

    // 1. Go to Settings; Show pairing code gives the Vault's Invite as QR and text.
    cy.tutorialStep(0);
    cy.tutorialCommand("nav.settings");
    cy.get("[data-testid=settings-sync] [data-testid=pairing-show]").click();
    cy.get("[data-testid=pairing-code]").invoke("val").should("match", /^synesis:[A-Za-z0-9_-]{40,}$/);
    cy.get("[data-testid=pairing-qr] svg").should("exist");
    cy.tutorialNext();

    // 2. The list under the code: this Device, marked as such.
    cy.tutorialStep(1);
    cy.get("[data-testid=pairing-members] li").should("have.length", 1).and("contain", "this device");
    cy.tutorialNext();

    // 3. With another Device: the sync indicator, which opens Settings → Sync, and Sync now.
    cy.tutorialStep(2);
    let current: object = running(true);
    cy.intercept("POST", "**/invoke/pairing_status", (req) => req.reply(current));
    const announce = (next: object) => {
      cy.then(() => {
        current = next;
      });
      cy.window().then((win) => (win as unknown as { __devEmit: (e: string, p: unknown) => void }).__devEmit("pairing:event", { kind: "sync_state" }));
    };
    announce(running(true));
    cy.get("[data-sidebar=footer] [data-testid=sync-indicator]").should("contain", "Synced · 1 device");
    cy.get("[data-testid=pairing-activity-words]").should("contain", "Synced · 1 device");
    cy.get("[data-testid=pairing-sync-now]").should("be.visible").and("contain", "Sync now");
    // What Good to know says of Sync paused.
    announce(running(false, true));
    cy.get("[data-sidebar=footer] [data-testid=sync-indicator]").should("contain", "Sync paused — Paul's iPhone went offline");
    announce(running(true));
    cy.get("[data-sidebar=footer] [data-testid=sync-indicator]").should("contain", "Synced · 1 device").click();
    cy.get("[data-testid=settings-sync]").should("be.visible");
    cy.tutorialNext();

    // 4. Try it once needs another Device: the Invite is still there to scan.
    cy.tutorialStep(3);
    cy.get("[data-testid=pairing-code]").should("be.visible");
    cy.get("[data-testid=tutorial-panel]").should("be.visible");
    cy.tutorialDone();
  });
});
