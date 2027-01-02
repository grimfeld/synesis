// The Timeline card on a Dashboard (spec #628, ticket #632): added from Add
// card, set up with the main Timeline's filters plus Characters, kept in the
// Dashboard's cards file, and drawn by the main Timeline's code from its own
// filters. Its filters never change the main Timeline's, the Map's or another
// card's, nor the reverse; what is hidden by hand on the main Timeline never
// reaches it.
import { en } from "../../src/i18n/en";
import { dashboardScroller, touchScreen } from "../support/dashboards";
import { VAULT } from "../support/engine";
import { hideFromLane, laneOf, restoreWheelHint, unseeWheelHint } from "../support/timeline";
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

/** A Dashboard whose cards file holds `cards`, opened; `before` runs on the fresh page first. */
function openWithCards(title: string, cards: Card[], before?: () => void) {
  return cy.bridge<{ summary: Doc }>("create_document", { docType: "dashboard", title, fields: {} }).then(({ summary: d }) => {
    cy.task("file:write", { path: cardsFile(d), text: JSON.stringify({ page: d.id, cards }) });
    cy.openApp();
    before?.();
    cy.openDoc(title);
    cy.get("[data-testid=dashboard-page]").should("be.visible");
    return cy.wrap(d);
  });
}

const cardSel = (id: string) => `[data-testid=dashboard-card][data-card-id="${id}"]`;
const cardEl = (id: string) => cy.get(cardSel(id));

const span = ($p: JQuery<HTMLElement>) => `${$p.attr("data-from")}..${$p.attr("data-to")}`;
/** The years a Timeline shows, as its plot says them. */
const yearsOf = (selector: string) => cy.get(`${selector} [data-testid=tl-body-plot]`).should("exist").then(span);
/** The Timeline in `selector` shows other years than `before`, or (`same`) the same. */
const yearsMoved = (selector: string, before: string, same = false) =>
  cy.get(`${selector} [data-testid=tl-body-plot]`).should(($p) => (same ? expect(span($p)).to.equal(before) : expect(span($p)).not.to.equal(before)));

/**
 * Whether a zoom (Ctrl + wheel) over the middle of the Timeline in `selector`
 * (zooming out) is taken by it: whatever is under the pointer there gets it.
 */
function zoomTaken(selector: string) {
  return cy.get(`${selector} [data-testid=timeline]`).then(($t) => {
    const r = $t[0].getBoundingClientRect();
    const doc = $t[0].ownerDocument;
    const [x, y] = [r.left + r.width / 2, r.top + r.height * 0.6];
    const el = doc.elementFromPoint(x, y)!;
    const win = doc.defaultView as Window & typeof globalThis;
    return !el.dispatchEvent(new win.WheelEvent("wheel", { deltaY: 120, clientX: x, clientY: y, ctrlKey: true, bubbles: true, cancelable: true }));
  });
}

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
  afterEach(restoreWheelHint);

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
        // Folding on a card folds there only.
        const characters = "[data-testid=tl-section][data-kind=character] [data-testid=tl-section-title]";
        cardEl("c1").find(characters).click();
        cardEl("c1").find(characters).should("have.attr", "aria-expanded", "false");
        cardEl("c2").find(characters).should("have.attr", "aria-expanded", "true");
        // The main Timeline's pick and folded sections are as they were.
        cy.get("[data-testid=nav-timeline]").click();
        cy.get("[data-testid=timeline] [data-testid=tl-section]").should("exist");
        cy.get("[data-testid=tl-pick]").should("not.exist");
        cy.get("[data-testid=tl-section-title][aria-expanded=false]").should("not.exist");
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

  it("on a touch screen, says nothing matches with no tap to move over it when only its title empties it", () => {
    cy.viewport(390, 844);
    idsOf("David").then((id) => {
      openWithCards("No David on a phone", [{ ...timelineCard("c1", 0, 0, { characters: [id.David], search: "zzzz" }), w: 4 }], touchScreen);
      cardEl("c1").find("[data-testid=dashboard-timeline-empty]").should("be.visible");
      cardEl("c1").find("[data-testid=timeline-card-wake]").should("not.exist");
    });
  });

  it("lists a Cluster above the cards below it, on the page and enlarged, and a member listed there is picked", () => {
    cy.viewport(1280, 900);
    idsOf("David", "David anointed king").then((id) => {
      const event = id["David anointed king"];
      openWithCards("Clusters over cards", [
        { ...timelineCard("c1", 0, 0, { characters: [id.David] }), w: 4 },
        { ...timelineCard("c2", 0, 3, { characters: [id.David] }), w: 4 },
      ]);
      /** The open list is what lies at its corners and its middle. */
      const listOnTop = () =>
        cy.get("[data-testid=tl-cluster-card]").should("be.visible").then(($l) => {
          const r = $l[0].getBoundingClientRect();
          const doc = $l[0].ownerDocument;
          // Inside its rounded corners.
          const points: [number, number][] = [
            [r.left + 14, r.top + 14],
            [r.right - 14, r.top + 14],
            [r.left + 14, r.bottom - 14],
            [r.right - 14, r.bottom - 14],
            [r.left + r.width / 2, r.top + r.height / 2],
          ];
          for (const [x, y] of points) expect($l[0].contains(doc.elementFromPoint(x, y)), `the list on top at ${x},${y}`).to.equal(true);
          return cy.wrap(r);
        });
      cardEl("c1").find(`${laneOf(id.David)} [data-testid=tl-subject-name]`).click();
      cardEl("c1").find(`[data-testid=tl-pick-cluster][data-docs~="${event}"]`).click({ force: true });
      listOnTop().then((r) => {
        const below = Cypress.$(cardSel("c2"))[0].getBoundingClientRect();
        expect(r.bottom, "the list reaches over the card below").to.be.greaterThan(below.top);
      });
      cy.get(`[data-testid=tl-cluster-item][data-doc=${event}]`).click();
      cy.get("[data-testid=tl-cluster-card]").should("not.exist");
      cardEl("c1").find("[data-testid=tl-event-card]").should("have.attr", "data-event", event);
      cardEl("c2").find("[data-testid=tl-event-card]").should("not.exist");
      // Enlarged: listed in the enlarged layer, which Escape closes only after the list.
      const enlarged = "[data-testid=timeline-card-enlarged]";
      cardEl("c2").find("[data-testid=timeline-card-enlarge]").click();
      cy.get(`${enlarged} ${laneOf(id.David)} [data-testid=tl-subject-name]`).click();
      cy.get(`${enlarged} [data-testid=tl-pick-cluster][data-docs~="${event}"]`).click({ force: true });
      listOnTop();
      cy.get(`${enlarged} [data-testid=tl-cluster-card]`).should("exist");
      cy.get(`[data-testid=tl-cluster-item][data-doc=${event}]`).focus();
      cy.press(Cypress.Keyboard.Keys.ESC);
      cy.get("[data-testid=tl-cluster-card]").should("not.exist");
      cy.get(enlarged).should("be.visible");
      cy.get(`${enlarged} [data-testid=tl-pick-cluster][data-docs~="${event}"]`).click({ force: true });
      cy.get(`[data-testid=tl-cluster-item][data-doc=${event}]`).click();
      cy.get(`${enlarged} [data-testid=tl-event-card]`).should("have.attr", "data-event", event);
    });
  });

  it("on a touch screen, stays awake when a member of a Cluster's list is chosen", () => {
    cy.viewport(1280, 900);
    idsOf("David", "David anointed king").then((id) => {
      const event = id["David anointed king"];
      openWithCards("A Cluster on a tablet", [{ ...timelineCard("c1", 0, 0, { characters: [id.David] }), w: 4 }], touchScreen);
      cardEl("c1").find("[data-testid=timeline-card-wake]").click();
      cardEl("c1").find(`${laneOf(id.David)} [data-testid=tl-subject-name]`).click();
      cardEl("c1").find(`[data-testid=tl-pick-cluster][data-docs~="${event}"]`).click({ force: true });
      cy.get(`[data-testid=tl-cluster-item][data-doc=${event}]`).click();
      cardEl("c1").find("[data-testid=tl-event-card]").should("have.attr", "data-event", event);
      cardEl("c1").find("[data-testid=timeline-card-wake]").should("not.exist");
    });
  });

  it("names its Timeline for the card, and keeps the wheel hint clear of Enlarge", () => {
    cy.viewport(1280, 900);
    unseeWheelHint();
    idsOf("David").then((id) => {
      openWithCards("Named Timelines", [{ ...timelineCard("c1", 0, 0, { characters: [id.David] }), w: 4, title: "The life of David" }]);
      cardEl("c1").find("[data-testid=timeline]").should("have.attr", "aria-label").and("contain", "The life of David");
      cardEl("c1").find(laneOf(id.David)).should("exist");
      cardEl("c1").find("[data-testid=timeline]").trigger("wheel", { deltaY: 100 });
      cardEl("c1")
        .find("[data-testid=tl-wheel-hint]")
        .should("be.visible")
        .then(($b) => {
          const r = $b[0].getBoundingClientRect();
          const e = Cypress.$(`${cardSel("c1")} [data-testid=timeline-card-enlarge]`)[0].getBoundingClientRect();
          expect(r.right <= e.left || r.left >= e.right || r.top >= e.bottom || r.bottom <= e.top, "the hint clear of Enlarge").to.equal(true);
        });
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

  it("is zoomed, moved and opened from without Edit", () => {
    cy.viewport(1280, 900);
    idsOf("David").then((id) => {
      openWithCards("David, read", [{ ...timelineCard("c1", 0, 0, { characters: [id.David] }), w: 4 }]);
      cy.get("[data-testid=dashboard-edit]").should("have.attr", "aria-pressed", "false");
      cardEl("c1").find("[data-testid=timeline-card-wake]").should("not.exist");
      yearsOf(cardSel("c1")).then((before) => {
        zoomTaken(cardSel("c1")).should("equal", true);
        yearsMoved(cardSel("c1"), before);
      });
      yearsOf(cardSel("c1")).then((before) => {
        cardEl("c1").find("[data-testid=timeline]").focus();
        cy.press(Cypress.Keyboard.Keys.RIGHT);
        yearsMoved(cardSel("c1"), before);
      });
      cardEl("c1").find(`${laneOf(id.David)} [data-testid=tl-subject-name]`).click();
      cardEl("c1").find("[data-testid=tl-pick-hub]").click();
      cy.get("[data-testid=dashboard-page]").should("not.exist");
      cy.get("[data-testid=doc-title]").should("have.value", "David");
    });
  });

  it("lets the page scroll over it on a phone; it moves only after a tap, says a tap makes it move, and rests again after a tap elsewhere", () => {
    cy.viewport(390, 844);
    idsOf("David").then((id) => {
      openWithCards(
        "David on a phone",
        [0, 1, 2].map((i) => ({ ...timelineCard(`c${i + 1}`, 0, i * 3, { characters: [id.David] }), w: 4 })),
        touchScreen,
      );
      cy.get("[data-testid=dashboard-grid]").should("have.attr", "data-layout", "column");
      cardEl("c1").find("[data-testid=tl-body-plot]").should("exist");
      cardEl("c1").find("[data-testid=timeline-card-wake]").should("be.visible").and("contain", en.dashboard.timeline_tap_to_move);
      // At rest, what is under the finger is the card's button: the Timeline, out of reach, holds nothing.
      cardEl("c1").find("[data-testid=timeline]").then(($t) => {
        const r = $t[0].getBoundingClientRect();
        const el = $t[0].ownerDocument.elementFromPoint(r.left + r.width / 2, r.top + r.height * 0.6)!;
        expect(el.closest("[data-testid=timeline-card-wake]"), "the card's button is under the finger").to.not.equal(null);
        expect($t[0].closest("[inert]"), "the Timeline out of reach").to.not.equal(null);
      });
      yearsOf(cardSel("c1")).then((before) => {
        zoomTaken(cardSel("c1")).should("equal", false);
        yearsMoved(cardSel("c1"), before, true);
      });
      dashboardScroller().then(($s) => {
        const el = $s[0];
        el.scrollTop = 200;
        expect(el.scrollTop).to.equal(200);
        el.scrollTop = 0;
      });
      // Tapped, it moves; the focus goes from the button that went to the Timeline.
      cardEl("c1").find("[data-testid=timeline-card-wake]").click();
      cardEl("c1").find("[data-testid=timeline-card-wake]").should("not.exist");
      cardEl("c1").find("[data-testid=timeline]").should("have.focus");
      cardEl("c1").find("[data-testid=timeline]").should(($t) => expect($t[0].closest("[inert]")).to.equal(null));
      yearsOf(cardSel("c1")).then((before) => {
        zoomTaken(cardSel("c1")).should("equal", true);
        yearsMoved(cardSel("c1"), before);
      });
      // A tap elsewhere on the page: it rests again, where it was moved to.
      yearsOf(cardSel("c1")).then((moved) => {
        cardEl("c2").find("[data-testid=timeline-card-chosen]").click();
        cardEl("c1").find("[data-testid=timeline-card-wake]").should("be.visible");
        yearsMoved(cardSel("c1"), moved, true);
      });
    });
  });

  it("enlarges to fill the screen with the same filters; its button, Escape or Back close it, the page and the card where they were and the focus on Enlarge", () => {
    cy.viewport(1280, 900);
    idsOf("David", "Solomon").then((id) => {
      openWithCards("Enlarged Timelines", [
        { ...timelineCard("c1", 0, 0, { characters: [id.Solomon] }), w: 4 },
        { ...timelineCard("c2", 0, 3, { characters: [id.Solomon] }), w: 4 },
        { ...timelineCard("c3", 0, 6, { characters: [id.David] }), w: 4, title: "The life of David" },
      ]);
      cardEl("c3").scrollIntoView();
      shownIn("c3").its("subjects").should("deep.equal", [id.David]);
      // Moved on the card first: it is there again once the enlarged Timeline closes.
      cardEl("c3").find("[data-testid=timeline]").focus();
      cy.press(Cypress.Keyboard.Keys.RIGHT);
      yearsOf(cardSel("c3")).then((spot) =>
        dashboardScroller().then(($s) => {
          const el = $s[0];
          const top = el.scrollTop;
          expect(top, "the page scrolled").to.be.greaterThan(0);
          const enlarged = "[data-testid=timeline-card-enlarged]";
          const closedAgain = () => {
            cy.get(enlarged).should("not.exist");
            cardEl("c3").find("[data-testid=timeline-card-enlarge]").should("have.focus");
            cy.wrap(null).should(() => expect(el.scrollTop, "the page where it was").to.equal(top));
            yearsMoved(cardSel("c3"), spot, true);
          };
          // Its button.
          cardEl("c3").find("[data-testid=timeline-card-enlarge]").should("have.attr", "aria-label", en.dashboard.enlarge).click();
          cy.get(enlarged).should(($o) => {
            const r = $o[0].getBoundingClientRect();
            const win = $o[0].ownerDocument.defaultView!;
            expect(r.width).to.equal(win.innerWidth);
            expect(r.height).to.equal(win.innerHeight);
          });
          cy.get(enlarged).should("contain", "The life of David");
          cy.get(`${enlarged} [data-testid=tl-subject]`).should("have.length", 1).and("have.attr", "data-subject", id.David);
          cy.get("[data-testid=timeline-card-enlarged-close]").should("have.focus").click();
          closedAgain();
          // Escape: a pick open on it closes first, then the enlarged Timeline.
          cardEl("c3").find("[data-testid=timeline-card-enlarge]").click();
          cy.get(`${enlarged} ${laneOf(id.David)} [data-testid=tl-subject-name]`).click();
          cy.get(`${enlarged} [data-testid=tl-pick]`).should("exist");
          cy.focused().type("{esc}");
          cy.get(`${enlarged} [data-testid=tl-pick]`).should("not.exist");
          cy.get(enlarged).should("be.visible");
          cy.focused().type("{esc}");
          closedAgain();
          // Back, the phone's or the browser's.
          cardEl("c3").find("[data-testid=timeline-card-enlarge]").click();
          cy.get(enlarged).should("be.visible");
          cy.window().then((win) => win.history.back());
          closedAgain();
          cy.window().then((win) => expect((win.history.state ?? {}).synesisLayer).to.equal(undefined));
        }),
      );
    });
  });
});
