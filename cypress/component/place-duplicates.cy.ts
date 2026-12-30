// Places that look like the same one (spec #486): the sidebar's list of
// shared titles lists them in pairs, each with Merge and Not the same. Which
// Places pair up, and that Not the same is kept for every Device, is tested
// in the engine (crates/engine/src/place_duplicates.rs).
import { vaultFile } from "../support/vault";

const group = () => cy.get("[data-testid=group-ambiguous]");
const pairs = () => cy.get("[data-testid=place-duplicate]");
const pair = (title: string) => cy.contains("[data-testid=place-duplicate]", title);
const notSame = (title: string) => pair(title).find("[data-testid=place-duplicate-not-same]");
const merge = (title: string) => pair(title).find("[data-testid=place-duplicate-merge]");
const NOT_SAME = ".bible-study/not-same-places.json";

/** A second page for the demo Vault's Antioch and for its Babylon, by their IDs. */
function twoPairs() {
  cy.bridge("create_document", { docType: "place", title: "Antakya", fields: { bible_place: "ae41ab4" } });
  cy.bridge("create_document", { docType: "place", title: "Babel", fields: { bible_place: "a217d18" } });
  cy.openApp();
  group().click();
}

describe("Places that look like the same one", () => {
  beforeEach(() => cy.openApp());

  it("says so when there are no duplicates", () => {
    group().click();
    cy.get("[data-testid=place-duplicates-none]").should("be.visible");
    pairs().should("not.exist");
  });

  it("lists each pair, by its pages' titles", () => {
    twoPairs();
    pairs().should("have.length", 2);
    pairs().eq(0).should("contain", "Antakya").and("contain", "Antioch");
    pairs().eq(1).should("contain", "Babel").and("contain", "Babylon");
    cy.get("[data-testid=place-duplicates-none]").should("not.exist");
  });

  it("Not the same hides the pair, keeps it in the Vault's settings, and moves the focus on", () => {
    twoPairs();
    notSame("Antakya").click();
    pair("Antakya").should("not.exist");
    pairs().should("have.length", 1);
    // The next pair's button takes the focus.
    notSame("Babel").should("have.focus");
    cy.task<string>("file:read", vaultFile(NOT_SAME)).should("contain", "pairs");
    // The last one: the group's toggle takes it.
    notSame("Babel").click();
    pairs().should("not.exist");
    group().should("have.focus");
    cy.get("[data-testid=place-duplicates-none]").should("be.visible");
    // Still hidden when the app opens again.
    cy.openApp();
    group().click();
    cy.get("[data-testid=place-duplicates-none]").should("be.visible");
  });

  it("Merge opens the merge of that pair, and Cancel brings the focus back", () => {
    twoPairs();
    merge("Babel").click();
    cy.get("[data-testid=merge-dialog]").should("be.visible");
    // The other Place is picked already: the page to keep is asked.
    cy.get("[data-testid=merge-keep-this]").should("contain", "Babel");
    cy.get("[data-testid=merge-keep-other]").should("contain", "Babylon");
    cy.get("[data-testid=merge-file][data-change=removed]").should("contain", "Babylon");
    cy.get("[data-testid=merge-cancel]").click();
    cy.get("[data-testid=merge-dialog]").should("not.exist");
    merge("Babel").should("have.focus");
    pairs().should("have.length", 2);
  });

  it("after a Merge, the pair is gone and the focus is on the next one", () => {
    twoPairs();
    merge("Antakya").click();
    cy.get("[data-testid=merge-confirm]").should("be.enabled").click();
    cy.get("[data-testid=merge-dialog]").should("not.exist");
    pair("Antakya").should("not.exist");
    merge("Babel").should("have.focus");
  });

  it("lists the pair again when its Merge is undone", () => {
    twoPairs();
    merge("Antakya").click();
    cy.get("[data-testid=merge-confirm]").should("be.enabled").click();
    cy.get("[data-testid=merge-dialog]").should("not.exist");
    pair("Antakya").should("not.exist");
    cy.get("[data-sonner-toast] button[data-button]").first().click();
    pairs().should("have.length", 2);
    pair("Antakya").should("contain", "Antioch");
  });

  it("tells same-titled pairs apart by their pages' paths", () => {
    cy.bridge("create_document", { docType: "place", title: "Antioch", fields: { bible_place: "ae41ab4" } });
    cy.openApp();
    group().click();
    pairs().should("have.length", 1);
    for (const testId of ["place-duplicate-merge", "place-duplicate-not-same"])
      pairs()
        .first()
        .find(`[data-testid=${testId}]`)
        .invoke("attr", "aria-describedby")
        .then((ids) => {
          const [a, b] = String(ids).split(" ");
          cy.document().then((doc) => {
            const paths = [a, b].map((id) => doc.getElementById(id)?.textContent);
            for (const path of paths) expect(path).to.match(/^Places\/.+\.md$/);
            expect(paths[0]).to.not.equal(paths[1]);
          });
        });
  });

  it("on a phone, keeping the other page leaves the focus on that page's Merge button", () => {
    cy.viewport(390, 640);
    cy.bridge("create_document", { docType: "place", title: "Antakya", fields: { bible_place: "ae41ab4" } });
    cy.openApp();
    cy.get("[data-sidebar=trigger]").first().click();
    group().click();
    merge("Antakya").click();
    cy.get("[data-testid=merge-keep-other]").click();
    cy.get("[data-testid=merge-confirm]").should("be.enabled").click();
    cy.get("[data-testid=merge-dialog]").should("not.exist");
    cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
    cy.get("[data-testid=merge-place]").should("have.focus");
  });

  it("many pairs scroll within the group", () => {
    for (const title of ["Antioch 2", "Antioch 3", "Antioch 4", "Antioch 5", "Antioch 6"])
      cy.bridge("create_document", { docType: "place", title, fields: { bible_place: "ae41ab4" } });
    cy.openApp();
    group().click();
    pairs().should("have.length", 15);
    cy.get("[data-testid=place-duplicates]").should(($l) => {
      expect($l[0].scrollHeight, "the list scrolls").to.be.greaterThan($l[0].clientHeight);
    });
  });
});
