// A Dashboard's own page (spec #614, ticket #619): its title and Tags, its
// introduction written in Edit and hidden outside Edit while empty, and the
// word that its cards file cannot be read, which it then never writes. Its
// cards (spec #615, ticket #621): added, titled, moved, resized and removed in
// Edit, with Undo, and saved in the cards file.
import { en } from "../../src/i18n/en";
import { expectConsoleErrors } from "../support/consoleErrors";
import { VAULT } from "../support/engine";
import { cdp, realClick, realTap } from "../support/realInput";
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
      cy.get("@first").find("[data-testid=card-not-set-up]").should("contain", en.dashboard.card_not_set_up);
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
      cardEl("c1").find("[data-testid=card-not-set-up]").should("contain", en.dashboard.card_not_set_up);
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

  it("draws two cards a file holds at one spot one below the other, and writes nothing for viewing them", () => {
    const file = (page: string) => ({ page, cards: [card("a", 0, 0), card("n1", 2, 0), card("n2", 2, 0)] });
    openWithCards("Merged study", file).then((d) => {
      cardEl("n1").should("have.css", "grid-row-start", "1");
      cardEl("n2").should("have.css", "grid-row-start", "3").and("have.css", "grid-column-start", "3");
      readCards(d).then((f) => expect(f).to.deep.equal(file(d.id)));
      // The next change starts from the cards as drawn.
      cy.get("[data-testid=dashboard-edit]").click();
      cardEl("a").find("[data-testid=card-title-input]").type("Settled{enter}");
      cardsSaved(d, "the title saved", (f) => f.cards[0]?.title === "Settled");
      readCards(d).then((f) => expect(f.cards.find((c) => c.id === "n2")).to.include({ x: 2, y: 2 }));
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
      cy.contains("[data-sonner-toast]", en.dashboard.card_removed).find("[data-action]").click();
      cardEl("b").should("have.focus").find("[data-testid=card-title-input]").should("have.value", "The arrest");
      cardsSaved(d, "the card put back", (f) => f.cards.length === 3);
      readCards(d).then((f) => {
        expect(f.cards.map((c) => c.id)).to.deep.equal(["a", "b", "c"]);
        expect(f.cards[1]).to.deep.equal(middle);
        expect(f.layout).to.equal("future");
      });
    });
  });

  it("puts the focus on the card Undo put back when Undo is reached from the keyboard", () => {
    openWithCards("Undone by key", (page) => ({ page, cards: [card("a", 0, 0), card("b", 2, 0), card("c", 0, 2)] })).then((d) => {
      cy.get("[data-testid=dashboard-edit]").click();
      cardEl("b").find("[data-testid=card-remove]").click();
      cardEl("c").should("have.focus");
      // Into the toast from the card that holds the focus, and a real Space on
      // Undo (`cy.press` sends an Enter without the character a button needs).
      cy.get("[data-sonner-toast] [data-action]").focus().should("have.focus");
      cy.press(Cypress.Keyboard.Keys.SPACE);
      cardEl("b").should("exist");
      cardsSaved(d, "the card put back", (f) => f.cards.length === 3);
      cardEl("b").should("have.focus");
    });
  });

  it("keeps a change made in one Pane when the same Dashboard changes in the other", () => {
    cy.viewport(1000, 800);
    openWithCards("Shared study", (page) => ({ page, cards: [card("a", 0, 0), card("b", 2, 0)] })).then((d) => {
      cy.runCommand("Open in other Pane");
      const pane = (i: number) => cy.get("[data-testid=pane]").eq(i);
      pane(0).find("[data-testid=dashboard-edit]").click();
      pane(0).find('[data-card-id="a"] [data-testid=card-title-input]').type("The upper room{enter}");
      pane(1).find('[data-card-id="a"] [data-testid=card-title]').should("contain", "The upper room");
      pane(1).find("[data-testid=dashboard-edit]").click();
      pane(1).find('[data-card-id="b"] [data-testid=card-remove]').click();
      pane(0).find('[data-card-id="b"]').should("not.exist");
      cardsSaved(d, "both changes saved", (f) => f.cards.length === 1 && f.cards[0].title === "The upper room");
    });
  });

  it("keeps another Device's card and the change made while the cards were read again", () => {
    openWithCards("Synced study", (page) => ({ page, cards: [card("a", 0, 0)] })).then((d) => {
      cy.get("[data-testid=dashboard-edit]").click();
      // Another Device adds a card; the merged file is announced, and its read is slow.
      readCards(d).then((f) => cy.task("file:write", { path: cardsFile(d), text: JSON.stringify({ ...f, cards: [...f.cards, card("z", 2, 0, { title: "From the phone" })] }) }));
      let release = () => {};
      cy.answer("get_dashboard", (_, real) => new Promise((resolve) => (release = () => resolve(real()))));
      cy.engineEvent("vault:changed", { changed: [], removed: [], dashboards: [d.id] });
      cardEl("a").find("[data-testid=card-title-input]").type("Typed meanwhile{enter}");
      cy.then(() => release());
      cardEl("z").should("exist");
      cardEl("a").find("[data-testid=card-title-input]").should("have.value", "Typed meanwhile");
      cardsSaved(d, "both changes kept", (f) =>
        f.cards.find((c) => c.id === "a")?.title === "Typed meanwhile" && f.cards.find((c) => c.id === "z")?.title === "From the phone",
      );
    });
  });

  it("keeps the newer cards when Undo comes after leaving the Dashboard and coming back", () => {
    cy.bridge("create_document", { docType: "note", title: "Elsewhere", fields: {}, body: "Away.\n" });
    openWithCards("Returned study", (page) => ({ page, cards: [card("a", 0, 0), card("b", 2, 0)] })).then((d) => {
      cy.get("[data-testid=dashboard-edit]").click();
      cardEl("b").find("[data-testid=card-remove]").click();
      cardsSaved(d, "the removal saved", (f) => f.cards.length === 1);
      // Hovered, the toast stays while the Dashboard is left and opened again.
      cy.contains("[data-sonner-toast]", en.dashboard.card_removed).should("be.visible");
      cy.get("[data-sonner-toast]").trigger("mouseover");
      cy.openDoc("Elsewhere");
      cy.get("[data-testid=doc-title]").should("have.value", "Elsewhere");
      cy.openDoc("Returned study");
      cy.get("[data-testid=dashboard-edit]").click();
      cardEl("a").find("[data-testid=card-title-input]").type("Newer{enter}");
      cardsSaved(d, "the newer title saved", (f) => f.cards[0]?.title === "Newer");
      cy.get("[data-sonner-toast] [data-action]").click();
      cardEl("b").should("exist");
      cardsSaved(d, "the card put back among the newer cards", (f) => f.cards.length === 2 && f.cards.find((c) => c.id === "a")?.title === "Newer");
    });
  });

  it("says when the cards could not be saved, and writes the next change", () => {
    openWithCards("Unsaved study", (page) => ({ page, cards: [card("a", 0, 0), card("b", 2, 0)] })).then((d) => {
      let failed = false;
      cy.answer("save_dashboard", (_, real) => {
        if (failed) return real();
        failed = true;
        return Promise.reject("the disk is full");
      });
      cy.get("[data-testid=dashboard-edit]").click();
      cardEl("a").find("[data-testid=card-title-input]").type("First try{enter}");
      cy.contains("[data-sonner-toast]", en.dashboard.cards_save_failed).should("be.visible");
      readCards(d).then((f) => expect(f.cards[0].title).to.equal(""));
      cardEl("b").find("[data-testid=card-title-input]").type("Second try{enter}");
      cardsSaved(d, "the next change saved, the first with it", (f) =>
        f.cards.find((c) => c.id === "b")?.title === "Second try" && f.cards.find((c) => c.id === "a")?.title === "First try",
      );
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

// The Document card (ticket #622): one page, named by its id in `choices.page`.
describe("Document card", () => {
  beforeEach(() => cy.openApp());

  /** A page made through the engine, yielding its summary. */
  const makePage = (docType: string, title: string, fields: Record<string, unknown>, body: string) =>
    cy.bridge<{ summary: Doc }>("create_document", { docType, title, fields, body }).then(({ summary }) => summary);

  it("is set up by picking a page, then shows its Properties and its text, read only, and hands the focus to the card", () => {
    makePage("note", "Watching in the garden", { date: "AD 33" }, "Stay here and keep watch with me.\n").then((note) => {
      openWithCards("Set-up study", (page) => ({ page, cards: [card("c1", 0, 0, { h: 3 })] })).then((d) => {
        cy.get("[data-testid=dashboard-edit]").click();
        cardEl("c1").find("[data-testid=card-not-set-up] [data-testid=card-setup]").should("be.enabled").click();
        cardEl("c1").find("[data-testid=document-card-picker]").should("have.focus").type("Watching in");
        cardEl("c1").find(`[data-testid=picker-option][data-id="${note.id}"]`).click();
        cardEl("c1").should("have.focus");
        cardsSaved(d, "the page chosen", (f) => f.cards[0]?.choices.page === note.id);
        readCards(d).then((f) => expect(f.cards[0].choices).to.deep.equal({ page: note.id, title: "Watching in the garden" }));
        cy.get("[data-testid=dashboard-edit]").click();
        cardEl("c1").find("[data-testid=document-card]").as("shown");
        cy.get("@shown").find("[data-testid=properties]").should("have.attr", "data-locked");
        cy.get("@shown")
          .find("[data-testid=properties] input")
          .should(($i) => expect([...$i].map((e) => (e as HTMLInputElement).value)).to.include("AD 33"));
        cy.get("@shown").find(".cm-content").should("contain", "Stay here and keep watch with me.").and("have.attr", "contenteditable", "false");
        // A page's own words, not its Hub's lists.
        cy.get("@shown").find("[data-testid^=hub-]").should("not.exist");
        // Untitled, the card is named after its page.
        cardEl("c1").find("[data-testid=card-title]").should("contain", "Watching in the garden");
      });
    });
  });

  it("shows its Properties' values in a card one column wide", () => {
    // A Pane near 768px: the grid still has four columns, each narrow.
    cy.viewport(800, 800);
    makePage("note", "Sleeping disciples", { date: "AD 33" }, "The spirit is willing.\n").then((note) => {
      openWithCards("Narrow study", (page) => ({
        page,
        cards: [card("c1", 0, 0, { w: 1, h: 3, choices: { page: note.id, title: "Sleeping disciples" } })],
      }));
      cy.get("[data-testid=dashboard-grid]")
        .should("have.attr", "data-columns", "4")
        .and(($g) => expect($g[0].getBoundingClientRect().width).to.be.within(640, 760));
      cardEl("c1")
        .find("[data-testid=property-date] input")
        .should("be.visible")
        .should("have.value", "AD 33")
        .and(($i) => expect($i[0].getBoundingClientRect().width).to.be.greaterThan(60));
    });
  });

  it("gives the focus back to Set up when it is cancelled, and changes nothing", () => {
    openWithCards("Cancelled study", (page) => ({ page, cards: [card("c1", 0, 0)] })).then((d) => {
      cy.get("[data-testid=dashboard-edit]").click();
      cardEl("c1").find("[data-testid=card-setup]").click();
      cardEl("c1").find("[data-testid=document-card-cancel]").click();
      cardEl("c1").find("[data-testid=document-card-picker]").should("not.exist");
      cardEl("c1").find("[data-testid=card-setup]").should("have.focus");
      readCards(d).then((f) => expect(f.cards[0].choices).to.deep.equal({}));
    });
  });
  it("keeps showing its page once renamed, and opens it from its title", () => {
    makePage("note", "Simon asleep", {}, "Could you not watch one hour?\n").then((note) => {
      openWithCards("Renamed study", (page) => ({ page, cards: [card("c1", 0, 0, { choices: { page: note.id, title: "Simon asleep" } })] }));
      cardEl("c1").find("[data-testid=document-card] .cm-content").should("contain", "Could you not watch one hour?");
      cy.bridge("rename_document", { id: note.id, title: "Peter asleep" });
      cy.engineEvent("vault:changed", { changed: [{ ...note, title: "Peter asleep" }], removed: [] });
      cardEl("c1").find("[data-testid=card-title]").should("contain", "Peter asleep").click();
      cy.get("[data-testid=doc-title]").should("have.value", "Peter asleep");
    });
  });

  it("stays when its page is deleted, naming what is missing", () => {
    makePage("note", "Malchus's ear", {}, "One of them struck the servant.\n").then((note) => {
      openWithCards("Missing study", (page) => ({
        page,
        cards: [card("c1", 0, 0, { choices: { page: note.id, title: "Malchus's ear" } }), card("c2", 2, 0, { choices: { page: "gone-long-ago" } })],
      })).then((d) => {
        cardEl("c1").find("[data-testid=document-card]").should("exist");
        cy.bridge("delete_document", { id: note.id });
        cy.engineEvent("vault:changed", { changed: [], removed: [note.path] });
        cardEl("c1").find("[data-testid=document-card-missing]").should("contain", en.dashboard.document_missing("Malchus's ear"));
        cardEl("c1").find("[data-testid=card-title]").should("contain", "Malchus's ear").and("match", "h2");
        // Chosen by an app that kept no title: still said, without a name.
        cardEl("c2").find("[data-testid=document-card-missing]").should("contain", en.dashboard.document_missing_unnamed);
        readCards(d).then((f) => expect(f.cards).to.have.length(2));
      });
    });
  });

  it("opens a link in its text, and Back returns to the same spot on the Dashboard", () => {
    const long = Array.from({ length: 60 }, (_, i) => `Line ${i + 1} of the night.`).join("\n\n");
    makePage("note", "The cock crowed", {}, "Peter wept bitterly.\n").then(() =>
      makePage("note", "A long night", {}, `${long}\n\nThen [[The cock crowed]].\n`).then((note) => {
        openWithCards("Far study", (page) => ({
          page,
          cards: [card("c0", 0, 0, { h: 4 }), card("c1", 0, 4, { h: 3, choices: { page: note.id, title: "A long night" } })],
        }));
        // A long text scrolls inside its card on a computer.
        cardEl("c1").find("[data-testid=document-card]").should("have.attr", "data-scrolls", "card").and("have.css", "overflow-y", "auto");
        cy.get("[data-testid=dashboard-scroll]").scrollTo("bottom");
        cardEl("c1").find("[data-testid=document-card]").scrollTo("bottom");
        cy.get("[data-testid=dashboard-scroll]").then(($p) => {
          const pageTop = $p[0].scrollTop;
          expect(pageTop).to.be.greaterThan(0);
          cardEl("c1")
            .find("[data-testid=document-card]")
            .then(($c) => {
              const cardTop = $c[0].scrollTop;
              expect(cardTop).to.be.greaterThan(0);
              cardEl("c1").find(".cm-wikilink").contains("The cock crowed").click();
              cy.get("[data-testid=doc-title]").should("have.value", "The cock crowed");
              cy.get("[data-testid=doc-back]").click();
              cy.get("[data-testid=dashboard-scroll]").should(($q) => expect($q[0].scrollTop).to.be.closeTo(pageTop, 2));
              cardEl("c1")
                .find("[data-testid=document-card]")
                .should(($d) => expect($d[0].scrollTop).to.be.closeTo(cardTop, 2));
            });
        });
      }),
    );
  });

  /** An Event in a card, at a Place and with two Characters. */
  const openEventCard = () =>
    makePage("event", "The arrest in the garden", { place: "[[Gethsemane]]", characters: ["[[Jesus]]", "[[Peter|Simon Peter]]"] }, "").then((event) =>
      openWithCards("Arrest study", (page) => ({
        page,
        cards: [card("c1", 0, 0, { h: 4, choices: { page: event.id, title: "The arrest in the garden" } })],
      })),
    );

  it("opens a link in its Properties with the mouse, its Properties still locked", () => {
    openEventCard();
    cardEl("c1").find("[data-testid=properties]").should("match", ":disabled");
    cardEl("c1").find("[data-testid=property-place] input").should("have.value", "[[Gethsemane]]").and("be.disabled");
    // A real press: Cypress sends no click to anything inside a disabled
    // fieldset, a link included, though the browser does.
    cardEl("c1").find("[data-testid=property-place-open]").should("be.visible").then(($a) => realClick($a[0]));
    cy.get("[data-testid=doc-title]").should("have.value", "Gethsemane");
    cy.get(`[aria-label="${en.back}"]`).click();
    // Several links in one Property: each opens its own page, by its name.
    cardEl("c1").find("[data-testid=property-characters-open]").should("have.length", 2).eq(0).should("have.text", "Jesus");
    cardEl("c1").contains("[data-testid=property-characters-open]", "Simon Peter").should("be.visible").then(($a) => realClick($a[0]));
    cy.get("[data-testid=doc-title]").should("have.value", "Peter");
  });

  it("opens a link in its Properties from the keyboard", () => {
    openEventCard();
    cardEl("c1").find("[data-testid=card-title]").focus();
    // Past the locked fields, straight to the links, in the order shown.
    for (const name of ["Open Gethsemane", "Jesus"]) {
      cy.press(Cypress.Keyboard.Keys.TAB);
      cy.focused().should(($a) => expect($a.attr("aria-label") ?? $a.text()).to.equal(name));
    }
    // A real Enter, as a keyboard sends it: a synthetic one clicks nothing.
    for (const type of ["keyDown", "keyUp"])
      cdp("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r" } : {}) });
    cy.get("[data-testid=doc-title]").should("have.value", "Jesus");
  });

  it("on a phone, leaves a swipe on a long text to the page, and shows a Source's Cover", () => {
    cy.viewport(390, 844);
    makePage("source", "The Gospel of Mark", { kind: "book" }, Array.from({ length: 40 }, (_, i) => `Paragraph ${i + 1}.`).join("\n\n")).then((src) => {
      openWithCards("Phone study", (page) => ({ page, cards: [card("c1", 0, 0, { choices: { page: src.id, title: "The Gospel of Mark" } })] }));
      cardEl("c1").find("[data-testid=document-card-cover]").should("be.visible");
      cardEl("c1")
        .find("[data-testid=document-card]")
        .should("have.attr", "data-scrolls", "page")
        .and("have.css", "overflow-y", "hidden")
        .then(($c) => expect($c[0].scrollHeight).to.be.greaterThan($c[0].clientHeight));
    });
  });

  it("on a phone, fades a card's last lines only when its text is cut", () => {
    cy.viewport(390, 844);
    makePage("note", "A short word", {}, "Arise.\n").then((short) =>
      makePage("note", "A long watch", {}, Array.from({ length: 40 }, (_, i) => `Watch ${i + 1}.`).join("\n\n")).then((long) => {
        openWithCards("Faded study", (page) => ({
          page,
          cards: [
            card("fits", 0, 0, { h: 4, choices: { page: short.id, title: "A short word" } }),
            card("cut", 0, 4, { h: 2, choices: { page: long.id, title: "A long watch" } }),
          ],
        }));
        cardEl("cut").find(".cm-content").should("contain", "Watch 1.");
        cardEl("cut").find("[data-testid=document-card]").should("have.attr", "data-cut", "true").and("not.have.css", "mask-image", "none");
        cardEl("fits").find(".cm-content").should("contain", "Arise.");
        cardEl("fits").find("[data-testid=document-card]").should("have.attr", "data-cut", "false").and("have.css", "mask-image", "none");
      }),
    );
  });
});

// The List card (spec #616, ticket #626): what matches a Source, Tags, a
// Subject and kinds of page, each Note with its full text, kept up to date.
describe("List card", () => {
  beforeEach(() => cy.openApp());

  const makePage = (docType: string, title: string, fields: Record<string, unknown>, body = "") =>
    cy.bridge<{ summary: Doc }>("create_document", { docType, title, fields, body }).then(({ summary }) => summary);
  const listCard = (id: string, x: number, y: number, choices: Record<string, unknown>, extra: Partial<Card> = {}) =>
    card(id, x, y, { kind: "list", h: 4, choices, ...extra });
  const items = (id: string) => cardEl(id).find("[data-testid=list-card-item]");

  it("is among the kinds of card, is set up with Tags and kinds of page, then shows each Note's text, read only, and hands the focus to the card", () => {
    makePage("note", "Watch and pray", { tags: ["vigil"], created: "2026-01-01T10:00:00" }, "Pray that you may not enter into temptation.\n").then((note) =>
      makePage("clipping", "The cup", { tags: ["vigil"], created: "2026-01-02T10:00:00" }, "Let this cup pass from me.\n").then(() =>
        makePage("note", "Untagged thought", { created: "2026-01-03T10:00:00" }, "Nothing to do with it.\n").then(() =>
          openWithCards("List study", (page) => ({ page, cards: [] })).then((d) => {
            cy.get("[data-testid=dashboard-edit]").click();
            cy.get("[data-testid=dashboard-add-card]").click();
            cy.get("[data-testid=dashboard-add-kind-list]").click();
            cy.get("[data-testid=dashboard-card]").should("have.attr", "data-kind", "list").as("card");
            cy.get("@card").find("[data-testid=card-not-set-up] [data-testid=card-setup]").should("be.enabled").click();
            cy.get("@card").find("[data-testid=list-card-setup]").should("be.visible");
            cy.get("@card").find("[data-testid=list-card-source]").should("have.focus");
            cy.get("@card").find("[data-testid=list-card-tags] [data-value=vigil]").click();
            cy.get("@card").find("[data-testid=list-card-kinds] [data-value=note]").click();
            cy.get("@card").find("[data-testid=list-card-save]").click();
            cy.get("@card").should("have.focus");
            cardsSaved(d, "the List card's choices", (f) => Array.isArray(f.cards[0]?.choices.tags));
            readCards(d).then((f) => {
              expect(f.cards[0].kind).to.equal("list");
              expect(f.cards[0].choices).to.deep.include({ tags: ["vigil"], kinds: ["note"] });
            });
            cy.get("[data-testid=dashboard-edit]").click();
            cy.get("@card").find("[data-testid=list-card-item]").should("have.length", 1).and("have.attr", "data-id", note.id);
            cy.get("@card")
              .find("[data-testid=list-card-item] .cm-content")
              .should("contain", "Pray that you may not enter into temptation.")
              .and("have.attr", "contenteditable", "false");
          }),
        ),
      ),
    );
  });

  it("lists what cites a Source, grouped by Locator, and what links to a Subject, every choice matching", () => {
    makePage("source", "Jesus, the Way book", { kind: "book" }).then((src) =>
      makePage("place", "Olive garden", {}).then((place) => {
        makePage("note", "Later chapter", { source: "[[Jesus, the Way book]]", locator: "chap. 12", created: "2026-01-01T10:00:00" }, "At [[Olive garden]].\n");
        makePage("note", "Earlier chapter", { source: "[[Jesus, the Way book]]", locator: "chap. 2", created: "2026-01-05T10:00:00" }, "At [[Olive garden]] too.\n");
        makePage("note", "Elsewhere", { source: "[[Jesus, the Way book]]", locator: "chap. 1", created: "2026-01-01T10:00:00" }, "Not in the garden.\n");
        openWithCards("Source study", (page) => ({
          page,
          cards: [listCard("c1", 0, 0, { source: src.id, sourceTitle: src.title, subject: place.id, subjectTitle: place.title })],
        }));
        items("c1")
          .should("have.length", 2)
          .should(($i) => expect([...$i].map((e) => e.querySelector("[data-testid=list-card-open]")?.textContent)).to.deep.equal(["Earlier chapter", "Later chapter"]));
        items("c1").first().find("[data-testid=list-card-locator]").should("contain", "chap. 2");
        // Untitled, the card is named after what it lists from.
        cardEl("c1").find("[data-testid=card-title]").should("contain", "Jesus, the Way book");
      }),
    );
  });

  // Spec #635: a card set to one Source alone has the Source page's quick box.
  it("writes a Note from the quick box of a card set to one Source, outside Edit, and shows it at its Locator, linked to the Source", () => {
    makePage("source", "Keep on the Watch", { kind: "book" }).then((src) => {
      makePage("note", "Paragraph four", { source: "[[Keep on the Watch]]", locator: "4" }, "Stay awake.\n");
      makePage("note", "Paragraph eleven", { source: "[[Keep on the Watch]]", locator: "11" }, "Be ready.\n");
      openWithCards("Watch study", (page) => ({ page, cards: [listCard("c1", 0, 0, { source: src.id, sourceTitle: src.title })] }));
      items("c1").should("have.length", 2);
      cy.get("[data-testid=dashboard-edit]").should("have.attr", "aria-pressed", "false");
      cardEl("c1").find("[data-testid=list-card-capture]").should("be.visible").find("[data-testid=capture-as-note]").click();
      cardEl("c1").find("[data-testid=capture-text] .cm-content").type("Keep the lamp burning.");
      cardEl("c1").find("[data-testid=capture-title]").type("Paragraph seven");
      cardEl("c1").find("[data-testid=capture-locator]").type("7");
      cardEl("c1").find("[data-testid=capture-submit]").click();
      items("c1")
        .should("have.length", 3)
        .should(($i) =>
          expect([...$i].map((e) => e.querySelector("[data-testid=list-card-open]")?.textContent)).to.deep.equal([
            "Paragraph four",
            "Paragraph seven",
            "Paragraph eleven",
          ]),
        );
      cy.docByTitle("Paragraph seven").then((d) =>
        cy.bridge<{ text: string }>("get_document", { id: d.id }).its("text").should("match", /source: "?\[\[Keep on the Watch\]\]"?/).and("match", /locator: "?7"?\n/),
      );
      // Still on the Dashboard, the box ready for the next Note.
      cy.get("[data-testid=doc-title]").should("have.value", "Watch study");
      cardEl("c1").find("[data-testid=capture-locator]").should("have.value", "7");
      cardEl("c1").find("[data-testid=capture-text] .cm-content").should("have.focus");
    });
  });

  it("keeps the quick box as it was once the first Note written from it fills an empty card", () => {
    makePage("source", "An unread book", { kind: "book" }).then((src) => {
      openWithCards("First note", (page) => ({ page, cards: [listCard("c1", 0, 0, { source: src.id, sourceTitle: src.title })] }));
      cardEl("c1").find("[data-testid=list-card-nothing]").should("exist");
      cardEl("c1").find("[data-testid=capture-as-note]").click();
      cardEl("c1").find("[data-testid=capture-text] .cm-content").type("The first thing noticed.");
      cardEl("c1").find("[data-testid=capture-locator]").type("7");
      cardEl("c1").find("[data-testid=capture-submit]").click();
      items("c1").should("have.length", 1).find(".cm-content").should("contain", "The first thing noticed.");
      cardEl("c1").find("[data-testid=list-card-nothing]").should("not.exist");
      cardEl("c1").find("[data-testid=capture-as-note]").should("have.attr", "aria-pressed", "true");
      cardEl("c1").find("[data-testid=capture-locator]").should("have.value", "7");
      cardEl("c1").find("[data-testid=capture-text] .cm-content").should("have.focus");
    });
  });

  it("has the quick box when nothing cites its Source yet, and none with a Tag, a Subject, kinds without Notes or Clippings, or its Source gone", () => {
    makePage("source", "An unread book", { kind: "book" }).then((src) =>
      makePage("concept", "Vigilance", {}).then((concept) => {
        const one = { source: src.id, sourceTitle: src.title };
        openWithCards("Quick boxes", (page) => ({
          page,
          cards: [
            listCard("box", 0, 0, one),
            listCard("both", 2, 0, { ...one, kinds: ["note", "clipping"] }),
            listCard("tag", 0, 4, { ...one, tags: ["vigil"] }),
            listCard("subject", 2, 4, { ...one, subject: concept.id, subjectTitle: concept.title }),
            listCard("notes", 0, 8, { ...one, kinds: ["note"] }),
            listCard("clippings", 2, 8, { ...one, kinds: ["clipping"] }),
            listCard("gone", 0, 12, { source: "deleted-source", sourceTitle: "A lost book" }),
          ],
        }));
        cardEl("box").find("[data-testid=list-card-nothing]").should("exist");
        cardEl("box").find("[data-testid=list-card-capture] [data-testid=capture-locator]").should("exist");
        cardEl("both").find("[data-testid=list-card-capture]").should("exist");
        cardEl("gone").find("[data-testid=list-card-missing]").should("exist");
        for (const id of ["tag", "subject", "notes", "clippings", "gone"]) cardEl(id).find("[data-testid=list-card-capture]").should("not.exist");
      }),
    );
  });

  it("says when nothing matches, which is not the same as not set up", () => {
    openWithCards("Empty lists", (page) => ({
      page,
      cards: [listCard("c1", 0, 0, { tags: ["nobody-carries-this"] }), listCard("c2", 2, 0, {})],
    }));
    cardEl("c1").find("[data-testid=list-card-nothing]").should("contain", en.dashboard.list_nothing);
    cardEl("c1").find("[data-testid=card-not-set-up]").should("not.exist");
    cardEl("c2").find("[data-testid=card-not-set-up]").should("contain", en.dashboard.card_not_set_up);
    cardEl("c2").find("[data-testid=list-card-nothing]").should("not.exist");
  });

  it("stays when its Source or Subject is deleted, naming what is missing, and keeps working once it is renamed", () => {
    makePage("source", "Old commentary", { kind: "book" }).then((src) =>
      makePage("concept", "Watchfulness", {}).then((concept) => {
        makePage("note", "Cites it", { source: "[[Old commentary]]" }, "Keep awake: [[Watchfulness]].\n");
        openWithCards("Missing lists", (page) => ({
          page,
          cards: [
            listCard("src", 0, 0, { source: src.id, sourceTitle: "Old commentary" }),
            listCard("sub", 2, 0, { subject: concept.id, subjectTitle: "Watchfulness" }),
          ],
        })).then((d) => {
          items("src").should("have.length", 1);
          items("sub").should("have.length", 1);
          cy.bridge("rename_document", { id: concept.id, title: "Keeping awake" });
          cy.engineEvent("vault:changed", { changed: [{ ...concept, title: "Keeping awake" }], removed: [] });
          cardEl("sub").find("[data-testid=card-title]").should("contain", "Keeping awake");
          items("sub").should("have.length", 1);
          cy.bridge("delete_document", { id: src.id });
          cy.bridge("delete_document", { id: concept.id });
          cy.engineEvent("vault:changed", { changed: [], removed: [src.path, concept.path] });
          cardEl("src").find("[data-testid=list-card-missing]").should("contain", en.dashboard.list_missing_source("Old commentary"));
          cardEl("sub").find("[data-testid=list-card-missing]").should("contain", en.dashboard.list_missing_subject("Watchfulness"));
          items("src").should("not.exist");
          readCards(d).then((f) => expect(f.cards).to.have.length(2));
        });
      }),
    );
  });

  it("shows a new matching Note as soon as it is made", () => {
    makePage("note", "First vigil", { tags: ["vigil"], created: "2026-01-01T10:00:00" }, "One.\n").then(() => {
      openWithCards("Live list", (page) => ({ page, cards: [listCard("c1", 0, 0, { tags: ["vigil"] })] }));
      items("c1").should("have.length", 1);
      makePage("note", "Second vigil", { tags: ["vigil"], created: "2026-01-02T10:00:00" }, "Two.\n").then((n) => {
        cy.engineEvent("vault:changed", { changed: [n], removed: [] });
        items("c1").should("have.length", 2).last().should("have.attr", "data-id", n.id).find(".cm-content").should("contain", "Two.");
      });
    });
  });

  /** `n` long tagged Notes, oldest first. */
  const manyNotes = (n: number, tag: string) => {
    for (let i = 0; i < n; i++) {
      const day = String(i + 1).padStart(2, "0");
      const body = Array.from({ length: 12 }, (_, l) => `Note ${i + 1}, line ${l + 1}.`).join("\n\n");
      makePage("note", `Long note ${i + 1}`, { tags: [tag], created: `2026-01-${day}T10:00:00` }, `${body}\n\nSee [[Far page]].\n`);
    }
  };

  it("draws only the Notes in view, and opens a link so that Back returns to the same spot", () => {
    makePage("note", "Far page", {}, "The end of the list.\n");
    manyNotes(25, "many");
    openWithCards("Long list", (page) => ({ page, cards: [card("c0", 0, 0, { h: 4 }), listCard("c1", 0, 4, { tags: ["many"] }, { h: 3 })] }));
    items("c1").should("have.length", 25);
    cardEl("c1").find("[data-testid=list-card]").should("have.attr", "data-scrolls", "card").and("have.css", "overflow-y", "auto");
    items("c1").first().find(".cm-content").should("contain", "Note 1, line 1.");
    cardEl("c1").find(".cm-editor").its("length").should("be.lessThan", 10);
    items("c1").last().should("have.attr", "data-drawn", "false");
    cy.get("[data-testid=dashboard-scroll]").scrollTo("bottom");
    // Rows drawn for the first time take their true height, so the bottom
    // moves until those in view have theirs, as in any long list.
    until(
      "the card scrolled to its last row",
      () =>
        cardEl("c1")
          .find("[data-testid=list-card]")
          .scrollTo("bottom")
          .then(($b) => {
            const b = $b[0];
            const last = b.querySelector("[data-testid=list-card-item]:last-child");
            const settled = !b.querySelector("[data-drawn=loading]");
            return settled && last?.getAttribute("data-drawn") === "true" && b.scrollTop + b.clientHeight >= b.scrollHeight - 1;
          }),
      (ok) => ok,
    );
    items("c1").last().find(".cm-content").should("contain", "Note 25, line 12.");
    items("c1").first().should("have.attr", "data-drawn", "false");
    cy.get("[data-testid=dashboard-scroll]").then(($p) => {
      const pageTop = $p[0].scrollTop;
      cardEl("c1")
        .find("[data-testid=list-card]")
        .then(($c) => {
          const cardTop = $c[0].scrollTop;
          expect(cardTop).to.be.greaterThan(0);
          items("c1").last().find(".cm-wikilink").contains("Far page").click();
          cy.get("[data-testid=doc-title]").should("have.value", "Far page");
          cy.get("[data-testid=doc-back]").click();
          cy.get("[data-testid=dashboard-scroll]").should(($q) => expect($q[0].scrollTop).to.be.closeTo(pageTop, 2));
          cardEl("c1")
            .find("[data-testid=list-card]")
            .should(($d) => expect($d[0].scrollTop).to.be.closeTo(cardTop, 2));
          items("c1").last().should("have.attr", "data-drawn", "true");
        });
    });
  });

  it("reads the names in the Vault once for the card, not once for each Note it shows", () => {
    manyNotes(6, "named");
    makePage("note", "Far page", {}, "End.\n");
    const calls = { names: 0, lists: 0 };
    cy.answer("names", (_, real) => {
      calls.names++;
      return real();
    });
    cy.answer("query", (args, real) => {
      if ((args.query as { kind?: string }).kind === "listCard") calls.lists++;
      return real();
    });
    openWithCards("Named list", (page) => ({ page, cards: [listCard("c1", 0, 0, { tags: ["named"] }, { w: 4, h: 8 })] }));
    items("c1").should("have.length", 6);
    cardEl("c1").find("[data-testid=list-card-item][data-drawn=true] .cm-editor").should("have.length.at.least", 3);
    cy.then(() => {
      calls.names = 0;
      calls.lists = 0;
    });
    cy.engineEvent("vault:changed", { changed: [], removed: ["Notes/gone.md"] });
    until("the card asked again", () => cy.then(() => calls.lists), (n) => n > 0);
    // The app's other views may ask too; a row of its own would make it one more each.
    cy.then(() => expect(calls.names).to.be.lessThan(3));
  });

  it("opens a page from its title in the list, a Place shown without its text", () => {
    makePage("place", "Kidron valley", { tags: ["kept-place"] }, "Across the brook.\n").then((c) => {
      openWithCards("Titles", (page) => ({ page, cards: [listCard("c1", 0, 0, { tags: ["kept-place"] })] }));
      items("c1").should("have.attr", "data-drawn", "true").find(".cm-editor").should("not.exist");
      items("c1").find("[data-testid=list-card-open]").should("have.text", c.title).click();
      cy.get("[data-testid=doc-title]").should("have.value", c.title);
    });
  });

  it("gives the focus back to Set up when it is cancelled, and changes nothing", () => {
    openWithCards("Cancelled list", (page) => ({ page, cards: [listCard("c1", 0, 0, { tags: ["x"] })] })).then((d) => {
      cy.get("[data-testid=dashboard-edit]").click();
      cardEl("c1").find("[data-testid=card-setup]").click();
      cardEl("c1").find("[data-testid=list-card-tags] [data-value=x]").should("have.attr", "data-state", "on");
      cardEl("c1").find("[data-testid=list-card-cancel]").click();
      cardEl("c1").find("[data-testid=list-card-setup]").should("not.exist");
      cardEl("c1").find("[data-testid=card-setup]").should("have.focus");
      readCards(d).then((f) => expect(f.cards[0].choices).to.deep.equal({ tags: ["x"] }));
    });
  });

  it("on a phone, grows to its list so the page scrolls to the last Note, drawing only those in view, and Back returns to the same spot", () => {
    cy.viewport(390, 844);
    manyNotes(12, "phone");
    makePage("note", "Far page", {}, "End.\n");
    openWithCards("Phone list", (page) => ({
      page,
      cards: [listCard("c1", 0, 0, { tags: ["phone"] }, { h: 3 }), card("c2", 0, 3, { h: 2 })],
    }));
    items("c1").should("have.length", 12).first().find(".cm-content").should("contain", "Note 1, line 1.");
    // No box of its own to scroll, nothing cut: the card is as tall as its list.
    cardEl("c1").should("have.attr", "data-grows", "true");
    cardEl("c1")
      .find("[data-testid=list-card]")
      .should("have.attr", "data-scrolls", "page")
      .and("have.css", "overflow-y", "visible")
      .and("have.css", "mask-image", "none");
    cardEl("c1").then(($c) => expect($c[0].getBoundingClientRect().height).to.be.greaterThan(844));
    // The card that does not grow keeps its rows' height.
    cardEl("c2").should("have.attr", "data-grows", "false").invoke("outerHeight").should("be.closeTo", 2 * 96 + 12, 2);
    items("c1").last().should("have.attr", "data-drawn", "false");
    until(
      "the page scrolled to the card's last Note",
      () =>
        cy
          .get("[data-testid=dashboard-scroll]")
          .scrollTo("bottom")
          .then(($p) => {
            const p = $p[0];
            const last = p.querySelector("[data-card-id=c1] [data-testid=list-card-item]:last-child");
            const settled = !p.querySelector("[data-drawn=loading]");
            return settled && last?.getAttribute("data-drawn") === "true" && p.scrollTop + p.clientHeight >= p.scrollHeight - 1;
          }),
      (ok) => ok,
    );
    items("c1").last().find(".cm-content").should("contain", "Note 12, line 12.");
    items("c1").last().find(".cm-wikilink").contains("Far page").scrollIntoView().should("be.visible");
    items("c1").first().should("have.attr", "data-drawn", "false");
    cy.get("[data-testid=dashboard-scroll]").then(($p) => {
      const pageTop = $p[0].scrollTop;
      expect(pageTop).to.be.greaterThan(0);
      items("c1").last().find(".cm-wikilink").contains("Far page").click();
      cy.get("[data-testid=doc-title]").should("have.value", "Far page");
      cy.get("[data-testid=doc-back]").click();
      cy.get("[data-testid=dashboard-scroll]").should(($q) => expect($q[0].scrollTop).to.be.closeTo(pageTop, 2));
      items("c1").last().should("have.attr", "data-drawn", "true");
    });
  });

  it("offers no Shorter or Taller on a List card that grows to its list in one column, where they would change nothing", () => {
    cy.viewport(390, 844);
    makePage("note", "Short vigil", { tags: ["grown"] }, "Watch.\n");
    openWithCards("Grown list", (page) => ({ page, cards: [listCard("c1", 0, 0, { tags: ["grown"] }), card("c2", 0, 4)] }));
    items("c1").should("have.length", 1);
    cy.get("[data-testid=dashboard-edit]").click();
    cardEl("c1").find("[data-testid=card-move-up]").should("be.visible");
    cardEl("c1").find("[data-testid=card-move-down]").should("be.visible");
    cardEl("c1").find("[data-testid=card-shorter]").should("not.exist");
    cardEl("c1").find("[data-testid=card-taller]").should("not.exist");
    // A card that keeps its rows' height still has them.
    cardEl("c2").find("[data-testid=card-taller]").should("be.visible");
    // While Set up is open the card has its rows' height again, so they are back.
    cardEl("c1").find("[data-testid=card-setup]").click();
    cardEl("c1").find("[data-testid=card-taller]").should("be.visible");
    cardEl("c1").find("[data-testid=list-card-cancel]").click();
    cardEl("c1").find("[data-testid=card-taller]").should("not.exist");
  });

  it("keeps watching the same rows when the Dashboard draws itself again", () => {
    cy.viewport(390, 844);
    makePage("note", "Kept row", { tags: ["kept"] }, "Stay.\n");
    openWithCards("Steady list", (page) => ({ page, cards: [listCard("c1", 0, 0, { tags: ["kept"] })] }));
    items("c1").find(".cm-content").should("contain", "Stay.");
    const watched = { rows: 0 };
    cy.window().then((win) => {
      const Real = win.IntersectionObserver;
      win.IntersectionObserver = class extends Real {
        constructor(cb: IntersectionObserverCallback, options?: IntersectionObserverInit) {
          super(cb, options);
          // The List card's rows' own, not the editors'.
          if (options?.rootMargin === "400px 0px") watched.rows++;
        }
      };
    });
    cy.get("[data-testid=dashboard-edit]").click();
    cy.get("[data-testid=dashboard-edit]").should("have.attr", "aria-pressed", "true");
    cy.get("[data-testid=dashboard-edit]").click();
    cy.get("[data-testid=dashboard-edit]").should("have.attr", "aria-pressed", "false");
    items("c1").should("have.attr", "data-drawn", "true");
    cy.then(() => expect(watched.rows).to.equal(0));
  });

  it("grows to its list in a narrow Pane on a computer too, and keeps its rows' height in the grid", () => {
    cy.viewport(1000, 800);
    manyNotes(3, "narrow");
    makePage("note", "Far page", {}, "End.\n");
    openWithCards("Narrow list", (page) => ({ page, cards: [listCard("c1", 0, 0, { tags: ["narrow"] }, { h: 2 })] }));
    cy.get("[data-testid=dashboard-grid]").should("have.attr", "data-layout", "grid");
    cardEl("c1").should("have.attr", "data-grows", "false").invoke("outerHeight").should("be.closeTo", 2 * 96 + 12, 2);
    cardEl("c1").find("[data-testid=list-card]").should("have.attr", "data-scrolls", "card").and("have.css", "overflow-y", "auto");
    cy.runCommand("Open in other Pane");
    cy.get("[data-testid=pane]").first().as("pane");
    cy.get("@pane").find("[data-testid=dashboard-grid]").should("have.attr", "data-layout", "column");
    cy.get("@pane").find("[data-card-id=c1]").should("have.attr", "data-grows", "true");
    cy.get("@pane").find("[data-card-id=c1] [data-testid=list-card]").should("have.attr", "data-scrolls", "page");
    cy.get("@pane").find("[data-card-id=c1] [data-testid=list-card-item]").should("have.length", 3);
  });
});

/** The ids of the cards as the page shows them, top to bottom. */
const shownOrder = () =>
  cy.get("[data-testid=dashboard-card]").then(($c) => [...$c].map((e) => e.getAttribute("data-card-id")));

describe("Dashboard cards on a phone, in a narrow Pane and from the keyboard", () => {
  beforeEach(() => cy.openApp());

  it("stacks the cards in one column on a phone, in the grid's order, with no tool outside Edit", () => {
    cy.viewport(390, 844);
    openWithCards("Phone study", (page) => ({ page, cards: [card("b", 2, 0), card("c", 0, 2), card("a", 0, 0)] })).then(() => {
      cy.get("[data-testid=dashboard-grid]").should("have.attr", "data-layout", "column");
      shownOrder().should("deep.equal", ["a", "b", "c"]);
      for (const tool of ["card-move-up", "card-move-down", "card-shorter", "card-taller", "card-remove"])
        cy.get(`[data-testid=${tool}]`).should("not.exist");
      cy.get("[data-testid=dashboard-edit]").click();
      // In Edit, buttons instead of the grip and the corner.
      cardEl("b").within(() => {
        for (const tool of ["card-move-up", "card-move-down", "card-shorter", "card-taller", "card-remove", "card-setup"])
          cy.get(`[data-testid=${tool}]`).should("be.visible");
        cy.get("[data-testid=card-move]").should("not.exist");
        cy.get("[data-testid=card-resize]").should("not.exist");
        cy.get("[data-testid=card-arrange]").should("have.attr", "role", "group").and("have.attr", "aria-label", en.dashboard.card_arrange);
      });
      cardEl("a").find("[data-testid=card-move-up]").should("be.disabled");
      cardEl("c").find("[data-testid=card-move-down]").should("be.disabled");
    });
  });

  it("moves a card up and down with its buttons, and the focus stays on the card's button", () => {
    cy.viewport(390, 844);
    openWithCards("Reordered study", (page) => ({ page, cards: [card("a", 0, 0), card("b", 2, 0), card("c", 0, 2)] })).then((d) => {
      cy.get("[data-testid=dashboard-edit]").click();
      cardEl("c").find("[data-testid=card-move-up]").click();
      shownOrder().should("deep.equal", ["a", "c", "b"]);
      cardEl("c").find("[data-testid=card-move-up]").should("have.focus");
      cy.get("[data-testid=dashboard-announce]").should("contain", en.dashboard.card_position(2, 3));
      // At the top its Move up turns off: the focus goes to its Move down.
      cardEl("c").find("[data-testid=card-move-up]").click();
      shownOrder().should("deep.equal", ["c", "a", "b"]);
      cardEl("c").find("[data-testid=card-move-down]").should("have.focus");
      cardsSaved(d, "the new order saved", (f) =>
        [...f.cards].sort((p, q) => p.y - q.y || p.x - q.x).map((c) => c.id).join() === "c,a,b",
      );
      cy.focused().click();
      shownOrder().should("deep.equal", ["a", "c", "b"]);
      cardEl("c").find("[data-testid=card-move-down]").should("have.focus");
    });
  });

  it("makes a card taller and shorter with its buttons, never under one row", () => {
    cy.viewport(390, 844);
    openWithCards("Sized study", (page) => ({ page, cards: [card("a", 0, 0)] })).then((d) => {
      cy.get("[data-testid=dashboard-edit]").click();
      cardEl("a").find("[data-testid=card-taller]").click().should("have.focus");
      cardsSaved(d, "taller saved", (f) => f.cards[0]?.h === 3);
      cy.get("[data-testid=dashboard-announce]").should("contain", en.dashboard.card_height(3));
      cardEl("a").find("[data-testid=card-shorter]").click();
      cardEl("a").find("[data-testid=card-shorter]").click();
      cardsSaved(d, "shorter saved", (f) => f.cards[0]?.h === 1);
      // One row is the least: Shorter turns off and the focus goes to Taller.
      cardEl("a").find("[data-testid=card-shorter]").should("be.disabled");
      cardEl("a").find("[data-testid=card-taller]").should("have.focus");
      readCards(d).then((f) => expect(f.cards[0]).to.include({ x: 0, y: 0, w: 2, h: 1 }));
    });
  });

  it("makes a card taller and shorter without moving the others in the column", () => {
    cy.viewport(390, 844);
    openWithCards("Tall study", (page) => ({ page, cards: [card("a", 0, 0), card("b", 2, 0), card("c", 0, 2), card("d", 2, 2)] })).then((d) => {
      cy.get("[data-testid=dashboard-edit]").click();
      cardEl("a").find("[data-testid=card-taller]").click();
      cardsSaved(d, "taller saved", (f) => f.cards[0]?.h === 3);
      shownOrder().should("deep.equal", ["a", "b", "c", "d"]);
      cardEl("a").find("[data-testid=card-shorter]").click();
      cardsSaved(d, "shorter saved", (f) => f.cards[0]?.h === 2);
      shownOrder().should("deep.equal", ["a", "b", "c", "d"]);
    });
  });

  it("removes a card in one column and moves the focus to the next one shown, else Add card", () => {
    cy.viewport(390, 844);
    openWithCards("Stack removed", (page) => ({ page, cards: [card("c", 0, 2), card("a", 0, 0), card("b", 2, 0)] })).then((d) => {
      cy.get("[data-testid=dashboard-edit]").click();
      cardEl("a").find("[data-testid=card-remove]").click();
      cardEl("b").should("have.focus");
      cardEl("b").find("[data-testid=card-remove]").click();
      cardEl("c").should("have.focus");
      cardEl("c").find("[data-testid=card-remove]").click();
      cy.get("[data-testid=dashboard-add-card]").should("have.focus");
      cardsSaved(d, "every removal saved", (f) => f.cards.length === 0);
    });
  });

  it("adds a card on a phone and puts the focus in its title", () => {
    cy.viewport(390, 844);
    openWithCards("Phone added", (page) => ({ page, cards: [card("a", 0, 0)] })).then(() => {
      cy.get("[data-testid=dashboard-edit]").click();
      cy.get("[data-testid=dashboard-add-card]").click();
      cy.get("[data-testid=dashboard-add-kind-document]").click();
      cy.get("[data-testid=dashboard-card]").should("have.length", 2).last().find("[data-testid=card-title-input]").should("have.focus");
    });
  });

  it("stacks the cards in one column in a narrow Pane on a computer", () => {
    cy.viewport(1000, 800);
    openWithCards("Side by side", (page) => ({ page, cards: [card("b", 2, 0), card("a", 0, 0)] })).then(() => {
      cy.get("[data-testid=dashboard-grid]").should("have.attr", "data-layout", "grid");
      cy.runCommand("Open in other Pane");
      // Retried: a Pane is drawn before its new width is measured.
      cy.get("[data-testid=pane] [data-testid=dashboard-grid]").should(($g) =>
        expect([...$g].map((g) => g.getAttribute("data-layout"))).to.deep.equal(["column", "column"]),
      );
      cy.get("[data-testid=pane]").first().find("[data-testid=dashboard-card]").then(($c) => {
        expect([...$c].map((e) => e.getAttribute("data-card-id"))).to.deep.equal(["a", "b"]);
      });
    });
  });

  it("moves and resizes a card from the keyboard on a computer, and says where it went", () => {
    openWithCards("Keyed study", (page) => ({ page, cards: [card("a", 0, 0), card("b", 2, 0)] })).then((d) => {
      cy.get("[data-testid=dashboard-edit]").click();
      // The introduction and the cards share one left edge.
      cy.get("[data-testid=dashboard-grid]").then(($g) =>
        cy.get("[data-testid=dashboard-intro]").should(($i) =>
          expect($i[0].getBoundingClientRect().left).to.be.closeTo($g[0].getBoundingClientRect().left, 1),
        ),
      );
      cardEl("b").find("[data-testid=card-move]").should("have.attr", "aria-label").and("contain", en.dashboard.card_move);
      cardEl("b").find("[data-testid=card-move]").focus();
      cy.focused().type("{leftarrow}{leftarrow}");
      cardsSaved(d, "the keyed move saved", (f) => f.cards.find((c) => c.id === "b")?.x === 0);
      cardEl("b").find("[data-testid=card-move]").should("have.focus");
      cy.get("[data-testid=dashboard-announce]").should("contain", en.dashboard.card_place(1, 1));
      readCards(d).then((f) => expect(f.cards.find((c) => c.id === "a")).to.include({ x: 0, y: 2 }));
      cy.focused().type("{downarrow}");
      cardsSaved(d, "moved down", (f) => f.cards.find((c) => c.id === "b")?.y === 1);
      cardEl("b").find("[data-testid=card-resize]").focus();
      cy.focused().type("{rightarrow}{uparrow}");
      cardsSaved(d, "the keyed resize saved", (f) => {
        const b = f.cards.find((c) => c.id === "b");
        return b?.w === 3 && b.h === 1;
      });
      cardEl("b").find("[data-testid=card-resize]").should("have.focus");
      cy.get("[data-testid=dashboard-announce]").should("contain", en.dashboard.card_size(3, 1));
    });
  });
});

// The pinned card (spec #636, ticket #640): one card at most, pinned in Edit
// and kept in the cards file; at the top on a phone and an upright tablet,
// no taller than half the page, and nothing changed in a computer's grid.
describe("Pinned card", () => {
  beforeEach(() => cy.openApp());

  /** Each card's box on the page, by id. */
  const boxes = () =>
    cy.get("[data-testid=dashboard-card]").then(($c) =>
      Object.fromEntries([...$c].map((e) => {
        const r = e.getBoundingClientRect();
        return [e.getAttribute("data-card-id"), [r.left, r.top, r.width, r.height].map(Math.round).join()];
      })),
    );
  const scroller = () => cy.get("[data-testid=dashboard-scroll]");
  /** The page's scrolling box and the pinned card's box, once the page is scrolled to its end. */
  const atTheEnd = (id: string) =>
    scroller()
      .scrollTo("bottom")
      .then(($s) => {
        const s = $s[0];
        expect(s.scrollTop, "the page scrolled").to.be.greaterThan(0);
        return cardEl(id).then(($c) => ({ page: s.getBoundingClientRect(), pinned: $c[0].getBoundingClientRect() }));
      });
  /** A finger to point with (`pointer: coarse`), as on a tablet. */
  const touch = (enabled: boolean) => cdp("Emulation.setTouchEmulationEnabled", { enabled, maxTouchPoints: enabled ? 5 : 1 });
  afterEach(() => touch(false));

  it("pins a card in Edit, one at most, keeps it in the cards file, and leaves the focus on the toggle", () => {
    openWithCards("Pinned study", (page) => ({ page, cards: [card("a", 0, 0), card("b", 2, 0), card("c", 0, 2)] })).then((d) => {
      cy.get("[data-testid=card-pin]").should("not.exist");
      boxes().then((before) => {
        cy.get("[data-testid=dashboard-edit]").click();
        cardEl("a").find("[data-testid=card-pin]").should("have.attr", "aria-pressed", "false").and("have.attr", "aria-label", en.dashboard.card_pin).click();
        cardEl("a").find("[data-testid=card-pin]").should("have.attr", "aria-pressed", "true").and("have.focus");
        cardEl("a").should("have.attr", "data-pinned", "true");
        cardsSaved(d, "the pin saved", (f) => f.pinned === "a");
        // Pinning another unpins the first.
        cardEl("c").find("[data-testid=card-pin]").click();
        cardEl("c").find("[data-testid=card-pin]").should("have.attr", "aria-pressed", "true").and("have.focus");
        cardEl("a").find("[data-testid=card-pin]").should("have.attr", "aria-pressed", "false");
        cardsSaved(d, "the second pin saved", (f) => f.pinned === "c");
        // On a computer the grid is as it was.
        cy.get("[data-testid=dashboard-grid]").should("have.attr", "data-layout", "grid");
        cy.get("[data-testid=dashboard-edit]").click();
        boxes().should("deep.equal", before);
        cy.get("[data-testid=dashboard-edit]").click();
        cardEl("c").find("[data-testid=card-pin]").click().should("have.attr", "aria-pressed", "false").and("have.focus");
        cardsSaved(d, "the unpin saved", (f) => !("pinned" in f));
        readCards(d).then((f) => expect(f.cards).to.have.length(3));
      });
    });
  });

  it("unpins a card as it is removed, and Undo pins it again", () => {
    openWithCards("Removed pin", (page) => ({ page, pinned: "b", cards: [card("a", 0, 0), card("b", 2, 0)] })).then((d) => {
      cy.get("[data-testid=dashboard-edit]").click();
      cardEl("b").find("[data-testid=card-remove]").click();
      cardsSaved(d, "the removal saved, unpinned", (f) => f.cards.length === 1 && !("pinned" in f));
      cy.get("[data-sonner-toast] [data-button]").click();
      cardEl("b").find("[data-testid=card-pin]").should("have.attr", "aria-pressed", "true");
      cardsSaved(d, "Undo pinned it again", (f) => f.cards.length === 2 && f.pinned === "b");
    });
  });

  it("pins nothing when the file names a card it does not hold", () => {
    cy.viewport(390, 844);
    openWithCards("Lost pin", (page) => ({ page, pinned: "gone", cards: [card("b", 0, 2), card("a", 0, 0)] }));
    shownOrder().should("deep.equal", ["a", "b"]);
    cy.get("[data-testid=dashboard-card][data-pinned=true]").should("not.exist");
  });

  for (const width of [390, 320]) {
    it(`keeps the pinned card at the top of a ${width}px phone, first and no taller than half the page, while the others scroll under it`, () => {
      cy.viewport(width, 844);
      const cards = ["a", "b", "c", "d", "e"].map((id, i) => card(id, 0, 2 * i, { h: 2 }));
      openWithCards(`Phone pin ${width}`, (page) => ({ page, pinned: "c", cards: cards.map((k) => (k.id === "c" ? { ...k, h: 8 } : k)) })).then((d) => {
        cy.get("[data-testid=dashboard-grid]").should("have.attr", "data-layout", "column");
        shownOrder().should("deep.equal", ["c", "a", "b", "d", "e"]);
        cardEl("c").should("have.attr", "data-pinned", "true").and("have.css", "position", "sticky");
        atTheEnd("c").then(({ page, pinned }) => {
          expect(pinned.top, "stuck under the top bar").to.be.closeTo(page.top, 1);
          expect(pinned.height, "half the page at most").to.be.lte(page.height / 2 + 1);
        });
        // A card the pinned one covers is under it, not over it.
        cardEl("e").then(($e) => cardEl("c").then(($c) => expect(Number(getComputedStyle($c[0]).zIndex)).to.be.greaterThan(Number(getComputedStyle($e[0]).zIndex) || 0)));
        // In Edit its toggle unpins it, the focus staying on it as it goes back to its place.
        cy.get("[data-testid=dashboard-edit]").click();
        cardEl("c").find("[data-testid=card-pin]").click();
        cardEl("c").find("[data-testid=card-pin]").should("have.attr", "aria-pressed", "false").and("have.focus");
        shownOrder().should("deep.equal", ["a", "b", "c", "d", "e"]);
        cardsSaved(d, "unpinned on the phone", (f) => !("pinned" in f));
        cardEl("e").find("[data-testid=card-pin]").click();
        cardEl("e").find("[data-testid=card-pin]").should("have.focus");
        shownOrder().should("deep.equal", ["e", "a", "b", "c", "d"]);
      });
    });
  }

  it("moves the cards under the pinned one among themselves on a phone, the pinned card staying at the top", () => {
    cy.viewport(390, 844);
    openWithCards("Moved under pin", (page) => ({ page, pinned: "p", cards: [card("a", 0, 0), card("p", 0, 2), card("b", 0, 4), card("c", 0, 6)] })).then((d) => {
      shownOrder().should("deep.equal", ["p", "a", "b", "c"]);
      cy.get("[data-testid=dashboard-edit]").click();
      // The stuck card has nowhere to go; the first and last under it have one way each.
      cardEl("p").find("[data-testid=card-move-up]").should("not.exist");
      cardEl("p").find("[data-testid=card-move-down]").should("not.exist");
      cardEl("a").find("[data-testid=card-move-up]").should("be.disabled");
      cardEl("c").find("[data-testid=card-move-down]").should("be.disabled");
      cardEl("a").find("[data-testid=card-move-down]").click();
      shownOrder().should("deep.equal", ["p", "b", "a", "c"]);
      cardEl("a").find("[data-testid=card-move-down]").should("have.focus");
      cy.get("[data-testid=dashboard-announce]").should("contain", en.dashboard.card_position(3, 4));
      cardsSaved(d, "the new order saved, the pin kept", (f) =>
        f.pinned === "p" && [...f.cards].sort((p, q) => p.y - q.y || p.x - q.x).map((c) => c.id).join() === "b,p,a,c",
      );
      cardEl("b").find("[data-testid=card-move-up]").should("be.disabled");
    });
  });

  it("scrolls a long List inside the pinned card on a phone, rather than growing to it", () => {
    cy.viewport(390, 844);
    for (let i = 0; i < 8; i++)
      cy.bridge("create_document", { docType: "note", title: `Pinned note ${i + 1}`, fields: { tags: ["pinned"] }, body: "Line.\n\nLine.\n\nLine.\n" });
    openWithCards("Pinned list", (page) => ({
      page,
      pinned: "l",
      cards: [card("a", 0, 0), { ...card("l", 0, 2, { kind: "list", h: 4 }), choices: { tags: ["pinned"] } }, card("b", 0, 6)],
    }));
    cardEl("l").should("have.attr", "data-grows", "false").find("[data-testid=list-card]").should("have.attr", "data-scrolls", "card");
    scroller().then(($s) => cardEl("l").invoke("outerHeight").should("be.lte", $s[0].clientHeight / 2 + 1));
  });

  it("leaves most of a phone held sideways to the other cards", () => {
    touch(true);
    cy.viewport(844, 390);
    openWithCards("Sideways pin", (page) => ({ page, pinned: "a", cards: [card("a", 0, 0, { w: 4, h: 6 }), card("b", 0, 6), card("c", 0, 8), card("d", 0, 10)] }));
    cy.get("[data-testid=dashboard-grid]").should("have.attr", "data-layout", "column");
    scroller().then(($s) => cardEl("a").invoke("outerHeight").should("be.lte", $s[0].clientHeight * 0.4 + 1));
  });

  it("shows one column on a tablet held upright, the pinned card at the top, and the grid once it is turned sideways, keeping the place", () => {
    touch(true);
    cy.viewport(1024, 1366);
    // Enough cards for the page to scroll past the card kept in view in the grid too.
    const ids = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l"];
    const cards = ids.map((id, i) => card(id, (i % 2) * 2, 3 * Math.floor(i / 2), { h: 3 }));
    openWithCards("Tablet study", (page) => ({ page, cards }));
    cy.get("[data-testid=dashboard-grid]").should("have.attr", "data-layout", "column");
    shownOrder().should("deep.equal", ids);
    /** Where card `id` stands from the top of the page's scrolling box. */
    const fromTop = (id: string) =>
      scroller().then(($s) => cardEl(id).then(($c) => $c[0].getBoundingClientRect().top - $s[0].getBoundingClientRect().top));
    cardEl("e").then(($e) => $e[0].scrollIntoView({ block: "start" }));
    fromTop("e").then((was) => {
      cy.viewport(1366, 1024);
      cy.get("[data-testid=dashboard-grid]").should("have.attr", "data-layout", "grid");
      fromTop("e").should("be.closeTo", was, 2);
      cy.viewport(1024, 1366);
      cy.get("[data-testid=dashboard-grid]").should("have.attr", "data-layout", "column");
      fromTop("e").should("be.closeTo", was, 2);
    });
    // Pinned, it stays at the top there too.
    cy.get("[data-testid=dashboard-edit]").click();
    cardEl("l").find("[data-testid=card-pin]").click();
    cy.get("[data-testid=dashboard-edit]").click();
    shownOrder().should("deep.equal", ["l", ...ids.slice(0, -1)]);
    atTheEnd("l").then(({ page, pinned }) => expect(pinned.top).to.be.closeTo(page.top, 1));
  });

  it("keeps one column on a tablet held upright while a box is typed in, though the keyboard leaves the page wider than tall", () => {
    touch(true);
    cy.viewport(1024, 1366);
    openWithCards("Tablet keyboard", (page) => ({ page, pinned: "a", cards: [card("a", 0, 0), card("b", 2, 0), card("c", 0, 2)] }));
    cy.get("[data-testid=dashboard-grid]").should("have.attr", "data-layout", "column");
    cy.get("[data-testid=dashboard-edit]").click();
    cardEl("b").find("[data-testid=card-title-input]").focus();
    // The keyboard takes the bottom of the page: 1024 wide, 700 tall.
    cy.viewport(1024, 700);
    // Once the window reads as sideways, and the page had two frames to follow it.
    cy.window().should((w) => expect(w.matchMedia("(orientation: portrait)").matches).to.equal(false));
    cy.window().then((w) => new Promise((done) => w.requestAnimationFrame(() => w.requestAnimationFrame(done))));
    cy.get("[data-testid=dashboard-grid]").should("have.attr", "data-layout", "column");
    cardEl("b").find("[data-testid=card-title-input]").should("have.focus");
    // The box left, the page is what the window says again: a tablet held sideways.
    cy.get("[data-testid=dashboard-edit]").focus();
    cy.get("[data-testid=dashboard-grid]").should("have.attr", "data-layout", "grid");
  });

  /** A phone with a pinned card "p" at the top, and cards "a" to "f" under it. */
  const phonePinned = (title: string) => {
    cy.viewport(390, 844);
    const others = ["a", "b", "c", "d", "e", "f"].map((id, i) => card(id, 0, 4 + 2 * i, { h: 2 }));
    return openWithCards(title, (page) => ({ page, pinned: "p", cards: [card("p", 0, 0, { h: 4 }), ...others] }));
  };
  const fold = () => cardEl("p").find("[data-testid=card-fold]");

  it("folds the pinned card to its title with a tap, saying it can be opened, and opens it with another, the focus staying on the control", () => {
    phonePinned("Folded pin");
    cardEl("p").should("have.attr", "data-folded", "false").find("[data-testid=card-body]").should("be.visible");
    fold().should("have.attr", "aria-expanded", "true").and("have.attr", "aria-label", en.dashboard.card_fold);
    cardEl("p").invoke("outerHeight").then((open) => {
      fold().click();
      // It names what it controls, open or folded; aria-expanded says which.
      fold().should("have.focus").and("have.attr", "aria-expanded", "false").and("have.attr", "aria-label", en.dashboard.card_fold);
      cardEl("p").should("have.attr", "data-folded", "true").find("[data-testid=card-body]").should("not.be.visible");
      // Its title only: the header's height.
      cardEl("p").find("header").invoke("outerHeight").then((header) => cardEl("p").invoke("outerHeight").should("be.closeTo", Number(header) + 2, 2).and("be.lessThan", Number(open)));
      fold().click();
      fold().should("have.focus").and("have.attr", "aria-expanded", "true");
      cardEl("p").should("have.attr", "data-folded", "false").invoke("outerHeight").should("be.closeTo", Number(open), 1);
    });
  });

  it("has nothing to fold where the pinned card is not stuck: in a computer's grid", () => {
    openWithCards("Grid pin", (page) => ({ page, pinned: "b", cards: [card("a", 0, 0), card("b", 2, 0)] }));
    cardEl("b").should("have.attr", "data-stuck", "false");
    cy.get("[data-testid=card-fold]").should("not.exist");
  });

  it("changes nothing in a narrow Pane on a computer: the pinned card keeps its place in the reading order, not stuck, with nothing to fold", () => {
    cy.viewport(1000, 800);
    openWithCards("Narrow pin", (page) => ({ page, pinned: "c", cards: [card("a", 0, 0), card("b", 2, 0), card("c", 0, 2)] })).then((d) => {
      cy.runCommand("Open in other Pane");
      cy.get("[data-testid=pane] [data-testid=dashboard-grid]").should(($g) =>
        expect([...$g].map((g) => g.getAttribute("data-layout"))).to.deep.equal(["column", "column"]),
      );
      const pane = () => cy.get("[data-testid=pane]").first();
      pane().find("[data-testid=dashboard-card]").should(($c) => expect([...$c].map((e) => e.getAttribute("data-card-id"))).to.deep.equal(["a", "b", "c"]));
      pane().find("[data-card-id=c]").should("have.attr", "data-pinned", "true").and("have.attr", "data-stuck", "false").and("not.have.css", "position", "sticky");
      pane().find("[data-testid=card-fold]").should("not.exist");
      // Moves go by the reading order, the pinned card among the others.
      pane().find("[data-testid=dashboard-edit]").click();
      pane().find("[data-card-id=c] [data-testid=card-move-up]").should("be.enabled").click();
      pane().find("[data-testid=dashboard-card]").should(($c) => expect([...$c].map((e) => e.getAttribute("data-card-id"))).to.deep.equal(["a", "c", "b"]));
      cardsSaved(d, "c moved up, still pinned", (f) => f.pinned === "c" && [...f.cards].sort((p, q) => p.y - q.y || p.x - q.x).map((c) => c.id).join() === "a,c,b");
    });
  });

  it("is open again when the Dashboard is opened again", () => {
    cy.bridge("create_document", { docType: "note", title: "Read elsewhere", fields: {}, body: "Elsewhere.\n" });
    phonePinned("Reopened pin").then((d) => {
      fold().click();
      cardEl("p").should("have.attr", "data-folded", "true");
      cy.openDoc("Read elsewhere");
      cy.get("[data-testid=dashboard-page]").should("not.exist");
      cy.openDoc(d.title);
      cardEl("p").should("have.attr", "data-folded", "false");
      fold().should("have.attr", "aria-expanded", "true");
    });
  });

  it("is open again when the card folded by hand is unpinned and pinned again", () => {
    phonePinned("Repinned pin");
    cy.get("[data-testid=dashboard-edit]").click();
    fold().click();
    cardEl("p").should("have.attr", "data-folded", "true");
    cardEl("p").find("[data-testid=card-pin]").click();
    cardEl("p").should("have.attr", "data-pinned", "false");
    cardEl("p").find("[data-testid=card-pin]").click();
    cardEl("p").should("have.attr", "data-stuck", "true").and("have.attr", "data-folded", "false");
  });

  it("folds by itself while something is typed in another card, and opens again after", () => {
    phonePinned("Typing pin");
    cy.get("[data-testid=dashboard-edit]").click();
    cardEl("c").find("[data-testid=card-title-input]").focus();
    cardEl("p").should("have.attr", "data-folded", "true");
    fold().should("have.attr", "aria-expanded", "false");
    // The box being typed in is not under the pinned card.
    cardEl("c").find("[data-testid=card-title-input]").then(($i) =>
      cardEl("p").should(($p) => expect($i[0].getBoundingClientRect().top).to.be.gte($p[0].getBoundingClientRect().bottom - 1)),
    );
    cy.focused().type("Temple");
    cardEl("p").should("have.attr", "data-folded", "true");
    // Typing in the pinned card's own title folds nothing.
    cardEl("p").find("[data-testid=card-title-input]").focus();
    cardEl("p").should("have.attr", "data-folded", "false");
    cardEl("c").find("[data-testid=card-title-input]").focus();
    cardEl("p").should("have.attr", "data-folded", "true");
    cardEl("c").find("[data-testid=card-pin]").focus();
    cardEl("p").should("have.attr", "data-folded", "false");
    // A tap on the chevron of a card folded by the typing opens it.
    cardEl("c").find("[data-testid=card-title-input]").focus();
    cardEl("p").should("have.attr", "data-folded", "true");
    fold().then(($b) => realClick($b[0]));
    cardEl("p").should("have.attr", "data-folded", "false");
    fold().should("have.attr", "aria-expanded", "true");
  });

  it("opens after a press on another card's button ends the typing, so the press lands where it was aimed", () => {
    phonePinned("Pressed pin").then((d) => {
      cy.get("[data-testid=dashboard-edit]").click();
      // Scrolled so that c's title sits under the pinned card: focused, it comes out just below the folded card.
      scroller().then(($s) =>
        cardEl("c").find("[data-testid=card-title-input]").then(($i) => {
          $s[0].scrollTop += $i[0].getBoundingClientRect().top - $s[0].getBoundingClientRect().top - 10;
        }),
      );
      cardEl("c").find("[data-testid=card-title-input]").focus();
      cardEl("p").should("have.attr", "data-folded", "true");
      // The press takes the focus from the box; the card opens only once it is let go.
      cardEl("c").find("[data-testid=card-move-down]").then(($b) => realClick($b[0]));
      shownOrder().should("deep.equal", ["p", "a", "b", "d", "c", "e", "f"]);
      cardsSaved(d, "the press moved c", (f) => [...f.cards].sort((p, q) => p.y - q.y || p.x - q.x).map((c) => c.id).join() === "p,a,b,d,c,e,f");
      cardEl("p").should("have.attr", "data-folded", "false");
    });
  });

  it("opens after a tap on another card's button ends the typing on a phone, so the tap lands at once", () => {
    touch(true);
    phonePinned("Tapped pin").then((d) => {
      cy.get("[data-testid=dashboard-edit]").click();
      scroller().then(($s) =>
        cardEl("c").find("[data-testid=card-title-input]").then(($i) => {
          $s[0].scrollTop += $i[0].getBoundingClientRect().top - $s[0].getBoundingClientRect().top - 10;
        }),
      );
      cardEl("c").find("[data-testid=card-title-input]").focus();
      cardEl("p").should("have.attr", "data-folded", "true");
      // A tap's focus moves after the finger is lifted, before its click: the card still opens only after the click.
      cardEl("c").find("[data-testid=card-move-down]").then(($b) => realTap($b[0]));
      shownOrder().should("deep.equal", ["p", "a", "b", "d", "c", "e", "f"]);
      cardsSaved(d, "the tap moved c", (f) => [...f.cards].sort((p, q) => p.y - q.y || p.x - q.x).map((c) => c.id).join() === "p,a,b,d,c,e,f");
      cardEl("p").should("have.attr", "data-folded", "false");
    });
  });

  it("brings a button reached with the keyboard out from under the pinned card", () => {
    phonePinned("Tabbed pin");
    cy.get("[data-testid=dashboard-edit]").click();
    scroller().then(($s) =>
      cardEl("c").find("[data-testid=card-title-input]").then(($i) => {
        $s[0].scrollTop += $i[0].getBoundingClientRect().top - $s[0].getBoundingClientRect().top - 10;
      }),
    );
    // Typing folds the card and brings the box out just below it; Tab opens it again over that row.
    cardEl("c").find("[data-testid=card-title-input]").focus();
    cardEl("p").should("have.attr", "data-folded", "true");
    cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
    cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
    cardEl("c").find("[data-testid=card-pin]").should("have.focus");
    cardEl("p").should("have.attr", "data-folded", "false");
    cardEl("c").find("[data-testid=card-pin]").then(($b) =>
      cardEl("p").should(($p) => expect($b[0].getBoundingClientRect().top).to.be.gte($p[0].getBoundingClientRect().bottom - 1)),
    );
  });

  it("brings the button the page refocuses after a Move up just below the pinned card out from under it", () => {
    phonePinned("Moved up pin");
    cy.get("[data-testid=dashboard-edit]").click();
    // As Safari, which keeps no card in place as the others move (scroll anchoring).
    scroller().invoke("css", "overflow-anchor", "none");
    // b just below the pinned card: one step up takes it where a was, under it.
    // Again and again: the first scroll sticks the pinned card, which moves its bottom.
    for (let i = 0; i < 3; i++)
      scroller().then(($s) =>
        cardEl("p").then(($p) =>
          cardEl("b").then(($c) => {
            $s[0].scrollTop += $c[0].getBoundingClientRect().top - $p[0].getBoundingClientRect().bottom - 14;
          }),
        ),
      );
    cardEl("b").then(($c) => cardEl("p").should(($p) => expect($c[0].getBoundingClientRect().top - $p[0].getBoundingClientRect().bottom).to.be.within(0, 40)));
    cardEl("b").find("[data-testid=card-move-up]").then(($b) => realClick($b[0]));
    shownOrder().should("deep.equal", ["p", "b", "a", "c", "d", "e", "f"]);
    // First under the pinned card, its Move up is off: the focus is on its Move down.
    cardEl("b").find("[data-testid=card-move-down]").should("have.focus").then(($b) =>
      cardEl("p").should(($p) => expect($b[0].getBoundingClientRect().top).to.be.gte($p[0].getBoundingClientRect().bottom - 1)),
    );
  });

  it("moves the focus past the pinned card on a phone when a card is removed: to the next card under it, else Add card", () => {
    cy.viewport(390, 844);
    // Shown: b pinned at the top, then a, c, d.
    openWithCards("Removed under pin", (page) => ({ page, pinned: "b", cards: [card("a", 0, 0), card("b", 2, 0), card("c", 0, 2), card("d", 0, 4)] })).then((d) => {
      cy.get("[data-testid=dashboard-edit]").click();
      cardEl("b").should("have.attr", "data-stuck", "true");
      cardEl("a").find("[data-testid=card-remove]").click();
      cardEl("c").should("have.focus");
      cardEl("d").find("[data-testid=card-remove]").click();
      cardEl("c").should("have.focus");
      cardEl("c").find("[data-testid=card-remove]").click();
      cy.get("[data-testid=dashboard-add-card]").should("have.focus");
      cardsSaved(d, "every removal saved, b still pinned", (f) => f.cards.length === 1 && f.pinned === "b");
    });
  });

  it("opens the folded pinned card when its Set up is pressed, so the setup shows", () => {
    cy.bridge<{ summary: Doc }>("create_document", { docType: "note", title: "Pinned page", fields: {}, body: "Watch.\n" }).then(({ summary: note }) => {
      cy.viewport(390, 844);
      openWithCards("Set up pin", (page) => ({
        page,
        pinned: "p",
        cards: [card("p", 0, 0, { h: 4, choices: { page: note.id, title: "Pinned page" } }), card("a", 0, 4)],
      }));
      cy.get("[data-testid=dashboard-edit]").click();
      fold().click();
      cardEl("p").should("have.attr", "data-folded", "true");
      cardEl("p").find("header [data-testid=card-setup]").click();
      cardEl("p").should("have.attr", "data-folded", "false");
      fold().should("have.attr", "aria-expanded", "true");
      cardEl("p").find("[data-testid=document-card-picker]").should("be.visible");
      cardEl("p").find("header [data-testid=card-setup]").should("have.attr", "aria-pressed", "true");
    });
  });

  it("stays folded after the typing when the person had folded it", () => {
    phonePinned("Hand folded pin");
    cy.get("[data-testid=dashboard-edit]").click();
    fold().click();
    cardEl("p").should("have.attr", "data-folded", "true");
    cardEl("b").find("[data-testid=card-title-input]").focus();
    cardEl("b").find("[data-testid=card-pin]").focus();
    cardEl("p").should("have.attr", "data-folded", "true");
    fold().should("have.attr", "aria-expanded", "false").click();
    cardEl("p").should("have.attr", "data-folded", "false");
  });

  it("keeps the box typed in above a phone's keyboard clear of the pinned card, which takes half the space left at most", () => {
    phonePinned("Keyboard pin");
    cy.get("[data-testid=dashboard-edit]").click();
    fold().click();
    // Folded by hand, the card stays folded: the box still comes out from under it.
    // Scrolled so that b's title sits under the folded card.
    scroller().then(($s) =>
      cardEl("b").find("[data-testid=card-title-input]").then(($i) => {
        $s[0].scrollTop += $i[0].getBoundingClientRect().top - $s[0].getBoundingClientRect().top - 10;
      }),
    );
    cardEl("b").find("[data-testid=card-title-input]").then(($i) => cardEl("p").should(($p) => expect($i[0].getBoundingClientRect().top).to.be.lessThan($p[0].getBoundingClientRect().bottom)));
    cardEl("b").find("[data-testid=card-title-input]").focus();
    cardEl("b").find("[data-testid=card-title-input]").then(($i) =>
      cardEl("p").should(($p) => expect($i[0].getBoundingClientRect().top).to.be.gte($p[0].getBoundingClientRect().bottom - 1)),
    );
    // A keyboard that shrinks only what is seen (iOS): the open card keeps to half of that.
    cy.window().then((win) => {
      const vv = win.visualViewport!;
      Object.defineProperty(vv, "height", { configurable: true, get: () => 400 });
      vv.dispatchEvent(new win.Event("resize"));
    });
    cardEl("b").find("[data-testid=card-pin]").focus();
    fold().click();
    cardEl("p").should("have.attr", "data-folded", "false").invoke("outerHeight").should("be.lte", 201);
    cy.window().then((win) => {
      Reflect.deleteProperty(win.visualViewport!, "height");
      win.visualViewport!.dispatchEvent(new win.Event("resize"));
    });
  });

  it("lets the pinned card take what a phone's keyboard leaves while its own box is typed in, and keeps to its share again after", () => {
    cy.viewport(390, 844);
    cy.bridge<{ summary: Doc }>("create_document", { docType: "source", title: "Pinned watch", fields: { kind: "book" }, body: "" }).then(({ summary: src }) => {
      const others = ["a", "b", "c", "d", "e", "f"].map((id, i) => card(id, 0, 4 + 2 * i, { h: 2 }));
      openWithCards("Typed pin", (page) => ({
        page,
        pinned: "l",
        cards: [card("l", 0, 0, { kind: "list", h: 4, choices: { source: src.id, sourceTitle: src.title } }), ...others],
      }));
    });
    cardEl("l").find("[data-testid=capture-as-note]").click();
    // A keyboard that shrinks only what is seen (iOS), to 300 of the page's height.
    cy.window().then((win) => {
      const vv = win.visualViewport!;
      Object.defineProperty(vv, "height", { configurable: true, get: () => 300 });
      vv.dispatchEvent(new win.Event("resize"));
    });
    cardEl("l").invoke("outerHeight").should("be.lte", 121);
    // Stuck at the top of the page.
    scroller().scrollTo("bottom");
    scroller().then(($s) => cardEl("l").should(($l) => expect($l[0].getBoundingClientRect().top).to.be.closeTo($s[0].getBoundingClientRect().top, 1)));
    cardEl("l").find("[data-testid=capture-text] .cm-content").focus();
    cardEl("l").find("[data-testid=capture-text]").should(($t) => {
      const box = $t[0].getBoundingClientRect();
      const body = $t[0].closest("[data-testid=card-body]")!.getBoundingClientRect();
      expect(box.top, "below the card's title").to.be.gte(body.top - 1);
      expect(box.bottom, "inside the card").to.be.lte(body.bottom + 1);
      expect(box.bottom, "above the keyboard").to.be.lte($t[0].ownerDocument.defaultView!.visualViewport!.height + 1);
    });
    cardEl("l").should("have.attr", "data-folded", "false");
    // The focus gone elsewhere, the card keeps to its share again.
    cardEl("a").then(($a) => $a[0].focus());
    cardEl("l").invoke("outerHeight").should("be.lte", 121);
    cy.window().then((win) => {
      Reflect.deleteProperty(win.visualViewport!, "height");
      win.visualViewport!.dispatchEvent(new win.Event("resize"));
    });
  });

  it("keeps the grid on a computer whose window is taller than wide", () => {
    cy.viewport(1024, 1366);
    openWithCards("Tall window", (page) => ({ page, pinned: "b", cards: [card("a", 0, 0), card("b", 2, 0)] }));
    cy.get("[data-testid=dashboard-grid]").should("have.attr", "data-layout", "grid");
    cardEl("b").should("not.have.css", "position", "sticky");
  });
});
