// A Dashboard's own page (spec #614, ticket #619): its title and Tags, its
// introduction written in Edit and hidden outside Edit while empty, and the
// word that its cards file cannot be read, which it then never writes. Its
// cards (spec #615, ticket #621): added, titled, moved, resized and removed in
// Edit, with Undo, and saved in the cards file.
import { en } from "../../src/i18n/en";
import { expectConsoleErrors } from "../support/consoleErrors";
import { VAULT } from "../support/engine";
import { until } from "../support/until";

const vaultFile = (rel: string) => `${VAULT}/${rel}`;

type Doc = { id: string; path: string; title: string };

/** A Dashboard made through the engine, then opened from the palette. */
function openDashboard(title: string, body = "") {
  cy.bridge("create_document", { docType: "dashboard", title, fields: {}, body });
  cy.openApp();
  cy.openDoc(title);
  cy.get("[data-testid=dashboard-page]").should("be.visible");
}

const cardsFile = (d: Doc) => vaultFile(d.path.replace(/\.md$/, ".dashboard.json"));

describe("Dashboard page", () => {
  beforeEach(() => cy.openApp());

  it("New Dashboard makes an empty one and opens it, with nothing in its introduction's place", () => {
    cy.palette(">dashboard");
    cy.get("[data-testid=palette] [cmdk-item][data-value='create.dashboard']").click();
    cy.get("[data-testid=new-doc-form] [data-testid=new-doc-title]").type("Acts of the Apostles");
    cy.get("[data-testid=submit-doc]").click();
    cy.get("[data-testid=dashboard-page]").should("be.visible");
    cy.get("[data-testid=doc-title]").should("have.value", "Acts of the Apostles");
    cy.get("[data-testid=dashboard-edit]").should("have.attr", "aria-pressed", "false");
    cy.get("[data-testid=dashboard-intro]").should("not.exist");
    cy.get("[data-testid=dashboard-page] .cm-editor").should("not.exist");
    cy.get("[data-testid=dashboard-cards]").should("exist");
    cy.docByTitle<Doc>("Acts of the Apostles").then((d) => {
      expect(d.path).to.match(/^Dashboards\//);
      cy.task<string>("file:read", vaultFile(d.path)).should("match", /type: dashboard/);
    });
  });

  it("writes the introduction in Edit, shows it outside, and hands the focus to the Edit button", () => {
    openDashboard("Job's trials");
    cy.get("[data-testid=dashboard-edit]").click().should("have.attr", "aria-pressed", "true");
    cy.get("[data-testid=dashboard-intro] .cm-content").should("have.attr", "contenteditable", "true");
    // The text box is named, not only the region around it.
    cy.get("[data-testid=dashboard-intro] .cm-content")
      .should("have.attr", "role", "textbox")
      .and("have.attr", "aria-label", en.dashboard.intro);
    cy.get("[data-testid=dashboard-intro] .cm-content").click().type("What endured, and why.");
    cy.get("[data-testid=dashboard-edit]").click();
    cy.get("[data-testid=dashboard-edit]").should("have.attr", "aria-pressed", "false").and("have.focus");
    cy.get("[data-testid=dashboard-intro]").should("contain", "What endured, and why.");
    cy.get("[data-testid=dashboard-intro] .cm-content").should("have.attr", "contenteditable", "false");
    cy.docByTitle<Doc>("Job's trials").then((d) =>
      until("the introduction saved", () => cy.task<string>("file:read", vaultFile(d.path)), (got) => got.includes("What endured, and why.")),
    );
  });

  it("shows a filled introduction outside Edit, and an empty one only in Edit", () => {
    openDashboard("Paul's letters", "Read them in the order they were written.\n");
    cy.get("[data-testid=dashboard-intro]").should("contain", "Read them in the order they were written.");
    cy.bridge("create_document", { docType: "dashboard", title: "Empty study", fields: {} });
    cy.openApp();
    cy.openDoc("Empty study");
    cy.get("[data-testid=dashboard-intro]").should("not.exist");
    cy.get("[data-testid=dashboard-edit]").click();
    cy.get("[data-testid=dashboard-intro] .cm-content").should("be.visible").and("have.focus");
    // Leaving Edit with the keyboard: the focus leaves the editor it removes for the button.
    cy.get("[data-testid=dashboard-intro] .cm-content").type("{esc}");
    cy.get("[data-testid=dashboard-edit]").should("have.attr", "aria-pressed", "false").and("have.focus");
    cy.get("[data-testid=dashboard-intro]").should("not.exist");
  });

  it("says in words, not only with an icon, that a change could not be saved", () => {
    openDashboard("Unsaved study");
    expectConsoleErrors("disk full");
    cy.answer("save_document", () => Promise.reject("disk full"));
    cy.get("[data-testid=dashboard-edit]").click();
    cy.get("[data-testid=dashboard-intro] .cm-content").click().type("Lost for now.");
    cy.get("[data-testid=save-status]")
      .should("have.attr", "data-status", "error")
      .and("have.attr", "aria-live", "polite")
      .and("contain.text", en.dashboard.save_failed);
  });

  it("keeps Tags on the page like any other", () => {
    openDashboard("The Exodus");
    cy.get("[data-testid=chips-tags] [data-testid=chip-add]").click();
    cy.get("[data-testid=chips-tags] input").type("study{enter}");
    cy.get("[data-testid=chips-tags] [data-testid=chip]").should("contain", "study");
    cy.docByTitle<Doc>("The Exodus").then((d) =>
      until("the Tag saved", () => cy.task<string>("file:read", vaultFile(d.path)), (got) => /tags:.*study/.test(got)),
    );
  });

  it("says when its cards file cannot be read, and never writes over it", () => {
    const broken = '{ "cards": "not a list" ';
    cy.bridge<{ summary: Doc }>("create_document", { docType: "dashboard", title: "Broken study", fields: {} }).then(({ summary: d }) => {
      cy.task("file:write", { path: cardsFile(d), text: broken });
      cy.openApp();
      cy.openDoc("Broken study");
      cy.get("[data-testid=dashboard-cards-unreadable]").should("be.visible");
      cy.get("[data-testid=dashboard-edit]").click();
      cy.get("[data-testid=dashboard-intro] .cm-content").click().type("Still writable.");
      cy.get("[data-testid=dashboard-edit]").click();
      until("the introduction saved", () => cy.task<string>("file:read", vaultFile(d.path)), (got) => got.includes("Still writable."));
      cy.task<string>("file:read", cardsFile(d)).should("equal", broken);
      // Fixed elsewhere: trying again reads it.
      cy.task("file:write", { path: cardsFile(d), text: JSON.stringify({ page: d.id, cards: [] }) });
      cy.get("[data-testid=dashboard-cards-retry]").click();
      cy.get("[data-testid=dashboard-cards-unreadable]").should("not.exist");
      // The button that held the focus is gone: it lands where the cards are.
      cy.get("[data-testid=dashboard-cards]").should("have.focus");
    });
  });

  it("reads its cards file again when it changes outside the page", () => {
    cy.bridge<{ summary: Doc }>("create_document", { docType: "dashboard", title: "Watched study", fields: {} }).then(({ summary: d }) => {
      cy.task("file:write", { path: cardsFile(d), text: "{" });
      cy.openApp();
      cy.openDoc("Watched study");
      cy.get("[data-testid=dashboard-cards-unreadable]").should("be.visible");
      // Mended on another Device or in another app: the watcher names the Dashboard.
      cy.task("file:write", { path: cardsFile(d), text: JSON.stringify({ page: d.id, cards: [] }) });
      cy.engineEvent("vault:changed", { changed: [], removed: [], dashboards: [d.id] });
      cy.get("[data-testid=dashboard-cards-unreadable]").should("not.exist");
      // Broken again, then a sync merge lands on the page itself.
      cy.task("file:write", { path: cardsFile(d), text: "{" });
      cy.engineEvent("vault:changed", { changed: [d], removed: [] });
      cy.get("[data-testid=dashboard-cards-unreadable]").should("be.visible");
    });
  });
});

type Card = { id: string; kind: string; title: string; x: number; y: number; w: number; h: number; choices: Record<string, unknown>; [k: string]: unknown };
type CardsFile = { page?: string; cards: Card[]; [k: string]: unknown };

const card = (id: string, x: number, y: number, extra: Partial<Card> = {}): Card => ({
  id,
  kind: "document",
  title: "",
  x,
  y,
  w: 2,
  h: 2,
  choices: {},
  ...extra,
});

/** A Dashboard whose cards file holds `file`, opened. */
function openWithCards(title: string, file: (page: string) => CardsFile) {
  return cy.bridge<{ summary: Doc }>("create_document", { docType: "dashboard", title, fields: {} }).then(({ summary: d }) => {
    cy.task("file:write", { path: cardsFile(d), text: JSON.stringify(file(d.id)) });
    cy.openApp();
    cy.openDoc(title);
    cy.get("[data-testid=dashboard-page]").should("be.visible");
    return cy.wrap(d);
  });
}

const readCards = (d: Doc) => cy.task<string>("file:read", cardsFile(d)).then((t) => JSON.parse(t) as CardsFile);
/** Waits until the cards file says what `ok` wants. */
const cardsSaved = (d: Doc, what: string, ok: (f: CardsFile) => boolean) =>
  until(what, () => cy.task<string>("file:read", cardsFile(d)), (t) => {
    try {
      return ok(JSON.parse(t) as CardsFile);
    } catch {
      return false;
    }
  });

const cardEl = (id: string) => cy.get(`[data-testid=dashboard-card][data-card-id="${id}"]`);

/** Drags `handle` of card `id` by `cols` columns and `rows` rows of the grid. */
function dragBy(id: string, handle: "card-move" | "card-resize", cols: number, rows: number) {
  cy.get("[data-testid=dashboard-grid]").then(($g) => {
    const g = $g[0];
    const cell = g.getBoundingClientRect().width / Number(g.dataset.columns);
    const row = Number(g.dataset.rowPx);
    cardEl(id)
      .find(`[data-testid=${handle}]`)
      .then(($h) => {
        const r = $h[0].getBoundingClientRect();
        const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
        const at = (f: number) => ({ pointerId: 1, pointerType: "mouse", clientX: x + f * cols * cell, clientY: y + f * rows * row });
        cy.wrap($h)
          .trigger("pointerdown", { ...at(0), button: 0 })
          .trigger("pointermove", at(0.5))
          .trigger("pointermove", at(1))
          .trigger("pointerup", at(1));
      });
  });
}

describe("Dashboard cards", () => {
  beforeEach(() => cy.openApp());

  it("says an empty Dashboard has no cards and adds one from the list of kinds, not set up, then another of the same kind", () => {
    cy.bridge<{ summary: Doc }>("create_document", { docType: "dashboard", title: "Acts in order", fields: {} }).then(({ summary: d }) => {
      cy.openApp();
      cy.openDoc("Acts in order");
      cy.get("[data-testid=dashboard-cards-empty]").should("be.visible");
      // Outside Edit the top bar offers no Add card; the empty Dashboard does.
      cy.get("[data-testid=dashboard-add-card]").should("not.exist");
      cy.get("[data-testid=dashboard-add-card-empty]").click();
      cy.get("[data-testid=dashboard-add-kind-document]").should("contain", en.dashboard.kinds.document).click();
      // Adding enters Edit, and the focus lands in the new card's title.
      cy.get("[data-testid=dashboard-edit]").should("have.attr", "aria-pressed", "true");
      cy.get("[data-testid=dashboard-cards-empty]").should("not.exist");
      cy.get("[data-testid=dashboard-card]").should("have.length", 1).first().as("first");
      cy.get("@first").find("[data-testid=card-title-input]").should("have.focus");
      cy.get("@first").find("[data-testid=card-not-set-up]").should("contain", en.dashboard.card_empty);
      cy.get("@first").find("[data-testid=card-setup]").should("be.visible");
      cardsSaved(d, "the new card saved", (f) => f.cards.length === 1);
      readCards(d).then((f) => {
        expect(f.page).to.equal(d.id);
        expect(f.cards[0]).to.include({ kind: "document", title: "", x: 0, y: 0, w: 2, h: 2 });
        expect(f.cards[0].choices).to.deep.equal({});
      });
      // The same kind again, from the top bar: a card of its own beside the first.
      cy.get("[data-testid=dashboard-add-card]").click();
      cy.get("[data-testid=dashboard-add-kind-document]").click();
      cy.get("[data-testid=dashboard-card]").should("have.length", 2);
      cy.get("[data-testid=dashboard-card]").last().find("[data-testid=card-title-input]").should("have.focus");
      cardsSaved(d, "the second card saved", (f) => f.cards.length === 2);
      readCards(d).then((f) => {
        expect(f.cards[0].id).not.to.equal(f.cards[1].id);
        expect(f.cards[1]).to.include({ kind: "document", x: 2, y: 0 });
      });
    });
  });

  it("titles a card in Edit, and offers no tool outside Edit", () => {
    openWithCards("Titled study", (page) => ({ page, cards: [card("c1", 0, 0)] })).then((d) => {
      cardEl("c1").find("[data-testid=card-title]").should("contain", en.dashboard.kinds.document);
      for (const tool of ["card-title-input", "card-move", "card-resize", "card-remove", "card-setup"])
        cardEl("c1").find(`[data-testid=${tool}]`).should("not.exist");
      cardEl("c1").find("[data-testid=card-not-set-up]").should("contain", en.dashboard.card_empty);
      cy.get("[data-testid=dashboard-edit]").should("contain", en.dashboard.edit).click();
      // Done ends Edit.
      cy.get("[data-testid=dashboard-edit]").should("contain", en.dashboard.done);
      cardEl("c1").should("have.attr", "data-editing", "true");
      cardEl("c1").find("[data-testid=card-title-input]").type("Gethsemane{enter}");
      cardsSaved(d, "the title saved", (f) => f.cards[0]?.title === "Gethsemane");
      cy.get("[data-testid=dashboard-edit]").click();
      cardEl("c1").find("[data-testid=card-title]").should("contain", "Gethsemane");
      cardEl("c1").find("[data-testid=card-title-input]").should("not.exist");
    });
  });

  it("moves a card by dragging it, pushing down the one it lands on", () => {
    openWithCards("Moved study", (page) => ({ page, cards: [card("a", 0, 0), card("b", 2, 0)] })).then((d) => {
      cy.get("[data-testid=dashboard-edit]").click();
      dragBy("b", "card-move", -2, 0);
      cardsSaved(d, "the move saved", (f) => f.cards.find((c) => c.id === "b")?.x === 0);
      readCards(d).then((f) => {
        expect(f.cards.find((c) => c.id === "b")).to.include({ x: 0, y: 0, w: 2, h: 2 });
        expect(f.cards.find((c) => c.id === "a")).to.include({ x: 0, y: 2 });
      });
      cardEl("b").should("have.css", "grid-row-start", "1");
      cardEl("a").should("have.css", "grid-row-start", "3");
    });
  });

  it("resizes a card by dragging its corner, in whole cells", () => {
    openWithCards("Resized study", (page) => ({ page, cards: [card("a", 0, 0)] })).then((d) => {
      cy.get("[data-testid=dashboard-edit]").click();
      dragBy("a", "card-resize", 1, 1);
      cardsSaved(d, "the size saved", (f) => f.cards[0]?.w === 3);
      readCards(d).then((f) => expect(f.cards[0]).to.include({ x: 0, y: 0, w: 3, h: 3 }));
    });
  });

  it("removes a card, moves the focus to the next, and Undo puts it back whole", () => {
    const middle = card("b", 2, 0, { title: "The arrest", choices: { page: "abc" }, later: { kept: true } });
    openWithCards("Removed study", (page) => ({ page, cards: [card("a", 0, 0), middle, card("c", 0, 2)], layout: "future" })).then((d) => {
      cy.get("[data-testid=dashboard-edit]").click();
      cardEl("b").find("[data-testid=card-remove]").click();
      cardEl("b").should("not.exist");
      cardEl("c").should("have.focus");
      cardsSaved(d, "the removal saved", (f) => f.cards.length === 2);
      readCards(d).then((f) => {
        expect(f.cards.map((c) => c.id)).to.deep.equal(["a", "c"]);
        expect(f.layout).to.equal("future");
      });
      cy.contains("[data-sonner-toast]", en.dashboard.card_removed).find("button").contains(en.undo).click();
      cardEl("b").should("exist").find("[data-testid=card-title-input]").should("have.value", "The arrest");
      cardsSaved(d, "the card put back", (f) => f.cards.length === 3);
      readCards(d).then((f) => {
        expect(f.cards.map((c) => c.id)).to.deep.equal(["a", "b", "c"]);
        expect(f.cards[1]).to.deep.equal(middle);
        expect(f.layout).to.equal("future");
      });
    });
  });

  it("moves the focus to Add card when the last card is removed, and changes no page", () => {
    openWithCards("Last card", (page) => ({ page, cards: [card("a", 0, 0)] })).then((d) => {
      cy.task<string>("file:read", vaultFile(d.path)).then((page) => {
        cy.get("[data-testid=dashboard-edit]").click();
        cardEl("a").find("[data-testid=card-remove]").click();
        cy.get("[data-testid=dashboard-add-card]").should("have.focus");
        cardsSaved(d, "the removal saved", (f) => f.cards.length === 0);
        cy.task<string>("file:read", vaultFile(d.path)).should("equal", page);
      });
    });
  });

  it("arranges cards in Reading mode too", () => {
    cy.window().then((w) => w.localStorage.setItem("synesis.readingMode", "1"));
    openWithCards("Read study", (page) => ({ page, cards: [card("a", 0, 0)] })).then((d) => {
      cy.get("[data-testid=dashboard-edit]").should("be.enabled").click();
      cardEl("a").find("[data-testid=card-title-input]").type("Still arranged{enter}");
      cardsSaved(d, "the title saved", (f) => f.cards[0]?.title === "Still arranged");
    });
  });
});
