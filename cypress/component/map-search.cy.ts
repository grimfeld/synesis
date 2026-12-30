// The Map's search (spec #534, ticket #539): the Timeline's search list
// (#385), shared. Typing lists the matching Places by title and Alias, each
// with its kind; choosing one goes to it and opens its card. Nothing is
// hidden and the filters do not change; a match filtered off, or with no
// position, says so.
import { mapFitted, mapSettled } from "../support/map";

const search = "[data-testid=map-search]";
const list = "[data-testid=map-search-list]";
const option = "[data-testid=map-search-option]";
const optionOf = (id: string) => `${option}[data-doc="${id}"]`;
const pins = "[data-testid=map] [data-testid=map-pin]";
const card = () => cy.get("[data-testid=map-pin-card]");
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
