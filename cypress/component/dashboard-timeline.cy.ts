// The Timeline card on a Dashboard (spec #628, ticket #632): added from Add
// card, set up with the main Timeline's filters plus Characters, kept in the
// Dashboard's cards file, and drawn by the main Timeline's code from its own
// filters. Its filters never change the main Timeline's, the Map's or another
// card's, nor the reverse; what is hidden by hand on the main Timeline never
// reaches it.
import { en } from "../../src/i18n/en";
import { VAULT } from "../support/engine";
import { hideFromLane, laneOf } from "../support/timeline";
import { until } from "../support/until";

type Doc = { id: string; path: string; title: string };
type Card = { id: string; kind: string; title: string; x: number; y: number; w: number; h: number; choices: Record<string, unknown> };
type CardsFile = { page?: string; cards: Card[] };

const cardsFile = (d: Doc) => `${VAULT}/${d.path.replace(/\.md$/, ".dashboard.json")}`;
const readCards = (d: Doc) => cy.task<string>("file:read", cardsFile(d)).then((t) => JSON.parse(t) as CardsFile);
const cardsSaved = (d: Doc, what: string, ok: (f: CardsFile) => boolean) =>
  until(what, () => cy.task<string>("file:read", cardsFile(d)), (t) => {
    try {
      return ok(JSON.parse(t) as CardsFile);
    } catch {
      return false;
    }
  });

const timelineCard = (id: string, x: number, y: number, choices: Record<string, unknown> = {}): Card => ({
  id,
  kind: "timeline",
  title: "",
  x,
  y,
  w: 2,
  h: 3,
  choices,
});

/** A Dashboard whose cards file holds `cards`, opened. */
function openWithCards(title: string, cards: Card[]) {
  return cy.bridge<{ summary: Doc }>("create_document", { docType: "dashboard", title, fields: {} }).then(({ summary: d }) => {
    cy.task("file:write", { path: cardsFile(d), text: JSON.stringify({ page: d.id, cards }) });
    cy.openApp();
    cy.openDoc(title);
    cy.get("[data-testid=dashboard-page]").should("be.visible");
    return cy.wrap(d);
  });
}

const cardEl = (id: string) => cy.get(`[data-testid=dashboard-card][data-card-id="${id}"]`);

/**
 * What a card's Timeline draws, once drawn: the Subjects with a row, and
 * every document with a mark (a Cluster's included), Events on a row too.
 */
function shownIn(id: string) {
  cardEl(id).find("[data-testid=tl-body-plot]").should("exist");
  return cardEl(id)
    .find("[data-testid=timeline]")
    .then(($t) => {
      const subjects = new Set<string>();
      const docs = new Set<string>();
      $t[0].querySelectorAll<HTMLElement>("[data-testid=tl-subject]").forEach((el) => subjects.add(el.dataset.subject!));
      $t[0].querySelectorAll<HTMLElement>("[data-doc]").forEach((el) => docs.add(el.dataset.doc!));
      $t[0].querySelectorAll<HTMLElement>("[data-docs]").forEach((el) => el.dataset.docs!.split(" ").forEach((x) => docs.add(x)));
      return { subjects: [...subjects].sort(), docs: [...docs].sort() };
    });
}

/** The ids of demo Vault documents, by title. */
function idsOf(...titles: string[]) {
  const out: Record<string, string> = {};
  return cy
    .wrap(titles)
    .each((t: string) => cy.docByTitle<Doc>(t).then((d) => void (out[t] = d.id)))
    .then(() => out);
}

describe("Timeline card", () => {
  beforeEach(() => cy.openApp());

  it("is offered by Add card, and a new one says it is not set up and offers to set it up", () => {
    cy.bridge<{ summary: Doc }>("create_document", { docType: "dashboard", title: "Kings of Israel", fields: {} }).then(({ summary: d }) => {
      cy.openApp();
      cy.openDoc("Kings of Israel");
      cy.get("[data-testid=dashboard-add-card-empty]").click();
      cy.get("[data-testid=dashboard-add-kind-timeline]").should("contain", en.dashboard.kinds.timeline).click();
      cy.get("[data-testid=dashboard-card]").should("have.length", 1).first().as("card");
      cy.get("@card").should("have.attr", "data-kind", "timeline");
      cy.get("@card").find("[data-testid=card-title-input]").should("have.attr", "placeholder", en.dashboard.kinds.timeline);
      cy.get("@card").find("[data-testid=card-not-set-up]").should("contain", en.dashboard.card_not_set_up);
      cy.get("@card").find("[data-testid=card-not-set-up] [data-testid=card-setup]").should("be.enabled");
      cy.get("@card").find("[data-testid=timeline]").should("not.exist");
      cardsSaved(d, "the Timeline card saved", (f) => f.cards[0]?.kind === "timeline");
      readCards(d).then((f) => expect(f.cards[0].choices).to.deep.equal({}));
    });
  });

  it("is set up with a Character, saves its filters in the Dashboard's file, and shows their life, Dates and every Event naming them", () => {
    idsOf("David", "David anointed king", "David king over all Israel", "Solomon").then((id) => {
      openWithCards("Life of David", [timelineCard("c1", 0, 0)]).then((d) => {
        cy.get("[data-testid=dashboard-edit]").click();
        cardEl("c1").find("[data-testid=card-setup]").click();
        // Set up takes the focus to its first field; nothing chosen, nothing to save.
        cardEl("c1").find("[data-testid=timeline-card-setup] input").first().should("have.focus");
        cardEl("c1").find("[data-testid=timeline-card-save]").should("be.disabled");
        // The main Timeline's filters, plus Characters.
        for (const part of ["period", "places", "kinds", "dates", "tags", "title", "characters"])
          cardEl("c1").find(`[data-testid=timeline-card-${part}]`).should("exist");
        cardEl("c1").find("[data-testid=timeline-card-characters-search]").type("David");
        cardEl("c1").find(`[data-testid=timeline-card-character-option][data-id="${id.David}"]`).click().should("have.attr", "aria-pressed", "true");
        cardEl("c1").find("[data-testid=timeline-card-save]").should("be.enabled").click();
        cardEl("c1").should("have.focus");
        cardsSaved(d, "the Character chosen", (f) => (f.cards[0]?.choices.characters as string[] | undefined)?.[0] === id.David);
        readCards(d).then((f) =>
          expect(f.cards[0].choices).to.deep.equal({
            period: null,
            places: [],
            tags: [],
            kinds: [],
            dates: [],
            search: "",
            characters: [id.David],
          }),
        );
        cy.get("[data-testid=dashboard-edit]").click();
        cardEl("c1").find("[data-testid=timeline-card-chip]").should("have.length", 1).and("contain", "David");
        // Drawn by the main Timeline's code, with none of its header or filter row.
        cardEl("c1").find("[data-testid=tl-filter-row], [data-testid=tl-undo], [data-testid=tl-overview] [data-testid=overview-strip]").should("not.exist");
        shownIn("c1").then(({ subjects, docs }) => {
          expect(subjects, "his row alone").to.deep.equal([id.David]);
          // The Event naming him alone, and the one on everyone's Timeline.
          expect(docs).to.include.members([id.David, id["David anointed king"], id["David king over all Israel"]]);
          expect(docs).not.to.include(id.Solomon);
        });
        cardEl("c1").find(`${laneOf(id.David)} [data-testid=tl-mark][data-own=true]`).should("exist");
      });
    });
  });

  it("keeps two cards' filters their own, the main Timeline's untouched, and ignores what is hidden there by hand", () => {
    idsOf("David", "Job", "Solomon", "David anointed king").then((id) => {
      openWithCards("Two Timelines", [
        timelineCard("c1", 0, 0, { characters: [id.David] }),
        timelineCard("c2", 2, 0, { characters: [id.Job] }),
      ]).then((d) => {
        shownIn("c1").its("subjects").should("deep.equal", [id.David]);
        shownIn("c2").its("subjects").should("deep.equal", [id.Job]);
        // Another Character on the second card: the first stays as it was.
        cy.get("[data-testid=dashboard-edit]").click();
        cardEl("c2").find("[data-testid=card-setup]").click();
        cardEl("c2").find("[data-testid=timeline-card-characters-search]").type("Solomon");
        cardEl("c2").find(`[data-testid=timeline-card-character-option][data-id="${id.Solomon}"]`).click();
        cardEl("c2").find("[data-testid=timeline-card-save]").click();
        cardsSaved(d, "the second card's Characters", (f) => (f.cards.find((c) => c.id === "c2")?.choices.characters as string[]).length === 2);
        readCards(d).then((f) => expect(f.cards.find((c) => c.id === "c1")!.choices).to.deep.equal({ characters: [id.David] }));
        cy.get("[data-testid=dashboard-edit]").click();
        shownIn("c2").its("subjects").should("deep.equal", [id.Job, id.Solomon].sort());
        shownIn("c1").its("subjects").should("deep.equal", [id.David]);
        // The main Timeline shares no filter with a card.
        cy.get("[data-testid=nav-timeline]").click();
        cy.get("[data-testid=tl-filter-row]").should("have.attr", "data-active", "0");
        cy.get(laneOf(id.Job)).should("exist");
        // David hidden by hand on the main Timeline, and a Period set there: the cards are as they were.
        hideFromLane(id.David);
        cy.get("[data-testid=period]").click();
        cy.get("[data-testid=period-from]").type("30");
        cy.get("[data-testid=period-to]").type("40");
        cy.closePopover();
        cy.openDoc("Two Timelines");
        cy.get("[data-testid=dashboard-page]").should("be.visible");
        shownIn("c1").then(({ subjects, docs }) => {
          expect(subjects).to.deep.equal([id.David]);
          expect(docs).to.include(id["David anointed king"]);
        });
        shownIn("c2").its("subjects").should("deep.equal", [id.Job, id.Solomon].sort());
        // Picking on a card picks on that card only.
        cardEl("c1").find(`${laneOf(id.David)} [data-testid=tl-subject-name]`).click();
        cardEl("c1").find("[data-testid=tl-pick]").should("have.attr", "data-lane", id.David);
        cardEl("c1").find("[data-testid=tl-pick-hide]").should("not.exist");
        cardEl("c2").find("[data-testid=tl-pick]").should("not.exist");
      });
    });
  });

  it("says when nothing matches its filters, and offers all it shows once its years leave it", () => {
    idsOf("David").then((id) => {
      openWithCards("Empty Timelines", [
        timelineCard("c1", 0, 0, { characters: [id.David], period: { from: 30, to: 40 } }),
        timelineCard("c2", 2, 0, { characters: [id.David] }),
      ]);
      cardEl("c1").find("[data-testid=dashboard-timeline-empty]").should("be.visible").and("contain", en.dashboard.timeline_empty);
      cardEl("c1").find("[data-testid=tl-empty-clear], [data-testid=tl-empty-show-hidden]").should("not.exist");
      // Moved away from all it shows: it says so, and Show everything brings it back.
      shownIn("c2").its("subjects").should("deep.equal", [id.David]);
      cardEl("c2").find("[data-testid=timeline]").focus();
      for (let i = 0; i < 30; i++) cy.press(Cypress.Keyboard.Keys.LEFT);
      cardEl("c2").find("[data-testid=tl-empty]").should("be.visible").and("contain", en.dashboard.timeline_out_of_view);
      cardEl("c2").find("[data-testid=timeline-card-fit-all]").click();
      cardEl("c2").find("[data-testid=tl-empty]").should("not.exist");
      cardEl("c2").find(laneOf(id.David)).should("exist");
    });
  });

  it("keeps its size while it is not yet drawn", () => {
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    cy.answer("query", async (args, real) => {
      if ((args.query as { kind: string }).kind === "eventCharacters") await held;
      return real();
    });
    idsOf("David").then((id) => {
      openWithCards("A slow Timeline", [timelineCard("c1", 0, 0, { characters: [id.David] })]);
      cardEl("c1").find("[data-testid=timeline-card-waiting]").should("be.visible").and("contain", en.dashboard.timeline_drawing);
      cardEl("c1").then(($c) => {
        const before = $c[0].getBoundingClientRect();
        cy.then(() => release());
        cardEl("c1").find("[data-testid=tl-body-plot]").should("exist");
        cardEl("c1").find("[data-testid=timeline-card-waiting]").should("not.exist");
        cardEl("c1").should(($after) => {
          const after = $after[0].getBoundingClientRect();
          expect(after.height, "the same height").to.equal(before.height);
          expect(after.width, "the same width").to.equal(before.width);
        });
      });
    });
  });
});
