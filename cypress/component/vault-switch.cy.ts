// Switching Vaults from Settings: the sidebar outlives the switch, and nothing
// it read from the Vault left behind may stay in it. The second Vault is a
// folder written inside the test's own, the only place this engine reads; the
// first Vault was indexed before it, so holds none of it.
import { VAULT } from "../support/engine";
import { vaultFile } from "../support/vault";

const SECOND = `${VAULT}/Second vault`;
const folders = "[data-testid=folder-tree-note] > [data-testid=folder]";
const tag = (name: string) => cy.contains("[data-testid=tag-item]", name);

/** Open the app on the demo Vault, a second Vault known to this Device. */
function openWithSecondVault() {
  cy.answer("get_settings", (_, real) => {
    const settings = real() as { vaults: { path: string }[] };
    const second = { id: "second", name: "Second vault", path: SECOND };
    return { ...settings, vaults: [...settings.vaults.filter((v) => v.path !== SECOND), second] };
  });
  cy.openApp();
  const note = (path: string, text: string) =>
    cy.task("file:write", { path: vaultFile(`Second vault/Notes/${path}`), text });
  note("Psalms/shepherd.md", "---\ntitle: The shepherd\ntags: [prayer]\n---\nHe leads me.\n");
}

function switchToSecond() {
  cy.get("[data-testid=nav-settings]").click();
  cy.contains("[data-testid=vault-row]", "Second vault").find("[data-testid=vault-open]").click();
  cy.get("[data-testid=home-recent]").should("contain", "The shepherd");
}

describe("Switching Vaults", () => {
  it("shows the new Vault's Folders, and none of the old one's", () => {
    openWithSecondVault();
    cy.get(folders).should("have.length", 1).and("have.attr", "data-folder", "Sermons");
    switchToSecond();
    cy.get(folders).should("have.length", 1).and("have.attr", "data-folder", "Psalms");
  });

  it("lists the new Vault's documents under a Tag both Vaults have", () => {
    openWithSecondVault();
    cy.contains("[role=tab]", "Tags").click();
    tag("prayer").click();
    tag("prayer").parent().find("[data-sidebar=menu-sub]").should("contain", "Gethsemane");
    switchToSecond();
    cy.contains("[role=tab]", "Tags").click();
    tag("prayer").then(($t) => {
      if (!$t.parent().find("[data-sidebar=menu-sub]").length) cy.wrap($t).click();
    });
    tag("prayer").parent().find("[data-sidebar=menu-sub]").should("contain", "The shepherd").and("not.contain", "Gethsemane");
  });

  it("shows the new Vault's Picture where both have one of the same name", () => {
    const picture = (colour: string) =>
      `data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="${colour}"/></svg>`;
    let open: unknown = VAULT;
    cy.answer("open_vault", (args, real) => {
      open = args.path;
      return real();
    });
    cy.answer("read_picture", () => picture(open === SECOND ? "navy" : "maroon"));
    cy.bridge("create_document", { docType: "note", title: "Cy map", fields: {}, body: "![[map.png]]\n" });
    openWithSecondVault();
    cy.task("file:write", { path: vaultFile("Second vault/Notes/plan.md"), text: "---\ntitle: Cy plan\n---\n![[map.png]]\n" });
    cy.openDoc("Cy map");
    cy.get("[data-testid=picture] img").should("have.attr", "src").and("contain", "maroon");
    switchToSecond();
    cy.openDoc("Cy plan");
    cy.get("[data-testid=picture] img").should("have.attr", "src").and("contain", "navy");
  });

  it("takes back the Undo of the old Vault's Dashboard, which would be written into the new one", () => {
    cy.bridge<{ summary: { id: string; path: string } }>("create_document", { docType: "dashboard", title: "Cy study", fields: {} }).then(({ summary: d }) =>
      cy.task("file:write", {
        path: vaultFile(d.path.replace(/\.md$/, ".dashboard.json")),
        text: JSON.stringify({ page: d.id, cards: [{ id: "c1", kind: "document", title: "", x: 0, y: 0, w: 2, h: 2, choices: {} }] }),
      }),
    );
    openWithSecondVault();
    cy.openDoc("Cy study");
    cy.get("[data-testid=dashboard-edit]").click();
    cy.get("[data-testid=card-remove]").click();
    cy.get("[data-sonner-toast] [data-action]").should("be.visible");
    switchToSecond();
    // At once: left alone, it would go by itself a few seconds later.
    cy.get("[data-sonner-toast]", { timeout: 300 }).should("not.exist");
  });
});
