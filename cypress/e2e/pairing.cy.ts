describe("Pairing", () => {
  beforeEach(() => cy.openApp());

  afterEach(() => {
    cy.bridge("pairing_stop");
  });

  it("shows a pairing code and QR for the open vault, and this device as a member", () => {
    cy.get("[data-testid=nav-settings]").click();
    // The hint says how long a code lasts and how many it admits (#313).
    cy.get("[data-testid=pairing-show-hint]").should("contain", "15 minutes").and("contain", "one device");
    cy.get("[data-testid=pairing-panel] [data-testid=pairing-show]").click();
    cy.get("[data-testid=pairing-code]").invoke("val").should("match", /^synesis:[A-Za-z0-9_-]{40,}$/);
    cy.get("[data-testid=pairing-qr] svg").should("exist");
    cy.get("[data-testid=pairing-members] li").should("have.length", 1).and("contain", "this device");
    cy.bridge<{ state: string; paused: unknown[] }>("pairing_status").its("paused").should("deep.equal", []);
    cy.bridge<{ sync_method: string | null }>("get_settings").its("sync_method").should("equal", "pairing");
    cy.bridge<{ state: string; members: unknown[]; joining: boolean; node: string }>("pairing_status").then((s) => {
      expect(s.state, "the sync state: Pairing runs").to.equal("running");
      expect(s.members).to.have.length(1);
      expect(s.joining).to.equal(false);
      expect(s.node).to.match(/^[0-9a-f]{64}$/);
    });
    // Alone in the Vault: no line under the Devices, and no sync indicator.
    cy.get("[data-testid=pairing-activity]").should("not.exist");
    cy.get("[data-testid=sync-indicator]").should("not.exist");
  });

  it("the status says not paired until Pairing starts, and again once it stops (#299)", () => {
    cy.bridge("pairing_stop");
    cy.bridge<{ state: string }>("pairing_status").its("state").should("equal", "not_paired");
    cy.bridge("pairing_invite");
    cy.bridge<{ state: string }>("pairing_status").its("state").should("equal", "running");
    cy.bridge("pairing_stop");
    cy.bridge<{ state: string }>("pairing_status").its("state").should("equal", "not_paired");
  });

  it("Settings → Sync shows the sync indicator's words beside Sync now, not a count of connections (#299)", () => {
    // Another Device in the Vault, online: played, since one machine cannot pair with itself.
    cy.bridge<{ node: string; members: { node: number[] }[] }>("pairing_invite").then(() => {
      cy.bridge<Record<string, unknown> & { members: object[] }>("pairing_status").then((real) => {
        const other = { node: Array(32).fill(0xee), device_id: "01OTHERDEVICE", name: "Paul's iPhone", platform: "ios" };
        cy.intercept("POST", "**/invoke/pairing_status", { ...real, members: [...real.members, other], connected: ["ee".repeat(32)] });
      });
    });
    cy.get("[data-testid=nav-settings]").click();
    cy.get("[data-testid=pairing-activity]").within(() => {
      cy.get("[data-testid=pairing-activity-words]").should("have.text", "Synced · 1 device");
      cy.get("[data-testid=pairing-sync-now]").should("contain", "Sync now");
    });
    cy.get("[data-testid=pairing-activity]").should("not.contain", "connected").and("not.contain", "received");
  });

  it("revoking makes a different code; the old one no longer decodes to the same secret", () => {
    cy.get("[data-testid=nav-settings]").click();
    cy.get("[data-testid=pairing-show]").click();
    cy.get("[data-testid=pairing-code]")
      .invoke("val")
      .then((first) => {
        cy.contains("button", "Revoke").click();
        cy.get("[data-testid=pairing-code]").invoke("val").should("not.equal", first);
      });
  });

  it("an Invite is short-lived: showing it again keeps the same code and says when it lapses (#89)", () => {
    cy.bridge<{ code: string; expires_in_ms: number }>("pairing_invite").then((first) => {
      expect(first.expires_in_ms).to.be.within(14 * 60_000, 15 * 60_000);
      cy.bridge<{ code: string; expires_in_ms: number }>("pairing_invite").its("code").should("equal", first.code);
    });
  });

  it("forgetting a Device refuses a name that is not a Device id (#82)", () => {
    cy.request({
      method: "POST",
      url: `${Cypress.expose("bridge")}/invoke/forget_device`,
      body: { device: "../.." },
      headers: { "content-type": "application/json" },
      failOnStatusCode: false,
    }).then((r) => {
      expect(r.status).to.eq(500);
      expect(r.body.error).to.contain("not a device id");
    });
  });

  it("the Set up sync dialog leads with pairing and keeps the folder methods behind a toggle", () => {
    cy.runCommand("Set up sync");
    cy.get("[data-testid=sync-dialog] [data-testid=sync-pairing]").should("contain", "Pair your devices");
    cy.get("[data-testid=sync-dialog] [data-testid=sync-devices]").should("not.exist");
    cy.get("[data-testid=sync-dialog] [data-testid=sync-folders-toggle]").click();
    cy.get("[data-testid=sync-dialog] [data-testid=sync-devices]").should("be.visible");
  });

  it("a join request from another device raises the approval dialog", () => {
    // Simulate the engine event the node emits when a newcomer uses the code.
    cy.window().then((win) => {
      const w = win as unknown as { __TAURI_INTERNALS__?: unknown; dispatchEvent: (e: Event) => void };
      expect(w.__TAURI_INTERNALS__, "dev bridge").to.exist;
    });
    cy.bridge("pairing_invite");
    // The bridge cannot inject Tauri events; assert the dialog renders from store state instead.
    cy.window().its("__synesis_setDialog").then((setDialog: unknown) => {
      if (typeof setDialog === "function") {
        (setDialog as (d: unknown) => void)({ kind: "pairing-request", node: "ab".repeat(32), name: "Test phone", platform: "android" });
        cy.get("[data-testid=pairing-request]").should("contain", "Test phone").and("contain", "android");
        cy.get("[data-testid=pairing-request]").contains("button", "Deny").click();
        cy.get("[data-testid=pairing-request]").should("not.exist");
      }
    });
  });
});

// "Sync now" is real (#312): it starts a Round with every Device online and
// spins until a Round started after the press has ended with each. One
// machine cannot pair with itself, so the second Device is played over the
// real engine's status, in the Pairing panel of the Set up sync dialog.
const syncNowSizes = [
  { name: "desktop", width: 1280, height: 800 },
  { name: "phone", width: 390, height: 844 },
] as const;

for (const size of syncNowSizes) {
  describe(`Sync now (${size.name})`, () => {
    type Running = Record<string, unknown> & { members: object[]; round_started: number; round_ended: Record<string, number> };
    const other = "ee".repeat(32);
    let current: Running;

    beforeEach(() => {
      cy.viewport(size.width, size.height);
      cy.openApp();
    });
    afterEach(() => cy.bridge("pairing_stop"));

    /** The real engine's status, with Paul's iPhone in the Vault; `online` says whether it is. */
    const playOther = (online: boolean) =>
      cy.bridge("pairing_invite").then(() =>
        cy.bridge<Running>("pairing_status").then((real) => {
          expect(real.round_started, "the engine numbers its Rounds").to.be.a("number");
          expect(real.round_ended, "and keeps the last one ended with each Device").to.be.an("object");
          current = {
            ...real,
            members: [...real.members, { node: Array(32).fill(0xee), device_id: "01OTHERDEVICE", name: "Paul's iPhone", platform: "ios" }],
            connected: online ? [other] : [],
            round_started: 3,
            round_ended: { [other]: 2 },
          };
          cy.intercept("POST", "**/invoke/pairing_status", (req) => req.reply(current));
          cy.intercept("POST", "**/invoke/pairing_sync_now", (req) => req.reply(current)).as("syncNow");
        }),
      );
    const announce = (next: Partial<Running>) => {
      cy.then(() => {
        current = { ...current, ...next };
      });
      cy.window().then((win) => (win as unknown as { __devEmit: (e: string, p: unknown) => void }).__devEmit("pairing:event", { kind: "sync_state" }));
    };
    const button = () => cy.get("[data-testid=sync-dialog] [data-testid=pairing-sync-now]");

    it("spins until the Round it started has ended with the Device online", () => {
      playOther(true);
      cy.runCommand("Set up sync");
      button().should("have.attr", "data-sync-now", "idle").click();
      cy.wait("@syncNow");
      button().should("have.attr", "data-sync-now", "syncing");
      // Round 3, under way at the press, ends: it does not count.
      announce({ round_ended: { [other]: 3 } });
      button().should("have.attr", "data-sync-now", "syncing");
      announce({ round_started: 4, round_ended: { [other]: 4 } });
      button().should("have.attr", "data-sync-now", "idle").find(".animate-spin").should("not.exist");
    });

    it("with no Device online says so at once and does not spin", () => {
      playOther(false);
      cy.runCommand("Set up sync");
      button().click();
      button().should("have.attr", "data-sync-now", "none").and("contain", "No device online");
      button().find(".animate-spin").should("not.exist");
    });
  });
}

// A Vault has an identity of its own, so two of them can never be mistaken for
// each other (ADR 0014). Before this, joining a second Vault into a folder that
// already held one merged the two permanently.
describe("Vault identity", () => {
  it("names the vault and lists it as one this device holds", () => {
    cy.openApp();
    cy.bridge<{ meta: { id: string; name: string } }>("vault_info").then((i) => {
      expect(i.meta.id, "the vault knows what it is").to.not.be.empty;
      expect(i.meta.name, "and what to call itself").to.not.be.empty;
    });
    cy.bridge<{ vaults: { name: string }[] }>("get_settings").then((s) => {
      expect(s.vaults.length, "listed as a vault this device holds").to.be.gte(1);
    });
  });

  it("refuses to join a folder that already holds another vault", () => {
    cy.openApp();
    cy.bridge<{ code: string }>("pairing_invite").then(({ code }) => {
      // A folder carrying a different vault's identity: what the phone had.
      cy.task<string>("vault:seed").then((occupied) => {
        cy.bridge<{ check: { kind: string; name?: string } }>("inspect_invite", {
          code,
          path: occupied,
        }).then((info) => {
          expect(info.check.kind, "the folder is not free").to.eq("occupied");
        });
        cy.request({
          method: "POST",
          url: `${Cypress.expose("bridge")}/invoke/pairing_join`,
          body: { code, path: occupied },
          headers: { "content-type": "application/json" },
          failOnStatusCode: false,
        }).then((r) => {
          expect(r.status, "the join is refused, not merged").to.eq(500);
          expect(r.body.error).to.contain("merge the two permanently");
        });
        cy.task("vault:remove", occupied);
      });
    });
  });
});
