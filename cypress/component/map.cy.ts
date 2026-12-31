// A Place's card on the Map (PLAN §48): a click on a pin, or on a region's
// name, opens it over the Map; a double-click or Open Hub goes to the Hub.
// How it opens and closes, what it says, where it stands on a desktop and a
// phone, and the keyboard's way to it. The card's other parts (#437) and an
// Event mark's (#438) have cases of their own.
import {
  clusterHolding,
  clusterSelector,
  drawnIds,
  drawnSelector,
  mapFitted,
  mapSettled,
  mapSettledAt,
  openClusterList,
  revealPin,
  showAll,
} from "../support/map";

const card = () => cy.get("[data-testid=map-pin-card]");
/**
 * A Place's pin, the round badge itself: the name may be hidden where Places
 * crowd. Brought out of the Cluster it joins first (PLAN §48), as a reader would.
 */
const pin = (title: string) => {
  revealPin(title);
  return cy.contains("[data-testid=map] [data-testid=map-pin]", title).find(".map-pin");
};
/** The element the keyboard reaches: the marker that holds the pin. */
const marker = (title: string) => cy.contains("[data-testid=map] .maplibregl-marker", title);
/** Narrow the Map by title: the search's last entry, "Show only matches for '…'" (spec #534). */
function showOnly(text: string) {
  cy.get("[data-testid=map-search]").type(text);
  cy.get("[data-testid=map-search-only]").click();
  cy.get("[data-testid=map-search]").should("have.value", "");
}
const titleFilter = () => cy.get("[data-testid=map-active-title]");

function openMap() {
  cy.runCommand("Go to Map");
  mapFitted();
}

/** Click the Map on empty land: a spot of bare canvas far from every pin and name. */
function clickEmptyLand() {
  cy.get("[data-testid=map] .maplibregl-canvas").then(($c) => {
    const canvas = $c[0];
    const doc = canvas.ownerDocument;
    const box = canvas.getBoundingClientRect();
    const marks = [...doc.querySelectorAll("[data-testid=map] .maplibregl-marker")].map((m) => m.getBoundingClientRect());
    const far = (x: number, y: number) =>
      marks.every((r) => x < r.left - 60 || x > r.right + 60 || y < r.top - 60 || y > r.bottom + 60);
    for (let y = box.top + 40; y < box.bottom - 40; y += 20)
      for (let x = box.left + 40; x < box.right - 40; x += 20)
        if (doc.elementFromPoint(x, y) === canvas && far(x, y)) return void cy.wrap(canvas).click(x - box.left, y - box.top);
    throw new Error("no empty land on the Map");
  });
}

/** Tell the app a document changed outside it, as the watcher does. */
function announce(change: { changed?: unknown[]; removed?: string[] }) {
  cy.engineEvent("vault:changed", { changed: change.changed ?? [], removed: change.removed ?? [] });
}

/** The Map's Vault with Edom, a region with no coordinates and a Border of `ring`. */
function withEdom(ring: [number, number][], more: Record<string, string> = {}) {
  cy.restartEngine({
    ...more,
    "Places/edom.md": '---\ntype: place\ntitle: "Edom"\nkind: region\nborder: "[[edom.geojson]]"\n---\nSouth of the Dead Sea.\n',
    "Places/edom.geojson": JSON.stringify({
      type: "FeatureCollection",
      features: [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } }],
    }),
  });
  cy.openApp();
}

/** Switch the Journey of this title on or off, opening the Journeys list first when it is closed. */
function switchJourney(title: string) {
  cy.get("body").then(($b) => {
    if (!$b.find("[data-testid=map-journeys-list]").length) cy.get("[data-testid=map-journeys]").click();
  });
  cy.contains("[data-testid=map-journey]", title).click();
}

const EXODUS = "01M2A0J200000000000000000J2";
const PAUL = "01M2A0J100000000000000000J1";

describe("Map: the Journeys list", () => {
  beforeEach(() => cy.openApp());

  it("lists each Journey with its Dates, and the filters no longer offer them", () => {
    openMap();
    cy.get("[data-testid=map-filter-row]").should("be.visible");
    cy.get("[data-testid=map-filter-row] [data-testid=map-journeys]").should("not.exist");
    cy.get("[data-testid=map-filter-journeys]").should("not.exist");
    cy.get("[data-testid=map-journeys]").click();
    cy.get("[data-testid=map-journey]").should("have.length", 2);
    cy.get(`[data-testid=map-journey][data-id=${PAUL}]`).within(() => {
      cy.get("[data-testid=map-journey-title]").should("have.text", "Paul's second missionary journey");
      cy.get("[data-testid=map-journey-dates]").should("have.text", "c. 49 CE – c. 52 CE");
    });
    cy.get(`[data-testid=map-journey][data-id=${EXODUS}] [data-testid=map-journey-dates]`).should(
      "have.text",
      "14 Nisan 1513 BCE – c. 1473 BCE",
    );
    cy.get("[data-testid=map-journey]").each(($r) => expect($r).to.have.attr("aria-pressed", "false"));
  });

  it("draws each Journey switched on, several at once, with its colour, numbers and arrows", () => {
    openMap();
    cy.get("[data-testid=map] .map-route").should("not.exist");
    switchJourney("The Exodus route");
    cy.get(`[data-testid=map-journey][data-id=${EXODUS}]`).should("have.attr", "aria-pressed", "true");
    cy.get("[data-testid=map-journeys]").should("have.attr", "data-active", "1");
    switchJourney("Paul's second missionary journey");
    cy.get("[data-testid=map-journeys]").should("have.attr", "data-active", "2");
    cy.closePopover();
    cy.get(`[data-testid=map] .map-route[data-id=${EXODUS}]`).should("exist");
    cy.get(`[data-testid=map] .map-route[data-id=${PAUL}]`).should("exist");
    // Each its own colour, the one its row and the Legend show.
    cy.get(`[data-testid=map] .map-route[data-id=${EXODUS}]`).invoke("attr", "stroke").then((exodus) =>
      cy.get(`[data-testid=map] .map-route[data-id=${PAUL}]`).invoke("attr", "stroke").should("not.equal", exodus),
    );
    cy.get("[data-testid=map-legend-journey]").should("have.length", 2);
    cy.get("[data-testid=map] [data-testid=map-arrow]").should("have.length.greaterThan", 1);
    cy.get("[data-testid=map] [data-testid=map-stop-number]").should("have.length.greaterThan", 2);
    // Off again: its route goes, the other stays.
    switchJourney("The Exodus route");
    cy.get(`[data-testid=map-journey][data-id=${EXODUS}]`).should("have.attr", "aria-pressed", "false");
    cy.closePopover();
    cy.get(`[data-testid=map] .map-route[data-id=${EXODUS}]`).should("not.exist");
    cy.get(`[data-testid=map] .map-route[data-id=${PAUL}]`).should("exist");
  });

  it("gives each row the colour its route is drawn in", () => {
    openMap();
    switchJourney("The Exodus route");
    cy.get(`[data-testid=map-journey][data-id=${EXODUS}] [data-testid=map-journey-swatch]`)
      .invoke("attr", "data-token")
      .then((token) => {
        cy.closePopover();
        cy.get("[data-testid=map-legend-journey] span").first().invoke("attr", "style").should("contain", String(token));
      });
  });

  it("with no Journeys says so and offers New Journey", () => {
    cy.answer("query", (args, real) => ((args.query as { kind: string }).kind === "journeys" ? [] : real()));
    openMap();
    cy.get("[data-testid=map-journeys]").click();
    cy.get("[data-testid=map-journey]").should("not.exist");
    cy.get("[data-testid=map-journeys-empty]").should("be.visible");
    cy.get("[data-testid=map-journeys-new]").should("have.focus").click();
    cy.get("[data-testid=new-doc-type-journey]").should("have.attr", "data-state", "on");
    cy.get("[data-testid=new-doc-title]").should("have.focus");
  });

  it("works from the keyboard: the focus goes into the list, stays on a row switched, and back to the button", () => {
    openMap();
    // A real Space: `cy.press` sends an Enter without the character a button needs.
    cy.get("[data-testid=map-journeys]").focus().should("have.focus");
    cy.press(Cypress.Keyboard.Keys.SPACE);
    cy.get("[data-testid=map-journey]").first().should("have.focus");
    cy.press(Cypress.Keyboard.Keys.SPACE);
    cy.get("[data-testid=map-journey]").first().should("have.attr", "aria-pressed", "true").and("have.focus");
    cy.get("[data-testid=map] .map-route").should("exist");
    cy.press(Cypress.Keyboard.Keys.ESC);
    cy.get("[data-testid=map-journey]").should("not.exist");
    cy.get("[data-testid=map-journeys]").should("have.focus");
  });

  it("is named Journeys for a screen reader", () => {
    openMap();
    cy.get("[data-testid=map-journeys]").click();
    cy.get("[data-testid=map-journeys-list]").should("have.attr", "aria-label", "Journeys");
  });
});

/** The follow panel (spec #544), and its Stops in order. */
const follow = () => cy.get("[data-testid=map-follow]");
const stops = () => cy.get("[data-testid=map-follow-stop]");
/** Follow the Journey of this id from the Journeys list. */
function followJourney(id: string) {
  cy.get("[data-testid=map-journeys]").click();
  cy.get(`[data-testid=map-journey-follow][data-id=${id}]`).click();
  mapSettled();
}
/** The Stop marked current: its number in the panel and the Place marked on the Map. */
function currentStop(n: number, place: string) {
  cy.get("[data-testid=map-follow-stop][aria-current=step]").should("have.length", 1).and("have.attr", "data-n", String(n));
  cy.get("[data-testid=map] [data-testid=map-pin][data-current=true]").should("have.length", 1).and("have.attr", "data-id", place);
}
/** The Map's centre once it rests, as [lat, lon]. */
const centre = () =>
  cy.get("[data-testid=map]").then(($m) => $m.attr("data-center")!.split(",").map(Number));

const ANTIOCH = "01M2A0P100000000000000000P1";
const CORINTH = "01M26CD26JBGA0KGVDDT478NVG";
const EPHESUS = "01M26CD2736H862WZ9BH6GRK58";
const JERUSALEM = "01M26CD28ET1WB86APAXAK0D5Y";

describe("Map: following a Journey", () => {
  beforeEach(() => cy.openApp());

  it("opens a panel with its title, Dates and numbered Stops, draws the route and fits it", () => {
    openMap();
    followJourney(PAUL);
    follow().should("be.visible").and("have.focus");
    cy.get("[data-testid=map-journeys-list]").should("not.exist");
    cy.get("[data-testid=map-follow-title]").should("have.text", "Paul's second missionary journey");
    cy.get("[data-testid=map-follow-dates]").should("have.text", "c. 49 CE – c. 52 CE");
    // Troas has no position and stays in the list, with its number.
    stops().should("have.length", 6);
    stops().each(($s, i) => expect($s).to.have.attr("data-n", String(i + 1)));
    stops().then(($s) =>
      expect([...$s].map((el) => el.querySelector("[data-testid=map-follow-stop-title]")!.textContent)).to.deep.equal([
        "Antioch",
        "Troas",
        "Corinth",
        "Ephesus",
        "Jerusalem",
        "Antioch",
      ]),
    );
    cy.get(`[data-testid=map] .map-route[data-id=${PAUL}]`).should("exist");
    cy.get(`[data-testid=map-journeys]`).should("have.attr", "data-active", "1");
    // The whole route on screen, Corinth in the west to Jerusalem in the south-east.
    for (const id of [ANTIOCH, CORINTH, EPHESUS, JERUSALEM])
      cy.get(`[data-testid=map] [data-testid=map-pin][data-id=${id}]`).should("exist");
    centre().should(([lat, lon]) => {
      expect(lat).to.be.within(31.7, 38);
      expect(lon).to.be.within(22.8, 36.2);
    });
    // On the first Stop: no Previous.
    currentStop(1, ANTIOCH);
    cy.get("[data-testid=map-follow-previous]").should("not.exist");
    cy.get("[data-testid=map-follow-next]").should("be.visible");
  });

  it("goes from Stop to Stop with Next and Previous, the Map on each; no Next on the last", () => {
    openMap();
    followJourney(PAUL);
    cy.get("[data-testid=map-follow-next]").click();
    // Troas cannot be drawn: it is current in the list, and no pin is marked.
    cy.get("[data-testid=map-follow-stop][aria-current=step]").should("have.attr", "data-n", "2");
    cy.get("[data-testid=map] [data-testid=map-pin][data-current=true]").should("not.exist");
    cy.get("[data-testid=map-follow-next]").click();
    mapSettled();
    currentStop(3, CORINTH);
    centre().should(([lat, lon]) => {
      expect(lat).to.be.closeTo(37.906, 0.05);
      expect(lon).to.be.closeTo(22.879, 0.05);
    });
    for (let i = 0; i < 3; i++) cy.get("[data-testid=map-follow-next]").click();
    mapSettled();
    currentStop(6, ANTIOCH);
    // The last Stop has no Next, and the focus that was on it goes to Previous.
    cy.get("[data-testid=map-follow-next]").should("not.exist");
    cy.get("[data-testid=map-follow-previous]").should("have.focus").click();
    mapSettled();
    currentStop(5, JERUSALEM);
    centre().should(([lat, lon]) => {
      expect(lat).to.be.closeTo(31.777, 0.05);
      expect(lon).to.be.closeTo(35.234, 0.05);
    });
  });

  it("goes to a Stop clicked in the list", () => {
    openMap();
    followJourney(PAUL);
    cy.get("[data-testid=map-follow-stop][data-n=4]").click();
    mapSettled();
    currentStop(4, EPHESUS);
    centre().should(([lat, lon]) => {
      expect(lat).to.be.closeTo(37.939, 0.05);
      expect(lon).to.be.closeTo(27.341, 0.05);
    });
  });

  it("makes a Place visited twice two Stops, each with its own number", () => {
    openMap();
    followJourney(PAUL);
    cy.get(`[data-testid=map] [data-testid=map-pin][data-id=${ANTIOCH}] [data-testid=map-stop-number]`).should("have.text", "1·6");
    cy.get("[data-testid=map-follow-stop][data-n=6]").click();
    currentStop(6, ANTIOCH);
    cy.get("[data-testid=map-follow-stop][data-n=1]").should("not.have.attr", "aria-current");
  });

  it("moves with the arrow keys while the panel has the focus, and the focus goes along the Stops", () => {
    openMap();
    followJourney(PAUL);
    follow().should("have.focus");
    cy.press(Cypress.Keyboard.Keys.RIGHT);
    cy.press(Cypress.Keyboard.Keys.RIGHT);
    mapSettled();
    currentStop(3, CORINTH);
    cy.press(Cypress.Keyboard.Keys.LEFT);
    cy.get("[data-testid=map-follow-stop][aria-current=step]").should("have.attr", "data-n", "2");
    follow().should("have.focus");
    // From a Stop's row, the focus moves to the row of the Stop gone to.
    cy.get("[data-testid=map-follow-stop][data-n=4]").focus();
    cy.press(Cypress.Keyboard.Keys.DOWN);
    cy.get("[data-testid=map-follow-stop][data-n=5]").should("have.focus").and("have.attr", "aria-current", "step");
    cy.press(Cypress.Keyboard.Keys.END);
    cy.get("[data-testid=map-follow-stop][data-n=6]").should("have.focus").and("have.attr", "aria-current", "step");
    // Previous gone with the first Stop: the focus on it goes to Next.
    cy.get("[data-testid=map-follow-previous]").focus();
    cy.press(Cypress.Keyboard.Keys.HOME);
    cy.get("[data-testid=map-follow-stop][data-n=1]").should("have.attr", "aria-current", "step");
    cy.get("[data-testid=map-follow-next]").should("have.focus");
    // Off the panel, the arrows leave the Stops alone.
    cy.get("[data-testid=map] .maplibregl-canvas").focus();
    cy.press(Cypress.Keyboard.Keys.RIGHT);
    cy.get("[data-testid=map-follow-stop][aria-current=step]").should("have.attr", "data-n", "1");
  });

  it("shows the followed Places whatever the filters say; closing puts the view and the filters back", () => {
    openMap();
    // Only matches for "Rome": the title filter, set from the search (PLAN §55.3).
    cy.get("[data-testid=map-search]").type("Rome");
    cy.get("[data-testid=map-search-only]").click();
    cy.get("[data-testid=map-active-title]").should("contain", "Rome");
    mapSettled();
    cy.get(`[data-testid=map] [data-testid=map-pin][data-id=${CORINTH}]`).should("not.exist");
    centre().then((before) => {
      followJourney(PAUL);
      for (const id of [ANTIOCH, CORINTH, EPHESUS, JERUSALEM])
        cy.get(`[data-testid=map] [data-testid=map-pin][data-id=${id}]`).should("exist");
      cy.get("[data-testid=map-active-title]").should("contain", "Rome");
      // A filter changed while following goes back too.
      cy.get("[data-testid=map-active-title-remove]").click();
      cy.get("[data-testid=map-active-title]").should("not.exist");
      cy.get("[data-testid=map-follow-close]").click();
      follow().should("not.exist");
      mapSettled();
      cy.get("[data-testid=map-active-title]").should("contain", "Rome");
      cy.get(`[data-testid=map] .map-route`).should("not.exist");
      cy.get("[data-testid=map-journeys]").should("have.attr", "data-active", "0").and("have.focus");
      cy.get(`[data-testid=map] [data-testid=map-pin][data-id=${CORINTH}]`).should("not.exist");
      centre().should(([lat, lon]) => {
        expect(lat).to.be.closeTo(before[0], 0.01);
        expect(lon).to.be.closeTo(before[1], 0.01);
      });
    });
  });

  it("keeps a Journey drawn before following drawn after closing", () => {
    openMap();
    switchJourney("Paul's second missionary journey");
    cy.get(`[data-testid=map-journey-follow][data-id=${PAUL}]`).click();
    follow().should("be.visible");
    cy.get("[data-testid=map-follow-close]").click();
    cy.get(`[data-testid=map] .map-route[data-id=${PAUL}]`).should("exist");
  });

  it("follows again from the first Stop when Follow is pressed on the Journey followed, the focus in the panel", () => {
    openMap();
    followJourney(PAUL);
    cy.get("[data-testid=map-follow-stop][data-n=3]").click();
    followJourney(PAUL);
    follow().should("have.focus");
    cy.get("[data-testid=map-follow-stop][aria-current=step]").should("have.attr", "data-n", "1");
  });

  it("closes with Escape, the focus on the Journeys button", () => {
    openMap();
    followJourney(EXODUS);
    follow().should("have.focus");
    cy.press(Cypress.Keyboard.Keys.ESC);
    follow().should("not.exist");
    cy.get("[data-testid=map-journeys]").should("have.focus");
  });

  it("shows the Journey followed as on in the list and its count, even when its switch is pressed", () => {
    openMap();
    followJourney(PAUL);
    cy.get("[data-testid=map-journeys]").click();
    cy.get(`[data-testid=map-journey][data-id=${PAUL}]`).should("have.attr", "aria-pressed", "true").click();
    cy.get(`[data-testid=map-journey][data-id=${PAUL}]`).should("have.attr", "aria-pressed", "true");
    cy.get("[data-testid=map-journeys]").should("have.attr", "data-active", "1");
    cy.closePopover();
    cy.get(`[data-testid=map] .map-route[data-id=${PAUL}]`).should("exist");
    follow().should("be.visible");
  });

  it("leaves a Period set while following as it is when the panel closes", () => {
    openMap();
    followJourney(PAUL);
    // The Period is the Timeline's too: closing must not undo it.
    cy.get("[data-testid=period]").click();
    cy.get("[data-testid=period-from]").type("1100");
    cy.get("[data-testid=period-to]").type("1000");
    cy.closePopover();
    cy.get("[data-testid=map-follow-close]").click();
    follow().should("not.exist");
    cy.get("[data-testid=period]").click();
    cy.get("[data-testid=period-from]").should("have.value", "1100");
    cy.get("[data-testid=period-to]").should("have.value", "1000");
  });

  it("tells a screen reader which Stop is current", () => {
    openMap();
    followJourney(PAUL);
    cy.get("[data-testid=map-follow-status]").should("have.attr", "role", "status").and("have.text", "Stop 1 of 6: Antioch");
    cy.get("[data-testid=map-follow-next]").click();
    cy.get("[data-testid=map-follow-status]").should("have.text", "Stop 2 of 6: Troas");
    cy.get("[data-testid=map-follow-stop][data-n=5]").click();
    cy.get("[data-testid=map-follow-status]").should("have.text", "Stop 5 of 6: Jerusalem");
  });

  it("opens the Journey's page from Edit Stops", () => {
    openMap();
    followJourney(EXODUS);
    cy.get("[data-testid=map-follow-edit]").click();
    cy.get("[data-testid=journey-show-on-map]").should("exist");
    cy.get("[data-testid=map]").should("not.exist");
  });

  it("is a panel beside the route on a wide Map, not a sheet", () => {
    openMap();
    followJourney(PAUL);
    follow().should("have.attr", "data-layout", "panel");
  });

  for (const width of [390, 320]) {
    it(`is a sheet from the bottom on a ${width}px phone, the current Place above it and Previous and Next in reach`, () => {
      cy.viewport(width, 700);
      cy.openApp();
      cy.get("[data-sidebar=trigger]").first().click();
      cy.get("[data-testid=nav-map]").click();
      cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
      mapFitted();
      followJourney(PAUL);
      follow().should("have.attr", "data-layout", "sheet");
      /** The sheet stands on the Map's bottom edge, the whole width, at most half the screen. */
      const onBottom = () =>
        cy.get("[data-testid=map]").then(($m) => {
          const m = $m[0].getBoundingClientRect();
          follow().should(($f) => {
            const f = $f[0].getBoundingClientRect();
            expect(f.bottom, "on the bottom edge").to.be.closeTo(m.bottom, 1);
            expect(f.left, "the whole width").to.be.closeTo(m.left, 1);
            expect(f.right).to.be.closeTo(m.right, 1);
            expect(f.height, "at most half the screen").to.be.at.most($f[0].ownerDocument.defaultView!.innerHeight / 2);
          });
        });
      /** The current Place's pin on the Map, above the sheet. */
      const aboveSheet = (place: string) =>
        cy.get("[data-testid=map]").then(($m) => {
          const m = $m[0].getBoundingClientRect();
          cy.get(`[data-testid=map] [data-testid=map-pin][data-id=${place}] .map-pin`).should(($p) => {
            const p = $p[0].getBoundingClientRect();
            const f = $p[0].ownerDocument.querySelector("[data-testid=map-follow]")!.getBoundingClientRect();
            expect(p.bottom, "above the sheet").to.be.lessThan(f.top);
            expect(p.top, "on the Map").to.be.greaterThan(m.top);
            expect(p.left, "across the Map").to.be.greaterThan(m.left);
            expect(p.right).to.be.lessThan(m.right);
          });
        });
      /** Previous or Next, pressed where a finger finds it: no scrolling by the click. */
      const press = (which: "previous" | "next") =>
        cy.get(`[data-testid=map-follow-${which}]`).should("be.visible").click({ scrollBehavior: false });
      onBottom();
      mapSettled();
      // The whole route fitted above the sheet, Stop 1 marked.
      currentStop(1, ANTIOCH);
      for (const id of [ANTIOCH, CORINTH, EPHESUS, JERUSALEM]) aboveSheet(id);
      // The Display panel behind the sheet (closed on a phone: its button) is out of the tab order.
      cy.get(DISPLAY).should("not.be.visible");
      press("next");
      press("next");
      mapSettled();
      currentStop(3, CORINTH);
      aboveSheet(CORINTH);
      // The current Stop's row in view in the sheet's list.
      cy.get("[data-testid=map-follow-stop][aria-current=step]").then(($r) => {
        const r = $r[0].getBoundingClientRect();
        const list = $r[0].closest("ol")!.getBoundingClientRect();
        expect(r.top).to.be.at.least(list.top - 1);
        expect(r.top).to.be.lessThan(list.bottom);
      });
      for (let i = 0; i < 3; i++) press("next");
      mapSettled();
      currentStop(6, ANTIOCH);
      aboveSheet(ANTIOCH);
      press("previous");
      mapSettled();
      currentStop(5, JERUSALEM);
      aboveSheet(JERUSALEM);
      onBottom();
      cy.get("[data-testid=map-follow-close]").click();
      follow().should("not.exist");
      cy.get(DISPLAY).should("be.visible");
    });
  }

  it("keeps the current Stop's row whole in the sheet of a short phone, Previous and Next in reach", () => {
    cy.viewport(320, 568);
    cy.openApp();
    cy.get("[data-sidebar=trigger]").first().click();
    cy.get("[data-testid=nav-map]").click();
    cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
    mapFitted();
    followJourney(PAUL);
    follow().should("have.attr", "data-layout", "sheet");
    /** The current Stop's row is seen whole: nothing covers or clips its top or its bottom. */
    const wholeInView = (n: number) =>
      cy.get("[data-testid=map-follow-stop][aria-current=step]").should(($r) => {
        expect($r).to.have.attr("data-n", String(n));
        const r = $r[0].getBoundingClientRect();
        const doc = $r[0].ownerDocument;
        for (const y of [r.top + 2, r.bottom - 2]) {
          const hit = doc.elementFromPoint(r.left + r.width / 2, y);
          expect(!!hit && $r[0].contains(hit), `the row seen at ${Math.round(y)}`).to.equal(true);
        }
      });
    const press = (which: "previous" | "next") =>
      cy.get(`[data-testid=map-follow-${which}]`).should("be.visible").click({ scrollBehavior: false });
    wholeInView(1);
    press("next");
    press("next");
    wholeInView(3);
    for (let i = 0; i < 3; i++) press("next");
    wholeInView(6);
    press("previous");
    wholeInView(5);
  });
});

/** The Display panel, or on a phone, where it starts closed, the button that opens it. */
const DISPLAY = "[data-testid=map-panel], [data-testid=map-panel-open]";

/** The follow panel's row of the Stop numbered `n`. */
const stopRow = (n: number) => cy.get(`[data-testid=map-follow-stop][data-n=${n}]`);
/** Its distance from the Stop before, read as a number (`data-distance`, in the unit shown). */
const distance = (n: number) =>
  stopRow(n).find("[data-testid=map-follow-distance]").then(($d) => Number($d.attr("data-distance")));
/** The titles of the Events a Stop lists, in order. */
const stopEvents = (n: number) =>
  stopRow(n).then(($r) => [...$r.find("[data-testid=map-follow-event]")].map((el) => el.textContent));

// Following a Character (spec #545): Show on map on their page steps
// through the Places of their life in date order, in the panel a Journey
// uses. Jesus in the demo Vault: born in Bethlehem (2 BCE), taken into
// Egypt (c. 1 BCE), dead in Jerusalem (14 Nisan 33 CE, and the Event
// "Death of Jesus" there), and on the road to Emmaus with no Date.
const BETHLEHEM = "01M26CD24KGX597H40KHE068A6";

/** The titles of the steps listed, in order, Places of the whole life included. */
const stepTitles = () =>
  stops().then(($s) => [...$s].map((el) => el.querySelector("[data-testid=map-follow-stop-title]")!.textContent));

/** Open the Character's page and press Show on map there. */
function followCharacter(title: string) {
  cy.openDoc(title);
  cy.get("[data-testid=character-show-on-map]").scrollIntoView().click();
  mapSettled();
}

describe("Map: following a Character", () => {
  beforeEach(() => cy.openApp());

  it("opens the panel from a Character's page on their birth, Events and death in date order, the undated last; no line", () => {
    followCharacter("Jesus");
    follow().should("be.visible").and("have.focus");
    cy.get("[data-testid=map-follow-title]").should("have.text", "Jesus");
    cy.get("[data-testid=map-follow-dates]").should("have.text", "2 BCE – 14 Nisan 33 CE");
    stepTitles().should("deep.equal", ["Bethlehem", "Egypt", "Jerusalem", "Emmaus"]);
    stops().eq(1).find("[data-testid=map-follow-tie]").should("have.text", "Flight into Egypt · c. 1 BCE");
    stops().each(($s, i) => expect($s).to.have.attr("data-n", String(i + 1)));
    // How they are at each, as written; the Event with no Date marked.
    stops().eq(0).find("[data-testid=map-follow-tie]").should("have.text", "Born here · 2 BCE");
    stops().eq(2).find("[data-testid=map-follow-tie]").then(($t) =>
      expect([...$t].map((el) => el.textContent)).to.deep.equal(["Death of Jesus · 14 Nisan 33 CE", "Died here · 14 Nisan 33 CE"]),
    );
    stops().eq(3).should("have.attr", "data-mark", "undated").find("[data-testid=map-follow-undated]").should("have.text", "Undated");
    stops().eq(3).find("[data-testid=map-follow-tie]").should("have.text", "Jesus on the road to Emmaus");
    cy.get("[data-testid=map-follow-undated]").should("have.length", 1);
    cy.get("[data-testid=map-follow-lifelong]").should("not.exist");
    // No line between their Places, and no distance claimed.
    cy.get("[data-testid=map] .map-route").should("not.exist");
    cy.get("[data-testid=map-follow-distance]").should("not.exist");
    cy.get(`[data-testid=map] [data-testid=map-pin][data-current=true]`).should("have.attr", "data-id", BETHLEHEM);
    cy.get("[data-testid=map-follow-previous]").should("not.exist");
    cy.get("[data-testid=map-follow-status]").should("have.text", "Place 1 of 4: Bethlehem");
    cy.get("[data-testid=map-follow-next]").click();
    cy.get("[data-testid=map-follow-status]").should("have.text", "Place 2 of 4: Egypt");
  });

  it("goes to the Place of each step, the Map on each", () => {
    followCharacter("Jesus");
    cy.get("[data-testid=map-follow-stop][data-n=3]").click();
    currentStop(3, JERUSALEM);
    mapSettled();
    centre().should(([lat, lon]) => {
      expect(lat).to.be.closeTo(31.78, 0.1);
      expect(lon).to.be.closeTo(35.22, 0.1);
    });
  });

  it("lists the Places of their whole life apart, marked, and only undated Events when that is all there is", () => {
    cy.restartEngine({
      "Characters/anna.md":
        '---\ntype: character\ntitle: "Anna"\nplaces: ["[[Jerusalem]]", "[[Bethlehem]]"]\n---\nA prophetess (Lu 2:36).\n',
      "Events/anna in the temple.md":
        '---\ntype: event\ntitle: "Anna in the temple"\nplace: "[[Jerusalem]]"\ncharacters: ["[[Anna]]"]\n---\n',
    });
    cy.openApp();
    followCharacter("Anna");
    cy.get("[data-testid=map-follow-dates]").should("not.exist");
    stepTitles().should("deep.equal", ["Jerusalem", "Jerusalem", "Bethlehem"]);
    stops().eq(0).should("have.attr", "data-mark", "undated");
    cy.get("[data-testid=map-follow-lifelong]").within(() => {
      cy.get("[data-testid=map-follow-lifelong-title]").should("have.text", "All their life");
      stops().should("have.length", 2).each(($s) => expect($s).to.have.attr("data-mark", "lifelong"));
    });
    // The Places of a whole life are stepped through too, after the rest.
    cy.get("[data-testid=map-follow-stop][data-n=3]").click();
    cy.get("[data-testid=map-follow-status]").should("have.text", "Place 3 of 3: Bethlehem");
    cy.get("[data-testid=map-follow-next]").should("not.exist");
  });

  it("has no Show on map for a Character with nothing to show", () => {
    cy.restartEngine({ "Characters/nobody.md": '---\ntype: character\ntitle: "Nobody"\n---\nNo Places at all.\n' });
    cy.openApp();
    cy.openDoc("Nobody");
    cy.get("[data-testid=hub-ties]").should("exist");
    cy.get("[data-testid=character-show-on-map]").should("not.exist");
    cy.openDoc("Jesus");
    cy.get("[data-testid=character-show-on-map]").should("exist");
  });

  it("shows their Places whatever the filters say; closing puts the filters back, the focus on the Map", () => {
    openMap();
    showOnly("Rome");
    cy.get(`[data-testid=map] [data-testid=map-pin][data-id=${BETHLEHEM}]`).should("not.exist");
    cy.openDoc("Jesus");
    cy.get("[data-testid=character-show-on-map]").scrollIntoView().click();
    mapSettled();
    titleFilter().should("contain", "Rome");
    for (const id of [BETHLEHEM, JERUSALEM]) cy.get(`[data-testid=map] [data-testid=map-pin][data-id=${id}]`).should("exist");
    cy.get("[data-testid=map-follow-close]").click();
    follow().should("not.exist");
    titleFilter().should("contain", "Rome");
    cy.get(`[data-testid=map] [data-testid=map-pin][data-id=${BETHLEHEM}]`).should("not.exist");
    cy.get("[data-testid=map] .maplibregl-canvas").should("have.focus");
  });

  it("opens the Character's page from Open their page", () => {
    followCharacter("Jesus");
    cy.get("[data-testid=map-follow-edit]").should("contain.text", "Open their page").click();
    cy.get("[data-testid=map]").should("not.exist");
    cy.get("[data-testid=character-show-on-map]").should("exist");
  });
});

describe("Map: what each Stop shows", () => {
  beforeEach(() => cy.openApp());

  it("shows the straight-line distance from the Stop before, in kilometres, and the climb or descent", () => {
    openMap();
    followJourney(PAUL);
    // The first Stop has no Stop before it.
    stopRow(1).find("[data-testid=map-follow-distance]").should("not.exist");
    stopRow(1).find("[data-testid=map-follow-climb]").should("not.exist");
    // Ephesus to Jerusalem: about 994 km in a straight line, up to Jerusalem's ~750 m.
    stopRow(5).find("[data-testid=map-follow-distance]").should("contain", "km").and("not.contain", "last Stop drawn");
    distance(5).should("be.within", 985, 1005);
    stopRow(5).find("[data-testid=map-follow-climb]").should("have.attr", "data-way", "climb").and("contain", "m");
    stopRow(5)
      .find("[data-testid=map-follow-climb]")
      .should(($c) => expect(Number($c.attr("data-metres"))).to.be.within(500, 900));
    // Jerusalem to Antioch: about 500 km, down.
    distance(6).should("be.within", 490, 510);
    stopRow(6).find("[data-testid=map-follow-climb]").should("have.attr", "data-way", "descent");
  });

  it("keeps a Stop with no position, says why, and counts the next from the last Stop drawn", () => {
    openMap();
    followJourney(PAUL);
    stopRow(2).find("[data-testid=map-follow-why]").should("have.attr", "data-status", "no_coords").and("not.be.empty");
    stopRow(2).find("[data-testid=map-follow-distance]").should("not.exist");
    // Corinth after Troas: from Antioch, about 1,194 km, and it says so.
    stopRow(3).find("[data-testid=map-follow-distance]").should("have.attr", "data-from", ANTIOCH).and("contain", "Antioch");
    distance(3).should("be.within", 1180, 1210);
    // Ephesus follows a drawn Stop: from Corinth, no word about it.
    stopRow(4).find("[data-testid=map-follow-distance]").should("not.have.attr", "data-from");
    distance(4).should("be.within", 380, 400);
  });

  it("lists the Events there in the Journey's Dates or naming its Characters, those naming them first", () => {
    openMap();
    followJourney(PAUL);
    // Paul in Corinth names Paul; Gallio names no one but falls in c. 49-52 CE.
    stopEvents(3).should("deep.equal", ["Paul in Corinth", "Gallio proconsul of Achaia"]);
    stopRow(3).find("[data-testid=map-follow-event]").first().should("have.attr", "data-names", "true");
    stopRow(3).find("[data-testid=map-follow-event]").last().should("have.attr", "data-names", "false");
    stopEvents(4).should("deep.equal", ["Paul in Ephesus"]);
    // Jerusalem's Events are of other years and name neither Paul nor Timothy.
    stopEvents(5).should("deep.equal", []);
  });

  it("skips no Event for a Period", () => {
    openMap();
    followJourney(PAUL);
    // David's years: the Journey and every Event at its Stops lie outside them.
    cy.get("[data-testid=period]").click();
    cy.get("[data-testid=period-from]").type("1100");
    cy.get("[data-testid=period-to]").type("1000");
    cy.closePopover();
    cy.get(`[data-testid=map] [data-testid=map-pin][data-id=${CORINTH}]`).should("exist");
    stopEvents(3).should("deep.equal", ["Paul in Corinth", "Gallio proconsul of Achaia"]);
    stopEvents(4).should("deep.equal", ["Paul in Ephesus"]);
  });

  it("counts in miles once Settings says so, and keeps the choice", () => {
    cy.runCommand("Go to Settings");
    cy.get("[data-testid=settings-distance-unit]").should("contain", "Kilometres").click();
    cy.get("[data-testid=settings-distance-unit-miles]").click();
    cy.get("[data-testid=settings-distance-unit]").should("contain", "Miles").and("have.focus");
    cy.bridge<{ distance_unit?: string }>("get_settings").its("distance_unit").should("equal", "miles");
    openMap();
    followJourney(PAUL);
    // Ephesus to Jerusalem: about 994 km, 618 miles.
    stopRow(5).find("[data-testid=map-follow-distance]").should("contain", "mi").and("not.contain", "km");
    distance(5).should("be.within", 610, 625);
  });
});

describe("Map: a Place's card", () => {
  beforeEach(() => cy.openApp());

  it("opens on a click with the Place's name, kind, Dates, height and Open Hub", () => {
    openMap();
    // A neighbour's pin may overlap at the fitted zoom, hence `force`.
    pin("Jerusalem").click({ force: true });
    cy.docByTitle("Jerusalem").then((p) => card().should("have.attr", "data-id", p.id));
    card().find("[data-testid=map-pin-card-title]").should("have.text", "Jerusalem");
    card().find("[data-testid=map-pin-card-kind]").should("have.text", "Settlement");
    // Jerusalem's `destroyed`, as written.
    card().find("[data-testid=map-pin-card-date]").should("contain", "607 BCE");
    // Read from the bundled heights: Jerusalem stands about 750 m up.
    card()
      .find("[data-testid=map-pin-card-height]")
      .invoke("text")
      .should("match", /^about 7[0-9]0 m above sea level$/);
    // Still on the Map.
    cy.get("[data-testid=map]").should("exist");
    card().find("[data-testid=map-pin-card-open]").should("contain", "Open Hub").click();
    cy.hubTitle("Jerusalem");
  });

  it("opens a region's card from its name, with no height", () => {
    openMap();
    cy.contains("[data-testid=map] [data-testid=map-pin]", "Egypt").find(".map-name").click({ force: true });
    cy.docByTitle("Egypt").then((p) => card().should("have.attr", "data-id", p.id));
    card().find("[data-testid=map-pin-card-kind]").should("have.text", "Region");
    card().find("[data-testid=map-pin-card-open]").should("exist");
    card().find("[data-testid=map-pin-card-height]").should("not.exist");
  });

  it("opens a region's card from the name of a region with a Border and no pin", () => {
    // Edom: a region with no coordinates, shown by its Border and its name.
    withEdom([[35.2, 30.9], [35.8, 30.9], [35.8, 30.2], [35.2, 30.2], [35.2, 30.9]]);
    openMap();
    cy.contains("[data-testid=map] [data-testid=map-border-label]", "Edom").find(".map-name").click({ force: true });
    cy.docByTitle("Edom").then((p) => card().should("have.attr", "data-id", p.id));
    card().find("[data-testid=map-pin-card-title]").should("have.text", "Edom");
    card().find("[data-testid=map-pin-card-height]").should("not.exist");
  });

  it("opens a region's card from a click inside its Border, and keeps it open", () => {
    // Drawn over the sea, wide enough to click beside its name.
    withEdom([[24, 34.5], [31, 34.5], [31, 32], [24, 32], [24, 34.5]]);
    openMap();
    cy.docByTitle("Edom").then((p) => {
      cy.get(`[data-testid=map] [data-testid=map-border][data-id="${p.id}"]`).then(($path) => {
        const path = $path[0];
        const doc = path.ownerDocument;
        const box = path.getBoundingClientRect();
        const marks = [...doc.querySelectorAll("[data-testid=map] .map-name, [data-testid=map] .map-pin")].map((m) =>
          m.getBoundingClientRect(),
        );
        const clear = (x: number, y: number) =>
          marks.every((r) => x < r.left - 10 || x > r.right + 10 || y < r.top - 10 || y > r.bottom + 10);
        for (let y = box.top + 5; y < box.bottom; y += 10)
          for (let x = box.left + 5; x < box.right; x += 10)
            if (clear(x, y) && doc.elementFromPoint(x, y) === path) return void cy.wrap(path).click(x - box.left, y - box.top);
        throw new Error("nowhere to click inside Edom's Border");
      });
      card().should("have.attr", "data-id", p.id);
      // The map's own click, which closes a card on empty land, leaves this one.
      cy.wait(500);
      card().should("have.attr", "data-id", p.id);
    });
  });

  it("opens the Hub on a double-click", () => {
    openMap();
    pin("Corinth").dblclick({ force: true });
    cy.hubTitle("Corinth");
    cy.get("[data-testid=hub-header]").should("contain", "Place");
  });

  it("opens with a Period set too, and lists the Characters there then", () => {
    openMap();
    cy.get("[data-testid=period]").click();
    cy.get("[data-testid=period-from]").type("1100");
    cy.get("[data-testid=period-to]").type("1000");
    cy.closePopover();
    pin("Jerusalem").click({ force: true });
    card().find("[data-testid=map-pin-card-title]").should("have.text", "Jerusalem");
    cy.docByTitle("David").then((david) =>
      card().find(`[data-testid=map-pin-card-character][data-id="${david.id}"]`).should("exist"),
    );
  });

  it("closes with ✕, the focus back on the pin", () => {
    openMap();
    pin("Jerusalem").click({ force: true });
    card().find("[data-testid=map-pin-card-close]").click();
    card().should("not.exist");
    marker("Jerusalem").should("have.focus");
  });

  it("closes with Escape, the focus back on the pin", () => {
    openMap();
    pin("Jerusalem").click({ force: true });
    card().find("[data-testid=map-pin-card-open]").focus().type("{esc}");
    card().should("not.exist");
    marker("Jerusalem").should("have.focus");
  });

  it("closes on a click on empty land, and another pin's click moves it there", () => {
    openMap();
    pin("Jerusalem").click({ force: true });
    card().should("exist");
    // Back out from Jerusalem, which its Cluster's click zoomed in on.
    showAll();
    pin("Rome").click({ force: true });
    cy.docByTitle("Rome").then((p) => card().should("have.attr", "data-id", p.id));
    clickEmptyLand();
    card().should("not.exist");
  });

  it("stays open, beside its pin, while the Map is zoomed and moved", () => {
    openMap();
    pin("Jerusalem").click({ force: true });
    card().should("exist");
    cy.get("[data-testid=map] .maplibregl-ctrl-zoom-in").click();
    mapSettled();
    // A key, on the focused Map: zoomed in on Jerusalem, Judah's Border lies over the canvas.
    cy.get("[data-testid=map] .maplibregl-canvas")
      .focus()
      .trigger("keydown", { key: "ArrowLeft", keyCode: 37, eventConstructor: "KeyboardEvent", force: true });
    mapSettled();
    card().should("exist");
    // It went with its pin: the pin lies within the card's width, below or above it.
    pin("Jerusalem").then(($p) => {
      const p = $p[0].getBoundingClientRect();
      card().should(($c) => {
        const c = $c[0].getBoundingClientRect();
        const x = (p.left + p.right) / 2;
        expect(x, "the pin within the card's width").to.be.within(c.left, c.right);
        expect(p.bottom <= c.top + 1 || p.top >= c.bottom - 1, "the card clear of the pin").to.equal(true);
      });
    });
  });

  it("closes when its Place is deleted", () => {
    openMap();
    pin("Corinth").click({ force: true });
    card().should("exist");
    cy.docByTitle("Corinth").then((p) => {
      cy.bridge("delete_document", { id: p.id });
      announce({ removed: [p.id] });
    });
    cy.contains("[data-testid=map] [data-testid=map-pin]", "Corinth").should("not.exist");
    card().should("not.exist");
  });

  it("closes when its Place loses its position", () => {
    openMap();
    pin("Corinth").click({ force: true });
    card().should("exist");
    cy.docByTitle("Corinth").then((p) =>
      cy.bridge<{ text: string }>("get_document", { id: p.id }).then(({ text }) => {
        cy.bridge("save_document", { id: p.id, text: text.replace(/^lat:.*\n/m, "").replace(/^lon:.*\n/m, "") });
        cy.bridge<{ summary: unknown }>("get_document", { id: p.id }).then(({ summary }) => announce({ changed: [summary] }));
      }),
    );
    cy.contains("[data-testid=map] [data-testid=map-pin]", "Corinth").should("not.exist");
    card().should("not.exist");
  });

  it("opens no card while a Border is being drawn", () => {
    cy.openDoc("Egypt");
    cy.hubTitle("Egypt");
    cy.get("[data-testid=hub-border-draw]").click();
    cy.get("[data-testid=border-toolbar]").should("be.visible");
    mapSettled();
    // No Show all under the Border's toolbar, which would cover it.
    cy.get("[data-testid=map-show-all]").should("not.exist");
    // Draw Border went to Egypt, so it is on screen: a region, clicked by its name.
    const egypt = () => cy.contains("[data-testid=map] [data-testid=map-pin]", "Egypt");
    egypt().click({ force: true });
    egypt().dblclick({ force: true });
    card().should("not.exist");
    cy.get("[data-testid=border-toolbar]").should("be.visible");
  });

  it("is reached with the keyboard: Enter on a pin opens it with the focus in it, Escape closes it", () => {
    openMap();
    marker("Corinth").focus().type("{enter}");
    cy.docByTitle("Corinth").then((p) => card().should("have.attr", "data-id", p.id));
    // The card itself holds the focus, so Tab goes on to Open Hub inside it.
    cy.focused().should("have.attr", "data-testid", "map-pin-card");
    cy.get("[data-testid=map-pin-card-open]").focus().should("have.focus");
    cy.focused().type("{esc}");
    card().should("not.exist");
    marker("Corinth").should("have.focus");
  });

  it("on a phone, Open Hub is not covered by the Map's panel", () => {
    cy.viewport(390, 700);
    cy.openApp();
    cy.get("[data-sidebar=trigger]").first().click();
    cy.get("[data-testid=nav-map]").click();
    cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
    mapFitted();
    pin("Jerusalem").click({ force: true });
    card().should("have.attr", "data-layout", "sheet");
    mapSettled();
    // The button ends the sheet's content. No `force` and no scrolling by the
    // click: it must reach the button where a finger finds it.
    card().find("[data-testid=map-pin-card-events]").should("exist");
    card().scrollTo("bottom");
    card().find("[data-testid=map-pin-card-open]").click("top", { scrollBehavior: false });
    cy.hubTitle("Jerusalem");
  });

  it("rings a region's name when the keyboard focuses it", () => {
    openMap();
    marker("Egypt").focus().should("have.focus").find(".map-name").should("not.have.css", "outline-style", "none");
  });

  for (const width of [390, 320]) {
    it(`is a sheet from the bottom on a ${width}px phone, at most half the screen, its pin above it`, () => {
      cy.viewport(width, 700);
      cy.openApp();
      cy.get("[data-sidebar=trigger]").first().click();
      cy.get("[data-testid=nav-map]").click();
      cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
      mapFitted();
      // Jerusalem lies low on the fitted Map: the sheet would cover it.
      pin("Jerusalem").click({ force: true });
      card().should("have.attr", "data-layout", "sheet");
      mapSettled();
      cy.get("[data-testid=map]").then(($m) => {
        const m = $m[0].getBoundingClientRect();
        card().should(($c) => {
          const c = $c[0].getBoundingClientRect();
          expect(c.bottom, "on the bottom edge").to.be.closeTo(m.bottom, 1);
          expect(c.left, "the whole width").to.be.closeTo(m.left, 1);
          expect(c.right).to.be.closeTo(m.right, 1);
          expect(c.height, "at most half the screen").to.be.at.most($c[0].ownerDocument.defaultView!.innerHeight / 2);
        });
        pin("Jerusalem").should(($p) => {
          const p = $p[0].getBoundingClientRect();
          const c = $p[0].ownerDocument.querySelector("[data-testid=map-pin-card]")!.getBoundingClientRect();
          expect(p.bottom, "above the sheet").to.be.lessThan(c.top);
          expect(p.top, "on the Map").to.be.greaterThan(m.top);
        });
      });
      // The panel's button behind the sheet (closed at first on a phone) is out of the tab order too.
      cy.get("[data-testid=map-panel-open]").should("not.be.visible");
      card().find("[data-testid=map-pin-card-close]").click();
      card().should("not.exist");
      cy.get("[data-testid=map-panel-open]").should("be.visible");
    });
  }

  it("turns into a sheet with no position of its own when the window narrows, and stands beside its pin again once it widens", () => {
    openMap();
    pin("Jerusalem").click({ force: true });
    card().should("have.attr", "data-layout", "card");
    card().should(($c) => expect($c[0].style.left, "placed beside its pin").not.to.equal(""));
    cy.viewport(390, 700);
    card().should("have.attr", "data-layout", "sheet");
    card().should(($c) => {
      const s = $c[0].style;
      expect([s.left, s.top, s.maxHeight], "no inline place nor height").to.deep.equal(["", "", ""]);
    });
    cy.viewport(1400, 900);
    card().should("have.attr", "data-layout", "card");
    pin("Jerusalem").should(($p) => {
      const p = $p[0].getBoundingClientRect();
      const box = $p[0].ownerDocument.querySelector<HTMLElement>("[data-testid=map-pin-card]")!;
      const c = box.getBoundingClientRect();
      expect(box.style.left, "placed again").not.to.equal("");
      // Above or below its pin, centred on it where the Map leaves room, as `cardPlace` puts it.
      expect(c.bottom <= p.top || c.top >= p.bottom, "beside its pin, never over it").to.equal(true);
      expect(Math.min(Math.abs(c.bottom - p.top), Math.abs(c.top - p.bottom)), "next to it").to.be.lessThan(60);
    });
  });
});

// What the card holds (#437): only what the Vault records, each part left out
// when it has nothing in it; a long part shows a few and "Show more"; every
// Event, Character and Journey named opens its page.
describe("Map: what a Place's card holds", () => {
  beforeEach(() => cy.openApp());

  const part = (name: string) => card().find(`[data-testid=map-pin-card-${name}]`);
  const titlesOf = (sel: string) =>
    card()
      .find(sel)
      .then(($rows) => [...$rows].map((r) => r.querySelector("button")!.textContent));

  it("lists Jerusalem's Events in date order, a few and Show more, and the card scrolls", () => {
    openMap();
    pin("Jerusalem").click({ force: true });
    // Its page has no prose: no first lines.
    card().find("[data-testid=map-pin-card-excerpt]").should("not.exist");
    titlesOf("[data-testid=map-pin-card-event]").should("deep.equal", [
      "David king over all Israel",
      "Solomon's temple built",
      "Destruction of Jerusalem by Babylon",
      "Return from exile",
      "Death of Jesus",
    ]);
    part("events").find("[data-testid=map-pin-card-event-when]").first().should("have.text", "1070 BCE");
    part("events").find("[data-testid=map-pin-card-event-when]").eq(1).should("have.text", "1034 BCE – 1027 BCE");
    // Every button is at least 24px tall, a finger's or a pointer's target.
    part("events").find("button").each(($b) => expect($b[0].getBoundingClientRect().height).to.be.at.least(24));
    part("events").find("[data-testid=map-pin-card-more]").should("have.text", "Show 2 more").click();
    part("events").find("[data-testid=map-pin-card-more]").should("not.exist");
    titlesOf("[data-testid=map-pin-card-event]").should("have.length", 7);
    // The focus on the first Event it showed, never on <body>.
    card().find("[data-testid=map-pin-card-event]").eq(5).find("button").should("have.focus").and("have.text", "Pentecost 33");
    // Longer than the Map leaves it: it scrolls.
    card().should(($c) => expect($c[0].scrollHeight).to.be.greaterThan($c[0].clientHeight));
  });

  it("lists every Character tied to it with how and when, without a Period", () => {
    openMap();
    pin("Jerusalem").click({ force: true });
    const ways = (title: string) =>
      cy.docByTitle(title).then((c) => card().find(`[data-testid=map-pin-card-character][data-id="${c.id}"] [data-testid=map-pin-card-tie]`));
    ways("Isaiah").should("have.length", 1).and("have.attr", "data-kind", "lived").and("have.text", "Lived here");
    ways("Jesus").first().should("have.attr", "data-kind", "died").and("have.text", "Died here · 14 Nisan 33 CE");
    cy.docByTitle("Death of Jesus").then((e) =>
      ways("Jesus").find(`[data-testid=map-pin-card-tie-event][data-id="${e.id}"]`).should("have.text", "Death of Jesus"),
    );
    // Brought there by an Event alone.
    ways("Solomon").should("have.attr", "data-kind", "event");
  });

  it("limits the Events and Characters to the Period's years", () => {
    openMap();
    cy.get("[data-testid=period]").click();
    cy.get("[data-testid=period-from]").type("1100");
    cy.get("[data-testid=period-to]").type("1000");
    cy.closePopover();
    pin("Jerusalem").click({ force: true });
    titlesOf("[data-testid=map-pin-card-event]").should("deep.equal", ["David king over all Israel", "Solomon's temple built"]);
    titlesOf("[data-testid=map-pin-card-character]").should("deep.equal", ["David", "Solomon"]);
  });

  it("counts the documents that mention it, names their Books and the Journeys that stop there", () => {
    openMap();
    pin("Jerusalem").click({ force: true });
    card().find("[data-testid=map-pin-card-mention-count]").invoke("text").should("match", /^Mentioned in \d+ documents$/);
    card().find("[data-testid=map-pin-card-book]").should("have.length.greaterThan", 0);
    titlesOf("[data-testid=map-pin-card-journey]").should("deep.equal", ["Paul's second missionary journey", "The Exodus route"]);
  });

  it("shows the first lines of the page, and leaves out the parts with nothing in them", () => {
    openMap();
    // A region, so its name opens it.
    cy.contains("[data-testid=map] [data-testid=map-pin]", "Patmos").find(".map-name").click({ force: true });
    card().find("[data-testid=map-pin-card-title]").should("have.text", "Patmos");
    card().find("[data-testid=map-pin-card-excerpt]").should("contain", "Island of John's exile");
    // No Journey stops there.
    card().find("[data-testid=map-pin-card-journeys]").should("not.exist");
  });

  it("never shows the previous Place's first lines on the next card", () => {
    openMap();
    cy.contains("[data-testid=map] [data-testid=map-pin]", "Patmos").find(".map-name").click({ force: true });
    card().find("[data-testid=map-pin-card-excerpt]").should("contain", "Island of John's exile");
    // Everything put into the page from now on, however briefly.
    const added: string[] = [];
    cy.document().then((doc) =>
      new doc.defaultView!.MutationObserver((records) => {
        for (const r of records) for (const n of r.addedNodes) added.push(n.textContent ?? "");
      }).observe(doc.body, { childList: true, subtree: true }),
    );
    pin("Jerusalem").click({ force: true });
    cy.docByTitle("Jerusalem").then((p) => card().should("have.attr", "data-id", p.id));
    part("events").should("exist");
    cy.wrap(added).should((texts) => expect(texts.join(" ")).not.to.contain("Island of John's exile"));
  });

  it("on a region's card, takes in the Places inside its Border", () => {
    openMap();
    cy.contains("[data-testid=map] [data-testid=map-pin]", "Judah").find(".map-name").click({ force: true });
    card().find("[data-testid=map-pin-card-title]").should("have.text", "Judah");
    // Isaiah names Jerusalem, inside Judah's Border.
    cy.docByTitle("Isaiah").then((c) =>
      card().find(`[data-testid=map-pin-card-character][data-id="${c.id}"] [data-testid=map-pin-card-tie]`).should("have.text", "Lived in Jerusalem"),
    );
    part("events").find("[data-testid=map-pin-card-event]").should("have.length.greaterThan", 0);
  });

  it("opens the page of an Event, a Character and a Journey named on it", () => {
    for (const [sel, title] of [
      ["map-pin-card-event", "Return from exile"],
      ["map-pin-card-character", "Isaiah"],
      ["map-pin-card-journey", "The Exodus route"],
    ]) {
      openMap();
      pin("Jerusalem").click({ force: true });
      card().find(`[data-testid=${sel}] button`).contains(title).click();
      card().should("not.exist");
      cy.hubTitle(title);
    }
  });
});

// An Event's mark (#438): in a Period, a click opens its Place's card with
// the Event highlighted and in view; a double-click, or the Event on the card,
// opens its page.
describe("Map: an Event's mark", () => {
  beforeEach(() => cy.openApp());

  /** Set the Period from `from` BCE to `to`, BCE unless `toCe`. */
  function setPeriod(from: string, to: string, toCe = false) {
    cy.get("[data-testid=period]").click();
    cy.get("[data-testid=period-from]").type(from);
    cy.get("[data-testid=period-to]").type(to);
    if (toCe) cy.get("[data-testid=period-to-era]").click().should("have.attr", "data-bce", "false");
    cy.closePopover();
    // The popover hands the focus back to its button on a later timer: wait
    // for it, else it can land after a mark's card took the focus.
    cy.get("[data-testid=period]").should("have.focus");
  }
  /** The mark of an Event of Jerusalem's, Jerusalem brought out of its Cluster first (PLAN §48). */
  const mark = (title: string) => {
    revealPin("Jerusalem");
    return cy.docByTitle(title).then((ev) => cy.get(`[data-testid=map] [data-testid=map-event][data-id="${ev.id}"]`));
  };
  const row = (title: string) =>
    cy.docByTitle(title).then((ev) => card().find(`[data-testid=map-pin-card-event][data-id="${ev.id}"]`));
  /** The row lies wholly inside the card's visible box. */
  const inView = ($row: JQuery<HTMLElement>) => {
    const r = $row[0].getBoundingClientRect();
    const c = $row[0].closest("[data-testid=map-pin-card]")!.getBoundingClientRect();
    expect(r.top, "below the card's top").to.be.at.least(c.top - 1);
    expect(r.bottom, "above the card's bottom").to.be.at.most(c.bottom + 1);
  };

  it("opens its Place's card on a click, the Event highlighted, and stays on the Map", () => {
    openMap();
    setPeriod("1100", "1000");
    mark("Solomon's temple built").click({ force: true });
    cy.docByTitle("Jerusalem").then((p) => card().should("have.attr", "data-id", p.id));
    row("Solomon's temple built").should("have.attr", "data-highlighted", "true").and(inView);
    row("David king over all Israel").should("not.have.attr", "data-highlighted");
    row("Solomon's temple built").find("button").should("have.attr", "aria-current", "true");
    row("David king over all Israel").find("button").should("not.have.attr", "aria-current");
    cy.get("[data-testid=map]").should("exist");
  });

  it("shows an Event behind Show more, scrolled into view", () => {
    cy.viewport(1000, 500);
    cy.openApp();
    openMap();
    // 1100 BCE to 40 CE: all seven of Jerusalem's Events but the last.
    setPeriod("1100", "40", true);
    mark("Pentecost 33").click({ force: true });
    row("Pentecost 33").should("have.attr", "data-highlighted", "true").and(inView);
    card().find("[data-testid=map-pin-card-events] [data-testid=map-pin-card-more]").should("not.exist");
    // The card scrolled itself, not the Map.
    card().should(($c) => expect($c[0].scrollTop).to.be.greaterThan(0));
  });

  it("moves the highlight to another Event's mark at the same Place", () => {
    openMap();
    setPeriod("1100", "1000");
    mark("Solomon's temple built").click({ force: true });
    mark("David king over all Israel").click({ force: true });
    row("David king over all Israel").should("have.attr", "data-highlighted", "true");
    row("Solomon's temple built").should("not.have.attr", "data-highlighted");
  });

  it("opens the Event's page on a double-click", () => {
    openMap();
    setPeriod("1100", "1000");
    mark("Solomon's temple built").dblclick({ force: true });
    card().should("not.exist");
    cy.hubTitle("Solomon's temple built");
  });

  it("leaves the whole stack of marks clear above its pin: a double-click on the higher one opens its page", () => {
    openMap();
    setPeriod("1100", "1000");
    // Opened from its Cluster's Event list, so the Map stays where it fits every Place.
    cy.docByTitle("Jerusalem").then((jer) => cy.get(`[data-testid=map] [data-testid=map-cluster-events][data-ids~="${jer.id}"]`).click({ force: true }));
    cy.docByTitle("Solomon's temple built").then((ev) => cy.get(`[data-testid=map-cluster-event][data-id="${ev.id}"]`).click());
    cy.docByTitle("Jerusalem").then((p) => card().should("have.attr", "data-id", p.id));
    mapSettled();
    cy.docByTitle("Solomon's temple built").then((temple) =>
      cy.docByTitle("David king over all Israel").then((david) => {
        cy.get(`[data-testid=map] [data-testid=map-event][data-place]`).then(($marks) => {
          const at = [temple.id, david.id].map((id) => $marks.toArray().find((m) => m.dataset.id === id)!);
          // The higher of Jerusalem's two marks, the second in its stack.
          const [higher] = at.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
          const title = higher.dataset.id === temple.id ? temple.title : david.title;
          pin("Jerusalem").should(($p) => {
            const c = $p[0].ownerDocument.querySelector("[data-testid=map-pin-card]")!.getBoundingClientRect();
            expect(c.bottom, "the card stands above its pin").to.be.at.most($p[0].getBoundingClientRect().top);
          });
          // No `force`: the mark must be the element under the pointer.
          cy.wrap(higher).dblclick();
          card().should("not.exist");
          cy.hubTitle(title);
        });
      }),
    );
  });

  it("opens the Event's page from its highlighted row", () => {
    openMap();
    setPeriod("1100", "1000");
    mark("Solomon's temple built").click({ force: true });
    row("Solomon's temple built").find("button").click();
    card().should("not.exist");
    cy.hubTitle("Solomon's temple built");
  });

  it("is reached with the keyboard: Enter opens the card with the focus in it, Escape goes back to the mark", () => {
    openMap();
    setPeriod("1100", "1000");
    mark("Solomon's temple built").parents(".maplibregl-marker").focus().type("{enter}");
    row("Solomon's temple built").should("have.attr", "data-highlighted", "true");
    cy.focused().should("have.attr", "data-testid", "map-pin-card");
    cy.focused().type("{esc}");
    card().should("not.exist");
    mark("Solomon's temple built").parents(".maplibregl-marker").should("have.focus");
  });
});

// A Cluster's colours and its Events (PLAN §48): it wears its Places'
// colours, and in a Period one mark stands for all their Events; a click
// lists them, each with its Place, and one chosen opens its Place's card with
// the Event highlighted, as its own mark does.
describe("Map: a Cluster's colours and Events", () => {
  beforeEach(() => cy.openApp());

  function setPeriod(from: string, to: string) {
    cy.get("[data-testid=period]").click();
    cy.get("[data-testid=period-from]").type(from);
    cy.get("[data-testid=period-to]").type(to);
    cy.closePopover();
    cy.get("[data-testid=period]").should("have.focus");
  }
  /** The one Event mark of the Cluster holding Jerusalem. */
  const clusterMark = () => cy.docByTitle("Jerusalem").then((jer) => cy.get(`[data-testid=map] [data-testid=map-cluster-events][data-ids~="${jer.id}"]`));
  const list = () => cy.get("[data-testid=map-cluster-list][data-list=events]");

  it("wears the colours of its Places: a city and a site split it", () => {
    openMap();
    cy.docByTitle("Jerusalem").then((jer) =>
      cy.get(`[data-testid=map] ${clusterSelector(jer.id)}`).should(($c) => {
        const colors = ($c.attr("data-colors") ?? "").split(" ");
        expect(colors, "one colour per kind, at most three").to.have.length.within(2, 3);
        expect(new Set(colors).size, "each once").to.equal(colors.length);
        expect($c.find(".map-pin-disc path").length, "drawn as wedges").to.equal(colors.length);
      }),
    );
  });

  it("has one Event mark in a Period, for every Event of its Places", () => {
    openMap();
    setPeriod("1100", "1000");
    cy.docByTitle("Jerusalem").then((jer) => {
      // Jerusalem's two, and those of its neighbours.
      clusterMark().should("have.length", 1).and(($m) => expect(Number($m.attr("data-count"))).to.be.at.least(2));
      // No Event of Jerusalem's has a mark of its own while it is in the Cluster.
      cy.get(`[data-testid=map] [data-testid=map-event][data-place="${jer.id}"]`).should("not.exist");
    });
  });

  it("lists its Events with their Places on a click; one chosen opens its Place's card, the Event highlighted", () => {
    openMap();
    setPeriod("1100", "1000");
    clusterMark().click({ force: true });
    list().should("be.visible");
    clusterMark().then(($m) => cy.get("[data-testid=map-cluster-event]").should("have.length", Number($m.attr("data-count"))));
    cy.get("[data-testid=map-cluster-event]").first().should("contain", "Jerusalem");
    cy.docByTitle("Solomon's temple built").then((ev) => {
      cy.get(`[data-testid=map-cluster-event][data-id="${ev.id}"]`).should("contain", "Solomon's temple built").click();
      list().should("not.exist");
      cy.docByTitle("Jerusalem").then((jer) => card().should("have.attr", "data-id", jer.id).and("have.focus"));
      card().find(`[data-testid=map-pin-card-event][data-id="${ev.id}"]`).should("have.attr", "data-highlighted", "true");
      // Its Place out of the Cluster, the Event has its own mark again.
      cy.get(`[data-testid=map] [data-testid=map-event][data-id="${ev.id}"]`).should("exist");
    });
  });

  it("is reached with the keyboard: Enter lists its Events, the focus on the first; Escape goes back to the mark", () => {
    openMap();
    setPeriod("1100", "1000");
    clusterMark().parents(".maplibregl-marker").focus().type("{enter}");
    cy.get("[data-testid=map-cluster-event]").first().should("have.focus");
    cy.focused().type("{esc}");
    list().should("not.exist");
    clusterMark().parents(".maplibregl-marker").should("have.focus");
  });

  it("closes its list with ✕, the focus back on the mark", () => {
    openMap();
    setPeriod("1100", "1000");
    clusterMark().parents(".maplibregl-marker").focus().type("{enter}");
    cy.get("[data-testid=map-cluster-list-close]").click();
    list().should("not.exist");
    clusterMark().parents(".maplibregl-marker").should("have.focus");
  });

  it("opens a neighbouring Cluster's Event list with a card open, though the card's Place then rejoins it and leads it", () => {
    // Zion, at Jerusalem's very spot, with an Event of its own in the Period.
    cy.restartEngine({
      "Places/zion.md": '---\ntype: place\ntitle: "Zion"\nkind: site\nlat: 31.7767\nlon: 35.2342\n---\n',
      "Events/ark to zion.md": '---\ntype: event\ntitle: "Ark brought to Zion"\nstart: "1003 BCE"\nplace: "[[Zion]]"\n---\n',
    });
    cy.openApp();
    openMap();
    setPeriod("1100", "1000");
    // Jerusalem's card, from its Cluster's Event list: the Map stays where it is.
    clusterMark().click({ force: true });
    cy.docByTitle("Solomon's temple built").then((ev) => cy.get(`[data-testid=map-cluster-event][data-id="${ev.id}"]`).click());
    cy.docByTitle("Jerusalem").then((jer) =>
      cy.docByTitle("Zion").then((zion) => {
        card().should("have.attr", "data-id", jer.id);
        mapSettled();
        // Out of the Cluster with its card open, Jerusalem no longer leads the one Zion is in.
        cy.get(`[data-testid=map] [data-testid=map-cluster-events][data-ids~="${zion.id}"]`)
          .should("not.have.attr", "data-id", jer.id)
          .parents(".maplibregl-marker")
          .focus()
          .type("{enter}");
        card().should("not.exist");
        list().should("be.visible");
        cy.focused().should("have.attr", "data-testid", "map-cluster-event");
        cy.docByTitle("Ark brought to Zion").then((ark) => cy.get(`[data-testid=map-cluster-event][data-id="${ark.id}"]`).should("exist"));
      }),
    );
  });
});

describe("Map: the view it opens on", () => {
  beforeEach(() => cy.openApp());

  const mapAt = (pane: number) => `[data-testid=pane][data-pane=${pane}] [data-testid=map]`;
  const mapIn = (pane: number) => cy.get(mapAt(pane));
  /** The view a Map shows, as `zoom@centre`. */
  const viewOf = (m: Cypress.Chainable<JQuery<HTMLElement>>) =>
    m.then(($m) => `${$m.attr("data-zoom")}@${$m.attr("data-center")}`);
  /** Zoom that Map in by its button, a whole level, and wait for it to rest there. */
  const zoomIn = (m: () => Cypress.Chainable<JQuery<HTMLElement>>) => {
    m()
      .invoke("attr", "data-zoom")
      .then((before) => {
        m().find(".maplibregl-ctrl-zoom-in").click({ force: true });
        m().should(($m) => {
          expect(Number($m.attr("data-zoom")), "a level closer").to.be.closeTo(Number(before) + 1, 0.01);
          expect($m.attr("data-moving"), "at rest").to.equal(undefined);
        });
      });
  };

  it("opens on Israel and the Jordan valley the first time, not on every Place", () => {
    cy.runCommand("Go to Map");
    mapSettled();
    cy.get("[data-testid=map]").should(($m) => {
      const [lat, lon] = $m.attr("data-center")!.split(",").map(Number);
      expect(lat, "between Dan and Eilat").to.be.within(29.4, 33.4);
      expect(lon, "between the coast and the far bank of the Jordan").to.be.within(34.2, 36.1);
    });
    // Alone or in a Cluster (PLAN §48).
    cy.docByTitle("Jerusalem").then((p) => cy.get(drawnSelector(p.id)).should("exist"));
    // Rome and Babylon are far off screen, so their pins are not drawn.
    cy.contains("[data-testid=map] [data-testid=map-pin]", "Rome").should("not.exist");
    cy.contains("[data-testid=map] [data-testid=map-pin]", "Babylon").should("not.exist");
  });

  it("Show all fits every Place shown", () => {
    cy.runCommand("Go to Map");
    mapSettled();
    cy.get("[data-testid=map]")
      .invoke("attr", "data-zoom")
      .then((before) => {
        cy.get("[data-testid=map-show-all]").should("contain", "Show all").click();
        mapSettled();
        cy.get("[data-testid=map]").should(($m) =>
          expect(Number($m.attr("data-zoom")), "pulled back to take them all in").to.be.lessThan(Number(before)),
        );
      });
    for (const title of ["Rome", "Babylon", "Jerusalem"])
      cy.docByTitle(title).then((p) => cy.get(drawnSelector(p.id)).should("exist"));
    cy.get("[data-testid=map-show-all]").should("have.focus");
  });

  it("comes back where it was left, after another page and after a reload", () => {
    cy.runCommand("Go to Map");
    mapSettled();
    zoomIn(() => cy.get("[data-testid=map]"));
    zoomIn(() => cy.get("[data-testid=map]"));
    viewOf(cy.get("[data-testid=map]")).then((left) => {
      cy.runCommand("Go to Timeline");
      cy.get("[data-testid=map]").should("not.exist");
      cy.runCommand("Go to Map");
      mapSettled();
      viewOf(cy.get("[data-testid=map]")).should("equal", left);
      cy.reload();
      cy.get("[data-testid=home-recent]").should("exist");
      cy.runCommand("Go to Map");
      mapSettled();
      viewOf(cy.get("[data-testid=map]")).should("equal", left);
    });
  });

  it("starts a second Pane from the kept view, which then moves on its own; the view left last is kept", () => {
    cy.runCommand("Go to Map");
    mapSettled();
    zoomIn(() => mapIn(0));
    viewOf(mapIn(0)).then((first) => {
      cy.runCommand("Open in other Pane");
      mapSettledAt(mapAt(1));
      mapSettledAt(mapAt(0));
      viewOf(mapIn(1)).should("equal", first);
      zoomIn(() => mapIn(1));
      viewOf(mapIn(1)).should("not.equal", first);
      // The first Pane stays where it was.
      viewOf(mapIn(0)).should("equal", first);
      viewOf(mapIn(1)).then((second) => {
        // The second Pane's view is the last one left: both Panes reopen on it.
        cy.reload();
        mapSettledAt(mapAt(0));
        mapSettledAt(mapAt(1));
        viewOf(mapIn(0)).should("equal", second);
        viewOf(mapIn(1)).should("equal", second);
      });
    });
  });
});

describe("Map: Show on map", () => {
  beforeEach(() => cy.openApp());

  /** The Map's centre once it rests, as [lat, lon], and its zoom. */
  const at = () =>
    cy.get("[data-testid=map]").then(($m) => {
      const [lat, lon] = $m.attr("data-center")!.split(",").map(Number);
      return { lat, lon, zoom: Number($m.attr("data-zoom")) };
    });
  /** Go to the Map from the page open now, by `testId`, and wait for it to rest where it went. */
  const showOnMap = (testId: string) => {
    cy.get(`[data-testid=${testId}]`).scrollIntoView().click();
    mapSettled();
  };

  it("from a Place's page goes to the Place, close enough to see around it, its card open; coming back shows it", () => {
    cy.openDoc("Rome");
    showOnMap("hub-map");
    at().should(({ lat, lon, zoom }) => {
      expect(lat, "Rome's latitude").to.be.closeTo(41.89, 0.05);
      expect(lon, "Rome's longitude").to.be.closeTo(12.49, 0.05);
      expect(zoom, "close, but not on the Place alone").to.be.within(6, 8.01);
    });
    card().should("have.attr", "data-id", "01M27ATE402F13A8JPJ0VHZCHA").and("have.focus");
    cy.get("[data-testid=map-pin-card-title]").should("have.text", "Rome");
    cy.get("[data-testid=map-pin-card-hidden]").should("not.exist");
    // Going there is the view left: the Map comes back to it, without the card.
    cy.get("[data-testid=map]").then(($m) => {
      const left = $m.attr("data-center");
      cy.runCommand("Go to Timeline");
      cy.get("[data-testid=map]").should("not.exist");
      cy.runCommand("Go to Map");
      mapSettled();
      cy.get("[data-testid=map]").should("have.attr", "data-center", left);
      card().should("not.exist");
    });
  });

  it("fits a region's Border, its card open", () => {
    cy.openDoc("Judah");
    showOnMap("hub-map");
    at().should(({ lat, lon, zoom }) => {
      // The middle of Judah's Border, 31.0 to 31.9 north, 34.7 to 35.55 east.
      expect(lat).to.be.closeTo(31.45, 0.05);
      expect(lon).to.be.closeTo(35.125, 0.05);
      expect(zoom, "the whole Border").to.be.within(6, 8.01);
    });
    cy.get("[data-testid=map-pin-card-title]").should("have.text", "Judah");
    card().should("have.focus");
  });

  it("shows a region with no Border with its surroundings, farther out than a Place", () => {
    cy.openDoc("Egypt");
    showOnMap("hub-map");
    at().should(({ lat, lon, zoom }) => {
      expect(lat).to.be.closeTo(30.13, 0.05);
      expect(lon).to.be.closeTo(31.31, 0.05);
      expect(zoom, "a region's width around its name").to.be.within(5, 7);
    });
    cy.get("[data-testid=map-pin-card-title]").should("have.text", "Egypt");
    card().should("have.focus");
    cy.contains("[data-testid=map] [data-testid=map-pin]", "Egypt").should("exist");
  });

  it("from an Event's page goes to its Place", () => {
    cy.openDoc("Paul in Rome");
    showOnMap("event-show-on-map");
    at().should(({ lat, lon }) => {
      expect(lat).to.be.closeTo(41.89, 0.05);
      expect(lon).to.be.closeTo(12.49, 0.05);
    });
    cy.get("[data-testid=map-pin-card-title]").should("have.text", "Rome");
    card().should("have.focus");
  });

  it("from an Event's page goes to a Place known only by its Border", () => {
    withEdom([[35.2, 30.9], [35.8, 30.9], [35.8, 30.2], [35.2, 30.2], [35.2, 30.9]], {
      "Events/march through edom.md": '---\ntype: event\ntitle: "March through Edom"\nplace: "[[Edom]]"\n---\n',
    });
    cy.openDoc("March through Edom");
    showOnMap("event-show-on-map");
    cy.get("[data-testid=map-pin-card-title]").should("have.text", "Edom");
    card().should("have.focus");
  });

  it("from the page of a region known only by its Border fits the Border, its card open", () => {
    withEdom([[35.2, 30.9], [35.8, 30.9], [35.8, 30.2], [35.2, 30.2], [35.2, 30.9]]);
    cy.openDoc("Edom");
    cy.get("[data-testid=hub-map]").should("not.exist");
    showOnMap("hub-border-show");
    at().should(({ lat, lon, zoom }) => {
      // The middle of Edom's Border, 30.2 to 30.9 north, 35.2 to 35.8 east.
      expect(lat).to.be.closeTo(30.55, 0.05);
      expect(lon).to.be.closeTo(35.5, 0.05);
      expect(zoom, "the whole Border").to.be.within(6, 9.01);
    });
    cy.get("[data-testid=map-pin-card-title]").should("have.text", "Edom");
    card().should("have.focus");
  });

  it("offers the Border's Show on map only where the page has no mini-map", () => {
    cy.openDoc("Judah");
    cy.get("[data-testid=hub-border]").should("exist");
    cy.get("[data-testid=hub-map]").should("exist");
    cy.get("[data-testid=hub-border-show]").should("not.exist");
  });

  it("offers no Show on map on an Event with no Place", () => {
    cy.openDoc("Creation of Adam");
    cy.get("[data-testid=hub-event-place]").should("exist");
    cy.get("[data-testid=event-show-on-map]").should("not.exist");
  });

  it("from a Journey's page turns its route on, fits all of it and follows it", () => {
    cy.openDoc("The Exodus route");
    showOnMap("journey-show-on-map");
    cy.get("[data-testid=map-follow]").should("have.focus");
    cy.get("[data-testid=map-follow-title]").should("have.text", "The Exodus route");
    cy.get("[data-testid=map] .map-route").should("have.attr", "data-id", "01M2A0J200000000000000000J2");
    // Every Stop on screen: off-screen pins are not drawn.
    for (const title of ["Egypt", "Mount Sinai", "Jerusalem"])
      cy.contains("[data-testid=map] [data-testid=map-pin]", title).should("exist");
    at().should(({ lat, lon }) => {
      // Between Egypt (30.1, 31.3) and Jerusalem (31.8, 35.2), Sinai to the south.
      expect(lat).to.be.within(28.5, 31.8);
      expect(lon).to.be.within(31.3, 35.2);
    });
    card().should("not.exist");
    // Closed, the Map is as it was before: the route was off.
    cy.get("[data-testid=map-follow-close]").click();
    cy.get("[data-testid=map] .map-route").should("not.exist");
  });

  it("shows a Place a filter hides while its card is open, says so, and leaves the filters as they were", () => {
    cy.runCommand("Go to Map");
    mapSettled();
    showOnly("Jerusalem");
    cy.openDoc("Rome");
    showOnMap("hub-map");
    card().should("have.focus");
    cy.contains("[data-testid=map] [data-testid=map-pin]", "Rome").should("exist");
    cy.get("[data-testid=map-pin-card-hidden]").should("be.visible").and("contain", "filter");
    titleFilter().should("contain", "Jerusalem");
    cy.get("[data-testid=map-pin-card-close]").click();
    card().should("not.exist");
    cy.contains("[data-testid=map] [data-testid=map-pin]", "Rome").should("not.exist");
    titleFilter().should("contain", "Jerusalem");
  });

  // Closed, a card Show on map opened leaves the focus on its pin or name while
  // that stays drawn, else on the Map: never on the page.
  const closings = {
    "✕": () => cy.get("[data-testid=map-pin-card-close]").click(),
    Escape: () => card().focus().type("{esc}"),
  };
  for (const [how, close] of Object.entries(closings)) {
    it(`closed with ${how}, a Place a filter hides leaves the focus on the Map`, () => {
      cy.runCommand("Go to Map");
      mapSettled();
      showOnly("Jerusalem");
      cy.openDoc("Rome");
      showOnMap("hub-map");
      card().should("have.focus");
      close();
      card().should("not.exist");
      cy.contains("[data-testid=map] [data-testid=map-pin]", "Rome").should("not.exist");
      cy.get("[data-testid=map] .maplibregl-canvas").should("have.focus");
    });

    it(`closed with ${how}, a region a filter hides leaves the focus on the Map`, () => {
      cy.runCommand("Go to Map");
      mapSettled();
      showOnly("Jerusalem");
      cy.openDoc("Judah");
      showOnMap("hub-map");
      card().should("have.focus");
      cy.get("[data-testid=map-pin-card-hidden]").should("be.visible");
      close();
      card().should("not.exist");
      cy.get("[data-testid=map] .maplibregl-canvas").should("have.focus");
    });

    it(`closed with ${how}, a region with a Border and no pin leaves the focus on the Map`, () => {
      withEdom([[35.2, 30.9], [35.8, 30.9], [35.8, 30.2], [35.2, 30.2], [35.2, 30.9]], {
        "Events/march through edom.md": '---\ntype: event\ntitle: "March through Edom"\nplace: "[[Edom]]"\n---\n',
      });
      cy.openDoc("March through Edom");
      showOnMap("event-show-on-map");
      cy.get("[data-testid=map-pin-card-title]").should("have.text", "Edom");
      card().should("have.focus");
      close();
      card().should("not.exist");
      cy.get("[data-testid=map] .maplibregl-canvas").should("have.focus");
    });

    it(`closed with ${how}, a Place the filters show gets the focus back on its pin`, () => {
      cy.openDoc("Rome");
      showOnMap("hub-map");
      card().should("have.focus");
      close();
      card().should("not.exist");
      marker("Rome").should("have.focus");
    });
  }

  it("Draw Border goes to the region, with no card", () => {
    cy.openDoc("Egypt");
    cy.get("[data-testid=hub-border-draw]").click();
    mapSettled();
    at().should(({ lat, lon }) => {
      expect(lat).to.be.closeTo(30.13, 0.05);
      expect(lon).to.be.closeTo(31.31, 0.05);
    });
    card().should("not.exist");
    cy.get("[data-testid=map] .maplibregl-canvas").should("have.focus");
  });
});

describe("Map: when a filter moves the view", () => {
  beforeEach(() => cy.openApp());

  /** The view the Map shows, as `zoom@centre`. */
  const view = () => cy.get("[data-testid=map]").then(($m) => `${$m.attr("data-zoom")}@${$m.attr("data-center")}`);
  const centre = ($m: JQuery<HTMLElement>) => $m.attr("data-center")!.split(",").map(Number);

  it("leaves the view alone while a match is on screen", () => {
    cy.runCommand("Go to Map");
    mapSettled();
    view().then((before) => {
      showOnly("Jerusalem");
      cy.contains("[data-testid=map] [data-testid=map-pin]", "Bethlehem").should("not.exist");
      cy.contains("[data-testid=map] [data-testid=map-pin]", "Jerusalem").should("exist");
      mapSettled();
      view().should("equal", before);
    });
  });

  it("moves to the matches when none is on screen", () => {
    cy.runCommand("Go to Map");
    mapSettled();
    showOnly("Rome");
    cy.contains("[data-testid=map] [data-testid=map-pin]", "Rome").should("exist");
    mapSettled();
    cy.get("[data-testid=map]").should(($m) => {
      const [lat, lon] = centre($m);
      expect(lat, "on Rome").to.be.closeTo(41.89, 0.5);
      expect(lon, "on Rome").to.be.closeTo(12.49, 0.5);
    });
  });

  it("stays where it is when nothing matches, and says so", () => {
    cy.runCommand("Go to Map");
    mapSettled();
    // Corinth, of the Places Exodus mentions: none. The view is taken once
    // the Book filter has had its say.
    cy.get("[data-testid=map-books]").click();
    cy.contains("[data-testid=map-filter-books] button", "Exodus").click();
    cy.closePopover();
    mapSettled();
    view().then((before) => {
      showOnly("corin");
      cy.get("[data-testid=map-empty]").should("be.visible");
      mapSettled();
      view().should("equal", before);
    });
  });

  it("stays still while the time slider is dragged, and moves once it is let go", () => {
    // Two Places of their own: one by Jerusalem, long before the other, near Rome.
    cy.restartEngine({
      "Places/zed south.md": '---\ntype: place\ntitle: "Zed South"\nkind: settlement\nlat: 31.75\nlon: 35.2\nstart: "3000 BCE"\nend: "2900 BCE"\n---\n',
      "Places/zed north.md": '---\ntype: place\ntitle: "Zed North"\nkind: settlement\nlat: 41.9\nlon: 12.5\nstart: "60 BCE"\nend: "96 CE"\n---\n',
    });
    cy.openApp();
    cy.runCommand("Go to Map");
    mapSettled();
    showOnly("Zed");
    cy.contains("[data-testid=map] [data-testid=map-pin]", "Zed South").should("exist");
    // The slider shows once Period is opened.
    cy.get("[data-testid=period]").click();
    cy.closePopover();
    mapSettled();
    view().then((before) => {
      cy.get("[data-testid=period-slider]").then(($track) => {
        const track = $track.find("[data-testid=period-slider-middle]").parent()[0].getBoundingClientRect();
        cy.get("[data-testid=period-slider-from]").then(($h) => {
          const r = $h[0].getBoundingClientRect();
          const x = r.left + r.width / 2;
          const y = r.top + r.height / 2;
          const to = (f: number) => x + track.width * f;
          cy.wrap($h)
            .trigger("pointerdown", { clientX: x, clientY: y, pointerId: 1, button: 0, force: true })
            .trigger("pointermove", { clientX: to(0.5), clientY: y, pointerId: 1, force: true })
            .trigger("pointermove", { clientX: to(0.98), clientY: y, pointerId: 1, force: true });
          // Held: Zed South has gone from the Period, Zed North is off screen, and the Map has not moved.
          cy.contains("[data-testid=map] [data-testid=map-pin]", "Zed South").should("not.exist");
          cy.get("[data-testid=map]").should("not.have.attr", "data-moving");
          view().should("equal", before);
          cy.wrap($h).trigger("pointerup", { clientX: to(0.98), clientY: y, pointerId: 1, force: true });
        });
      });
    });
    cy.contains("[data-testid=map] [data-testid=map-pin]", "Zed North").should("exist");
    mapSettled();
    cy.get("[data-testid=map]").should(($m) => {
      const [lat, lon] = centre($m);
      expect(lat, "on Zed North").to.be.closeTo(41.9, 0.5);
      expect(lon, "on Zed North").to.be.closeTo(12.5, 0.5);
    });
  });
});

describe("Map: Clusters", () => {
  beforeEach(() => cy.openApp());

  /** The Cluster holding `title`'s pin, its marker the keyboard reaches. */
  const clusterOf = (title: string) => cy.docByTitle(title).then((p) => cy.get(`[data-testid=map] ${clusterSelector(p.id)}`));
  const zoomOf = () => cy.get("[data-testid=map]").invoke("attr", "data-zoom").then(Number);
  /** Zion, a Place of the test's own at Jerusalem's very position: no zoom parts them. */
  const withZion = () => {
    cy.restartEngine({ "Places/zion.md": '---\ntype: place\ntitle: "Zion"\nkind: site\nlat: 31.7767\nlon: 35.2342\n---\nThe city of David.\n' });
    cy.openApp();
  };
  /** Two Places of the test's own on one spot in the desert, nothing near: no zoom parts them, so a click lists them at once. */
  const withTwins = () => {
    const twin = (n: string) => `---\ntype: place\ntitle: "Twin ${n}"\nkind: site\nlat: 29.0\nlon: 40.5\n---\n`;
    cy.restartEngine({ "Places/twin a.md": twin("A"), "Places/twin b.md": twin("B") });
    cy.openApp();
  };

  it("draws pins that would overlap as one, named after the most-mentioned with the count of the others", () => {
    openMap();
    cy.docByTitle("Jerusalem").then((jer) =>
      clusterOf("Gethsemane").should(($c) => {
        expect($c.attr("data-id"), "led by Jerusalem").to.equal(jer.id);
        const n = Number($c.attr("data-count"));
        expect(n).to.be.greaterThan(1);
        expect($c.find(".map-name").text()).to.equal(`Jerusalem +${n - 1}`);
        // Read out with every Place it stands for.
        const label = $c.closest(".maplibregl-marker").attr("aria-label")!;
        // It starts with what it shows, so speaking what is seen reaches it.
        expect(label.startsWith(`Jerusalem +${n - 1}: Jerusalem, `), label).to.equal(true);
        expect(label).to.contain("Gethsemane");
      }),
    );
    cy.docByTitle("Gethsemane").then((p) => cy.get(`[data-testid=map] [data-testid=map-pin][data-id="${p.id}"]`).should("not.exist"));
    // The legend still counts Gethsemane's kind, inside the Cluster.
    cy.get("[data-testid=map-legend-kind]").should("contain", "Site");
  });

  it("zooms on a click until its pins stand apart", () => {
    openMap();
    zoomOf().then((before) => {
      revealPin("Gethsemane");
      zoomOf().should("be.greaterThan", before);
    });
    pin("Jerusalem").should("exist");
    cy.docByTitle("Jerusalem").then((jer) =>
      cy.get("[data-testid=map]").should(($m) => expect(clusterHolding($m, jer.id), "Jerusalem alone").to.equal(undefined)),
    );
  });

  it("never groups the Stops of a Journey being drawn", () => {
    openMap();
    switchJourney("The Exodus route");
    cy.closePopover();
    pin("Jerusalem").parents("[data-testid=map-pin]").find("[data-testid=map-stop-number]").should("exist");
    cy.docByTitle("Jerusalem").then((jer) =>
      cy.get("[data-testid=map]").should(($m) => expect(clusterHolding($m, jer.id), "Jerusalem alone").to.equal(undefined)),
    );
    // Its neighbours still group, under another name.
    clusterOf("Gethsemane").should("not.have.attr", "data-id", "");
  });

  it("zooms first while some of its pins can part, then lists the ones on one spot; one chosen opens its card, out of the Cluster", () => {
    withZion();
    openMap();
    cy.docByTitle("Jerusalem").then((jer) =>
      cy.docByTitle("Zion").then((zion) => {
        clusterOf("Zion").should(($c) => expect(Number($c.attr("data-count")), "Zion among Jerusalem's neighbours").to.be.greaterThan(2));
        zoomOf().then((before) => {
          clusterOf("Zion").find(".map-pin").click({ force: true });
          // Its neighbours can part, Zion on Jerusalem cannot: the Map zooms, no list.
          cy.get("[data-testid=map]").should(($m) => expect(Number($m.attr("data-zoom"))).to.be.greaterThan(before));
          cy.get("[data-testid=map-cluster-list]").should("not.exist");
        });
        // Again while some still can, until only the two no zoom parts are left, and listed.
        openClusterList("Zion");
        clusterOf("Zion").should(($c) => expect($c.attr("data-ids")!.split(" ").sort()).to.deep.equal([jer.id, zion.id].sort()));
        cy.get("[data-testid=map-cluster-item]").should("have.length", 2).first().should("contain", "Jerusalem");
        cy.get(`[data-testid=map-cluster-item][data-id="${zion.id}"]`).should("contain", "Site").click();
        cy.get("[data-testid=map-cluster-list]").should("not.exist");
        card().should("have.attr", "data-id", zion.id).and("have.focus");
        // The open card's Place stands alone, its card beside it.
        cy.get(`[data-testid=map] [data-testid=map-pin][data-id="${zion.id}"]`).should("exist");
        cy.get("[data-testid=map]").should(($m) => expect(clusterHolding($m, zion.id)).to.equal(undefined));
      }),
    );
  });

  it("closes its list with ✕ and on empty land", () => {
    withTwins();
    openMap();
    openClusterList("Twin A");
    cy.get("[data-testid=map-cluster-list-close]").click();
    cy.get("[data-testid=map-cluster-list]").should("not.exist");
    openClusterList("Twin A");
    cy.get("[data-testid=map-cluster-list]").should("be.visible");
    clickEmptyLand();
    cy.get("[data-testid=map-cluster-list]").should("not.exist");
  });

  it("opens a neighbouring Cluster's list with a card open, though the card's Place then rejoins it and leads it", () => {
    const zion = (n: string) => `---\ntype: place\ntitle: "${n}"\nkind: site\nlat: 31.7767\nlon: 35.2342\n---\n`;
    cy.restartEngine({ "Places/zion.md": zion("Zion"), "Places/zion 2.md": zion("Zion 2") });
    cy.openApp();
    openMap();
    // Down to the three on Jerusalem's spot; Jerusalem's card from their list.
    openClusterList("Zion");
    cy.docByTitle("Jerusalem").then((jer) =>
      cy.docByTitle("Zion").then((z) => {
        cy.get(`[data-testid=map-cluster-item][data-id="${jer.id}"]`).click();
        card().should("have.attr", "data-id", jer.id);
        mapSettled();
        // Zion now leads the two left; Enter lists them, the card closes and Jerusalem rejoins, leading.
        clusterOf("Zion").should("have.attr", "data-id", z.id).closest(".maplibregl-marker").focus().type("{enter}");
        card().should("not.exist");
        cy.get("[data-testid=map-cluster-list]").should("be.visible");
        cy.get("[data-testid=map-cluster-item]").should("have.length", 3);
        cy.focused().should("have.attr", "data-testid", "map-cluster-item");
      }),
    );
  });

  it("is reached with the keyboard: Enter zooms, the focus on the Place leading it", () => {
    openMap();
    cy.docByTitle("Jerusalem").then((jer) => {
      clusterOf("Gethsemane").closest(".maplibregl-marker").focus().should("have.attr", "role", "button");
      zoomOf().then((before) => {
        cy.focused().type("{enter}");
        cy.get("[data-testid=map]").should(($m) => expect(Number($m.attr("data-zoom"))).to.be.greaterThan(before));
      });
      mapSettled();
      // On the pin of Jerusalem, or on the smaller Cluster it still leads.
      cy.focused().should("have.class", "maplibregl-marker").find(`[data-id="${jer.id}"]`).should("exist");
    });
  });

  it("opens its list from the keyboard, the focus on its first Place; Escape goes back to the Cluster", () => {
    withTwins();
    openMap();
    zoomOf().then((before) => {
      clusterOf("Twin A").closest(".maplibregl-marker").focus().type("{enter}");
      // No zoom could part them: the view stays.
      cy.get("[data-testid=map-cluster-list]").should("be.visible");
      zoomOf().should("equal", before);
    });
    cy.get("[data-testid=map-cluster-item]").first().should("have.focus");
    cy.focused().type("{esc}");
    cy.get("[data-testid=map-cluster-list]").should("not.exist");
    cy.docByTitle("Twin A").then((p) => cy.focused().find(clusterSelector(p.id)).should("exist"));
  });

  it("closing its list on its own, with the focus in it, gives the focus to the mark now holding its lead", () => {
    withTwins();
    openMap();
    clusterOf("Twin A").closest(".maplibregl-marker").focus().type("{enter}");
    cy.get("[data-testid=map-cluster-item]").first().should("have.focus");
    // Twin B goes: Twin A stands alone, and the list goes with its Cluster.
    cy.docByTitle("Twin B").then((b) => {
      cy.bridge("delete_document", { id: b.id });
      announce({ removed: [b.id] });
    });
    cy.get("[data-testid=map-cluster-list]").should("not.exist");
    // One retried check, read afresh: the pins are redrawn after the list goes,
    // so the mark focused at first can be replaced by Twin A's own.
    cy.docByTitle("Twin A").then((a) =>
      cy.document().should((doc) => {
        const focused = doc.activeElement!;
        expect(focused.classList.contains("maplibregl-marker"), "the focus is on a mark").to.equal(true);
        expect(focused.querySelector(`[data-testid=map-pin][data-id="${a.id}"]`), "Twin A's pin").to.not.equal(null);
      }),
    );
  });

  it("is a sheet from the bottom on a phone, and its list scrolls", () => {
    cy.viewport(390, 700);
    cy.restartEngine(
      Object.fromEntries(
        Array.from({ length: 14 }, (_, i) => [
          `Places/zion ${i}.md`,
          `---\ntype: place\ntitle: "Zion ${i}"\nkind: site\nlat: 31.7767\nlon: 35.2342\n---\n`,
        ]),
      ),
    );
    cy.openApp();
    cy.runCommand("Go to Map");
    mapSettled();
    openClusterList("Zion 3");
    cy.get("[data-testid=map-cluster-list]")
      .should("have.attr", "data-layout", "sheet")
      .and(($l) => expect($l[0].scrollHeight, "taller than its box").to.be.greaterThan($l[0].clientHeight));
  });
});

// A Place whose main site is uncertain (ADR 0033, #417): its pin has a dashed
// outline, never another colour (PLAN §27.1); its card says how sure, in its
// page's words; the legend explains the dashed pin while one is drawn.
describe("Map: a Place whose site is uncertain", () => {
  beforeEach(() => cy.openApp());

  /** The pin's `data-outline` and its paint, as drawn. */
  const outline = (title: string) => pin(title).parents("[data-testid=map-pin]");

  it("draws a dashed pin under every Colour by rule and map type, and others as before", () => {
    openMap();
    // Mount Sinai's site is uncertain, says the list; Jerusalem's is well established.
    outline("Mount Sinai").should("have.attr", "data-outline", "dashed").find(".map-pin-doubt").should("exist");
    outline("Mount Sinai").should("have.attr", "data-colors", "--c-kind-mountain");
    outline("Jerusalem").should("have.attr", "data-outline", "solid").find(".map-pin-doubt").should("not.exist");
    // Out of its Cluster, Jerusalem is seen close up: back to every Place.
    showAll();
    // Colour by is in the Map's panel, open at first on a computer (#435).
    for (const rule of ["none", "book", "tag"]) {
      cy.get("[data-testid=map-panel]").find(`[data-testid=map-color-by-${rule}]`).click();
      if (rule === "book") cy.get("[data-testid=map-panel] [data-testid=map-color-values] button").contains("Exodus").click();
      outline("Mount Sinai").should("have.attr", "data-outline", "dashed").find(".map-pin-doubt").should("be.visible");
    }
    cy.get("[data-testid=map-type] [data-state=off]").click();
    mapSettled();
    outline("Mount Sinai").should("have.attr", "data-outline", "dashed").find(".map-pin-doubt").should("be.visible");
  });

  it("says on its card how sure the site is, in its page's words; a settled site's card says nothing", () => {
    openMap();
    pin("Mount Sinai").click({ force: true });
    card()
      .find("[data-testid=map-pin-card-certainty]")
      .should("have.attr", "data-level", "uncertain")
      .and("have.text", "How sure the main site is: Uncertain, says the list of Bible places");
    cy.get("[data-testid=map-pin-card-close]").click();
    pin("Jerusalem").click({ force: true });
    card().find("[data-testid=map-pin-card-title]").should("have.text", "Jerusalem");
    card().find("[data-testid=map-pin-card-certainty]").should("not.exist");
  });

  it("explains the dashed pin in the legend only while one is on the Map", () => {
    openMap();
    cy.get("[data-testid=map-legend-uncertain]").should("be.visible");
    // The search narrows the Map only through "Show only matches for '…'" (#534).
    showOnly("Jerusalem");
    cy.get("[data-testid=map-legend-uncertain]").should("not.exist");
    showOnly("Sinai");
    titleFilter().should("contain", "Sinai");
    cy.get("[data-testid=map-legend-uncertain]").should("be.visible");
  });

  it("is a Stop of a Journey at its main site, still dashed", () => {
    openMap();
    switchJourney("The Exodus route");
    cy.closePopover();
    // The route's Stop is numbered on its one pin, at the Place's position: its main site.
    outline("Mount Sinai").should("have.attr", "data-outline", "dashed").find("[data-testid=map-stop-number]").should("exist");
  });
});

// A Place's other possible sites (ADR 0033, #417): while its card is open they
// show as small hollow marks with their names, those its page lists outside
// Show more. They are never Places: no Cluster, filter or legend kind counts
// them, and nothing is written from the Map.
describe("Map: an uncertain Place's possible sites", () => {
  beforeEach(() => cy.openApp());

  /** The demo Vault with Emmaus's own sites (`possible_sites`) these, the app opened on it. */
  const withEmmausSites = (own: string[]) => {
    cy.restartEngine({
      "Places/emmaus.md":
        '---\nid: 01M2B7Q4J3EM8X5T2V9KD7GNAC\ntype: place\ntitle: "Emmaus"\nkind: settlement\nlat: 31.7929\nlon: 35.1642\n' +
        `modern_name: "Qalunya"\nbible_place: ae7274b\npossible_sites: ${JSON.stringify(own)}\n---\nA test copy.\n`,
    });
    cy.openApp();
  };

  const marks = () => cy.get("[data-testid=map] [data-testid=map-site]");
  /** The names of the marks on screen; one just past the edge is drawn too, and counted off screen. */
  const markNames = () =>
    cy.get("[data-testid=map]").then(($m) => {
      const box = $m[0].getBoundingClientRect();
      return [...$m[0].querySelectorAll<HTMLElement>("[data-testid=map-site]")]
        .filter((el) => {
          const r = el.querySelector(".map-site-ring")!.getBoundingClientRect();
          const x = r.left + r.width / 2;
          const y = r.top + r.height / 2;
          return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
        })
        .map((el) => el.dataset.name ?? "")
        .sort();
    });
  /**
   * Wait until the open card has counted its Place's sites off screen for the
   * view the Map rests on: the marks are drawn before the card's count shows.
   */
  const sitesCounted = (title: string) =>
    cy.docByTitle(title).then((p) =>
      cy.get("[data-testid=map]").should(($m) =>
        expect($m.attr("data-sites-counted"), "sites counted for this view").to.equal(`${p.id} ${$m.attr("data-zoom")} ${$m.attr("data-center")}`),
      ),
    );
  const emmausFile = () => cy.docByTitle("Emmaus").then((d) => cy.bridge<{ text: string }>("get_document", { id: d.id }).its("text"));

  it("draws the sites its page shows beside the main one, only while its card is open", () => {
    openMap();
    pin("Emmaus").click({ force: true });
    card().find("[data-testid=map-pin-card-title]").should("have.text", "Emmaus");
    mapSettled();
    sitesCounted("Emmaus");
    marks().should("have.length.at.least", 1);
    // Off screen or drawn, together they are the page's sites outside Show more.
    markNames().then((drawn) => {
      cy.get("[data-testid=map-pin-card]").then(($c) => {
        const away = Number($c[0].querySelector<HTMLElement>("[data-testid=map-pin-card-sites-away]")?.dataset.count ?? 0);
        cy.wrap({ drawn, away }).as("map");
      });
    });
    // Hollow, named, and never a Place's pin.
    marks().first().find(".map-site-ring").should("be.visible");
    // Small to see, 24px at least to click (WCAG 2.5.8).
    marks()
      .first()
      .find(".map-site-ring")
      .should(($r) => {
        const hit = getComputedStyle($r[0], "::before");
        expect(parseFloat(hit.width), "hit width").to.be.at.least(24);
        expect(parseFloat(hit.height), "hit height").to.be.at.least(24);
      });
    marks().first().find(".map-name").invoke("text").should("not.be.empty");
    cy.get("[data-testid=map] [data-testid=map-pin] [data-testid=map-site]").should("not.exist");
    cy.get("[data-testid=map-pin-card-close]").click();
    marks().should("not.exist");
    // The page lists the same, the main one aside, outside Show more.
    cy.get("@map").then((m) => {
      const { drawn, away } = m as unknown as { drawn: string[]; away: number };
      cy.openDoc("Emmaus");
      cy.hubTitle("Emmaus");
      cy.get("[data-testid=possible-site]:not([data-main]) [data-testid=possible-site-name]").should(($n) => {
        const listed = [...$n].map((n) => n.textContent ?? "").sort();
        expect(listed.length, "drawn and off screen").to.equal(drawn.length + away);
        for (const d of drawn) expect(listed).to.include(d);
      });
    });
  });

  it("names a site clicked and offers its Place's page; nothing is written", () => {
    openMap();
    emmausFile().as("before");
    pin("Emmaus").click({ force: true });
    mapSettled();
    marks().first().then(($m) => {
      const name = $m[0].dataset.name!;
      cy.wrap($m).find(".map-site-ring").click({ force: true });
      card().find("[data-testid=map-pin-card-site]").should("contain", name);
    });
    // The click kept the card open, on the same Place.
    card().find("[data-testid=map-pin-card-title]").should("have.text", "Emmaus");
    cy.get("@before").then((before) => emmausFile().should("equal", before));
    card().find("[data-testid=map-pin-card-site-open]").click();
    cy.hubTitle("Emmaus");
  });

  it("takes the focus to Open page when a site is chosen from the keyboard", () => {
    openMap();
    pin("Emmaus").click({ force: true });
    mapSettled();
    marks().first().then(($m) => {
      const name = $m[0].dataset.name!;
      cy.wrap($m).closest(".maplibregl-marker").focus().type("{enter}");
      card().find("[data-testid=map-pin-card-site-open]").should("have.focus");
      // The button says which site it is for: described by the sentence naming it.
      card()
        .find("[data-testid=map-pin-card-site-open]")
        .invoke("attr", "aria-describedby")
        .then((said) => cy.get(`[id="${said}"]`).should("contain", name));
    });
  });

  it("forgets the site chosen once the card closes: reopened, the card names none and keeps the focus", () => {
    openMap();
    pin("Emmaus").click({ force: true });
    mapSettled();
    marks().first().closest(".maplibregl-marker").focus().type("{enter}");
    card().find("[data-testid=map-pin-card-site]").should("exist");
    card().find("[data-testid=map-pin-card-close]").click();
    card().should("not.exist");
    marker("Emmaus").should("have.focus").type("{enter}");
    card().find("[data-testid=map-pin-card-title]").should("have.text", "Emmaus");
    mapSettled();
    sitesCounted("Emmaus");
    card().find("[data-testid=map-pin-card-site]").should("not.exist");
    cy.focused().should("have.attr", "data-testid", "map-pin-card");
  });

  it("never counts its sites as Places: no Cluster, filter or legend kind changes", () => {
    openMap();
    pin("Emmaus");
    mapSettled();
    drawnIds().as("ids");
    cy.get("[data-testid=map-legend-kind]").then(($k) => cy.wrap([...$k].map((k) => k.textContent)).as("kinds"));
    pin("Emmaus").click({ force: true });
    mapSettled();
    marks().should("have.length.at.least", 1);
    cy.get("@ids").then((ids) => drawnIds().should("deep.equal", ids));
    cy.get("@kinds").then((kinds) =>
      cy.get("[data-testid=map-legend-kind]").should(($k) => expect([...$k].map((k) => k.textContent)).to.deep.equal(kinds)),
    );
    // A filter that hides other Places leaves the open card's sites.
    cy.get("[data-testid=map-search]").type("Emmaus");
    marks().should("have.length.at.least", 1);
  });

  it("draws nothing for a settled Place", () => {
    openMap();
    pin("Jerusalem").click({ force: true });
    card().find("[data-testid=map-pin-card-title]").should("have.text", "Jerusalem");
    mapSettled();
    sitesCounted("Jerusalem");
    marks().should("not.exist");
    card().find("[data-testid=map-pin-card-sites-away]").should("not.exist");
  });

  it("keeps every mark of many sites in one spot, and hides the names that collide", () => {
    withEmmausSites(["Spot A (31.785, 35.175)", "Spot B (31.7851, 35.1751)", "Spot C (31.7852, 35.175)"]);
    openMap();
    pin("Emmaus").click({ force: true });
    mapSettled();
    for (const name of ["Spot A", "Spot B", "Spot C"]) cy.get(`[data-testid=map] [data-testid=map-site][data-name='${name}']`).should("exist");
    cy.get("[data-testid=map] [data-testid=map-site]").should(($s) => {
      const spots = [...$s].filter((el) => el.dataset.name?.startsWith("Spot"));
      const hidden = spots.filter((el) => el.querySelector(".map-name")!.classList.contains("is-hidden"));
      expect(hidden.length, "names hidden where they collide").to.be.at.least(2);
    });
  });

  it("says how many sites are off screen, and does not move the Map", () => {
    // A site of the user's own far to the east, off any view of Judea.
    withEmmausSites(["Far east (31.8, 44)"]);
    openMap();
    pin("Emmaus");
    mapSettled();
    cy.get("[data-testid=map]").invoke("attr", "data-center").as("center");
    pin("Emmaus").click({ force: true });
    card()
      .find("[data-testid=map-pin-card-sites-away]")
      .should("have.attr", "data-count")
      .and("not.equal", "0");
    card().find("[data-testid=map-pin-card-sites-away]").invoke("text").should("match", /off screen/);
    cy.get("[data-testid=map] [data-testid=map-site][data-name='Far east']").should("not.exist");
    mapSettled();
    cy.get("@center").then((c) => cy.get("[data-testid=map]").should("have.attr", "data-center", c));
  });
});
