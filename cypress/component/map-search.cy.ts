// The Map's search (spec #534, ticket #539): the Timeline's search list
// (#385), shared. Typing lists the matching Places by title and Alias, each
// with its kind; choosing one goes to it and opens its card. Nothing is
// hidden and the filters do not change; a match filtered off, or with no
// position, says so. Last in the list, "Show only matches for '…'" narrows
// the Map by title, an active filter with its own ✕ (ticket #540). On a
// phone the row starts with a search button that opens the box.
import { mapFitted, mapSettled } from "../support/map";

const search = "[data-testid=map-search]";
const list = "[data-testid=map-search-list]";
const option = "[data-testid=map-search-option]";
const optionOf = (id: string) => `${option}[data-doc="${id}"]`;
const pins = "[data-testid=map] [data-testid=map-pin]";
const card = () => cy.get("[data-testid=map-pin-card]");
const only = "[data-testid=map-search-only]";
const titleEntry = "[data-testid=map-active-title]";
const active = (n: number) => cy.get("[data-testid=map-filter-row]").should("have.attr", "data-active", String(n));

function openMap() {
  cy.runCommand("Go to Map");
  mapFitted();
}

/** The Map's centre once it is still, within `by` degrees of `[lat, lon]`. */
function centredOn([lat, lon]: [number, number], by = 0.05) {
  mapSettled();
  cy.get("[data-testid=map]").should(($m) => {
    const [a, b] = $m.attr("data-center")!.split(",").map(Number);
    expect(Math.abs(a - lat), "latitude").to.be.below(by);
    expect(Math.abs(b - lon), "longitude").to.be.below(by);
  });
}

describe("Map search", () => {
  beforeEach(() => cy.openApp());

  it("lists the matching Places with their kind, best first, and hides nothing", () => {
    openMap();
    cy.get(pins).its("length").as("all", { type: "static" });
    cy.get(list).should("not.exist");
    cy.get(search).type("JÉRUS");
    cy.get(option).should("have.length", 1).first().should("contain", "Jerusalem").and("contain", "Settlement");
    cy.get(search).clear().type("e");
    cy.get(option).then(($o) => {
      const titles = [...$o].map((o) => o.querySelector("[data-testid=map-search-title]")!.textContent!);
      const starts = titles.map((t) => t.toLowerCase().startsWith("e"));
      expect(starts, titles.join(", ")).to.deep.equal([...starts].sort((a, b) => Number(b) - Number(a)));
      expect(titles, "Egypt, Emmaus, Ephesus first").to.deep.equal(["Egypt", "Emmaus", "Ephesus", ...titles.slice(3)]);
    });
    active(0);
    cy.get<number>("@all").then((n) => cy.get(pins).should("have.length", n));
    // The box is near the right end: its list opens leftwards, inside the Map's view.
    cy.get(list).should(($l) => {
      const view = $l[0].ownerDocument.querySelector("[data-testid=map]")!.getBoundingClientRect();
      expect($l[0].getBoundingClientRect().right).to.be.lte(view.right);
    });
  });

  // A WebView may give the header's `container-type` layout containment too,
  // which makes it a stacking context (Chromium does not): forced here.
  it("keeps its results above the map where the header is a stacking context of its own", () => {
    openMap();
    cy.get("header").invoke("css", "contain", "layout");
    // Enough matches that the list reaches well over the map, under the filter row.
    cy.get(search).type("e");
    cy.get(option).eq(2).should(($o) => {
      const { left, top, width, height } = $o[0].getBoundingClientRect();
      const doc = $o[0].ownerDocument;
      expect(top, "over the map").to.be.gte(doc.querySelector("[data-testid=map]")!.getBoundingClientRect().top);
      const hit = doc.elementFromPoint(left + width / 2, top + height / 2);
      expect($o[0].contains(hit), "the result is on top").to.equal(true);
    });
  });

  it("goes to the Place chosen and opens its card, the focus in it, the filters as they were", () => {
    openMap();
    cy.docByTitle("Corinth").then((p) => {
      cy.get(search).type("corinth");
      cy.get(optionOf(p.id)).should("have.attr", "data-state", "shown").click();
      card().should("have.attr", "data-id", p.id);
      cy.focused().should("have.attr", "data-testid", "map-pin-card");
      cy.get(search).should("have.value", "");
      cy.get(list).should("not.exist");
      centredOn([37.9058, 22.8787]);
      // Close in, the pins out of view are not drawn: the filters are what would hide one.
      active(0);
    });
  });

  it("finds a Place by an Alias, and says which", () => {
    cy.bridge("create_document", { docType: "place", title: "Cy Harbour", fields: { lat: 32.5, lon: 34.9, aliases: ["Cy Haven"] } });
    cy.openApp();
    openMap();
    cy.get(search).type("cy hav");
    cy.get(option).should("have.length", 1).and("contain", "Cy Harbour").and("contain", "also “Cy Haven”");
    cy.get(search).type("{enter}");
    cy.docByTitle("Cy Harbour").then((p) => card().should("have.attr", "data-id", p.id));
    centredOn([32.5, 34.9]);
  });

  it("lists a match the filters leave out, says so, and still shows it while its card is open", () => {
    openMap();
    cy.get("[data-testid=map-books]").click();
    cy.contains("[data-testid=map-filter-books] button", "Exodus").click();
    cy.closePopover();
    active(1);
    cy.docByTitle("Corinth").then((p) => {
      cy.get(`${pins}[data-id="${p.id}"]`).should("not.exist");
      cy.get(search).type("corinth");
      cy.get(optionOf(p.id)).should("have.attr", "data-state", "filtered").and("contain", "Filtered off").click();
      card().should("have.attr", "data-id", p.id);
      cy.get(`${pins}[data-id="${p.id}"]`).should("exist");
      centredOn([37.9058, 22.8787]);
      active(1);
      // Its card closed, the filters have their way again.
      cy.focused().type("{esc}");
      card().should("not.exist");
      cy.get(`${pins}[data-id="${p.id}"]`).should("not.exist");
    });
  });

  it("goes to a region with only a Border outside the Period, its Border and name drawn while its card is open", () => {
    // Edom: no coordinates, a Border, and Dates long before the Period chosen.
    cy.restartEngine({
      "Places/edom.md": '---\ntype: place\ntitle: "Edom"\nkind: region\nborder: "[[edom.geojson]]"\nstart: "3000 BCE"\nend: "2900 BCE"\n---\n',
      "Places/edom.geojson": JSON.stringify({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: {},
            geometry: { type: "Polygon", coordinates: [[[35.2, 30.9], [35.8, 30.9], [35.8, 30.2], [35.2, 30.2], [35.2, 30.9]]] },
          },
        ],
      }),
    });
    cy.openApp();
    openMap();
    cy.get("[data-testid=period]").click();
    cy.get("[data-testid=period-from]").type("1100");
    cy.get("[data-testid=period-to]").type("1000");
    cy.closePopover();
    cy.docByTitle("Edom").then((p) => {
      const label = `[data-testid=map] [data-testid=map-border-label][data-id="${p.id}"]`;
      const border = `[data-testid=map] [data-testid=map-border][data-id="${p.id}"]`;
      cy.get(label).should("not.exist");
      cy.get(search).type("edom");
      cy.get(optionOf(p.id)).should("have.attr", "data-state", "filtered").click();
      card().should("have.attr", "data-id", p.id);
      cy.get(label).should("exist");
      cy.get(border).should("exist");
      cy.focused().type("{esc}");
      card().should("not.exist");
      cy.get(label).should("not.exist");
      cy.get(border).should("not.exist");
    });
  });

  it("says when a match has no position, and opens its Hub", () => {
    cy.bridge("create_document", { docType: "place", title: "Cy Nowhere", fields: {} });
    cy.openApp();
    openMap();
    cy.get(search).type("cy nowh");
    cy.get(option).should("have.length", 1).and("have.attr", "data-state", "unplaced").and("contain", "No position on the Map");
    cy.get(option).click();
    cy.hubTitle("Cy Nowhere");
    cy.get("[data-testid=hub-page]").should("have.focus");
  });

  it("opens no card and leaves no Border drawing while one is being drawn, the focus staying in the box", () => {
    cy.bridge("create_document", { docType: "place", title: "Cy Nowhere", fields: {} });
    cy.openApp();
    cy.openDoc("Egypt");
    cy.get("[data-testid=hub-border-draw]").click();
    cy.get("[data-testid=border-toolbar]").should("be.visible");
    mapSettled();
    cy.get(search).type("corinth{enter}");
    centredOn([37.9058, 22.8787]);
    card().should("not.exist");
    cy.get(search).should("have.focus");
    // With no position there is only its Hub to open, which would leave the drawing.
    cy.get(search).type("cy nowh{enter}");
    cy.get(search).should("have.value", "").and("have.focus");
    cy.get("[data-testid=hub-page]").should("not.exist");
    cy.get("[data-testid=border-toolbar]").should("be.visible");
    card().should("not.exist");
  });

  it("takes the focus to a card already open, its Place then drawn whatever the filters say", () => {
    openMap();
    cy.docByTitle("Corinth").then((p) => {
      cy.contains(pins, "Corinth").click({ force: true });
      card().should("have.attr", "data-id", p.id);
      cy.get(search).type("corinth{enter}");
      cy.focused().should("have.attr", "data-testid", "map-pin-card");
      cy.get("[data-testid=map-books]").click();
      cy.contains("[data-testid=map-filter-books] button", "Exodus").click();
      cy.closePopover();
      active(1);
      // The filter moved the view: chosen again, its Place is there to go to, and drawn.
      mapSettled();
      card().should("have.attr", "data-id", p.id);
      cy.get(search).type("corinth{enter}");
      cy.focused().should("have.attr", "data-testid", "map-pin-card");
      centredOn([37.9058, 22.8787]);
      cy.get(`${pins}[data-id="${p.id}"]`).should("exist");
    });
  });

  it("is used from the keyboard: arrows, Enter on the first match, Escape for the list, then for the text, the focus staying in the box", () => {
    openMap();
    cy.get(search).type("e");
    cy.get(search).type("{downarrow}{downarrow}");
    cy.get(option).eq(1).should("have.attr", "aria-selected", "true").invoke("attr", "id").then((id) => {
      cy.get(search).should("have.attr", "aria-activedescendant", id);
    });
    cy.get(search).type("{esc}");
    cy.get(list).should("not.exist");
    cy.get(search).should("have.value", "e").and("have.focus");
    cy.get(search).type("{esc}").should("have.value", "").and("have.focus");
    // Enter with nothing pointed at chooses the first match.
    cy.get(search).type("ephes{enter}");
    cy.docByTitle("Ephesus").then((p) => card().should("have.attr", "data-id", p.id));
  });

  it("says when nothing matches, with nothing to choose", () => {
    openMap();
    cy.get(pins).its("length").as("all", { type: "static" });
    cy.get(search).type("zzz");
    cy.get("[data-testid=map-search-none]").should("be.visible").and("contain", "No Place matches “zzz”");
    cy.get(option).should("not.exist");
    cy.get(search).type("{enter}").should("have.value", "zzz").and("have.focus");
    cy.get(search).should("have.attr", "aria-expanded", "false");
    active(0);
    cy.get<number>("@all").then((n) => cy.get(pins).should("have.length", n));
  });

  it("cuts a long name, the full one in its tooltip", () => {
    const title = "Cy A place whose name runs on and on past any room the list has";
    cy.bridge("create_document", { docType: "place", title, fields: { lat: 32, lon: 35 } });
    cy.openApp();
    openMap();
    cy.get(search).type("cy a place");
    cy.get(`${option} [data-testid=map-search-title]`)
      .should("have.attr", "title", title)
      .and(($t) => expect($t[0].scrollWidth, "cut").to.be.greaterThan($t[0].clientWidth));
    cy.get(list).should(($l) => expect($l[0].scrollWidth, "no sideways scroll").to.be.lte($l[0].clientWidth));
  });
});

/** Remove an entry from the keyboard: the focus on its ✕, then a real Space. */
function removeByKey(selector: string) {
  cy.get(selector).first().focus().should("have.focus");
  cy.press(Cypress.Keyboard.Keys.SPACE);
}

/** The titles of the pins on the Map, once they all hold `text` (folded). */
const pinsAllHold = (text: string) =>
  cy.get(pins).should(($p) => {
    expect($p.length, "some pins").to.be.greaterThan(0);
    for (const p of $p) expect(p.textContent!.toLowerCase(), "a pin's name").to.contain(text);
  });

describe("Map search: Show only matches", () => {
  beforeEach(() => cy.openApp());

  it("ends the list, narrows the Map by title as an active filter, and its ✕ undoes it, the focus in the box", () => {
    openMap();
    cy.get(pins).its("length").as("all", { type: "static" });
    cy.get(search).type("ph");
    cy.get(`${list} li`).last().should("have.attr", "data-testid", "map-search-only").and("contain", "Show only matches for “ph”");
    cy.get(only).click();
    cy.get(search).should("have.value", "").and("have.focus");
    cy.get(list).should("not.exist");
    active(1);
    cy.get(titleEntry).should("contain", "Only matches for “ph”");
    pinsAllHold("ph");
    cy.get<number>("@all").then((n) => cy.get(pins).its("length").should("be.lessThan", n));
    removeByKey("[data-testid=map-active-title-remove]");
    active(0);
    cy.get(search).should("have.focus");
    cy.get<number>("@all").then((n) => cy.get(pins).should("have.length", n));
  });

  it("is chosen from the keyboard, past the last match, and Clear filters undoes it", () => {
    openMap();
    cy.get(pins).its("length").as("all", { type: "static" });
    cy.get(search).type("jerus{downarrow}{downarrow}");
    cy.get(only).should("have.attr", "aria-selected", "true");
    cy.get(search).type("{enter}");
    active(1);
    pinsAllHold("jerus");
    cy.get("[data-testid=map-filter-clear]").click();
    active(0);
    cy.get(titleEntry).should("not.exist");
    cy.get("[data-testid=map-filter-row] [data-testid=period]").should("have.focus");
    cy.get<number>("@all").then((n) => cy.get(pins).should("have.length", n));
  });
});

// On a phone the header has no room for the box: the row starts with a search
// button, as on the Timeline (#385), which opens the box over the row.
describe("Map search on a phone", () => {
  const open = "[data-testid=map-search-open]";
  const close = "[data-testid=map-search-close]";
  beforeEach(() => {
    cy.viewport(390, 760);
    cy.openApp();
    cy.get("[data-sidebar=trigger]").first().click();
    cy.get("[data-testid=nav-map]").click();
    cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
    mapFitted();
  });

  it("starts the row with a search button that opens the box, and gives the focus back as it closes", () => {
    cy.get(search).should("not.exist");
    cy.get("[data-testid=map-filter-row] button").first().should("have.attr", "data-testid", "map-search-open");
    cy.get(open).click();
    cy.get(search).should("have.focus").type("corinth");
    cy.get(list).should("be.visible").and(($l) => expect($l[0].getBoundingClientRect().right).to.be.lte(390));
    // Escape is the list's, the box's text's, then the box's own.
    cy.get(search).type("{esc}");
    cy.get(list).should("not.exist");
    cy.get(search).type("{esc}").should("have.value", "");
    cy.get(search).type("{esc}");
    cy.get(search).should("not.exist");
    cy.get(open).should("have.focus").click();
    cy.get(close).click();
    cy.get(open).should("have.focus").click();
    cy.docByTitle("Corinth").then((p) => {
      cy.get(search).type("corinth");
      cy.get(optionOf(p.id)).click();
      card().should("have.attr", "data-id", p.id);
      cy.get(search).should("not.exist");
    });
  });

  it("narrows by title from the search, the entry's ✕ giving the focus to the search button", () => {
    cy.get(open).click();
    cy.get(search).type("ph");
    cy.get(only).click();
    cy.get(search).should("not.exist");
    cy.get(open).should("have.focus");
    active(1);
    cy.get(`[data-testid=map-active-line] ${titleEntry}`).should("contain", "Only matches for “ph”");
    pinsAllHold("ph");
    removeByKey("[data-testid=map-active-title-remove]");
    active(0);
    cy.get(open).should("have.focus");
  });
});
