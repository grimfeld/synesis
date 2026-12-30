// "Link my Places to the Bible places list" (PLAN §50): the review dialog,
// what confirming writes and says, Undo, and the dialog's states (nothing to
// link, searching, a Place given an ID meanwhile, hundreds of matches). Which
// Bible place a Place matches, and what a write adds, is tested in the engine
// (crates/engine/src/place_links.rs).
import { vaultFile } from "../support/vault";

const TITLE = "Link my Places to the Bible places list";
const dialog = () => cy.get("[data-testid=link-places]");
const row = (title: string) => cy.contains("[data-testid=link-place]", title);
const tick = (title: string) => row(title).find("[data-testid=link-place-tick]");
const choice = (title: string, id: string) => row(title).find(`[data-testid=link-place-choice][data-id=${id}]`);
const confirm = () => cy.get("[data-testid=link-places-confirm]");
const toast = (text: string) => cy.contains("[data-sonner-toast]", text);
const pane = () => cy.get("[data-testid=pane]").first();
const linkThis = () => cy.get("[data-testid=hub-link-place]");
const mention = () => cy.get("[data-testid=place-links-mention]");
const MENTIONED = "synesis.place-links-mentioned:";
const mentioned = () =>
  cy.window().then((w) => Object.keys(w.localStorage).filter((k) => k.startsWith(MENTIONED)).length);

type Doc = { id: string; path: string; title: string };

/** Places without an ID: one sure, one near two of its name, one with no position. */
function unlinkedPlaces() {
  cy.bridge("create_document", { docType: "place", title: "Hebron", fields: { lat: 31.53, lon: 35.1 } });
  cy.bridge("create_document", { docType: "place", title: "Jericho", fields: { lat: 31.86, lon: 35.44 } });
  cy.bridge("create_document", { docType: "place", title: "Bethel", fields: {} });
  cy.openApp();
}

const read = (doc: Doc) => cy.task<string>("file:read", vaultFile(doc.path));

describe("Link my Places to the Bible places list", () => {
  beforeEach(() => cy.openApp());

  it("says so when there is nothing to link, and writes nothing", () => {
    cy.runCommand(TITLE);
    dialog().should("be.visible");
    cy.get("[data-testid=link-places-none]").should("contain", "Every Place");
    confirm().should("not.exist");
    cy.get("[data-testid=link-places-cancel]").should("have.focus").click();
    dialog().should("not.exist");
    // Opened from the Command list, whose box is gone: the Pane in use takes the focus.
    pane().should("have.focus");
  });

  it("shows every match first, ticks only the sure one, and Cancel writes nothing", () => {
    unlinkedPlaces();
    cy.docByTitle<Doc>("Bethel").then((bethel) => {
      read(bethel).then((before) => {
        cy.runCommand(TITLE);
        cy.get("[data-testid=link-place]").should("have.length", 3);
        tick("Hebron").should("be.checked");
        tick("Jericho").should("not.be.checked");
        tick("Bethel").should("not.be.checked");
        // The doubts show their choices, each with its verses.
        row("Jericho").find("[data-testid=link-place-choice]").should("have.length", 2);
        row("Bethel").find("[data-testid=place-row-verses]").should("have.length", 2);
        cy.get("[data-testid=link-places-count]").should("contain", "3 Places").and("contain", "1 ticked");
        confirm().should("contain", "Link 1 Place");
        cy.get("[data-testid=link-places-cancel]").click();
        dialog().should("not.exist");
        read(bethel).should("equal", before);
      });
    });
  });

  it("links what is ticked, says how many, and Undo puts the files back", () => {
    unlinkedPlaces();
    cy.docByTitle<Doc>("Hebron").then((hebron) => {
      cy.docByTitle<Doc>("Jericho").then((jericho) => {
        read(hebron).then((hebronBefore) => {
          read(jericho).then((jerichoBefore) => {
            cy.runCommand(TITLE);
            // Picking one of the choices ticks the Place.
            choice("Jericho", "aaf03fa").click();
            tick("Jericho").should("be.checked");
            confirm().should("contain", "Link 2 Places").click();
            dialog().should("not.exist");
            pane().should("have.focus");
            toast("2 Places linked").should("be.visible");
            read(hebron).should("contain", "bible_place: a85151a").and("contain", "aliases: [Hébron]").and("not.contain", "title:");
            read(jericho).should("contain", "bible_place: aaf03fa").and("contain", "lat: 31.86");
            cy.contains("[data-sonner-toast] button", "Undo").click();
            toast("Undone").should("be.visible");
            read(hebron).should("equal", hebronBefore);
            read(jericho).should("equal", jerichoBefore);
          });
        });
      });
    });
  });

  it("Undo leaves a file changed since alone and names it", () => {
    unlinkedPlaces();
    cy.docByTitle<Doc>("Hebron").then((hebron) => {
      cy.runCommand(TITLE);
      confirm().click();
      toast("1 Place linked").should("be.visible");
      read(hebron).then((linked) => {
        const edited = `${linked}Where Abraham lived.\n`;
        cy.bridge("save_document", { id: hebron.id, text: edited });
        cy.contains("[data-sonner-toast] button", "Undo").click();
        toast("changed since").should("contain", "Hebron");
        read(hebron).should("equal", edited);
      });
    });
  });

  it("keeps what it wrote and reports a Place given an ID meanwhile as skipped", () => {
    unlinkedPlaces();
    cy.docByTitle<Doc>("Jericho").then((jericho) => {
      cy.runCommand(TITLE);
      choice("Jericho", "a231f80").click();
      read(jericho).then((text) => {
        cy.bridge("save_document", { id: jericho.id, text: text.replace("type: place\n", "type: place\nbible_place: aaf03fa\n") });
      });
      confirm().click();
      toast("1 Place linked").should("contain", "1 skipped").and("contain", "Jericho");
      read(jericho).should("contain", "bible_place: aaf03fa").and("not.contain", "a231f80");
    });
  });

  it("shows it is searching and can still be cancelled", () => {
    cy.answer("query", (args, real) =>
      (args.query as { kind: string }).kind === "placeLinks" ? new Promise(() => {}) : real(),
    );
    cy.runCommand(TITLE);
    cy.get("[data-testid=link-places-loading]").should("be.visible");
    confirm().should("not.exist");
    cy.get("body").type("{esc}");
    dialog().should("not.exist");
  });

  it("scrolls hundreds of matches with the count and the buttons in view", () => {
    unlinkedPlaces();
    cy.answer("query", (args, real) => {
      if ((args.query as { kind: string }).kind !== "placeLinks") return real();
      return Promise.resolve(real()).then((a) => {
        const { value } = a as { kind: string; value: { id: string; title: string }[] };
        const many = Array.from({ length: 300 }, (_, i) => ({ ...value[i % value.length], id: `p${i}`, title: `${value[i % value.length].title} ${i}` }));
        return { kind: "placeLinks", value: many };
      });
    });
    cy.runCommand(TITLE);
    cy.get("[data-testid=link-place]").should("have.length", 300);
    cy.get("[data-testid=link-places-count]").should("contain", "300 Places").and("be.visible");
    confirm().should("be.visible").and("contain", "Link 100 Places");
    cy.get("[data-testid=link-places-cancel]").should("be.visible");
    cy.get("[data-testid=link-places-list]").scrollTo("bottom");
    cy.get("[data-testid=link-places-count]").should("be.visible");
    confirm().should("be.visible");
  });
});

describe("Link to the Bible places list, on a Place's page", () => {
  beforeEach(() => cy.openApp());

  it("shows only on a Place without an ID, and reviews that Place alone", () => {
    cy.openDoc("Bethlehem");
    cy.hubTitle("Bethlehem");
    linkThis().should("not.exist");
    unlinkedPlaces();
    cy.docByTitle<Doc>("Hebron").then((hebron) => {
      cy.openDoc("Hebron");
      linkThis().should("be.visible").click();
      cy.get("[data-testid=link-place]").should("have.length", 1).and("contain", "Hebron");
      confirm().should("contain", "Link 1 Place").click();
      toast("1 Place linked").should("be.visible");
      read(hebron).should("contain", "bible_place: a85151a");
      // Linked, the action goes, and the focus with it goes to the page's Pane.
      linkThis().should("not.exist");
      pane().should("have.focus");
    });
  });

  it("gives the focus back to the action when the review is cancelled", () => {
    unlinkedPlaces();
    cy.openDoc("Hebron");
    linkThis().click();
    cy.get("[data-testid=link-places-cancel]").click();
    dialog().should("not.exist");
    linkThis().should("have.focus");
  });

  it("mentions the Command for every Place once per Vault, and never starts it", () => {
    unlinkedPlaces();
    mentioned().should("equal", 0);
    cy.openDoc("Hebron");
    mention().should("be.visible");
    dialog().should("not.exist");
    mentioned().should("equal", 1);
    // Another Place without an ID, and the same one after a restart: no mention.
    cy.openDoc("Jericho");
    cy.hubTitle("Jericho");
    linkThis().should("be.visible");
    mention().should("not.exist");
    cy.openApp();
    cy.openDoc("Hebron");
    linkThis().should("be.visible");
    mention().should("not.exist");
    dialog().should("not.exist");
  });

  it("opens the review of every Place from the mention, and Got it hands the focus to the action", () => {
    unlinkedPlaces();
    cy.openDoc("Hebron");
    mention().find("[data-testid=place-links-mention-open]").click();
    cy.get("[data-testid=link-place]").should("have.length", 3);
    cy.get("[data-testid=link-places-cancel]").click();
    dialog().should("not.exist");
    mention().find("[data-testid=place-links-mention-open]").should("have.focus");
    mention().find("[data-testid=place-links-mention-close]").click();
    mention().should("not.exist");
    linkThis().should("have.focus");
  });
});
