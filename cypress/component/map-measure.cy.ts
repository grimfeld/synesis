// Measuring on the Map (spec #562, ticket #566): a Place's card has Measure
// from here. The card goes and a line of help says to choose the second
// point; a click on another pin or any point draws a straight line and says
// how far, "in a straight line", and how much higher or lower. Another click
// measures again from the same Place. Escape or ✕ ends it, the focus on the
// Map. Kilometres, or miles once Settings says so. On a phone the measure is
// a sheet from the bottom, just above a Cluster's list or the follow panel when
// one is open.
import { expectNoOverflow } from "../support/layout";
import { clusterSelector, mapFitted, mapSettled, openClusterList, revealPin, showAll } from "../support/map";
import { emptyLand } from "../support/mapPoint";

const card = () => cy.get("[data-testid=map-pin-card]");
const measure = () => cy.get("[data-testid=map-measure]");
const line = "[data-testid=map] [data-testid=map-measure-line]";
const canvas = "[data-testid=map] .maplibregl-canvas";
/** A Place's pin, brought out of its Cluster first. */
const pin = (title: string) => {
  revealPin(title);
  return cy.contains("[data-testid=map] [data-testid=map-pin]", title).find(".map-pin");
};
const marker = (title: string) => cy.contains("[data-testid=map] .maplibregl-marker", title);
/** The distance the measure says, as a number. */
const distance = () =>
  cy.get("[data-testid=map-measure-distance]").then(($d) => Number($d.attr("data-distance")));

function openMap() {
  cy.runCommand("Go to Map");
  mapFitted();
}

/** Open Jerusalem's card and press Measure from here. */
function measureFromJerusalem() {
  pin("Jerusalem").click({ force: true });
  card().find("[data-testid=map-pin-card-measure]").should("contain", "Measure from here").click();
}

/**
 * Click the Map on land: the spot of bare canvas, or of a region's Border,
 * farthest from every pin and name, so the click reaches the Map itself. Pins
 * crowd a phone's Map; close in, a region's Border covers the land.
 */
function clickEmptyLand() {
  emptyLand({ border: true, farthest: true, margin: 20 }).then((p) => cy.get(canvas).click(p.x, p.y, { force: true }));
}

/** Choose a Place in the Map's search. */
function searchFor(title: string) {
  cy.docByTitle(title).then((p) => {
    cy.get("[data-testid=map-search]").type(title);
    cy.get(`[data-testid=map-search-option][data-doc="${p.id}"]`).click();
  });
}

describe("Map: measuring from a Place", () => {
  beforeEach(() => cy.openApp());

  it("starts from the card: the card goes, a line of help says to choose the second point, the focus on it", () => {
    openMap();
    measureFromJerusalem();
    card().should("not.exist");
    measure().should("have.attr", "data-state", "choosing").and("have.focus");
    cy.get("[data-testid=map-measure-help]").should(
      "have.text",
      "Choose another Place or any point on the Map to measure from Jerusalem.",
    );
    cy.get(line).should("not.exist");
    // Focused, the group is described by what it says.
    measure()
      .invoke("attr", "aria-describedby")
      .then((id) => cy.get(`[id="${id}"]`).should("contain", "Choose another Place"));
  });

  it("keeps choosing when its own pin is clicked: no card, no line", () => {
    openMap();
    measureFromJerusalem();
    pin("Jerusalem").click({ force: true });
    measure().should("have.attr", "data-state", "choosing");
    card().should("not.exist");
    cy.get(line).should("not.exist");
  });

  it("measures to a region's name, its card not opened", () => {
    openMap();
    measureFromJerusalem();
    showAll();
    cy.contains("[data-testid=map] [data-testid=map-pin]", "Egypt").find(".map-name").click({ force: true });
    card().should("not.exist");
    measure().should("have.attr", "data-state", "measured");
    cy.get("[data-testid=map-measure-between]").should("have.text", "Jerusalem to Egypt");
    cy.get(line).should("exist");
  });

  it("measures to the point clicked inside a Border, its region's card not opened", () => {
    // Edom, a region of the test's own with a Border drawn over the sea, wide enough to click beside its name.
    const ring = [[24, 34.5], [31, 34.5], [31, 32], [24, 32], [24, 34.5]];
    cy.restartEngine({
      "Places/edom.md": '---\ntype: place\ntitle: "Edom"\nkind: region\nborder: "[[edom.geojson]]"\n---\n',
      "Places/edom.geojson": JSON.stringify({
        type: "FeatureCollection",
        features: [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } }],
      }),
    });
    cy.openApp();
    openMap();
    measureFromJerusalem();
    showAll();
    emptyLand({ border: "only", farthest: true, margin: 10 }).then((p) =>
      cy.get(canvas).then(($c) => {
        const path = $c[0].ownerDocument.elementFromPoint(p.clientX, p.clientY)!;
        const r = path.getBoundingClientRect();
        cy.wrap(path).click(p.clientX - r.left, p.clientY - r.top);
      }),
    );
    card().should("not.exist");
    measure().should("have.attr", "data-state", "measured");
    cy.get("[data-testid=map-measure-between]").should("have.text", "Jerusalem to the point chosen");
    // A Border cannot hold the focus: the Map takes it, so Escape still ends the measure.
    cy.get(canvas).should("have.focus").type("{esc}", { force: true });
    measure().should("not.exist");
    cy.get(canvas).should("have.focus");
  });

  it("measures to a Place chosen in the search, no card opened, the focus on the Map", () => {
    openMap();
    measureFromJerusalem();
    searchFor("Rome");
    cy.get("[data-testid=map-measure-between]").should("have.text", "Jerusalem to Rome");
    card().should("not.exist");
    cy.get(line).should("exist");
    cy.get(canvas).should("have.focus");
  });

  it("ends when a Border is drawn", () => {
    openMap();
    measureFromJerusalem();
    measure().should("exist");
    cy.runCommand("Draw Border");
    cy.get("[data-testid=border-toolbar]").should("be.visible");
    measure().should("not.exist");
    cy.get(line).should("not.exist");
  });

  describe("with a Cluster's list", () => {
    /** Two Places of the test's own on one spot in the desert, nothing near: no zoom parts them, so a click lists them at once. */
    beforeEach(() => {
      const twin = (n: string) => `---\ntype: place\ntitle: "Twin ${n}"\nkind: site\nlat: 29.0\nlon: 40.5\n---\n`;
      cy.restartEngine({ "Places/twin a.md": twin("A"), "Places/twin b.md": twin("B") });
      cy.openApp();
    });
    const list = () => cy.get("[data-testid=map-cluster-list]");
    const twins = () => cy.docByTitle("Twin A").then((a) => cy.get(`[data-testid=map] ${clusterSelector(a.id)}`).closest(".maplibregl-marker"));

    it("measures to a Place chosen from it, the list gone and the focus back on its Cluster", () => {
      openMap();
      measureFromJerusalem();
      showAll();
      openClusterList("Twin A");
      cy.docByTitle("Twin B").then((b) => cy.get(`[data-testid=map-cluster-item][data-id="${b.id}"]`).click());
      list().should("not.exist");
      card().should("not.exist");
      cy.get("[data-testid=map-measure-between]").should("have.text", "Jerusalem to Twin B");
      twins().should("have.focus");
    });

    it("closes it with Escape before ending the measure", () => {
      openMap();
      measureFromJerusalem();
      showAll();
      openClusterList("Twin A");
      cy.get("[data-testid=map-cluster-item]").first().focus().type("{esc}");
      list().should("not.exist");
      measure().should("have.attr", "data-state", "choosing");
      twins().should("have.focus");
      cy.focused().type("{esc}");
      measure().should("not.exist");
      cy.get(canvas).should("have.focus");
    });
  });

  it("measures to another pin: the line, the distance in a straight line and the difference in height", () => {
    openMap();
    measureFromJerusalem();
    showAll();
    pin("Rome").click({ force: true });
    // Rome's pin measures; it opens no card.
    card().should("not.exist");
    measure().should("have.attr", "data-state", "measured");
    cy.get("[data-testid=map-measure-help]").should("not.exist");
    cy.get("[data-testid=map-measure-between]").should("have.text", "Jerusalem to Rome");
    // About 2,306 km in a straight line.
    cy.get("[data-testid=map-measure-distance]").should("contain", "km in a straight line").and("have.attr", "data-unit", "kilometres");
    distance().should("be.within", 2295, 2315);
    // Down from Jerusalem's ~750 m to Rome's few tens.
    cy.get("[data-testid=map-measure-height]")
      .should("have.attr", "data-way", "lower")
      .and(($h) => expect(Number($h.attr("data-metres"))).to.be.within(600, 800))
      .and("contain", "m lower");
    cy.get(line).should("exist");
  });

  it("measures to any point, and again from the same Place on the next click", () => {
    openMap();
    measureFromJerusalem();
    clickEmptyLand();
    measure().should("have.attr", "data-state", "measured");
    cy.get("[data-testid=map-measure-between]").should("have.text", "Jerusalem to the point chosen");
    distance().should("be.greaterThan", 0).as("first", { type: "static" });
    cy.get(line).should("exist");
    showAll();
    pin("Rome").click({ force: true });
    cy.get("[data-testid=map-measure-between]").should("have.text", "Jerusalem to Rome");
    cy.get(line).should("have.length", 1);
  });

  it("measures to a pin chosen with the keyboard", () => {
    openMap();
    measureFromJerusalem();
    showAll();
    revealPin("Rome");
    marker("Rome").focus().type("{enter}");
    card().should("not.exist");
    cy.get("[data-testid=map-measure-between]").should("have.text", "Jerusalem to Rome");
  });

  it("ends with Escape, the line gone and the focus on the Map", () => {
    openMap();
    measureFromJerusalem();
    showAll();
    pin("Rome").click({ force: true });
    cy.get(line).should("exist");
    measure().focus().type("{esc}");
    measure().should("not.exist");
    cy.get(line).should("not.exist");
    cy.get(canvas).should("have.focus");
    // A pin's click opens its card again.
    pin("Rome").click({ force: true });
    card().should("exist");
  });

  it("ends with ✕, the focus on the Map", () => {
    openMap();
    measureFromJerusalem();
    cy.get("[data-testid=map-measure-close]").should("have.attr", "aria-label", "Stop measuring").click();
    measure().should("not.exist");
    cy.get(canvas).should("have.focus");
  });

  it("counts in miles once Settings says so", () => {
    cy.runCommand("Go to Settings");
    cy.get("[data-testid=settings-distance-unit]").click();
    cy.get("[data-testid=settings-distance-unit-miles]").click();
    openMap();
    measureFromJerusalem();
    showAll();
    pin("Rome").click({ force: true });
    // About 1,433 miles.
    cy.get("[data-testid=map-measure-distance]").should("contain", "mi in a straight line").and("have.attr", "data-unit", "miles");
    distance().should("be.within", 1425, 1440);
  });

  it("offers no measure on a region's card", () => {
    openMap();
    cy.contains("[data-testid=map] [data-testid=map-pin]", "Egypt").find(".map-name").click({ force: true });
    card().find("[data-testid=map-pin-card-kind]").should("have.text", "Region");
    card().find("[data-testid=map-pin-card-measure]").should("not.exist");
  });

  for (const width of [390, 320]) {
    it(`is a sheet from the bottom on a ${width}px phone, the Map's panel hidden behind it`, () => {
      cy.viewport(width, 700);
      cy.openApp();
      cy.get("[data-sidebar=trigger]").first().click();
      cy.get("[data-testid=nav-map]").click();
      cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
      mapSettled();
      measureFromJerusalem();
      measure().should("have.attr", "data-layout", "sheet").and("have.focus");
      cy.get("[data-testid=map-panel-open]").should("not.be.visible");
      clickEmptyLand();
      measure().should("have.attr", "data-state", "measured");
      cy.get("[data-testid=map]").then(($m) => {
        const m = $m[0].getBoundingClientRect();
        measure().should(($s) => {
          const s = $s[0].getBoundingClientRect();
          expect(s.bottom, "on the bottom edge").to.be.closeTo(m.bottom, 1);
          expect(s.left, "the whole width").to.be.closeTo(m.left, 1);
          expect(s.right).to.be.closeTo(m.right, 1);
        });
      });
      cy.get("[data-testid=map-measure-distance]").should("be.visible");
      cy.get("[data-testid=map-measure-close]").click();
      cy.get(canvas).should("have.focus");
      cy.get("[data-testid=map-panel-open]").should("be.visible");
    });
  }

  // Review F14: two sheets on a phone's bottom edge, neither over the other.
  describe("on a phone, with another sheet open", () => {
    const twin = (n: string) => `---\ntype: place\ntitle: "Twin ${n}"\nkind: site\nlat: 29.0\nlon: 40.5\n---\n`;
    const list = "[data-testid=map-cluster-list]";
    const follow = "[data-testid=map-follow]";
    const PAUL = "01M2A0J100000000000000000J1";

    /** The measure ends where `sheet` starts, inside the Map, and `sheet` stays on the bottom edge. */
    const stacked = (sheet: string) =>
      cy.get("[data-testid=map]").then(($m) => {
        const m = $m[0].getBoundingClientRect();
        measure().should(($s) => {
          const s = $s[0].getBoundingClientRect();
          const under = $s[0].parentElement!.querySelector(sheet)!.getBoundingClientRect();
          expect(under.bottom, "the other sheet on the bottom edge").to.be.closeTo(m.bottom, 1);
          expect(s.bottom, "the measure just above it").to.be.closeTo(under.top, 1);
          expect(s.top, "the measure inside the Map").to.be.gte(m.top);
        });
      });
    const onBottomEdge = () =>
      cy.get("[data-testid=map]").then(($m) =>
        measure().should(($s) =>
          expect($s[0].getBoundingClientRect().bottom, "back on the bottom edge").to.be.closeTo($m[0].getBoundingClientRect().bottom, 1),
        ),
      );
    /** What a finger at the middle of `el` reaches is `el`. */
    const reachable = (selector: string) =>
      cy.get(selector).first().should(($e) => {
        const r = $e[0].getBoundingClientRect();
        const hit = $e[0].ownerDocument.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        expect($e[0].contains(hit), `${selector} is not covered`).to.equal(true);
      });

    for (const lang of ["en", "fr"]) {
      for (const width of [390, 320]) {
        const open = () => {
          cy.viewport(width, 700);
          cy.restartEngine({ "Places/twin a.md": twin("A"), "Places/twin b.md": twin("B") });
          cy.bridge("set_language", { lang });
          cy.openApp();
          cy.get("[data-sidebar=trigger]").first().click();
          cy.get("[data-testid=nav-map]").click();
          cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
          mapSettled();
        };
        const measureFrom = (title: string) => {
          pin(title).click({ force: true });
          card().find("[data-testid=map-pin-card-measure]").click();
          measure().should("have.attr", "data-state", "choosing");
        };

        it(`stands above a Cluster's list at ${width}px (${lang}), and goes back down once it closes`, () => {
          open();
          measureFrom("Jerusalem");
          showAll();
          openClusterList("Twin A");
          stacked(list);
          expectNoOverflow();
          reachable("[data-testid=map-measure-close]");
          reachable(`${list} [data-testid=map-cluster-list-close]`);
          cy.get("[data-testid=map-cluster-item]").each(($i) => reachable(`[data-testid=map-cluster-item][data-id="${$i.attr("data-id")}"]`));
          cy.docByTitle("Twin B").then((b) => cy.get(`[data-testid=map-cluster-item][data-id="${b.id}"]`).click());
          cy.get(list).should("not.exist");
          cy.get("[data-testid=map-measure-between]").should("contain", "Twin B");
          onBottomEdge();
        });

        it(`measures to a Place chosen in the search at ${width}px (${lang}), with no card under it`, () => {
          open();
          measureFrom("Jerusalem");
          cy.get("[data-testid=map-search-open]").click();
          searchFor("Rome");
          cy.get("[data-testid=map-measure-between]").should("contain", "Rome");
          card().should("not.exist");
          onBottomEdge();
          cy.get(canvas).should("have.focus");
        });

        it(`stands above the follow panel at ${width}px (${lang}), and goes back down once it closes`, () => {
          open();
          cy.get("[data-testid=map-journeys]").click();
          cy.get(`[data-testid=map-journey-follow][data-id=${PAUL}]`).click();
          cy.get(follow).should("have.attr", "data-layout", "sheet");
          mapSettled();
          measureFrom("Jerusalem");
          stacked(follow);
          expectNoOverflow();
          reachable("[data-testid=map-measure-close]");
          reachable("[data-testid=map-follow-next]");
          cy.get("[data-testid=map-follow-next]").click();
          stacked(follow);
          reachable("[data-testid=map-follow-close]");
          cy.get("[data-testid=map-follow-close]").click();
          cy.get(follow).should("not.exist");
          onBottomEdge();
        });
      }
    }
  });
});
