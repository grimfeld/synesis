// Walks the Tidying Places Tutorial (docs/tutorials/tidy-places.en.md) step by
// step on the demo vault, so a change to linking Places to the Bible places
// list (PLAN §50) or to the Places that look like one (PLAN §51) that
// outdates the Tutorial fails here (PLAN §25.13). Every demo Place has an ID,
// so the walk makes the two it links, as the steps say.
import { vaultFile } from "../../support/vault";

type Doc = { id: string; path: string; title: string };

describe("Tutorial: Tidying Places", () => {
  beforeEach(() => cy.openApp());

  const read = (title: string) => cy.docByTitle<Doc>(title).then((d) => cy.task<string>("file:read", vaultFile(d.path)));
  const dialog = () => cy.get("[data-testid=link-places]");
  const row = (title: string) => cy.contains("[data-testid=link-place]", title);
  const tick = (title: string) => row(title).find("[data-testid=link-place-tick]");
  const confirm = () => cy.get("[data-testid=link-places-confirm]");
  const toast = (text: string) => cy.contains("[data-sonner-toast]", text);
  // A result toast created while the last one (same id) is still leaving can be
  // lost with it, so each link waits for the previous message to be gone.
  const noLinkToast = () => cy.contains("[data-sonner-toast]", "linked", { timeout: 10000 }).should("not.exist");
  /** New Place, typed by hand: nothing picked from the list, so no ID. */
  const typedPlace = (title: string, at?: [string, string]) => {
    cy.get("[data-testid=new-doc-form]").should("contain", "Place");
    cy.get("[data-testid=new-doc-title]").type(title);
    if (at) {
      cy.get("[data-testid=new-doc-form] input[placeholder='31.7683']").type(at[0]);
      cy.get("[data-testid=new-doc-form] input[placeholder='35.2137']").type(at[1]);
    }
    cy.get("[data-testid=new-doc-form]").contains("button", "Create").click();
    cy.hubTitle(title);
  };

  it("can be followed to the end", () => {
    // Opened from a Place's Hub, which lists it after Map & Journeys.
    cy.openDoc("Corinth");
    cy.hubTitle("Corinth");
    cy.get("[data-testid=hub-place-link]").should("not.exist");
    cy.openTutorial("tidy-places");

    // 1. A Place typed by hand has no ID: its Hub offers the link, and the
    //    first such Hub mentions the Command once.
    cy.tutorialStep(0);
    cy.tutorialCommand("create.place");
    typedPlace("Shiloh");
    read("Shiloh").should("not.contain", "bible_place");
    cy.get("[data-testid=hub-place-link]").should("contain", "Bible places list");
    cy.get("[data-testid=place-links-mention]").should("be.visible");
    cy.get("[data-testid=place-links-mention-close]").click();
    cy.get("[data-testid=place-links-mention]").should("not.exist");
    cy.get("[data-testid=hub-link-place]").should("have.focus");
    cy.tutorialNext();

    // 2. The review for Shiloh alone: no position, so nothing is ticked; its
    //    one Bible place shows with verses. Linked, the Hub has its position,
    //    kind and French name, and the title is unchanged.
    cy.tutorialStep(1);
    read("Shiloh").then((before) => {
      cy.get("[data-testid=hub-link-place]").click();
      cy.get("[data-testid=link-place]").should("have.length", 1);
      tick("Shiloh").should("not.be.checked");
      row("Shiloh").find("[data-testid=link-place-choice][data-id=aa4680a]").should("exist");
      row("Shiloh").find("[data-testid=place-row-verses]").should("exist");
      tick("Shiloh").check();
      confirm().should("contain", "Link 1 Place").click();
      dialog().should("not.exist");
      toast("1 Place linked").should("be.visible");
      cy.get("[data-testid=hub-place-link]").should("not.exist");
      cy.hubTitle("Shiloh");
      read("Shiloh").then((text) => {
        expect(text).to.match(/^bible_place: aa4680a$/m);
        expect(text).to.match(/^lat: 32\.05/m);
        expect(text).to.contain("Silo");
        expect(text).to.contain("Khirbet Seilun");
        expect(text).not.to.contain("title:");
        // Only added: every value it had is still there as written (an empty
        // one, such as the dialog's `kind: ""` or `aliases: []`, counts as missing).
        for (const line of before.split("\n").filter((l) => /^\w+: (?!""$|\[\]$)\S/.test(l))) expect(text).to.contain(line);
      });
    });
    cy.tutorialNext();

    // 3. Hebron, typed with its position, is ticked in the review of every
    //    Place; Cancel writes nothing.
    cy.tutorialStep(2);
    cy.tutorialCommand("create.place");
    typedPlace("Hebron", ["31.53", "35.1"]);
    // The mention showed once, on Shiloh's Hub; not again.
    cy.get("[data-testid=hub-place-link]").should("exist");
    cy.get("[data-testid=place-links-mention]").should("not.exist");
    read("Hebron").then((before) => {
      cy.tutorialCommand("map.link_places");
      cy.get("[data-testid=link-place]").should("have.length", 1);
      tick("Hebron").should("be.checked");
      cy.get("[data-testid=link-places-count]").should("contain", "1 Place").and("contain", "1 ticked");
      tick("Hebron").uncheck();
      confirm().should("be.disabled");
      tick("Hebron").check();
      cy.get("[data-testid=link-places-cancel]").click();
      dialog().should("not.exist");
      read("Hebron").should("equal", before);
    });
    cy.tutorialNext();

    // 4. Link, then Undo: the file is back as it was.
    cy.tutorialStep(3);
    noLinkToast();
    read("Hebron").then((before) => {
      cy.tutorialCommand("map.link_places");
      tick("Hebron").should("be.checked");
      confirm().should("contain", "Link 1 Place").click();
      toast("1 Place linked").should("be.visible");
      read("Hebron").should("match", /^bible_place: a85151a$/m);
      cy.contains("[data-sonner-toast] button", "Undo").click();
      toast("Undone").should("be.visible");
      read("Hebron").should("equal", before);
    });
    cy.tutorialNext();

    // 5. A second Corinth, picked from the list, has the demo Corinth's ID:
    //    the sidebar pairs the two, and Merge opens their Merge, which
    //    Cancel leaves unwritten.
    cy.tutorialStep(4);
    cy.tutorialCommand("create.place");
    cy.get("[data-testid=gazetteer] input").type("Corinth");
    cy.get("[data-testid=gazetteer-option]").contains("Corinth").click();
    cy.get("[data-testid=new-doc-title]").should("have.value", "Corinth");
    cy.get("[data-testid=place-known-place]").should("exist");
    cy.get("[data-testid=new-doc-form]").contains("button", "Create").click();
    cy.hubTitle("Corinth");
    cy.get("[data-testid=group-ambiguous]").click();
    cy.get("[data-testid=place-duplicate]")
      .should("have.length", 1)
      .find("[data-testid=place-duplicate-page]")
      .should("have.length", 2)
      .each(($p) => expect($p.text()).to.contain("Corinth"));
    cy.get("[data-testid=place-duplicate-merge]").click();
    cy.get("[data-testid=merge-dialog]").should("be.visible");
    cy.get("[data-testid=merge-file][data-change=removed]").should("contain", "Corinth");
    cy.get("[data-testid=merge-cancel]").click();
    cy.get("[data-testid=merge-dialog]").should("not.exist");
    cy.get("[data-testid=place-duplicate-merge]").should("have.focus");
    cy.get("[data-testid=place-duplicate]").should("have.length", 1);
    cy.tutorialNext();

    // 6. Not the same hides the pair, kept in the Vault's own settings.
    cy.tutorialStep(5);
    cy.get("[data-testid=place-duplicate-not-same]").click();
    cy.get("[data-testid=place-duplicate]").should("not.exist");
    cy.get("[data-testid=place-duplicates-none]").should("be.visible");
    cy.get("[data-testid=group-ambiguous]").should("have.focus");
    cy.task<string>("file:read", vaultFile(".bible-study/not-same-places.json")).should("contain", "pairs");
    cy.tutorialNext();

    // 7. Try it once: the Command again, confirmed, links Hebron for good.
    cy.tutorialStep(6);
    noLinkToast();
    cy.tutorialCommand("map.link_places");
    cy.get("[data-testid=link-place]").should("have.length", 1);
    confirm().click();
    toast("1 Place linked").should("be.visible");
    read("Hebron").should("match", /^bible_place: a85151a$/m).and("contain", "Hébron");
    // With every Place linked, the review says so and writes nothing.
    cy.tutorialCommand("map.link_places");
    cy.get("[data-testid=link-places-none]").should("be.visible");
    confirm().should("not.exist");
    cy.get("[data-testid=link-places-cancel]").click();
    cy.tutorialDone();
  });
});
