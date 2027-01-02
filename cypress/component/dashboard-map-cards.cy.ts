// Map cards on a page of several (spec #627, ticket #630): each is drawn only
// once it comes into view, as a still picture until it is clicked or tapped,
// so six never leave one blank; it opens on everything it shows or on the
// view set in Edit; the page scrolls over it on a phone; and Enlarge fills the
// screen with the same map, closed by its button, Escape or Back.
import { en } from "../../src/i18n/en";
import { VAULT } from "../support/engine";
import { liveWebGL2AtMost, mapSettledAt, trackWebGL2 } from "../support/map";
import { until } from "../support/until";

type Doc = { id: string; path: string; title: string };
type Card = { id: string; kind: string; title: string; x: number; y: number; w: number; h: number; choices: Record<string, unknown> };
type CardsFile = { page?: string; cards: Card[] };

const cardsFile = (d: Doc) => `${VAULT}/${d.path.replace(/\.md$/, ".dashboard.json")}`;
const cardsSaved = (d: Doc, what: string, ok: (f: CardsFile) => boolean) =>
  until(what, () => cy.task<string>("file:read", cardsFile(d)), (t) => {
    try {
      return ok(JSON.parse(t) as CardsFile);
    } catch {
      return false;
    }
  });
const readCards = (d: Doc) => cy.task<string>("file:read", cardsFile(d)).then((t) => JSON.parse(t) as CardsFile);

/** A Map card the whole width of the grid, `h` rows tall, from row `y`. */
const wideCard = (id: string, y: number, choices: Record<string, unknown>, h = 3): Card => ({
  id,
  kind: "map",
  title: "",
  x: 0,
  y,
  w: 4,
  h,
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
const phaseOf = (id: string) => cardEl(id).find("[data-testid=map-card-map]");
/** How long six pictures may take, two at a time, drawn in software on CI (`SOFTWARE_DRAW_MS`). */
const PICTURE_MS = 60000;

/** The ids of demo Vault documents, by title. */
function idsOf(...titles: string[]) {
  const out: Record<string, string> = {};
  return cy
    .wrap(titles)
    .each((t: string) => cy.docByTitle<Doc>(t).then((d) => void (out[t] = d.id)))
    .then(() => out);
}

/** Wake card `id` with a click and wait until its live map is drawn and still. */
function wake(id: string) {
  cardEl(id).find("[data-testid=map-card-wake]").click();
  phaseOf(id).should("have.attr", "data-phase", "live");
  mapSettledAt(`${cardSel(id)} [data-testid=map]`);
}

const zoomOf = (selector: string) => cy.get(selector).then(($m) => Number($m.attr("data-zoom")));

/** Zoom the map at `selector` in with its + button, and wait until it rests closer than `from`. */
function zoomedIn(selector: string, from: number) {
  cy.get(`${selector} .maplibregl-ctrl-zoom-in`).click();
  cy.get(selector).should(($m) => expect(Number($m.attr("data-zoom")), "zoomed in").to.be.greaterThan(from + 0.3));
  mapSettledAt(selector);
}

/** The element that scrolls the Dashboard's page. */
function scroller(): Cypress.Chainable<JQuery<HTMLElement>> {
  return cy.get("[data-testid=dashboard-grid]").then(($g) => {
    for (let el: HTMLElement | null = $g[0]; el; el = el.parentElement) {
      const o = el.ownerDocument.defaultView!.getComputedStyle(el).overflowY;
      if ((o === "auto" || o === "scroll") && el.scrollHeight > el.clientHeight) return Cypress.$(el);
    }
    throw new Error("the Dashboard's page does not scroll");
  });
}

/** Whether a wheel turned over (x, y) of the card's map, in fractions of its box, is taken by the map. */
function wheelTaken(id: string, fx: number, fy: number) {
  return phaseOf(id).then(($m) => {
    const r = $m[0].getBoundingClientRect();
    const doc = $m[0].ownerDocument;
    const el = doc.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy)!;
    const win = doc.defaultView as Window & typeof globalThis;
    const passed = el.dispatchEvent(new win.WheelEvent("wheel", { deltaY: 120, bubbles: true, cancelable: true }));
    return !passed;
  });
}

describe("Map cards on a page", () => {
  beforeEach(() => cy.openApp());

  it("draws six Map cards only as they come into view, each a still picture, none blank, never many live maps at once", () => {
    const places = ["Mount Sinai", "Corinth", "Ephesus", "Antioch", "Rome", "Babylon"];
    idsOf(...places).then((id) => {
      const cards = places.map((p, i) => wideCard(`c${i}`, i * 3, { places: [id[p]] }));
      openWithCards("Six maps", cards, trackWebGL2);
      // The last card is far below: not drawn, yet already its full size.
      phaseOf("c5").should("have.attr", "data-phase", "wait");
      cardEl("c5").find("[data-testid=map]").should("not.exist");
      cardEl("c5").find("[data-testid=map-card-waiting]").should("contain", en.dashboard.map_drawing);
      cardEl("c5").should(($c) => expect($c[0].getBoundingClientRect().height).to.be.greaterThan(300));
      for (const [i, p] of places.entries()) {
        cardEl(`c${i}`).scrollIntoView();
        cardEl(`c${i}`)
          .find("[data-testid=map-card-still] img", { timeout: PICTURE_MS })
          .should(($img) => {
            const img = $img[0] as HTMLImageElement;
            expect(img.complete && img.naturalWidth, "a picture drawn").to.be.greaterThan(0);
            // A blank canvas compresses to next to nothing; a drawn map does not.
            expect(img.src.length, "the picture holds a drawn map").to.be.greaterThan(20000);
          });
        // Its pin, drawn into the picture, is the card's own Place.
        cardEl(`c${i}`).find(`[data-testid=map-card-still] [data-id="${id[p]}"]`).should("exist");
        // Two drawing at a time, none live: never more WebGL maps than that.
        liveWebGL2AtMost(2);
      }
      // Every picture is still there, scrolled back to the top.
      cardEl("c0").scrollIntoView();
      cy.get("[data-testid=map-card-still] img").should("have.length", 6);
      cy.get("[data-testid=dashboard-card] canvas").should("have.length", 0);
      // A click wakes one card: its map is live, the others stay pictures.
      wake("c0");
      cy.get("[data-testid=dashboard-card] canvas.maplibregl-canvas").should("have.length", 1);
      liveWebGL2AtMost(1);
      cardEl("c1").scrollIntoView();
      wake("c1");
      phaseOf("c0").should("have.attr", "data-phase", "still");
      liveWebGL2AtMost(1);
    });
  });

  it("opens on everything it shows, or on the view kept in Edit; moved without Edit, it opens on its kept view again", () => {
    idsOf("Rome", "Babylon").then((id) => {
      openWithCards("A kept view", [wideCard("c1", 0, { places: [id.Rome, id.Babylon] })]).then((d) => {
        const map = `${cardSel("c1")} [data-testid=map]`;
        wake("c1");
        zoomOf(map).then((fitted) => {
          // Outside Edit there is no view to keep.
          cardEl("c1").find("[data-testid=map-card-view]").should("not.exist");
          cy.get("[data-testid=dashboard-edit]").click();
          cardEl("c1").find("[data-testid=map-card-fit-all]").should("not.exist");
          zoomedIn(map, fitted);
          cardEl("c1").find("[data-testid=map-card-keep-view]").click();
          cardsSaved(d, "the view kept", (f) => !!f.cards[0]?.choices.view);
          readCards(d).then((f) => {
            const v = f.cards[0].choices.view as { center: [number, number]; zoom: number };
            expect(v.zoom, "the view kept is the one shown").to.be.greaterThan(fitted + 0.3);
            // Its filters are as they were.
            expect(f.cards[0].choices.places).to.deep.equal([id.Rome, id.Babylon]);
            cy.get("[data-testid=dashboard-edit]").click();
            // Opened again, it opens there; moved and zoomed without Edit, it keeps nothing.
            cy.openApp();
            cy.openDoc("A kept view");
            wake("c1");
            zoomOf(map).should("be.closeTo", v.zoom, 0.01);
            zoomedIn(map, v.zoom);
            readCards(d).then((g) => expect(g.cards[0].choices.view).to.deep.equal(v));
            cy.openApp();
            cy.openDoc("A kept view");
            wake("c1");
            zoomOf(map).should("be.closeTo", v.zoom, 0.01);
            // Show everything drops the view: the map fits what it shows again,
            // and the focus goes to Keep this view.
            cy.get("[data-testid=dashboard-edit]").click();
            cardEl("c1").find("[data-testid=map-card-fit-all]").click();
            cardsSaved(d, "the view dropped", (f) => f.cards[0]?.choices.view === undefined);
            cardEl("c1").find("[data-testid=map-card-keep-view]").should("have.focus");
            cy.get(map).should(($m) => expect(Number($m.attr("data-zoom")), "back out to everything").to.be.lessThan(v.zoom - 0.3));
            // Opened again, it fits everything it shows, as at first.
            cy.get("[data-testid=dashboard-edit]").click();
            cy.openApp();
            cy.openDoc("A kept view");
            wake("c1");
            zoomOf(map).should("be.closeTo", fitted, 0.01);
          });
        });
      });
    });
  });

  it("enlarges to fill the screen with the same filters; its button, Escape or Back close it, the page where it was and the focus on Enlarge", () => {
    idsOf("Rome", "Babylon", "Corinth").then((id) => {
      openWithCards("Enlarged", [
        wideCard("c1", 0, { places: [id.Babylon] }),
        wideCard("c2", 3, { places: [id.Corinth] }),
        wideCard("c3", 6, { places: [id.Rome] }),
      ]);
      cardEl("c3").scrollIntoView();
      scroller().then(($s) => {
        const el = $s[0];
        const top = el.scrollTop;
        expect(top, "the page scrolled").to.be.greaterThan(0);
        const enlarged = "[data-testid=map-card-enlarged]";
        const closedAgain = () => {
          cy.get(enlarged).should("not.exist");
          cardEl("c3").find("[data-testid=map-card-enlarge]").should("have.focus");
          cy.wrap(null).should(() => expect(el.scrollTop, "the page where it was").to.equal(top));
        };
        // Its button.
        cardEl("c3").find("[data-testid=map-card-enlarge]").should("have.attr", "aria-label", en.dashboard.map_enlarge).click();
        cy.get(enlarged).should(($o) => {
          const r = $o[0].getBoundingClientRect();
          const win = $o[0].ownerDocument.defaultView!;
          expect(r.width).to.equal(win.innerWidth);
          expect(r.height).to.equal(win.innerHeight);
        });
        mapSettledAt(`${enlarged} [data-testid=map]`);
        cy.get(`${enlarged} [data-testid=map] [data-testid=map-pin]`).should("have.length", 1).and("have.attr", "data-id", id.Rome);
        cy.get("[data-testid=map-card-enlarged-close]").should("have.focus").click();
        closedAgain();
        // Escape.
        cardEl("c3").find("[data-testid=map-card-enlarge]").click();
        cy.get(enlarged).should("be.visible");
        cy.focused().type("{esc}");
        closedAgain();
        // Back, the phone's or the browser's.
        cardEl("c3").find("[data-testid=map-card-enlarge]").click();
        cy.get(enlarged).should("be.visible");
        cy.window().then((win) => win.history.back());
        closedAgain();
        // Closed by its button or Escape, it leaves no step behind for Back.
        cy.window().then((win) => expect((win.history.state ?? {}).synesisLayer).to.equal(undefined));
      });
    });
  });

  it("lets the page scroll over a card on a phone; it moves only after a tap, and says a tap makes it move", () => {
    cy.viewport(390, 844);
    idsOf("Rome").then((id) => {
      openWithCards("On a phone", [0, 1, 2].map((i) => wideCard(`c${i + 1}`, i * 3, { places: [id.Rome] })));
      cy.get("[data-testid=dashboard-grid]").should("have.attr", "data-layout", "column");
      cardEl("c1").find("[data-testid=map-card-wake]").should("be.visible").and("contain", en.dashboard.map_tap_to_move);
      // Over the card, a finger or a wheel is the page's: nothing there holds it.
      phaseOf("c1").then(($m) => {
        const r = $m[0].getBoundingClientRect();
        const el = $m[0].ownerDocument.elementFromPoint(r.left + r.width / 4, r.top + r.height / 2)!;
        expect(el.closest("[data-testid=map-card-wake]"), "the card's button is under the finger").to.not.equal(null);
        for (let e: Element | null = el; e && e !== $m[0].parentElement; e = e.parentElement)
          expect(e.ownerDocument.defaultView!.getComputedStyle(e).touchAction, "touch-action of what is under the finger").to.not.equal("none");
      });
      cardEl("c1").find("[data-testid=map-card-map]").scrollIntoView();
      wheelTaken("c1", 0.25, 0.5).should("equal", false);
      scroller().then(($s) => {
        const el = $s[0];
        el.scrollTop = 200;
        expect(el.scrollTop).to.equal(200);
        el.scrollTop = 0;
      });
      // Tapped, it moves: the map takes the finger and the wheel.
      cardEl("c1").find("[data-testid=map-card-wake]").click();
      phaseOf("c1").should("have.attr", "data-phase", "live");
      mapSettledAt(`${cardSel("c1")} [data-testid=map]`);
      cardEl("c1").find("[data-testid=map-card-wake]").should("not.exist");
      cardEl("c1").find("[data-testid=map-card-map]").scrollIntoView();
      wheelTaken("c1", 0.25, 0.5).should("equal", true);
    });
  });
});
