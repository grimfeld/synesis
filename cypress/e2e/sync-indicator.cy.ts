// The sync indicator (spec #299). One machine cannot pair with itself, so
// this spec plays the engine: the Pairing status command is answered with
// `cy.intercept`, and a change is announced as the engine does, with a
// `pairing:event` `sync_state` (`window.__devEmit`, src/lib/devbridge.ts).
type Member = { node: number[]; device_id: string; name: string; platform: string };
type Status =
  | { state: "not_paired" }
  | { state: "starting" }
  | { state: "damaged"; message: string }
  | { state: "running"; node: string; relay: null; connected: string[]; pending: Member[]; members: Member[]; joining: boolean };

const hex = (byte: number) => byte.toString(16).padStart(2, "0").repeat(32);
const member = (byte: number, name: string, platform = "linux"): Member => ({ node: Array(32).fill(byte), device_id: `dev${byte}`, name, platform });

/** This Device (0x01) with Paul's iPhone (0x02) and a desktop (0x03); `online` are the others online now. */
function running(online: number[]): Status {
  return {
    state: "running",
    node: hex(1),
    relay: null,
    connected: online.map(hex),
    pending: [],
    members: [member(1, "Laptop"), member(2, "Paul's iPhone", "ios"), member(3, "Study desktop")],
    joining: false,
  };
}

/** What the played engine answers the Pairing status command with. */
let current: Status = { state: "not_paired" };

/** Answer the Pairing status command with whatever `current` holds. Before `cy.openApp()`. */
function playEngine(first: Status) {
  current = first;
  cy.intercept("POST", "**/invoke/pairing_status", (req) => req.reply(current));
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
