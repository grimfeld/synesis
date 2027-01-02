// The Map card on a Dashboard (spec #627, ticket #629): added from Add card,
// set up with the main Map's filters plus Characters, kept in the Dashboard's
// cards file, and drawn by the main Map's code from its own filters. Its
// filters never change the main Map's or another card's, nor the reverse.
import { en } from "../../src/i18n/en";
import { VAULT } from "../support/engine";
import { mapSettled, mapSettledAt, withoutWebGL2 } from "../support/map";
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

const mapCard = (id: string, x: number, y: number, choices: Record<string, unknown> = {}): Card => ({
  id,
  kind: "map",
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
const cardMap = (id: string) => `[data-testid=dashboard-card][data-card-id="${id}"] [data-testid=map]`;

/**
 * The ids of the Places a card's map draws, a Cluster's included, once it is
 * still. A card shows a picture until it is clicked (ticket #630): clicked, its
 * map is live.
 */
function drawnIn(id: string) {
  cardEl(id).find("[data-testid=map-card-wake]").click();
  cardEl(id).find("[data-testid=map-card-map]").should("have.attr", "data-phase", "live");
  mapSettledAt(cardMap(id));
  return cy.get(cardMap(id)).then(($m) => {
    const ids = new Set<string>();
    $m[0].querySelectorAll<HTMLElement>("[data-testid=map-pin]").forEach((el) => ids.add(el.dataset.id!));
    $m[0].querySelectorAll<HTMLElement>("[data-testid=map-cluster]").forEach((el) => el.dataset.ids!.split(" ").forEach((x) => ids.add(x)));
    return [...ids].sort();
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

describe("Map card", () => {
  beforeEach(() => cy.openApp());

  it("is offered by Add card, and a new one says it is not set up and offers to set it up", () => {
    cy.bridge<{ summary: Doc }>("create_document", { docType: "dashboard", title: "Places of the Gospels", fields: {} }).then(({ summary: d }) => {
      cy.openApp();
      cy.openDoc("Places of the Gospels");
      cy.get("[data-testid=dashboard-add-card-empty]").click();
      cy.get("[data-testid=dashboard-add-kind-map]").should("contain", en.dashboard.kinds.map).click();
      cy.get("[data-testid=dashboard-card]").should("have.length", 1).first().as("card");
      cy.get("@card").should("have.attr", "data-kind", "map");
      cy.get("@card").find("[data-testid=card-title-input]").should("have.attr", "placeholder", en.dashboard.kinds.map);
      cy.get("@card").find("[data-testid=card-not-set-up]").should("contain", en.dashboard.card_not_set_up);
      cy.get("@card").find("[data-testid=card-not-set-up] [data-testid=card-setup]").should("be.enabled");
      cy.get("@card").find("[data-testid=map]").should("not.exist");
      cardsSaved(d, "the Map card saved", (f) => f.cards[0]?.kind === "map");
      readCards(d).then((f) => expect(f.cards[0].choices).to.deep.equal({}));
    });
  });

  it("is set up with a Character, saves its filters in the Dashboard's file, and shows their Places as pins with no line", () => {
    idsOf("Jesus", "Bethlehem", "Jerusalem").then((id) => {
      openWithCards("Life of Jesus", [mapCard("c1", 0, 0)]).then((d) => {
        cy.get("[data-testid=dashboard-edit]").click();
        cardEl("c1").find("[data-testid=card-setup]").click();
        // Set up takes the focus to its first field; nothing chosen, nothing to save.
        cardEl("c1").find("[data-testid=map-card-setup] input").first().should("have.focus");
        cardEl("c1").find("[data-testid=map-card-save]").should("be.disabled");
        // The Journeys are named once, by their chips.
        cardEl("c1").find("[data-testid=map-card-journey-list]").should("exist");
        cardEl("c1")
          .find("[data-testid=map-card-setup] *")
          .filter((_, el) => el.childElementCount === 0 && el.textContent?.trim() === en.types_plural.journey)
          .should("have.length", 1);
        cardEl("c1").find("[data-testid=map-card-characters-search]").type("Jesus");
        cardEl("c1").find(`[data-testid=map-card-character-option][data-id="${id.Jesus}"]`).click().should("have.attr", "aria-pressed", "true");
        cardEl("c1").find("[data-testid=map-card-save]").should("be.enabled").click();
        cardEl("c1").should("have.focus");
        cardsSaved(d, "the Character chosen", (f) => (f.cards[0]?.choices.characters as string[] | undefined)?.[0] === id.Jesus);
        readCards(d).then((f) =>
          expect(f.cards[0].choices).to.deep.equal({
            period: null,
            places: [],
            tags: [],
            books: [],
            mentionedOnly: false,
            journeys: [],
            characters: [id.Jesus],
          }),
        );
        cy.get("[data-testid=dashboard-edit]").click();
        cardEl("c1").find("[data-testid=map-card-chip]").should("have.length", 1).and("contain", "Jesus");
        drawnIn("c1").should("include.members", [id.Bethlehem, id.Jerusalem]);
        cardEl("c1").find("[data-testid=map-route], [data-testid=map-arrow]").should("not.exist");
        // The main Map's map type and pin colours: the card offers none of its own.
        cardEl("c1").find("[data-testid=map-panel], [data-testid=map-panel-open], [data-testid=map-type]").should("not.exist");
        cardEl("c1").find("[data-testid=map-filter-row], [data-testid=map-show-all]").should("not.exist");
      });
    });
  });

  it("keeps two cards' filters their own, and the main Map's untouched, both ways", () => {
    idsOf("Jesus", "Bethlehem", "Jerusalem", "Rome", "Babylon").then((id) => {
      openWithCards("Two maps", [mapCard("c1", 0, 0, { characters: [id.Jesus] }), mapCard("c2", 2, 0, { places: [id.Rome] })]).then((d) => {
        drawnIn("c1").should("include.members", [id.Bethlehem, id.Jerusalem]).and("not.include", id.Rome);
        drawnIn("c2").should("deep.equal", [id.Rome]);
        // Another Place on the second card: the first card stays as it was.
        cy.get("[data-testid=dashboard-edit]").click();
        cardEl("c2").find("[data-testid=card-setup]").click();
        cardEl("c2").find("[data-testid=map-card-places-search]").type("Babylon");
        cardEl("c2").find(`[data-testid=map-card-place-option][data-id="${id.Babylon}"]`).click();
        cardEl("c2").find("[data-testid=map-card-save]").click();
        cardsSaved(d, "the second card's Places", (f) => (f.cards.find((c) => c.id === "c2")?.choices.places as string[]).length === 2);
        readCards(d).then((f) => expect(f.cards.find((c) => c.id === "c1")!.choices).to.deep.equal({ characters: [id.Jesus] }));
        cy.get("[data-testid=dashboard-edit]").click();
        drawnIn("c2").should("deep.equal", [id.Babylon, id.Rome].sort());
        drawnIn("c1").should("not.include", id.Babylon);
        // The main Map and the Timeline share no filter with a card.
        cy.runCommand("Go to Map");
        mapSettled();
        cy.get("[data-testid=map-filter-row]").should("have.attr", "data-active", "0");
        // A filter set on the main Map leaves the cards as they were.
        cy.get("[data-testid=map-mentioned-only]").click().should("have.attr", "data-on", "true");
        cy.get("[data-testid=period-places]").click();
        cy.get(`[data-testid=period-place-option][data-id="${id.Jerusalem}"]`).click();
        cy.closePopover();
        cy.openDoc("Two maps");
        cy.get("[data-testid=dashboard-page]").should("be.visible");
        drawnIn("c2").should("deep.equal", [id.Babylon, id.Rome].sort());
        drawnIn("c1").should("include.members", [id.Bethlehem, id.Jerusalem]);
      });
    });
  });

  it("says when nothing matches its filters, and names a Person with no Place that can be drawn, over its still picture and its live map", () => {
    idsOf("Jesus", "Job", "Rome").then((id) => {
      openWithCards("Empty maps", [
        mapCard("c1", 0, 0, { characters: [id.Jesus], places: [id.Rome] }),
        mapCard("c2", 2, 0, { characters: [id.Job] }),
      ]);
      // Resting as their still pictures: the notes are still said, outside the picture screen readers skip.
      for (const c of ["c1", "c2"]) cardEl(c).find("[data-testid=map-card-map]", { timeout: 60000 }).should("have.attr", "data-phase", "still");
      cardEl("c1").find("[data-testid=dashboard-map-empty]").should("be.visible").and("contain", en.dashboard.map_empty);
      cardEl("c1").find("[data-testid=dashboard-map-placeless]").should("not.exist");
      cardEl("c2")
        .find(`[data-testid=dashboard-map-placeless][data-id="${id.Job}"]`)
        .should("be.visible")
        .and("contain", en.dashboard.map_placeless("Job"));
      cy.get("[data-testid=dashboard-map-empty], [data-testid=dashboard-map-placeless]").each(($p) =>
        expect($p[0].closest("[aria-hidden=true], [inert]"), "outside the picture").to.equal(null),
      );
      // Clear of Enlarge: the note never runs under it.
      cardEl("c2").then(($c) => {
        const note = $c[0].querySelector("[data-testid=map-card-notes]")!.getBoundingClientRect();
        const enlarge = $c[0].querySelector("[data-testid=map-card-enlarge]")!.getBoundingClientRect();
        expect(note.right, "the notes end before Enlarge").to.be.at.most(enlarge.left);
      });
      // Live, the same.
      drawnIn("c2").should("deep.equal", []);
      cardEl("c2").find(`[data-testid=dashboard-map-placeless][data-id="${id.Job}"]`).should("be.visible");
    });
  });

  it("draws its still picture again when what it shows changes on another page: a Note that mentions a Place", () => {
    cy.bridge<{ summary: Doc }>("create_document", { docType: "place", title: "Cy Tel", fields: { lat: 31.9, lon: 35.2 } }).then(({ summary: tel }) => {
      // Only Places something mentions, and Cy Tel: nothing yet.
      openWithCards("Mentioned", [mapCard("c1", 0, 0, { places: [tel.id], mentionedOnly: true })]);
      cardEl("c1").find("[data-testid=map-card-map]", { timeout: 60000 }).should("have.attr", "data-phase", "still");
      cardEl("c1").find("[data-testid=dashboard-map-empty]").should("be.visible");
      cardEl("c1").find(`[data-testid=map-card-still] [data-id="${tel.id}"]`).should("not.exist");
      // A Note mentions it: a Note's page, not a Place's, yet the card now shows it.
      cy.bridge<{ summary: Doc }>("create_document", { docType: "note", title: "Cy at the Tel", body: "We stopped at [[Cy Tel]].\n" }).then(({ summary: note }) => {
        cy.engineEvent("vault:changed", { changed: [note], removed: [] });
        cardEl("c1").find("[data-testid=dashboard-map-empty]").should("not.exist");
        cardEl("c1").find(`[data-testid=map-card-still][data-fresh=true] [data-id="${tel.id}"]`, { timeout: 60000 }).should("exist");
        cardEl("c1").find("[data-testid=map-card-map]", { timeout: 60000 }).should("have.attr", "data-phase", "still");
      });
    });
  });

  it("keeps its still picture when a Place it does not show is saved, while the Borders are read again", () => {
    idsOf("Rome").then((id) => {
      openWithCards("Unmoved", [mapCard("c1", 0, 0, { places: [id.Rome] })]);
      cardEl("c1").find("[data-testid=map-card-still][data-fresh=true] img", { timeout: 60000 }).should("exist");
      cardEl("c1").find("[data-testid=map-card-map]").should("have.attr", "data-phase", "still");
      // Every phase the card's map goes through from now on.
      const seen: string[] = [];
      cardEl("c1").then(($c) => {
        const win = $c[0].ownerDocument.defaultView!;
        new win.MutationObserver((records) => {
          for (const r of records) {
            const el = r.target as HTMLElement;
            seen.push(`${r.attributeName}=${el.getAttribute(r.attributeName!)}`);
          }
        }).observe($c[0], { subtree: true, attributes: true, attributeFilter: ["data-phase", "data-fresh"] });
      });
      // The Borders take a moment to be read again, as on a large Vault.
      let bordersAsked = 0;
      cy.answer("query", async (args, real) => {
        if ((args.query as { kind: string }).kind === "borders") {
          bordersAsked++;
          await new Promise((r) => setTimeout(r, 500));
        }
        return real();
      });
      cy.bridge<{ summary: Doc }>("create_document", { docType: "place", title: "Cy Far", fields: { lat: 10, lon: 10 } }).then(({ summary: far }) => {
        cy.engineEvent("vault:changed", { changed: [far], removed: [] });
      });
      until("the Borders read again", () => cy.wrap(null).then(() => bordersAsked), (n) => n > 0);
      // Their answer in, and the page drawn from it.
      cy.wait(1000);
      cy.then(() => expect(seen, "the card's phases since the save").to.deep.equal([]));
      cardEl("c1").find("[data-testid=map-card-still][data-fresh=true] img").should("exist");
    });
  });

  it("says the Map cannot be drawn with the main Map's words, listing what the card shows", () => {
    idsOf("Rome", "Babylon").then((id) => {
      cy.bridge<{ summary: Doc }>("create_document", { docType: "dashboard", title: "No graphics", fields: {} }).then(({ summary: d }) => {
        cy.task("file:write", { path: cardsFile(d), text: JSON.stringify({ page: d.id, cards: [mapCard("c1", 0, 0, { places: [id.Rome] })] }) });
        cy.openApp();
        withoutWebGL2();
        cy.openDoc("No graphics");
        cardEl("c1").find("[data-testid=map-cannot-draw]").should("contain", en.map_cannot_draw);
        cardEl("c1").find("[data-testid=map-cannot-draw-place]").should("have.length", 1).and("have.attr", "data-id", id.Rome);
      });
    });
  });

  it("gives the focus back to Set up when it is cancelled, and changes nothing", () => {
    idsOf("Rome").then((id) => {
      openWithCards("Cancelled map", [mapCard("c1", 0, 0, { places: [id.Rome] })]).then((d) => {
        cy.get("[data-testid=dashboard-edit]").click();
        cardEl("c1").find("[data-testid=card-setup]").click();
        cardEl("c1").find("[data-testid=map-card-mentioned-only]").click();
        cardEl("c1").find("[data-testid=map-card-cancel]").click();
        cardEl("c1").find("[data-testid=map-card-setup]").should("not.exist");
        cardEl("c1").find("[data-testid=card-setup]").should("have.focus");
        readCards(d).then((f) => expect(f.cards[0].choices).to.deep.equal({ places: [id.Rome] }));
      });
    });
  });
});
