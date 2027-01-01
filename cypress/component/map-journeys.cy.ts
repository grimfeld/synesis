// The Map's Journeys: the list that draws them (several at once), and following
// one from Stop to Stop in its panel (spec #544), a sheet on a phone.
import { mapFitted, mapSettled } from "../support/map";
import {
  ANTIOCH,
  centre,
  CORINTH,
  currentStop,
  follow,
  followJourney,
  JERUSALEM,
  openMap,
  PAUL,
  stops,
  switchJourney,
} from "../support/mapPage";

const EXODUS = "01M2A0J200000000000000000J2";
const EPHESUS = "01M26CD2736H862WZ9BH6GRK58";

/** The Display panel, or on a phone, where it starts closed, the button that opens it. */
const DISPLAY = "[data-testid=map-panel], [data-testid=map-panel-open]";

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
