// The Map view (PLAN §19): today's baseline — every Place with coordinates
// plots, and a marker opens its Hub. Tiles are unreliable offline, so the view
// is asserted through the `data-zoom` / `data-center` hooks MapView exposes.
import { drawnIds, drawnSelector, mapFitted, mapSettled, revealPin, showAll, withoutWebGL2 } from "../support/map";
import { emptyLand, lngLatAt, rightClickMap } from "../support/mapPoint";
import { until } from "../support/until";
import { vaultFile } from "../support/vault";

describe("Map", () => {
  // Map filters and Colour by are this Device's real settings, kept across
  // runs: start each test from none, and put the user's back afterwards.
  let saved = { books: [] as number[], mentionedOnly: false, colorBy: "kind" };
  before(() => {
    cy.bridge<{ map_books?: number[]; map_mentioned_only?: boolean; map_color_by?: string }>("get_settings").then((s) => {
      saved = { books: s.map_books ?? [], mentionedOnly: s.map_mentioned_only ?? false, colorBy: s.map_color_by ?? "kind" };
    });
  });
  after(() => cy.bridge("set_map_filters", saved));
  beforeEach(() => {
    cy.bridge("set_map_filters", { books: [], mentionedOnly: false, colorBy: "kind" });
    // The map type is a Device setting too; the support hooks put the user's back.
    cy.bridge("set_map_type", { mapType: "atlas" });
    cy.openApp();
  });

  /** Go to the Map and Show all: it first opens on Israel and the Jordan valley. */
  const goToMap = () => {
    cy.runCommand("Go to Map");
    showAll();
  };
  /** The view the Map shows, as `zoom@centre`. */
  const view = () => cy.get("[data-testid=map]").then(($m) => `${$m.attr("data-zoom")}@${$m.attr("data-center")}`);

  it("plots every Place that has coordinates", () => {
    goToMap();
    cy.get("[data-testid=map]").should("exist");
    // The demo vault's Places all carry looked-up coordinates (PLAN §14 step 5).
    cy.query<{ id: string; title: string }[]>({ kind: "places" }).then((places) => {
      expect(places.length, "Places with coordinates").to.be.greaterThan(0);
      // Each one alone, or in the Cluster its pin would overlap (PLAN §48).
      drawnIds().should("deep.equal", places.map((p) => p.id).sort());
      // Each pin and Cluster is labelled (some hidden by collisions, §27.10).
      cy.get("[data-testid=map] [data-testid=map-pin], [data-testid=map] [data-testid=map-cluster]").then(($marks) =>
        cy.get("[data-testid=map] .map-name").should("have.length", $marks.length),
      );
    });
  });

  it("comes back on the view it was left on, after another page and after a reload", () => {
    cy.runCommand("Go to Map");
    // The first time: Israel and the Jordan valley, not every Place.
    mapSettled();
    cy.get("[data-testid=map]").should(($m) => {
      const [lat, lon] = $m.attr("data-center")!.split(",").map(Number);
      expect(lat, "between Dan and Eilat").to.be.within(29.4, 33.4);
      expect(lon, "between the coast and the far bank of the Jordan").to.be.within(34.2, 36.1);
    });
    cy.contains("[data-testid=map] [data-testid=map-pin]", "Rome").should("not.exist");
    // Show all takes in Rome to Babylon; the reader then zooms in a level.
    mapFitted();
    cy.get("[data-testid=map] .maplibregl-ctrl-zoom-in").click({ force: true });
    mapSettled();
    view().then((left) => {
      cy.openDoc("Corinth");
      cy.hubTitle("Corinth");
      cy.runCommand("Go to Map");
      mapSettled();
      view().should("equal", left);
      // A reload, as when the app is closed and opened again.
      cy.openApp();
      cy.runCommand("Go to Map");
      mapSettled();
      view().should("equal", left);
    });
  });

  // MapLibre (#418): the wheel, a trackpad and a pinch zoom by any amount,
  // so the Map can rest between two whole levels.
  it("rests between two whole zoom levels", () => {
    goToMap();
    mapSettled();
    cy.get("[data-testid=map]")
      .invoke("attr", "data-zoom")
      .then((before) => {
        cy.get("[data-testid=map] .maplibregl-canvas").trigger("wheel", "center", { eventConstructor: "WheelEvent", deltaY: -30, deltaMode: 0, force: true });
        cy.get("[data-testid=map]").should(($m) => {
          const z = Number($m.attr("data-zoom"));
          expect(z, "zoomed in").to.be.greaterThan(Number(before));
          expect(z - Number(before), "by less than a level").to.be.lessThan(1);
          expect(Math.abs(z - Math.round(z)), "between two whole levels").to.be.greaterThan(0.001);
        });
      });
  });

  for (const type of ["atlas", "topographic"] as const)
    it(`asks nothing of the network, up to the closest zoom, in ${type}`, () => {
      cy.bridge("set_map_type", { mapType: type });
      cy.openApp();
      const outside: string[] = [];
      cy.intercept({ url: /^https?:\/\/(?!localhost|127\.0\.0\.1)/ }, (req) => {
        outside.push(req.url);
        req.destroy();
      });
      goToMap();
      mapSettled();
      cy.get("[data-testid=map]").should("have.attr", "data-map-type", type);
      // The buttons zoom a whole level each; the closest is 15.
      for (let i = 0; i < 14; i++) {
        cy.get("[data-testid=map] .maplibregl-ctrl-zoom-in").click({ force: true });
        mapSettled();
      }
      cy.get("[data-testid=map]").should("have.attr", "data-zoom", "15");
      mapSettled();
      cy.wrap(outside).should("deep.equal", []);
    });

  // ADR 0030: Atlas, the default, or Topographic, chosen beside the legend.
  describe("map types", () => {
    /** Zoom in from the fitted view until the contours (zoom 5 and closer) can show. */
    const closeEnoughForContours = () => {
      mapFitted();
      cy.get("[data-testid=map] .maplibregl-ctrl-zoom-in").click({ force: true });
      mapSettled();
      cy.get("[data-testid=map] .maplibregl-ctrl-zoom-in").click({ force: true });
      mapSettled();
    };

    it("starts on Atlas, with relief and no contours", () => {
      goToMap();
      closeEnoughForContours();
      cy.get("[data-testid=map]").should("have.attr", "data-map-type", "atlas").and("have.attr", "data-relief", "true");
      cy.get("[data-testid=map-type-atlas]").should("have.attr", "data-state", "on");
      cy.get("[data-testid=map-type-topographic]").should("have.attr", "data-state", "off");
      cy.get("[data-testid=map]").should("not.have.attr", "data-contours");
    });

    it("draws Topographic's contours at once when chosen, and puts Atlas back as it was", () => {
      goToMap();
      closeEnoughForContours();
      cy.get("[data-testid=map]").should("have.attr", "data-relief", "true");
      cy.get("[data-testid=map]")
        .invoke("attr", "data-center")
        .then((center) => {
          cy.get("[data-testid=map-type-topographic]").click();
          // No reload: the same map, at the same place, in the other type.
          cy.get("[data-testid=map]").should("have.attr", "data-map-type", "topographic");
          cy.get("[data-testid=map]").should("have.attr", "data-center", center);
          cy.get("[data-testid=map-type-topographic]").should("have.attr", "data-state", "on").and("have.focus");
          // The contours are made on the Device from the bundled heights.
          cy.get("[data-testid=map]", { timeout: 30000 }).should("have.attr", "data-contours", "true");
          cy.get("[data-testid=map-type-atlas]").click();
          cy.get("[data-testid=map]").should("have.attr", "data-map-type", "atlas").and("not.have.attr", "data-contours");
          cy.get("[data-testid=map-type-atlas]").should("have.focus");
          cy.get("[data-testid=map]").should("have.attr", "data-center", center);
        });
    });

    it("remembers the map type on this Device", () => {
      goToMap();
      mapSettled();
      cy.get("[data-testid=map-type-topographic]").click();
      until(
        "the map type kept as a Device setting",
        () => cy.bridge<{ map_type?: string }>("get_settings"),
        (st) => st.map_type === "topographic",
      );
      cy.openApp();
      goToMap();
      mapSettled();
      cy.get("[data-testid=map]").should("have.attr", "data-map-type", "topographic");
      cy.get("[data-testid=map-type-topographic]").should("have.attr", "data-state", "on");
      closeEnoughForContours();
      cy.get("[data-testid=map]", { timeout: 30000 }).should("have.attr", "data-contours", "true");
    });

    it("keeps the choice when nothing is on the map to explain", () => {
      goToMap();
      mapSettled();
      // Corinth, of the Places Exodus mentions: none.
      cy.get("[data-testid=map-books]").click();
      cy.contains("[data-testid=map-filter-books] button", "Exodus").click();
      cy.closePopover();
      cy.get("[data-testid=map-search]").type("corin");
      cy.get("[data-testid=map-search-only]").click();
      cy.get("[data-testid=map-legend]").should("not.exist");
      cy.get("[data-testid=map-panel] [data-testid=map-type]").should("be.visible");
    });
  });

  it("credits the Map's data sources on it, in both map types", () => {
    goToMap();
    const credited = () =>
      cy
        .get("[data-testid=map] .maplibregl-ctrl-attrib")
        .should("contain", "Natural Earth")
        .and("contain", "Copernicus WorldDEM-30")
        .and("contain", "Mapzen Terrain Tiles")
        .and("contain", "SRTM, GMTED2010, ETOPO1")
        .and("contain", "Heights")
        .and("not.contain", "OpenStreetMap");
    credited();
    cy.get("[data-testid=map-type-topographic]").click();
    cy.get("[data-testid=map]").should("have.attr", "data-map-type", "topographic");
    credited();
  });

  describe("in French", () => {
    beforeEach(() => {
      cy.bridge("set_language", { lang: "fr" });
      cy.openApp();
    });
    afterEach(() => cy.bridge("set_language", { lang: "en" }));

    // MapLibre's own names for the map and its controls follow the app's language.
    it("names the map and its controls in the app's language", () => {
      cy.get("[data-testid=nav-map]").click();
      mapSettled();
      cy.get("[data-testid=map] .maplibregl-canvas").should("have.attr", "aria-label", "Carte");
      cy.get("[data-testid=map] .maplibregl-ctrl-zoom-in").should("have.attr", "aria-label", "Zoom avant");
      cy.get("[data-testid=map] .maplibregl-ctrl-zoom-out").should("have.attr", "aria-label", "Zoom arrière");
      cy.get("[data-testid=map] .maplibregl-ctrl-attrib-button").should("have.attr", "aria-label", "Afficher ou masquer les crédits");
    });
  });

  // A theme switch while the map is still loading its relief must not be lost:
  // the land takes the new side's colour once it is drawn.
  it("takes the theme's atlas colours when switched while the map loads", () => {
    cy.runCommand("Go to Map");
    cy.get("[data-testid=map] .maplibregl-canvas").should("exist");
    let expected = "";
    cy.window().then((win) => {
      const root = win.document.documentElement;
      // What applySkin does for a light/dark switch: the side's class, then the event.
      root.classList.toggle("dark");
      win.dispatchEvent(new win.CustomEvent("skin:applied"));
      // The new land colour, resolved the way the map resolves it.
      const ctx = win.document.createElement("canvas").getContext("2d")!;
      ctx.fillStyle = win.getComputedStyle(root).getPropertyValue("--c-atlas-land").trim();
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      expected = `rgba(${r}, ${g}, ${b}, ${Math.round((a / 255) * 1000) / 1000})`;
    });
    mapSettled();
    cy.get("[data-testid=map]").should(($m) => expect($m.attr("data-land"), "the land's colour").to.equal(expected));
  });

  // #424: without WebGL2 the Map says why it cannot be drawn and lists the
  // Places and Journeys instead, each opening its Hub.
  it("lists the Places and Journeys when the map cannot be drawn", () => {
    withoutWebGL2();
    cy.runCommand("Go to Map");
    cy.get("[data-testid=map-cannot-draw]").should("be.visible");
    cy.get("[data-testid=map-cannot-draw-why]").should("contain", "WebGL2");
    cy.get("[data-testid=map] .maplibregl-canvas").should("not.exist");
    cy.get("[data-testid=map-panel]").should("not.exist");
    cy.get("[data-testid=map-panel-open]").should("not.exist");
    cy.query<{ id: string }[]>({ kind: "places" }).then((places) => {
      cy.get("[data-testid=map-cannot-draw-place]").should("have.length", places.length);
    });
    cy.query<{ doc: { id: string } }[]>({ kind: "journeys" }).then((journeys) => {
      expect(journeys.length, "Journeys in the demo vault").to.be.greaterThan(0);
      cy.get("[data-testid=map-cannot-draw-journey]").should("have.length", journeys.length);
    });
    cy.contains("[data-testid=map-cannot-draw-place]", "Corinth").click();
    cy.hubTitle("Corinth");
    cy.get("[data-testid=hub-header]").should("contain", "Place");
  });

  it("opens a Journey's Hub from the page shown when the map cannot be drawn", () => {
    withoutWebGL2();
    cy.runCommand("Go to Map");
    cy.contains("[data-testid=map-cannot-draw-journey]", "The Exodus route").click();
    cy.hubTitle("The Exodus route");
    cy.get("[data-testid=hub-header]").should("contain", "Journey");
  });

  it("offers no Border drawing when the map cannot be drawn", () => {
    withoutWebGL2();
    cy.runCommand("Draw Border");
    cy.get("[data-testid=map-cannot-draw]").should("be.visible");
    cy.get("[data-testid=border-toolbar]").should("not.exist");
  });

  // A click opens the Place's card (PLAN §48, cypress/component/map.cy.ts);
  // a double-click, or the card's Open Hub, opens the Hub.
  it("opens a Place's Hub on a double-click on its marker, or from its card", () => {
    goToMap();
    // The pin, not the name: a name may be hidden where Places crowd (§27.10),
    // and a neighbour's pin may overlap at the fitted zoom, hence `force`.
    cy.contains("[data-testid=map-pin]", "Corinth").find(".map-pin").dblclick({ force: true });
    cy.hubTitle("Corinth");
    cy.get("[data-testid=hub-header]").should("contain", "Place");
    goToMap();
    cy.contains("[data-testid=map-pin]", "Corinth").find(".map-pin").click({ force: true });
    cy.get("[data-testid=map-pin-card]").should("be.visible");
    cy.get("[data-testid=map-pin-card-open]").click();
    cy.hubTitle("Corinth");
  });

  // Measuring (spec #562): from Jerusalem's card to Rome's pin, the line,
  // the distance in a straight line and the height; Escape ends it.
  it("measures the straight-line distance between two pins", () => {
    goToMap();
    revealPin("Jerusalem");
    cy.contains("[data-testid=map-pin]", "Jerusalem").find(".map-pin").click({ force: true });
    cy.get("[data-testid=map-pin-card-measure]").click();
    cy.get("[data-testid=map-measure-help]").should("contain", "Jerusalem");
    showAll();
    revealPin("Rome");
    cy.contains("[data-testid=map-pin]", "Rome").find(".map-pin").click({ force: true });
    cy.get("[data-testid=map-measure-between]").should("have.text", "Jerusalem to Rome");
    cy.get("[data-testid=map-measure-distance]")
      .should("contain", "in a straight line")
      .and(($d) => expect(Number($d.attr("data-distance"))).to.be.within(2295, 2315));
    cy.get("[data-testid=map-measure-height]").should("have.attr", "data-way", "lower");
    cy.get("[data-testid=map] [data-testid=map-measure-line]").should("exist");
    cy.get("[data-testid=map-measure]").type("{esc}");
    cy.get("[data-testid=map-measure]").should("not.exist");
    cy.get("[data-testid=map] .maplibregl-canvas").should("have.focus");
  });

  // Arrow keys on a focused pin pan the map: once the pin is off screen it
  // stays drawn while it has the focus, so the focus never falls to the page.
  it("keeps the focus on a pin panned off screen by keyboard", () => {
    goToMap();
    mapSettled();
    const rome = () => cy.contains("[data-testid=map] .maplibregl-marker", "Rome");
    rome().focus();
    for (let i = 0; i < 10; i++) {
      cy.focused().trigger("keydown", { key: "ArrowRight", keyCode: 39, eventConstructor: "KeyboardEvent", force: true });
      mapSettled();
    }
    cy.get("[data-testid=map]").then(($m) => {
      const box = $m[0].getBoundingClientRect();
      rome()
        .should("have.focus")
        .and(($r) => expect($r[0].getBoundingClientRect().right, "panned off the left edge").to.be.lessThan(box.left - 64));
    });
    // Once it lets the focus go, it is no longer drawn off screen.
    cy.get("[data-testid=map] .maplibregl-canvas").focus();
    cy.contains("[data-testid=map] .maplibregl-marker", "Rome").should("not.exist");
  });

  it("offers New Place from the header", () => {
    goToMap();
    cy.get("[data-testid=map]").should("exist");
    // Scoped to the header: the sidebar's Places tree also contains "Place".
    cy.get("header").contains("button", "Place").click();
    cy.get("[data-testid=new-doc-form]").should("contain", "Place");
  });

  it("creates a Place where pointed: a right-click on empty land, New Place here, Create", () => {
    goToMap();
    mapSettled();
    emptyLand().then((p) => {
      rightClickMap(p);
      cy.get("[data-testid=map-new-place-here]").click();
      cy.get("[data-testid=new-doc-form]").should("be.visible");
      cy.get("[data-testid=new-doc-title]").type("Pointed Place");
      cy.get("[data-testid=submit-doc]").click();
      cy.get("[data-testid=new-doc-form]").should("not.exist");
      // Still on the Map, the new pin on it, the focus back on the map.
      cy.get("[data-testid=map] .maplibregl-canvas").should("have.focus");
      revealPin("Pointed Place");
      cy.contains("[data-testid=map] [data-testid=map-pin]", "Pointed Place").should("exist");
      // Written with the position pointed at.
      lngLatAt(p).then(({ lat, lng }) =>
        cy.docByTitle("Pointed Place").then((d) =>
          cy.task<string>("file:read", vaultFile(d.path)).then((text) => {
            expect(Number(/^lat: (.+)$/m.exec(text)?.[1])).to.be.closeTo(lat, 0.02);
            expect(Number(/^lon: (.+)$/m.exec(text)?.[1])).to.be.closeTo(lng, 0.02);
          }),
        ),
      );
    });
    // Gone again: it has no kind, which the legend would list for the tests after.
    cy.docByTitle("Pointed Place").then((d) => cy.bridge("delete_document", { id: d.id }));
  });

  // The four filter axes (PLAN §19.5): AND across them, OR within each.
  const markers = () => cy.get("[data-testid=map] [data-testid=map-pin]");

  it("goes to the Place searched for and hides nothing; Show only matches narrows to it", () => {
    goToMap();
    markers().its("length").as("all", { type: "static" });
    cy.get("[data-testid=map-search]").type("corin");
    cy.get("[data-testid=map-search-option]").should("have.length", 1).and("contain", "Corinth");
    cy.get<number>("@all").then((n) => markers().should("have.length", n));
    cy.get("[data-testid=map-search]").type("{enter}");
    cy.docByTitle("Corinth").then((p) => cy.get("[data-testid=map-pin-card]").should("have.attr", "data-id", p.id));
    cy.get("[data-testid=map-filter-row]").should("have.attr", "data-active", "0");
    cy.get("[data-testid=map-search]").type("corin");
    cy.get("[data-testid=map-search-only]").click();
    markers().should("have.length", 1);
    cy.get("[data-testid=map] .map-name").should("contain", "Corinth");
    cy.get("[data-testid=map-active-title-remove]").click();
    showAll(); // still close in on Corinth: the pins out of view are not drawn
    cy.get<number>("@all").then((n) =>
      markers().should("have.length", n),
    );
  });

  it("shows the filtered-empty state and clears it", () => {
    goToMap();
    // Corinth, of the Places Exodus mentions: none.
    cy.get("[data-testid=map-books]").click();
    cy.contains("[data-testid=map-filter-books] button", "Exodus").click();
    cy.closePopover();
    cy.get("[data-testid=map-search]").type("corin");
    cy.get("[data-testid=map-search-only]").click();
    cy.get("[data-testid=map-empty]").should("be.visible");
    markers().should("have.length", 0);
    cy.get("[data-testid=map-empty-clear]").click();
    cy.get("[data-testid=map-empty]").should("not.exist");
    markers().its("length").should("be.greaterThan", 0);
  });

  it("writes out each active filter in the row, and clears them all", () => {
    goToMap();
    cy.get("[data-testid=map-filter-row]").should("have.attr", "data-active", "0");
    cy.get("[data-testid=map-search]").type("corinth");
    cy.get("[data-testid=map-search-only]").click();
    cy.get("[data-testid=map-filter-row]").should("have.attr", "data-active", "1");
    cy.get("[data-testid=map-active-title]").should("contain", "corinth");
    cy.get("[data-testid=map-mentioned-only]").click();
    cy.get("[data-testid=map-filter-row]").should("have.attr", "data-active", "2");
    cy.get("[data-testid=map-active-mentioned]").should("exist");
    cy.get("[data-testid=map-filter-clear]").click();
    cy.get("[data-testid=map-filter-row]").should("have.attr", "data-active", "0");
  });

  it("filters to the Places a Book mentions", () => {
    goToMap();
    markers().its("length").as("all", { type: "static" });
    cy.get("[data-testid=map-books]").click();
    // Book chips are only offered for Books that some Place is mentioned in.
    cy.contains("[data-testid=map-filter-books] button", "Exodus").click();
    cy.closePopover();
    cy.get<number>("@all").then((n) =>
      markers().its("length").should("be.within", 1, n - 1),
    );
    cy.contains("[data-testid=map-pin]", "Mount Sinai").should("exist");
    cy.contains("[data-testid=map-pin]", "Rome").should("not.exist");
  });

  // Journeys drawn as routes (PLAN §19.3, §19.7, §19.10).
  it("draws a Journey's route only when it is switched on in the Journeys list", () => {
    goToMap();
    cy.get("[data-testid=map] .map-route").should("not.exist");
    cy.get("[data-testid=map-journeys]").click();
    cy.contains("[data-testid=map-journey]", "Paul's second missionary journey").click();
    cy.closePopover();
    // One polyline per drawable leg, plus an arrowhead on each.
    cy.get("[data-testid=map] .map-route").should("have.length.greaterThan", 0);
    cy.get("[data-testid=map] .map-arrow").should("have.length.greaterThan", 0);
    // A Journey adds Places rather than hiding any: it is not a filter, so it is
    // no entry of the row and the Journeys button counts it instead.
    cy.get("[data-testid=map-filter-row]").should("have.attr", "data-active", "0");
    cy.get("[data-testid=map-journeys]").should("have.attr", "data-active", "1");
  });

  it("numbers a Stop by its place in the whole route, both visits included", () => {
    goToMap();
    cy.get("[data-testid=map-journeys]").click();
    cy.contains("[data-testid=map-journey]", "Paul's second missionary journey").click();
    cy.closePopover();
    // Antioch opens and closes the route: one pin carrying both numbers, in
    // the badge on its edge rather than in its name (§27.7).
    cy.contains("[data-testid=map-pin]", "Antioch")
      .find("[data-testid=map-stop-number]")
      .should("contain", "1")
      .and("contain", "6");
  });

  // Following a Journey Stop to Stop (PLAN §56).
  it("follows Paul's second missionary journey to the end and back, past Troas, which has no position", () => {
    goToMap();
    view().then((before) => {
      cy.get("[data-testid=map-journeys]").click();
      cy.contains("[data-testid=map-journey]", "Paul's second missionary journey")
        .parent()
        .find("[data-testid=map-journey-follow]")
        .click();
      cy.get("[data-testid=map-follow]").should("be.visible").and("have.focus");
      cy.get("[data-testid=map-follow-title]").should("have.text", "Paul's second missionary journey");
      cy.get("[data-testid=map-follow-stop]").should("have.length", 6);
      cy.get("[data-testid=map] .map-route").should("have.length.greaterThan", 0);
      /** The Stop marked current: its number and title in the panel, and its pin on the Map, or none. */
      const current = (n: number, title: string, drawn: boolean) => {
        cy.get("[data-testid=map-follow-stop][aria-current=step]")
          .should("have.length", 1)
          .and("have.attr", "data-n", String(n))
          .find("[data-testid=map-follow-stop-title]")
          .should("have.text", title);
        if (drawn) {
          mapSettled();
          cy.get("[data-testid=map] [data-testid=map-pin][data-current=true]").should("have.length", 1).and("contain", title);
        } else cy.get("[data-testid=map] [data-testid=map-pin][data-current=true]").should("not.exist");
      };
      const next = () => cy.get("[data-testid=map-follow-next]").click();
      const previous = () => cy.get("[data-testid=map-follow-previous]").click();
      const route: [string, boolean][] = [
        ["Antioch", true],
        ["Troas", false],
        ["Corinth", true],
        ["Ephesus", true],
        ["Jerusalem", true],
        ["Antioch", true],
      ];
      current(1, "Antioch", true);
      cy.get("[data-testid=map-follow-previous]").should("not.exist");
      // To the end: Troas stays in the list, says why, and moves nothing.
      route.slice(1).forEach(([title, drawn], i) => {
        cy.get("[data-testid=map]").then(($m) => {
          const at = $m.attr("data-center");
          next();
          current(i + 2, title, drawn);
          if (!drawn) {
            cy.get("[data-testid=map-follow-stop][aria-current=step] [data-testid=map-follow-why]").should("have.attr", "data-status", "no_coords");
            cy.get("[data-testid=map]").should("have.attr", "data-center", at);
          }
        });
      });
      // Corinth's distance is counted from Antioch, past Troas, and says so.
      cy.get("[data-testid=map-follow-stop][data-n=3] [data-testid=map-follow-distance]").should("contain", "Antioch");
      cy.get("[data-testid=map-follow-next]").should("not.exist");
      // And back to the start, Troas again on the way.
      for (let n = 5; n >= 1; n--) {
        previous();
        current(n, route[n - 1][0], route[n - 1][1]);
      }
      cy.get("[data-testid=map-follow-previous]").should("not.exist");
      // Closing puts the view and the drawn Journeys back as they were.
      cy.get("[data-testid=map-follow-close]").click();
      cy.get("[data-testid=map-follow]").should("not.exist");
      cy.get("[data-testid=map-journeys]").should("have.focus").and("have.attr", "data-active", "0");
      cy.get("[data-testid=map] .map-route").should("not.exist");
      mapSettled();
      view().should("equal", before);
    });
  });

  // Read a drawn path's points back from its `d`, through its group's
  // transform (mapOverlay), in the map's own pixels.
  const pathPoints = (el: Element) => {
    const ctm = (el as SVGGraphicsElement).getCTM()!;
    return [...(el.getAttribute("d") ?? "").matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => {
      const p = new DOMPoint(Number(m[1]), Number(m[2])).matrixTransform(ctm);
      return { x: p.x, y: p.y };
    });
  };
  const centreOf = (el: Element, origin: DOMRect) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2 - origin.left, y: r.top + r.height / 2 - origin.top };
  };

  it("sets each arrow on its leg and points it along the line, between zoom levels", () => {
    goToMap();
    cy.get("[data-testid=map-journeys]").click();
    cy.contains("[data-testid=map-journey]", "Paul's second missionary journey").click();
    cy.closePopover();
    mapSettled();
    cy.get("[data-testid=map] .maplibregl-canvas").trigger("wheel", "center", { eventConstructor: "WheelEvent", deltaY: -30, deltaMode: 0, force: true });
    cy.get("[data-testid=map]").should(($m) => {
      const z = Number($m.attr("data-zoom"));
      expect(Math.abs(z - Math.round(z)), "between two whole levels").to.be.greaterThan(0.001);
    });
    mapSettled();
    cy.get("[data-testid=map] [data-testid=map-arrow]").should("have.length.greaterThan", 0);
    cy.get("[data-testid=map] .map-overlay").then(($svg) => {
      const origin = $svg[0].getBoundingClientRect();
      // Each leg's arrow sits on its 60% point and follows the next step of the line.
      const legs = [...$svg[0].querySelectorAll(".map-route")].map((el) => pathPoints(el));
      cy.get("[data-testid=map] [data-testid=map-arrow]").each(($a) => {
        const at = centreOf($a[0], origin);
        const leg = legs.find((pts) => {
          const p = pts[Math.floor(pts.length * 0.6)];
          return p && Math.hypot(p.x - at.x, p.y - at.y) < 1.5;
        });
        expect(leg, `a leg through the arrow at ${at.x.toFixed(1)},${at.y.toFixed(1)}`).to.not.equal(undefined);
        const i = Math.floor(leg!.length * 0.6);
        const along = (Math.atan2(leg![i + 1].y - leg![i].y, leg![i + 1].x - leg![i].x) * 180) / Math.PI;
        const turned = parseFloat(getComputedStyle($a[0]).getPropertyValue("--a"));
        const off = Math.abs(((turned - along + 540) % 360) - 180);
        expect(off, "the arrow follows the line").to.be.lessThan(3);
      });
    });
  });

  it("names a route in a tooltip that follows the pointer", () => {
    goToMap();
    cy.get("[data-testid=map-journeys]").click();
    cy.contains("[data-testid=map-journey]", "Paul's second missionary journey").click();
    cy.closePopover();
    mapSettled();
    cy.get("[data-testid=map] [data-testid=map-tip]").should("not.exist");
    cy.get("[data-testid=map] .map-overlay").then(($svg) => {
      const origin = $svg[0].getBoundingClientRect();
      const pts = pathPoints($svg[0].querySelector(".map-route")!);
      const p = pts[Math.floor(pts.length / 2)];
      cy.get("[data-testid=map] .map-route")
        .first()
        .trigger("mousemove", { clientX: origin.left + p.x, clientY: origin.top + p.y, force: true });
      // No native tooltip doubles it.
      cy.get("[data-testid=map] .map-route").first().find("title").should("not.exist");
      cy.get("[data-testid=map] [data-testid=map-tip]")
        .should("be.visible")
        .and("have.text", "Paul's second missionary journey")
        .then(($tip) => {
          const r = $tip[0].getBoundingClientRect();
          // Beside the pointer, not across the map.
          expect(Math.hypot(r.left - (origin.left + p.x), r.top - (origin.top + p.y))).to.be.lessThan(60);
        });
      cy.get("[data-testid=map] .map-route").first().trigger("mouseleave", { force: true });
      cy.get("[data-testid=map] [data-testid=map-tip]").should("not.be.visible");
    });
  });

  // MapLibre names a marker "Map marker" and makes it a button unless it has
  // its own role and name: pins and Event marks are named buttons, arrows are
  // hidden from assistive tech.
  it("gives every marker its own role, never MapLibre's unnamed button", () => {
    goToMap();
    cy.get("[data-testid=map-journeys]").click();
    cy.contains("[data-testid=map-journey]", "Paul's second missionary journey").click();
    cy.closePopover();
    mapSettled();
    cy.get("[data-testid=map] .maplibregl-marker.map-arrow")
      .should("have.length.greaterThan", 0)
      .each(($a) => {
        expect($a.attr("aria-hidden")).to.equal("true");
        expect($a.attr("role")).to.equal("presentation");
      });
    cy.contains("[data-testid=map] .maplibregl-marker", "Corinth")
      .should("have.attr", "role", "button")
      .and("have.attr", "aria-label", "Corinth");
    cy.get("[data-testid=map] .maplibregl-marker").each(($m) => {
      if ($m.attr("aria-hidden") === "true") return;
      expect($m.attr("aria-label"), $m[0].className).to.not.equal("Map marker").and.not.equal("");
    });
  });

  it("shows a Journey's Stops even when the filters exclude them", () => {
    goToMap();
    // Filters that leave no Place at all would normally empty the Map.
    cy.get("[data-testid=map-books]").click();
    cy.contains("[data-testid=map-filter-books] button", "Exodus").click();
    cy.closePopover();
    cy.get("[data-testid=map-search]").type("corin");
    cy.get("[data-testid=map-search-only]").click();
    cy.get("[data-testid=map-empty]").should("be.visible");
    cy.get("[data-testid=map-journeys]").click();
    cy.contains("[data-testid=map-journey]", "Paul's second missionary journey").click();
    cy.closePopover();
    // The route's Stops come back regardless (§19.7).
    cy.get("[data-testid=map-empty]").should("not.exist");
    cy.get("[data-testid=map] .map-name").should("contain", "Antioch");
  });

  it("lists the Stops a Journey cannot draw, and opens the Map from the Hub", () => {
    cy.openDoc("Paul's second missionary journey");
    cy.get("[data-testid=journey-stops]").should("exist");
    cy.get("[data-testid=journey-stop]").should("have.length", 6);
    // Troas has no coordinates in the demo vault, so it is reported, not hidden.
    cy.get("[data-testid=journey-stop][data-status=no_coords]")
      .should("have.length", 1)
      .and("contain", "Troas");
    cy.get("[data-testid=journey-undrawable]").should("exist");
    cy.get("[data-testid=journey-show-on-map]").click();
    cy.get("[data-testid=map]").should("exist");
    cy.get("[data-testid=map] .map-route").should("have.length.greaterThan", 0);
    // Fitted to the whole route: every Stop it draws is on screen, so drawn.
    mapSettled();
    for (const title of ["Antioch", "Corinth", "Ephesus", "Jerusalem"])
      cy.contains("[data-testid=map] [data-testid=map-pin]", title).should("exist");
  });

  it("Show on map goes to a Place from its Hub, and to an Event's Place from the Event's, and comes back there", () => {
    cy.openDoc("Rome");
    cy.get("[data-testid=hub-map]").click();
    mapSettled();
    cy.docByTitle("Rome").then((p) => cy.get("[data-testid=map-pin-card]").should("have.attr", "data-id", p.id));
    view().then((there) => {
      cy.runCommand("Go to Timeline");
      cy.runCommand("Go to Map");
      mapSettled();
      view().should("equal", there);
    });
    cy.openDoc("Paul in Ephesus");
    cy.get("[data-testid=event-show-on-map]").click();
    mapSettled();
    cy.docByTitle("Ephesus").then((p) => cy.get("[data-testid=map-pin-card]").should("have.attr", "data-id", p.id));
  });

  it("shows a Place a filter hides while its card is open, saying so, and keeps the filter", () => {
    goToMap();
    cy.get("[data-testid=map-search]").type("Jerusalem");
    cy.get("[data-testid=map-search-only]").click();
    cy.openDoc("Rome");
    cy.get("[data-testid=hub-map]").click();
    mapSettled();
    cy.get("[data-testid=map-pin-card-hidden]").should("contain", "Hidden by a filter");
    cy.contains("[data-testid=map] [data-testid=map-pin]", "Rome").should("exist");
    cy.get("[data-testid=map-active-title]").should("contain", "Jerusalem");
    cy.get("[data-testid=map-pin-card-close]").click();
    cy.contains("[data-testid=map] [data-testid=map-pin]", "Rome").should("not.exist");
  });

  it("reorders a Journey's Stops from its Hub", () => {
    cy.openDoc("The Exodus route");
    cy.get("[data-testid=journey-stop]")
      .first()
      .should("contain", "Egypt");
    cy.get("[data-testid=journey-stop]")
      .eq(1)
      .find("button[aria-label='Move earlier']")
      .click();
    cy.get("[data-testid=journey-stop]")
      .first()
      .should("contain", "Mount Sinai");
  });

  it("adds a Place the Vault holds as the last Stop", () => {
    cy.openDoc("The Exodus route");
    cy.get("[data-testid=journey-stop]").its("length").then((n) => {
      cy.get("[data-testid=journey-add-stop]").click();
      cy.get("[data-testid=journey-stop-input]").type("bab");
      cy.get("[data-testid=journey-stop-option]").first().should("have.attr", "data-kind", "place").and("contain", "Babylon").click();
      cy.get("[data-testid=journey-stop]").should("have.length", n + 1).last().should("contain", "Babylon").and("have.attr", "data-status", "ok");
      // Still open for the next Stop, and empty.
      cy.get("[data-testid=journey-stop-input]").should("have.value", "");
    });
    cy.wait(1000);
    cy.docByTitle("The Exodus route").then((d) => {
      cy.task<string>("file:read", vaultFile(d.path)).then((text) => {
        expect(text).to.match(/places: \[.*"\[\[Babylon\]\]"\]/);
      });
    });
  });

  it("makes a Stop from the Bible-place gazetteer, coordinates and all", () => {
    cy.openDoc("Paul's second missionary journey");
    cy.get("[data-testid=journey-add-stop]").click();
    cy.get("[data-testid=journey-stop-input]").type("philippi");
    // Its row reads its first verses, how many there are, and that picking it makes a Place.
    cy.get("[data-testid=journey-stop-option][data-kind=gazetteer]")
      .first()
      .within(() => {
        cy.get("[data-testid=place-row-name]").should("have.text", "Philippi");
        cy.get("[data-testid=place-row-verses]").should("have.text", "Acts 16:12, 20:6, Philippians 1:1");
        cy.get("[data-testid=place-row-count]").should("have.text", "4 verses");
        cy.get("[data-testid=place-row-tag]").should("have.text", "New Place");
      });
    cy.get("[data-testid=journey-stop-option][data-kind=gazetteer]").first().should("contain", "Philippi").click();
    cy.get("[data-testid=journey-stop]").last().should("contain", "Philippi").and("have.attr", "data-status", "ok");
    cy.docByTitle("Philippi").then((d) => {
      expect(d.type).to.equal("place");
      cy.task<string>("file:read", vaultFile(d.path)).then((text) => {
        expect(text).to.match(/lat: 4\d\./);
        expect(text).to.match(/lon: 2\d\./);
        // Its entry in the list, and its French name as an Alias (PLAN §43).
        expect(text).to.match(/^bible_place: a49e1d0$/m);
        expect(text).to.contain("Philippes");
      });
    });
    // A Place the Vault now holds is offered as itself, marked, not created twice (PLAN §43).
    cy.get("[data-testid=journey-stop-input]").type("philippi");
    cy.get("[data-testid=journey-stop-option]").first().should("have.attr", "data-kind", "place").and("have.attr", "data-recognized");
    cy.get("[data-testid=journey-stop-option]").first().find("[data-testid=place-row-tag]").should("have.text", "In your Vault");
    cy.get("[data-testid=journey-stop-option][data-kind=gazetteer][data-id=a49e1d0]").should("not.exist");
    cy.get("[data-testid=journey-stop-close]").click();
    cy.get("[data-testid=journey-add-stop]").should("exist");
  });

  it("offers a Place the Vault holds when a Passage names it, before the Bible places (PLAN §40)", () => {
    cy.openDoc("Paul's second missionary journey");
    cy.get("[data-testid=journey-add-stop]").click();
    // Acts 13:1 names Antioch, which the demo Vault holds, though "Acts 13" is not its title.
    cy.get("[data-testid=journey-stop-input]").type("Acts 13");
    cy.get("[data-testid=journey-stop-option]")
      .first()
      .should("have.attr", "data-kind", "place")
      .and("have.attr", "data-recognized");
    // `have.attr` yields the attribute's value, so the row is found again.
    cy.get("[data-testid=journey-stop-option]").first().find("[data-testid=place-row-name]").should("have.text", "Antioch");
    // Recognized as Antioch in Syria (PLAN §43): the other places Acts 13 names are
    // offered as new, Antioch in Syria not a second time. (Antioch in Pisidia,
    // Acts 13:14, falls outside the eight first hits for "Acts 13".)
    cy.get("[data-testid=journey-stop-option][data-kind=gazetteer]").should("exist");
    cy.get("[data-testid=journey-stop-option][data-kind=gazetteer][data-id=ae41ab4]").should("not.exist");
  });

  it("offers first, as a Stop, the Antioch its Journey's page cites (PLAN §40)", () => {
    // The demo Vault holds Antioch in Syria as "Antioch"; it no longer hides the other one (PLAN §43).
    cy.bridge("create_document", { docType: "journey", title: "To Pisidia", fields: {}, body: "Paul stood up in the synagogue, Acts 13:14.\n" });
    cy.openApp();
    cy.openDoc("To Pisidia");
    cy.get("[data-testid=journey-add-stop]").click();
    cy.get("[data-testid=journey-stop-input]").type("Antioch");
    // The Vault's own Place still comes first, then the Bible place the page cites.
    cy.get("[data-testid=journey-stop-option]").first().should("have.attr", "data-kind", "place");
    cy.get("[data-testid=journey-stop-option][data-kind=gazetteer]")
      .first()
      .within(() => {
        cy.get("[data-testid=place-row-note]").should("have.text", "in Pisidia");
        cy.get("[data-testid=place-row-verses]").should("contain.text", "Acts 13:14");
      });
  });

  it("keeps the Book filter across a round-trip to a Hub", () => {
    goToMap();
    cy.get("[data-testid=map-mentioned-only]").click();
    cy.get("[data-testid=map-filter-row]").should("have.attr", "data-active", "1");
    cy.openDoc("Corinth");
    cy.hubTitle("Corinth");
    goToMap();
    // Persisted through engine settings (PLAN §19.13), so it survives.
    cy.get("[data-testid=map-filter-row]").should("have.attr", "data-active", "1");
    cy.get("[data-testid=map-active-mentioned]").should("exist");
    cy.get("[data-testid=map-filter-clear]").click();
  });

  it("goes from a Chapter and from a Note to the Places they are about, and back (#561)", () => {
    // A Note citing Acts 18 that links Corinth and Ephesus in its text.
    cy.bridge("create_document", {
      docType: "note",
      title: "Cy Paul in Achaia",
      fields: {},
      body: "From [[Corinth]] to [[Ephesus]] (Acts 18:1-19).\n",
    });
    cy.openApp();
    // From the Chapter: the Places linked to by what cites it, the others dimmed.
    cy.runCommand("Open a Passage");
    cy.get("[data-testid=goto-passage] input").type("Acts 18{enter}");
    cy.hubTitle("Acts 18");
    cy.get("[data-testid=hub-places-map]").should("have.attr", "aria-disabled", "false").click();
    mapSettled();
    cy.get("[data-testid=map-places-of-title]").should("have.text", "Places of Acts 18");
    for (const title of ["Corinth", "Ephesus"]) cy.contains("[data-testid=map] [data-testid=map-pin]", title).should("not.have.class", "is-dimmed");
    cy.contains("[data-testid=map] [data-testid=map-pin]", "Babylon").should("have.class", "is-dimmed");
    // And back to the Chapter.
    cy.runCommand("Back");
    cy.hubTitle("Acts 18");
    // From the Note, then ✕: every Place again, none dimmed.
    cy.openDoc("Cy Paul in Achaia");
    cy.get("[data-testid=doc-places-map]").should("have.attr", "aria-disabled", "false").click();
    mapSettled();
    cy.get("[data-testid=map-places-of-title]").should("have.text", "Places of Cy Paul in Achaia");
    cy.contains("[data-testid=map] [data-testid=map-pin]", "Corinth").should("not.have.class", "is-dimmed");
    cy.get("[data-testid=map-places-close]").click();
    cy.get("[data-testid=map-places-of]").should("not.exist");
    cy.get("[data-testid=map] .is-dimmed").should("not.exist");
    cy.runCommand("Back");
    cy.get("[data-testid=doc-title]").should("have.value", "Cy Paul in Achaia");
  });

  // Place kinds, colour and the legend (PLAN §27).
  it("draws each Place's kind as the shape of its pin, and a region as a name alone", () => {
    goToMap();
    cy.contains("[data-testid=map-pin]", "Mount Sinai")
      .should("have.attr", "data-kind", "mountain")
      .find(".map-pin svg")
      .should("exist");
    // Egypt is a region: no pin, only its name (§27.11).
    cy.contains("[data-testid=map-pin]", "Egypt")
      .should("have.attr", "data-kind", "region")
      .and("have.class", "no-pin")
      .find(".map-pin")
      .should("not.exist");
    // Jordan and Gethsemane join Jerusalem's Cluster at this zoom (PLAN §48).
    revealPin("Jordan");
    cy.contains("[data-testid=map-pin]", "Jordan").should("have.class", "map-place--water");
    revealPin("Gethsemane");
    // Colour by Kind is the default.
    cy.contains("[data-testid=map-pin]", "Gethsemane").should("have.attr", "data-colors", "--c-kind-site");
  });

  it("lists only the kinds on screen in the legend", () => {
    goToMap();
    cy.get("[data-testid=map-legend]").should("be.visible");
    cy.get("[data-testid=map-legend-kind]").should("have.length", 5);
    cy.get("[data-testid=map-search]").type("sinai");
    cy.get("[data-testid=map-search-only]").click();
    cy.get("[data-testid=map-legend-kind]").should("have.length", 1).and("contain", "Mountain");
  });

  it("colours chosen Books, splits a Place in both, and mutes the rest", () => {
    goToMap();
    cy.get("[data-testid=map-panel] [data-testid=map-color-by-book]").click();
    cy.get("[data-testid=map-color-values] button").contains("Exodus").click();
    cy.get("[data-testid=map-color-values] button").contains("1 Kings").click();
    // Colour hides nothing, so it is no entry of the row.
    cy.get("[data-testid=map-filter-row]").should("have.attr", "data-active", "0");
    cy.contains("[data-testid=map-pin]", "Mount Sinai").should("have.attr", "data-colors", "--c-route-1");
    cy.contains("[data-testid=map-pin]", "Rome").should("have.class", "is-muted");
    cy.get("[data-testid=map-legend-color]").should("have.length", 2);
    // Out of its Cluster (PLAN §48), Jerusalem's pin is split between the two.
    revealPin("Jerusalem");
    cy.contains("[data-testid=map-pin]", "Jerusalem")
      .should("have.attr", "data-colors", "--c-route-1 --c-route-2")
      .find(".map-pin-disc path")
      .should("have.length", 2);
    showAll();
    // The legend's ✕ is the quick way to drop a value from the comparison.
    cy.get("[data-testid=map-legend-uncolor]").first().click();
    cy.contains("[data-testid=map-pin]", "Mount Sinai").should("have.class", "is-muted");
    cy.get("[data-testid=map-legend-color]").should("have.length", 1).and("contain", "1 Kings");
  });

  it("keeps a Stop in its route's colour whatever the rule", () => {
    goToMap();
    cy.get("[data-testid=map-panel] [data-testid=map-color-by-none]").click();
    cy.get("[data-testid=map-journeys]").click();
    cy.contains("[data-testid=map-journey]", "Paul's second missionary journey").click();
    cy.closePopover();
    cy.contains("[data-testid=map-pin]", "Antioch").should("have.attr", "data-colors").and("match", /--c-route-/);
    cy.contains("[data-testid=map-pin]", "Babylon").should("have.attr", "data-colors", "--c-place");
    cy.get("[data-testid=map-legend-journey]").should("contain", "Paul's second missionary journey");
  });

  it("remembers Colour by across a round-trip, and the panel's state per Device", () => {
    goToMap();
    cy.get("[data-testid=map-panel] [data-testid=map-color-by-tag]").click();
    cy.get("[data-testid=map-panel-close]").click();
    cy.get("[data-testid=map-panel]").should("not.exist");
    cy.get("[data-testid=map-panel-open]").should("have.focus");
    cy.openDoc("Corinth");
    cy.hubTitle("Corinth");
    goToMap();
    cy.get("[data-testid=map-panel-open]").click();
    cy.get("[data-testid=map-legend]").should("contain", "Tag");
    cy.get("[data-testid=map-color-by-tag]").should("have.attr", "data-state", "on");
    cy.get("[data-testid=map-color-by-kind]").click();
  });

  it("sets a Place's kind from its Hub, and makes a custom kind in place", () => {
    cy.openDoc("Corinth");
    cy.hubTitle("Corinth");
    cy.get("[data-testid=kind-picker]").should("have.attr", "data-kind", "settlement").click();
    cy.get("[data-testid=kind-option][data-kind=site]").click();
    cy.get("[data-testid=kind-picker]").should("have.attr", "data-kind", "site");
    cy.get("[data-testid=kind-picker]").click();
    cy.get("[data-testid=kind-new]").click();
    cy.get("[data-testid=kind-new-name]").type("Harbour");
    cy.get("[data-testid=kind-icon][data-icon=anchor]").click();
    cy.get("[data-testid=kind-new-save]").click();
    cy.get("[data-testid=kind-picker]").should("have.attr", "data-kind", "Harbour");
    cy.wait(1000);
    cy.docByTitle("Corinth").then((d) => {
      cy.task<string>("file:read", vaultFile(d.path)).then((text) => {
        expect(text).to.match(/^kind: Harbour$/m);
      });
    });
    // Kept in the Vault's config, so Paired Devices draw the same pin (§27.4).
    cy.task<string>("file:read", vaultFile(".bible-study/place-kinds.json")).then((text) => {
      expect(JSON.parse(text).kinds).to.deep.equal([{ name: "Harbour", label: "Harbour", icon: "anchor" }]);
    });
    goToMap();
    cy.contains("[data-testid=map-pin]", "Corinth")
      .should("have.attr", "data-kind", "Harbour")
      .and("have.attr", "data-colors", "--c-kind-custom-1");
    cy.get("[data-testid=map-legend-kind]").should("contain", "Harbour");
    // Deleting the kind never rewrites the Place: it keeps its text, and the plain pin.
    cy.get("[data-testid=nav-settings]").click();
    cy.get("[data-testid=place-kind-row][data-kind=Harbour] [data-testid=place-kind-delete]").click();
    cy.get("[data-testid=place-kind-row]").should("not.exist");
    goToMap();
    cy.contains("[data-testid=map-pin]", "Corinth").should("have.attr", "data-kind", "").find(".map-pin-dot").should("exist");
    cy.docByTitle("Corinth").then((d) => {
      cy.task<string>("file:read", vaultFile(d.path)).then((text) => {
        expect(text).to.match(/^kind: Harbour$/m);
      });
    });
  });

  it("fills the kind from the gazetteer in the New Place dialog", () => {
    goToMap();
    cy.get("header").contains("button", "Place").click();
    cy.get("[data-testid=new-doc-form] [data-testid=gazetteer] input").type("Mount Tabor");
    cy.get("[data-testid=new-doc-form] [data-testid=gazetteer-option]").first().click();
    cy.get("[data-testid=new-doc-title]").should("have.value", "Mount Tabor");
    cy.get("[data-testid=new-doc-form] [data-testid=kind-picker]").should("have.attr", "data-kind", "mountain");
  });

  it("fills in kinds from the gazetteer only after naming every Place it will touch", () => {
    // A Place made by hand, with coordinates and no kind: the plain pin.
    goToMap();
    cy.get("header").contains("button", "Place").click();
    cy.get("[data-testid=new-doc-title]").type("Tarsus");
    cy.get("[data-testid=new-doc-form] input[placeholder='31.7683']").type("36.9165");
    cy.get("[data-testid=new-doc-form] input[placeholder='35.2137']").type("34.8951");
    cy.get("[data-testid=new-doc-form]").contains("button", "Create").click();
    cy.hubTitle("Tarsus");
    // A new Place must not inherit the dialog's Source default (`kind: article`).
    cy.get("[data-testid=kind-picker]").should("have.attr", "data-kind", "");
    goToMap();
    cy.contains("[data-testid=map-pin]", "Tarsus").should("have.attr", "data-kind", "");
    cy.get("[data-testid=map-fill-kinds]").should("contain", "1").click();
    cy.get("[role=alertdialog]").should("contain", "Tarsus — Settlement");
    cy.get("[data-testid=confirm-batch]").click();
    cy.contains("[data-testid=map-pin]", "Tarsus").should("have.attr", "data-kind", "settlement");
    cy.get("[data-testid=map-fill-kinds]").should("not.exist");
    cy.docByTitle("Tarsus").then((d) => {
      cy.task<string>("file:read", vaultFile(d.path)).then((text) => {
        expect(text).to.match(/^kind: settlement$/m);
      });
    });
  });

  // The Period the Timeline shares (CONTEXT.md: Period, Map).
  const setPeriod = (from: string, to: string) => {
    cy.get("[data-testid=period]").click();
    cy.get("[data-testid=period-from]").clear().type(from);
    cy.get("[data-testid=period-to]").clear().type(to);
    cy.closePopover();
  };

  it("keeps a Period set on the Timeline when the Map opens, and the other way round", () => {
    cy.get("[data-testid=nav-timeline]").click();
    setPeriod("1100", "1000");
    cy.get("[data-testid=period-text]").should("contain", "1100–1000 BCE");
    goToMap();
    cy.get("[data-testid=map]").should("exist");
    cy.get("[data-testid=period-text]").should("contain", "1100–1000 BCE");
    // The slider shows once Period is opened.
    cy.get("[data-testid=period-slider]").should("not.exist");
    cy.get("[data-testid=period]").click();
    cy.closePopover();
    cy.get("[data-testid=period-slider-from]").should("have.attr", "data-year", "-1099");
    cy.get("[data-testid=period-slider-to]").should("have.attr", "data-year", "-999");
    // The middle moves the whole Period: ten years later, same width.
    cy.get("[data-testid=period-slider-middle]").focus().type("{shift}{rightarrow}");
    cy.get("[data-testid=period-text]").should("contain", "1090–990 BCE");
    // An end widens it, by keyboard or by dragging.
    cy.get("[data-testid=period-slider-from]").focus().type("{leftarrow}{leftarrow}");
    cy.get("[data-testid=period-text]").should("contain", "1092–990 BCE");
    cy.get("[data-testid=period-slider-to]").then(($h) => {
      const r = $h[0].getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      cy.wrap($h)
        .trigger("pointerdown", { clientX: x, clientY: y, pointerId: 1, button: 0, force: true })
        .trigger("pointermove", { clientX: x + 40, clientY: y, pointerId: 1, force: true })
        .trigger("pointerup", { clientX: x + 40, clientY: y, pointerId: 1, force: true });
    });
    cy.get("[data-testid=period-slider-to]").should(($h) =>
      expect(Number($h.attr("data-year"))).to.be.greaterThan(-989),
    );
    // Set on the Map, shown on the Timeline.
    cy.get("[data-testid=period-slider-middle]").focus().type("{home}");
    cy.get("[data-testid=period-text]").invoke("text").then((text) => {
      cy.get("[data-testid=nav-timeline]").click();
      cy.get("[data-testid=period-text]").should("have.text", text);
    });
    // Cleared on the Timeline, cleared on the Map.
    cy.get("[data-testid=period-clear]").click();
    goToMap();
    cy.get("[data-testid=period-text]").should("not.exist");
    cy.get("[data-testid=period-clear]").should("not.exist");
    cy.get("[data-testid=period]").click();
    cy.closePopover();
    cy.get("[data-testid=period-slider]").should("have.attr", "data-active", "false");
  });

  it("marks the Events in the Period at their Place", () => {
    goToMap();
    cy.get("[data-testid=map] [data-testid=map-pin]").should("have.length.greaterThan", 0);
    // No Period, no marks.
    cy.get("[data-testid=map] [data-testid=map-event], [data-testid=map] [data-testid=map-cluster-events]").should("not.exist");
    setPeriod("1100", "1000");
    // Out of the Cluster it leads, Jerusalem has a mark per Event (PLAN §48).
    revealPin("Jerusalem");
    cy.docByTitle("Solomon's temple built").then((ev) => {
      cy.docByTitle("Jerusalem").then((jerusalem) =>
        cy
          .get(`[data-testid=map] [data-testid=map-event][data-id="${ev.id}"]`)
          .should("have.attr", "data-place", jerusalem.id),
      );
    });
    cy.docByTitle("The Exodus").then((ev) =>
      cy.get(`[data-testid=map] [data-testid=map-event][data-id="${ev.id}"]`).should("not.exist"),
    );
    // A mark's click opens its Place's card, the Event highlighted there (#438);
    // a double-click opens the Event.
    cy.docByTitle("Solomon's temple built").then((ev) => {
      const mark = () => cy.get(`[data-testid=map] [data-testid=map-event][data-id="${ev.id}"]`);
      mark().click({ force: true });
      cy.docByTitle("Jerusalem").then((p) => cy.get("[data-testid=map-pin-card]").should("have.attr", "data-id", p.id));
      cy.get(`[data-testid=map-pin-card-event][data-id="${ev.id}"]`).should("have.attr", "data-highlighted", "true");
      mark().dblclick({ force: true });
    });
    cy.hubTitle("Solomon's temple built");
  });

  it("names an Event in a tooltip above its mark, on hover and on keyboard focus", () => {
    goToMap();
    setPeriod("1100", "1000");
    revealPin("Jerusalem");
    mapSettled();
    cy.docByTitle("Solomon's temple built").then((ev) => {
      const mark = () => cy.get(`[data-testid=map] [data-testid=map-event][data-id="${ev.id}"]`);
      const icon = () => mark().parents(".map-event-icon");
      const tip = () => icon().find("[data-testid=map-tip]");
      // The Map's own tooltip, not the browser's, which would double it.
      icon().should("not.have.attr", "title");
      icon().should("have.attr", "aria-label", "Solomon's temple built");
      tip().should("not.be.visible");
      icon().trigger("mouseenter", { force: true });
      tip().should("be.visible").and("have.text", "Solomon's temple built");
      mark().then(($m) =>
        tip().should(($t) => {
          const m = $m[0].getBoundingClientRect();
          const t = $t[0].getBoundingClientRect();
          expect(t.bottom, "above the mark").to.be.at.most(m.top);
          expect(Math.abs((t.left + t.right) / 2 - (m.left + m.right) / 2), "centred on it").to.be.lessThan(2);
        }),
      );
      icon().trigger("mouseleave", { force: true });
      tip().should("not.be.visible");
      icon().focus();
      tip().should("be.visible");
      icon().blur();
      tip().should("not.be.visible");
    });
  });

  it("offers and draws only the Journeys that overlap the Period", () => {
    goToMap();
    cy.get("[data-testid=map-journeys]").click();
    cy.contains("[data-testid=map-journey]", "Paul's second missionary journey").click();
    cy.closePopover();
    cy.get("[data-testid=map] .map-route").should("have.length.greaterThan", 0);
    // The Exodus route's years: Paul's journey lies wholly outside them.
    setPeriod("1520", "1470");
    cy.get("[data-testid=map] .map-route").should("not.exist");
    cy.get("[data-testid=map-journeys]").click();
    cy.get("[data-testid=map-journeys-list]").should("contain", "The Exodus route");
    cy.get("[data-testid=map-journeys-list]").should("not.contain", "Paul's second missionary journey");
    cy.closePopover();
    // Cleared, Paul's route comes back: it was never switched off.
    cy.get("[data-testid=period-clear]").click();
    cy.get("[data-testid=map] .map-route").should("have.length.greaterThan", 0);
  });

  // Places and Tags in the shared filter (CONTEXT.md: Period, Character).
  const pickPlace = (title: string) => {
    cy.get("[data-testid=period-places]").click();
    cy.get("[data-testid=period-places-search]").clear().type(title);
    cy.docByTitle(title).then((p) =>
      cy.get(`[data-testid=period-place-option][data-id="${p.id}"]`).click(),
    );
    cy.closePopover();
  };

  it("draws only the Places chosen, any of them", () => {
    goToMap();
    cy.get("[data-testid=map] [data-testid=map-pin]").should("have.length.greaterThan", 2);
    pickPlace("Jerusalem");
    pickPlace("Bethlehem");
    cy.docByTitle("Jerusalem").then((jerusalem) =>
      cy.docByTitle("Bethlehem").then((bethlehem) =>
        drawnIds().should("deep.equal", [jerusalem.id, bethlehem.id].sort()),
      ),
    );
    // A chip removes its Place; the last one gone, every Place is back.
    cy.get("[data-testid=period-place-remove]").first().click();
    cy.get("[data-testid=period-place-remove]").click();
    cy.get("[data-testid=map] [data-testid=map-pin]").should("have.length.greaterThan", 2);
  });

  it("draws only the Places inside a chosen region, and only in its own years", () => {
    goToMap();
    pickPlace("Judah");
    // Judah's Border takes in Jerusalem, Bethlehem and Anathoth; Corinth and
    // Babylon lie outside it.
    for (const inside of ["Jerusalem", "Bethlehem", "Anathoth"])
      cy.docByTitle(inside).then((p) => cy.get(drawnSelector(p.id)).should("exist"));
    for (const outside of ["Corinth", "Babylon"])
      cy.docByTitle(outside).then((p) => cy.get(drawnSelector(p.id)).should("not.exist"));
    // In its own years, its card lists who is in the Places inside it.
    setPeriod("640", "580");
    cy.docByTitle("Judah").then((judah) =>
      cy.get(`[data-testid=map] [data-testid=map-pin][data-id="${judah.id}"]`).click({ force: true }),
    );
    cy.docByTitle("Jeremiah").then((jeremiah) =>
      cy.get(`[data-testid=map-pin-card-character][data-id="${jeremiah.id}"]`).should("exist"),
    );
    cy.get("[data-testid=map-pin-card-close]").click();
    // After the kingdom fell (607 BCE) it contains nothing: a changed rule
    // is another Place.
    setPeriod("500", "400");
    cy.docByTitle("Jerusalem").then((p) => cy.get(drawnSelector(p.id)).should("not.exist"));
    cy.get("[data-testid=period-clear]").click();
    cy.get("[data-testid=period-place-remove]").click();
  });

  it("keeps a Place for a shared Tag carried by what is there in the Period", () => {
    // "prayer" is on no Place, but on Solomon's temple, built in Jerusalem
    // in 1034 BCE, and on the Exodus, which set out from Egypt.
    cy.get("[data-testid=nav-timeline]").click();
    cy.get("[data-testid=tl-tags]").click();
    cy.get("[data-slot=popover-content]").contains("button", "prayer").click();
    cy.closePopover();
    goToMap();
    cy.get("[data-testid=period-tag][data-id=prayer]").should("exist");
    cy.docByTitle("Jerusalem").then((p) => cy.get(drawnSelector(p.id)).should("exist"));
    cy.docByTitle("Corinth").then((p) => cy.get(drawnSelector(p.id)).should("not.exist"));
    setPeriod("1100", "1000");
    cy.docByTitle("Jerusalem").then((jerusalem) => drawnIds().should("deep.equal", [jerusalem.id]));
    // The chip drops the Tag on both views.
    cy.get("[data-testid=period-tag-remove]").click();
    cy.get("[data-testid=nav-timeline]").click();
    cy.get("[data-testid=period-tag]").should("not.exist");
  });

  it("lists the Characters here on a Place's pin card in a Period", () => {
    goToMap();
    setPeriod("1100", "1000");
    // David names Jerusalem in his `places`, and lives 1107–1037 BCE.
    revealPin("Jerusalem");
    cy.contains("[data-testid=map-pin]", "Jerusalem").find(".map-pin").click({ force: true });
    cy.docByTitle("Jerusalem").then((p) =>
      cy.get("[data-testid=map-pin-card]").should("have.attr", "data-id", p.id),
    );
    cy.docByTitle("David").then((david) =>
      cy.get(`[data-testid=map-pin-card-character][data-id="${david.id}"]`).should("exist"),
    );
    // Paul is in Ephesus only in his own century.
    cy.docByTitle("Paul").then((paul) =>
      cy.get(`[data-testid=map-pin-card-character][data-id="${paul.id}"]`).should("not.exist"),
    );
    cy.get("[data-testid=map-pin-card-close]").click();
    cy.get("[data-testid=map-pin-card]").should("not.exist");
    // A Character's name opens the Character.
    cy.contains("[data-testid=map-pin]", "Jerusalem").find(".map-pin").click({ force: true });
    cy.get("[data-testid=map-pin-card-character]").contains("David").click();
    cy.hubTitle("David");
  });

  it("lists a Character born at a Place on its pin card only in a Period holding that Date", () => {
    goToMap();
    // Jesus was born in Bethlehem in 2 BCE (`born_place`); he names it
    // nowhere else, so the tie holds at that Date alone.
    setPeriod("5", "1");
    revealPin("Bethlehem");
    cy.contains("[data-testid=map-pin]", "Bethlehem").find(".map-pin").click({ force: true });
    cy.docByTitle("Jesus").then((jesus) =>
      cy.get(`[data-testid=map-pin-card-character][data-id="${jesus.id}"]`).should("exist"),
    );
    cy.get("[data-testid=map-pin-card-close]").click();
    // In 10–20 CE he is alive, but was not born then: Bethlehem has nobody.
    cy.get("[data-testid=period]").click();
    cy.get("[data-testid=period-from]").clear().type("10");
    cy.get("[data-testid=period-from-era]").click().should("have.attr", "data-bce", "false");
    cy.get("[data-testid=period-to]").clear().type("20");
    cy.get("[data-testid=period-to-era]").click().should("have.attr", "data-bce", "false");
    cy.closePopover();
    cy.contains("[data-testid=map-pin]", "Bethlehem").find(".map-pin").click({ force: true });
    cy.get("[data-testid=map-pin-card]").should("exist");
    // A part with nothing in it is left out (#437).
    cy.get("[data-testid=map-pin-card-characters]").should("not.exist");
    cy.get("[data-testid=map-pin-card-close]").click();
    cy.get("[data-testid=period-clear]").click();
  });
});
