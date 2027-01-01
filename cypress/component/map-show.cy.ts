// Show on map: from the page of a Place, a region, an Event or a Journey to the
// Map, its card open or its route followed, and where the focus goes after.
import { mapSettled } from "../support/map";
import { card, marker, showOnly, titleFilter, withEdom } from "../support/mapPage";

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
