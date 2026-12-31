// The Map's row of filters (spec #533, ticket #535): the row the Timeline got
// in #385, shared. Period, Places, Tags, Books and Only Places something
// mentions each open their own choices; Tags are the one Tag filter, the
// Timeline's too (#536); every active filter is written out with its
// own ✕, the title filter too (the search's "Show only matches", spec #534);
// Clear filters clears them all. The
// time slider shows once Period is opened and closes while the Period stays.
import { mapFitted } from "../support/map";

const row = "[data-testid=map-filter-row]";
const pins = "[data-testid=map] [data-testid=map-pin]";
const slider = "[data-testid=period-slider]";
const active = (n: number) => cy.get(row).should("have.attr", "data-active", String(n));

function openMap() {
  cy.openApp();
  cy.runCommand("Go to Map");
  mapFitted();
}

/**
 * Remove an entry from the keyboard: the focus on its ✕, then a real Space (`cy.press` sends an
 * Enter without the character a button needs).
 */
function removeByKey(selector: string) {
  cy.get(selector).first().focus().should("have.focus");
  cy.press(Cypress.Keyboard.Keys.SPACE);
}

/** Turn a Book on from the Books button. */
function pickBook(name: string) {
  cy.get("[data-testid=map-books]").click();
  cy.contains("[data-testid=map-filter-books] button", name).click();
  cy.closePopover();
}

/** Turn on the first `n` Books offered. */
function pickBooks(n: number) {
  cy.get("[data-testid=map-books]").click();
  cy.get("[data-testid=map-filter-books] button").should("have.length.at.least", n);
  for (let i = 0; i < n; i++) cy.get("[data-testid=map-filter-books] button").eq(i).click();
  cy.closePopover();
}

/** Choose a shared Tag from the Tags button. */
function pickTag(tag: string) {
  cy.get("[data-testid=map-tags]").click();
  cy.get(`[data-testid=tl-filter-tags] [data-value="${tag}"]`).click();
  cy.closePopover();
  cy.get("[data-testid=map-tags]").should("have.focus");
}

/** Narrow the Map by title: the search's last entry, "Show only matches for '…'". */
function showOnly(text: string) {
  cy.get("[data-testid=map-search]").type(text);
  cy.get("[data-testid=map-search-only]").click();
  cy.get("[data-testid=map-search]").should("have.value", "");
}

/** Choose a Place from the Places button. */
function pickPlace(title: string) {
  cy.get("[data-testid=period-places]").click();
  cy.get("[data-testid=period-places-search]").type(title);
  cy.docByTitle(title).then((p) => cy.get(`[data-testid=period-place-option][data-id="${p.id}"]`).click());
  cy.closePopover();
}

/** The ids of the pins on the Map, sorted, once they are `ids`. */
const pinIdsAre = (ids: string[]) =>
  cy.get(pins).should(($p) => expect([...$p].map((p) => p.getAttribute("data-id")).sort()).to.deep.equal([...ids].sort()));

describe("Map: the row of filters", () => {
  beforeEach(openMap);

  it("shows the filters' names only with nothing active, and no Filter button", () => {
    active(0);
    for (const id of ["period", "period-places", "map-tags", "map-books", "map-mentioned-only"])
      cy.get(row).find(`[data-testid=${id}]`).should("be.visible");
    cy.get(row).find("[data-entry]").should("not.exist");
    cy.get("[data-testid=map-filter-clear]").should("not.exist");
    cy.get("[data-testid=map-filter]").should("not.exist");
    cy.get("[data-testid=period-bar]").should("not.exist");
    cy.get(slider).should("not.exist");
  });

  it("writes out each active filter with its own ✕, and each ✕ takes off only its own", () => {
    cy.get(pins).its("length").as("all", { type: "static" });
    cy.get("[data-testid=period]").click();
    cy.get("[data-testid=period-from]").type("1100");
    cy.get("[data-testid=period-from-era]").should("have.attr", "data-bce", "true");
    cy.get("[data-testid=period-to]").type("1");
    cy.get("[data-testid=period-to-era]").click();
    cy.closePopover();
    cy.get("[data-testid=period-text]").should("have.text", "1100 BCE – 1 CE");
    pickPlace("Jerusalem");
    pickBook("Exodus");
    cy.get("[data-testid=map-mentioned-only]").click().should("have.attr", "aria-pressed", "true");
    showOnly("e");
    active(5);
    cy.contains("[data-testid=period-place]", "Jerusalem").should("exist");
    cy.get("[data-testid=map-active-book]").should("have.text", "Exodus").find("[title=Exodus]").should("exist");
    cy.get("[data-testid=map-active-mentioned]").should("contain", "Only Places something mentions");
    cy.get("[data-testid=map-active-title]").should("contain", "Only matches for “e”");

    cy.get("[data-testid=map-active-title-remove]").click();
    cy.get("[data-testid=map-search]").should("have.focus");
    active(4);
    cy.get("[data-testid=map-active-mentioned-remove]").click();
    cy.get("[data-testid=map-mentioned-only]").should("have.attr", "aria-pressed", "false");
    active(3);
    cy.get("[data-testid=map-active-book-remove]").click();
    active(2);
    cy.get("[data-testid=period-place-remove]").click();
    active(1);
    cy.get("[data-testid=period-clear]").click();
    active(0);
    cy.get<number>("@all").then((n) => cy.get(pins).should("have.length", n));
  });

  it("clears every filter with Clear filters, the focus going to the row's first button", () => {
    cy.get(pins).its("length").as("all", { type: "static" });
    pickPlace("Jerusalem");
    pickBook("Exodus");
    cy.get("[data-testid=map-mentioned-only]").click();
    showOnly("e");
    active(4);
    cy.get("[data-testid=map-filter-clear]").click();
    active(0);
    cy.get("[data-testid=map-active-title]").should("not.exist");
    cy.get("[data-testid=map-mentioned-only]").should("have.attr", "aria-pressed", "false");
    cy.get("[data-testid=period]").should("have.focus");
    cy.get("[data-testid=map-filter-clear]").should("not.exist");
    cy.get<number>("@all").then((n) => cy.get(pins).should("have.length", n));
  });

  it("keeps the Places where something carrying a Tag is, each Tag an entry with its own ✕, cleared by Clear filters", () => {
    cy.get(pins).its("length").as("all", { type: "static" });
    // "prayer" is on no Place, but on Solomon's temple, built in Jerusalem.
    pickTag("prayer");
    active(1);
    cy.get("[data-testid=period-tag]").should("have.text", "prayer");
    cy.docByTitle("Jerusalem").then((p) => cy.get(`${pins}[data-id="${p.id}"]`).should("exist"));
    cy.docByTitle("Corinth").then((p) => cy.get(`${pins}[data-id="${p.id}"]`).should("not.exist"));
    cy.get<number>("@all").then((n) => cy.get(pins).should("have.length.lessThan", n));
    // OR within: a second Tag keeps more, never fewer; the Map's own filters AND with it.
    cy.get(pins).its("length").as("one", { type: "static" });
    cy.get("[data-testid=map-tags]").click();
    cy.get("[data-testid=tl-filter-tags] [data-value]").should("have.length.at.least", 2);
    cy.get("[data-testid=tl-filter-tags] [data-value]").not("[data-value=prayer]").first().click();
    cy.closePopover();
    active(2);
    cy.get<number>("@one").then((n) => cy.get(pins).should("have.length.at.least", n));
    showOnly("jerus");
    active(3);
    cy.docByTitle("Jerusalem").then((p) => pinIdsAre([p.id]));
    // Each ✕ takes off its own Tag, the focus going to the next entry, else to Tags.
    cy.get("[data-testid=map-active-title-remove]").click();
    removeByKey("[data-testid=period-tag-remove]");
    active(1);
    cy.get("[data-testid=period-tag-remove]").should("have.focus");
    removeByKey("[data-testid=period-tag-remove]");
    active(0);
    cy.get("[data-testid=map-tags]").should("have.focus");
    cy.get<number>("@all").then((n) => cy.get(pins).should("have.length", n));
    // Clear filters takes the Tags off too.
    pickTag("prayer");
    pickBook("Exodus");
    active(2);
    cy.get("[data-testid=map-filter-clear]").click();
    active(0);
    cy.get("[data-testid=period-tag]").should("not.exist");
    cy.get("[data-testid=period]").should("have.focus");
  });

  it("shows the time slider once Period is opened, and closes it while the Period stays", () => {
    cy.get(slider).should("not.exist");
    cy.get("[data-testid=period]").click();
    cy.closePopover();
    cy.get(slider).should("be.visible").and("have.attr", "data-active", "false");
    cy.get("[data-testid=period-slider-from]").focus().type("{pageup}");
    cy.get(slider).should("have.attr", "data-active", "true");
    cy.get("[data-testid=period-text]").invoke("text").should("not.be.empty");
    active(1);
    cy.get("[data-testid=period-slider-close]").click();
    cy.get(slider).should("not.exist");
    cy.get("[data-testid=period]").should("have.focus");
    // The Period stays, and opened again the slider holds it.
    active(1);
    cy.get("[data-testid=period-text]").should("exist");
    cy.get("[data-testid=period]").click();
    cy.closePopover();
    cy.get(slider).should("have.attr", "data-active", "true");
  });

  it("moves the focus to the next entry as one goes from the keyboard, else to its button", () => {
    pickBooks(2);
    cy.get("[data-testid=map-mentioned-only]").click();
    active(3);
    removeByKey("[data-testid=map-active-book-remove]");
    active(2);
    cy.get("[data-testid=map-active-book-remove]").should("have.focus");
    removeByKey("[data-testid=map-active-mentioned-remove]");
    active(1);
    cy.get("[data-testid=map-mentioned-only]").should("have.focus");
    removeByKey("[data-testid=map-active-book-remove]");
    active(0);
    cy.get("[data-testid=map-books]").should("have.focus");
    // The search's ✕ hands the focus to the search box.
    showOnly("corin");
    removeByKey("[data-testid=map-active-title-remove]");
    cy.get("[data-testid=map-search]").should("have.focus").and("have.value", "");
  });

  it("keeps today's message when nothing matches, with Clear filters", () => {
    // Corinth is in no Place Exodus mentions.
    pickBook("Exodus");
    showOnly("corin");
    cy.get("[data-testid=map-empty]").should("be.visible");
    cy.get(pins).should("have.length", 0);
    cy.get("[data-testid=map-empty-clear]").click();
    cy.get("[data-testid=map-empty]").should("not.exist");
    active(0);
    // The button has gone with the message: the row's first button takes the focus.
    cy.get(`${row} [data-testid=period]`).should("have.focus");
  });

  it("wraps many entries onto more lines, a long name cut with the full text in its tooltip", () => {
    cy.bridge("create_document", {
      docType: "place",
      title: "A place whose name runs on and on past any room the row has",
      fields: { lat: 32, lon: 35 },
    });
    cy.openApp();
    openMap();
    cy.get(row).invoke("outerHeight").as("oneLine", { type: "static" });
    pickBooks(3);
    cy.get("[data-testid=map-mentioned-only]").click();
    showOnly("a place whose name runs on and on past any room the row has");
    cy.get<number>("@oneLine").then((h) => cy.get(row).invoke("outerHeight").should("be.greaterThan", h));
    cy.get(row).should(($r) => expect($r[0].scrollWidth, "no sideways scroll").to.be.lte($r[0].clientWidth));
    cy.get("[data-testid=map-active-title]").within(() => {
      cy.get("[title]")
        .should("have.attr", "title", "Only matches for “a place whose name runs on and on past any room the row has”")
        .and(($t) => expect($t[0].scrollWidth, "cut").to.be.greaterThan($t[0].clientWidth));
    });
  });
});

// On a phone (ticket #538), as on the Timeline (#385): the row is a search button (#540,
// tested in map-search.cy.ts) and a Filter button opening a sheet with every filter, and
// the active filters on one line that scrolls sideways.
describe("Map: the row of filters on a phone", () => {
  const sheet = "[data-testid=map-filter-sheet]";
  const line = "[data-testid=map-active-line]";
  /** Close the sheet, and wait for it to give the focus back to Filter (it does that just after it has gone). */
  const closeSheet = () => {
    cy.get("body").type("{esc}");
    cy.get(sheet).should("not.exist");
    cy.get("[data-testid=map-filter]").should("have.focus");
  };
  beforeEach(() => {
    cy.viewport(390, 760);
    cy.openApp();
    cy.get("[data-sidebar=trigger]").first().click();
    cy.get("[data-testid=nav-map]").click();
    cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
    mapFitted();
  });

  it("is a search button and a Filter button, and no line, with nothing active", () => {
    active(0);
    cy.get(`${row} button`).should("have.length", 2);
    cy.get("[data-testid=map-search-open]").should("be.visible");
    cy.get("[data-testid=map-filter]").should("contain", "Filter").and("be.visible");
    cy.get(line).should("not.exist");
    for (const id of ["period", "period-places", "map-tags", "map-books", "map-mentioned-only"])
      cy.get(row).find(`[data-testid=${id}]`).should("not.exist");
  });

  it("holds every filter in the sheet, with Clear filters, closing back to Filter", () => {
    cy.get("[data-testid=map-filter]").click();
    cy.get(sheet).should("have.focus").within(() => {
      // Journeys to draw, until their own panel (#415).
      cy.get("[data-testid=map-filter-journeys] button").should("have.length.greaterThan", 0);
      cy.get("[data-testid=period-from]").type("1100");
      cy.get("[data-testid=period-to]").type("1");
      cy.get("[data-testid=period-to-era]").click();
      cy.get("[data-testid=period-places-search]").type("Jerusalem");
      cy.get("[data-testid=period-place-option]").first().click();
      cy.get("[data-testid=tl-filter-tags] [data-value=prayer]").click();
      cy.contains("[data-testid=map-filter-books] button", "Exodus").click();
      cy.get("[data-testid=map-mentioned-only]").click().should("have.attr", "aria-pressed", "true");
    });
    closeSheet();
    active(5);
    cy.get(line).within(() => {
      cy.get("[data-testid=period-text]").should("have.text", "1100 BCE – 1 CE");
      cy.get("[data-testid=period-place]").should("have.text", "Jerusalem");
      cy.get("[data-testid=period-tag]").should("have.text", "prayer");
      cy.get("[data-testid=map-active-book]").should("have.text", "Exodus");
      cy.get("[data-testid=map-active-mentioned]").should("exist");
    });
    // Period was opened: the slider shows, and its ✕ hands the focus to Filter.
    cy.get(slider).should("be.visible");
    cy.get("[data-testid=period-slider-close]").click();
    cy.get(slider).should("not.exist");
    cy.get("[data-testid=map-filter]").should("have.focus");
    // Clear filters is in the sheet, which keeps the focus.
    cy.get("[data-testid=map-filter]").click();
    cy.get("[data-testid=map-filter-clear]").scrollIntoView().click();
    cy.get("[data-testid=map-filter-clear]").should("not.exist");
    cy.get(sheet).should("have.focus");
    closeSheet();
    active(0);
    cy.get(line).should("not.exist");
  });

  it("scrolls the entries sideways on one line, a removed one giving the focus to the next, else to Filter", () => {
    cy.get("[data-testid=map-filter]").click();
    cy.get(sheet).within(() => {
      for (let i = 0; i < 4; i++) cy.get("[data-testid=map-filter-books] button").eq(i).click();
      cy.get("[data-testid=map-mentioned-only]").click();
    });
    closeSheet();
    active(5);
    cy.get(line).should(($l) => {
      expect($l[0].scrollWidth, "scrolls sideways").to.be.greaterThan($l[0].clientWidth);
      expect(new Set([...$l[0].querySelectorAll("[data-entry]")].map((c) => c.getBoundingClientRect().top)).size, "one line").to.equal(1);
      expect($l[0].getBoundingClientRect().right, "inside the screen").to.be.lte(390);
    });
    removeByKey("[data-testid=map-active-book-remove]");
    active(4);
    cy.get("[data-testid=map-active-book-remove]").first().should("have.focus");
    removeByKey("[data-testid=map-active-mentioned-remove]");
    active(3);
    cy.get("[data-testid=map-filter]").should("have.focus");
  });
});
