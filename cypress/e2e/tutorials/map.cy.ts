// Walks the Map & Journeys Tutorial (docs/tutorials/map.en.md) step by step
// on the demo vault, so a change to the Map that outdates the Tutorial fails
// here (PLAN §25.13). The walk asserts on pins, names, routes and the map type, never on what
// the map draws under them.
import { clusterSelector, drawnIds, drawnSelector, mapFitted, mapSettled, mapSettledAt, placeCorners, revealPin, showAll } from "../../support/map";
import { emptyLand, lngLatAt, rightClickMap } from "../../support/mapPoint";
import { until } from "../../support/until";
import { vaultFile } from "../../support/vault";

describe("Tutorial: Map & Journeys", () => {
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
    cy.openApp();
  });

  const markers = () => cy.get("[data-testid=map] [data-testid=map-pin]");
  const pin = (title: string) => cy.contains("[data-testid=map-pin]", title);
  // The demo vault's Judah has a Border of its own; the walk draws Egypt's.
  const egyptBorder = () =>
    cy.docByTitle("Egypt").then((egypt) => cy.get(`[data-testid=map-border][data-id=${egypt.id}]`));

  it("can be followed to the end", () => {
    // Opened from a Place's Hub, which lists it, the way a user who is
    // looking at a Place would come to it.
    cy.openDoc("Corinth");
    cy.hubTitle("Corinth");
    cy.openTutorial("map");

    // 1. The Map first opens on Israel and the Jordan valley, and Show all
    //    fits every Place. Every Place with coordinates is a pin shaped by its
    //    kind; a region is a name alone; the legend, in Display, lists the kinds;
    //    a click opens a pin's card, and Open Hub or a double-click opens the Hub.
    //    Coming back, the Map is where it was left.
    cy.tutorialStep(0);
    cy.tutorialCommand("nav.map");
    mapSettled();
    cy.docByTitle("Jerusalem").then((p) => cy.get(drawnSelector(p.id)).should("exist"));
    cy.docByTitle("Corinth").then((p) => cy.get(drawnSelector(p.id)).should("not.exist"));
    mapFitted();
    // Every Place, alone or in a Cluster (step 2), each pin and Cluster named.
    cy.query<{ id: string }[]>({ kind: "places" }).then((places) => {
      drawnIds().should("deep.equal", places.map((p) => p.id).sort());
      cy.get("[data-testid=map] [data-testid=map-pin], [data-testid=map] [data-testid=map-cluster]").then(($marks) =>
        cy.get("[data-testid=map] .map-name").should("have.length", $marks.length),
      );
    });
    pin("Mount Sinai").should("have.attr", "data-kind", "mountain");
    pin("Egypt").should("have.class", "no-pin");
    // Display holds the map type, Colour by and the legend, open at first on a computer.
    cy.get("[data-testid=map-panel] [data-testid=map-legend-kind]").should("contain", "Mountain");
    cy.get("[data-testid=map-panel] [data-testid=map-type]").should("be.visible");
    pin("Corinth").find(".map-pin").click({ force: true });
    cy.docByTitle("Corinth").then((p) => cy.get("[data-testid=map-pin-card]").should("have.attr", "data-id", p.id));
    cy.get("[data-testid=map-pin-card-height]").should("contain", "above sea level");
    cy.get("[data-testid=map-pin-card-open]").click();
    cy.hubTitle("Corinth");
    cy.tutorialCommand("nav.map");
    cy.get("[data-testid=map]").should("exist");
    pin("Corinth").find(".map-pin").dblclick({ force: true });
    cy.hubTitle("Corinth");
    // Cmd/Ctrl-click on Show on map: the Map beside the page, which stays in its Pane.
    cy.get("[data-testid=hub-map]").click({ ctrlKey: true });
    mapSettledAt("[data-testid=pane][data-pane=1] [data-testid=map]");
    cy.docByTitle("Corinth").then((p) =>
      cy.get("[data-testid=pane][data-pane=1] [data-testid=map-pin-card]").should("have.attr", "data-id", p.id),
    );
    cy.get("[data-testid=pane][data-pane=0] [data-testid=hub-map]").should("exist");
    cy.runCommand("Close Pane");
    cy.get("[data-testid=pane]").should("have.length", 1);
    cy.hubTitle("Corinth");
    // Show on map, from a Place's Hub and an Event's: the Map at the Place, its card open.
    cy.get("[data-testid=hub-map]").click();
    mapSettled();
    cy.docByTitle("Corinth").then((p) => cy.get("[data-testid=map-pin-card]").should("have.attr", "data-id", p.id));
    cy.openDoc("Paul in Rome");
    cy.get("[data-testid=event-show-on-map]").click();
    mapSettled();
    cy.docByTitle("Rome").then((p) => cy.get("[data-testid=map-pin-card]").should("have.attr", "data-id", p.id));
    cy.get("[data-testid=map-pin-card-close]").click();
    cy.get("[data-testid=map-pin-card]").should("not.exist");
    mapFitted();
    cy.tutorialNext();

    // 2. Pins that would overlap are one Cluster, named after the
    //    most-mentioned: Jerusalem's, which a click zooms apart, Gethsemane
    //    beside it. (The list at the closest zoom:
    //    cypress/component/map-clusters.cy.ts.)
    cy.tutorialStep(1);
    cy.docByTitle("Gethsemane").then((geth) =>
      cy
        .get(`[data-testid=map] ${clusterSelector(geth.id)}`)
        .find(".map-name")
        .invoke("text")
        .should("match", /^Jerusalem \+\d+$/),
    );
    cy.get("[data-testid=map-legend-kind]").should("contain", "Site");
    revealPin("Gethsemane");
    pin("Jerusalem").should("exist");
    mapFitted();
    cy.tutorialNext();

    // 3. Map type: Topographic is chosen at once, on the same map; Atlas, the
    //    default, comes back.
    cy.tutorialStep(2);
    cy.get("[data-testid=map]").should("have.attr", "data-map-type", "atlas");
    cy.get("[data-testid=map-type-topographic]").click();
    cy.get("[data-testid=map]").should("have.attr", "data-map-type", "topographic");
    cy.get("[data-testid=map-type-topographic]").should("have.attr", "data-state", "on");
    // Contours come in closer than the fitted view; map.cy.ts checks them.
    cy.get("[data-testid=map-type-atlas]").click();
    cy.get("[data-testid=map]").should("have.attr", "data-map-type", "atlas");
    cy.get("[data-testid=map-type-atlas]").should("have.attr", "data-state", "on");
    cy.tutorialNext();

    // 4. The search goes to Corinth and opens its card, hiding nothing; its
    //    "Show only matches", Tags, Books and Only Places something mentions
    //    narrow the Places, each written out on the row with its own ✕; Clear
    //    filters restores.
    cy.tutorialStep(3);
    markers().its("length").then((all) => {
      cy.get("[data-testid=map-search]").type("corin");
      cy.contains("[data-testid=map-search-option]", "Corinth").click();
      cy.get("[data-testid=map-pin-card]").should("contain", "Corinth");
      cy.get("[data-testid=map-filter-row]").should("have.attr", "data-active", "0");
      cy.get("[data-testid=map-pin-card]").type("{esc}");
      cy.get("[data-testid=map-pin-card]").should("not.exist");
      // Zoomed in on Corinth: the next filter fits the Map to what it keeps.
      cy.get("[data-testid=map-tags]").click();
      cy.get("[data-testid=tl-filter-tags] [data-value=prayer]").click();
      cy.closePopover();
      cy.get("[data-testid=period-tag]").should("have.text", "prayer");
      markers().should("have.length.lessThan", all);
      cy.get("[data-testid=period-tag-remove]").click();
      cy.get("[data-testid=map-books]").click();
      cy.contains("[data-testid=map-filter-books] button", "Exodus").click();
      cy.closePopover();
      cy.get("[data-testid=map-active-book]").should("have.text", "Exodus");
      cy.get("[data-testid=map-active-book-remove]").click();
      cy.get("[data-testid=map-search]").type("corin");
      cy.get("[data-testid=map-search-only]").click();
      markers().should("have.length", 1);
      cy.get("[data-testid=map] .map-name").should("contain", "Corinth");
      cy.get("[data-testid=map-active-title]").should("contain", "corin");
      cy.get("[data-testid=map-filter-row]").should("have.attr", "data-active", "1");
      cy.get("[data-testid=map-mentioned-only]").click();
      cy.get("[data-testid=map-filter-row]").should("have.attr", "data-active", "2");
      cy.get("[data-testid=map-filter-clear]").click();
      cy.get("[data-testid=map-filter-row]").should("have.attr", "data-active", "0");
      showAll(); // still close in on Corinth: the pins out of view are not drawn
      markers().should("have.length", all);
    });
    cy.tutorialNext();

    // 5. Colour by Book: two Books compared, Jerusalem split between them,
    //    the rest grey; the legend's ✕ drops one.
    cy.tutorialStep(4);
    // In the Map's panel, open at first on a computer.
    cy.get("[data-testid=map-panel] [data-testid=map-color-by-book]").click();
    cy.get("[data-testid=map-color-values] button").contains("Exodus").click();
    cy.get("[data-testid=map-color-values] button").contains("1 Kings").click();
    pin("Rome").should("have.class", "is-muted");
    // Out of its Cluster, Jerusalem's pin is split between the two Books.
    revealPin("Jerusalem");
    pin("Jerusalem").find(".map-pin-disc path").should("have.length", 2);
    showAll();
    cy.get("[data-testid=map-legend-uncolor]").first().click();
    cy.get("[data-testid=map-legend-color]").should("have.length", 1);
    // Back to Kind, so the steps after see pins in their kinds' colours.
    cy.get("[data-testid=map-color-by-kind]").click();
    cy.tutorialNext();

    // 6. A Journey switched on in Journeys draws its numbered route; Antioch carries both visits.
    cy.tutorialStep(5);
    cy.get("[data-testid=map] .map-route").should("not.exist");
    cy.get("[data-testid=map-journeys]").click();
    cy.contains("[data-testid=map-journey]", "Paul's second missionary journey")
      .find("[data-testid=map-journey-dates]")
      .should("have.text", "c. 49 CE – c. 52 CE");
    cy.contains("[data-testid=map-journey]", "Paul's second missionary journey").click();
    cy.closePopover();
    cy.get("[data-testid=map] .map-route").should("have.length.greaterThan", 0);
    cy.get("[data-testid=map] .map-arrow").should("have.length.greaterThan", 0);
    pin("Antioch").find("[data-testid=map-stop-number]").should("contain", "1").and("contain", "6");
    // Turn it off again, so the next steps see ordinary Places only.
    cy.get("[data-testid=map-journeys]").click();
    cy.contains("[data-testid=map-journey]", "Paul's second missionary journey").click();
    cy.closePopover();
    cy.get("[data-testid=map] .map-route").should("not.exist");
    cy.tutorialNext();

    // 7. Follow Paul's second missionary journey: the panel and its Stops,
    //    Troas kept with why, Corinth's distance from Antioch and its Events,
    //    no Next on the last Stop, Previous back; closing puts the view back.
    cy.tutorialStep(6);
    mapSettled();
    cy.get("[data-testid=map]").then(($m) => {
      const before = { center: $m.attr("data-center"), zoom: $m.attr("data-zoom") };
      cy.get("[data-testid=map-journeys]").click();
      cy.contains("[data-testid=map-journey]", "Paul's second missionary journey")
        .parent()
        .find("[data-testid=map-journey-follow]")
        .click();
      cy.get("[data-testid=map-follow]").should("be.visible").and("have.focus");
      cy.get("[data-testid=map-follow-title]").should("have.text", "Paul's second missionary journey");
      cy.get("[data-testid=map-follow-stop]").should("have.length", 6);
      cy.get("[data-testid=map] .map-route").should("have.length.greaterThan", 0);
      cy.get("[data-testid=map] [data-testid=map-pin][data-current=true]").should("contain", "Antioch");
      cy.get("[data-testid=map-follow-next]").click();
      cy.get("[data-testid=map-follow-stop][aria-current=step] [data-testid=map-follow-stop-title]").should("have.text", "Troas");
      cy.get("[data-testid=map-follow-stop][aria-current=step] [data-testid=map-follow-why]").should("have.attr", "data-status", "no_coords");
      cy.get("[data-testid=map] [data-testid=map-pin][data-current=true]").should("not.exist");
      cy.get("[data-testid=map-follow-next]").click();
      cy.get("[data-testid=map-follow-stop][aria-current=step]").within(() => {
        cy.get("[data-testid=map-follow-stop-title]").should("have.text", "Corinth");
        cy.get("[data-testid=map-follow-distance]").should("contain", "Antioch").and("contain", "km");
        cy.get("[data-testid=map-follow-climb]").should("exist");
        cy.get("[data-testid=map-follow-event]").then(($e) =>
          expect([...$e].map((el) => el.textContent)).to.deep.equal(["Paul in Corinth", "Gallio proconsul of Achaia"]),
        );
      });
      cy.get("[data-testid=map] [data-testid=map-pin][data-current=true]").should("contain", "Corinth");
      for (let i = 0; i < 3; i++) cy.get("[data-testid=map-follow-next]").click();
      cy.get("[data-testid=map-follow-stop][aria-current=step]").should("have.attr", "data-n", "6");
      cy.get("[data-testid=map-follow-next]").should("not.exist");
      cy.get("[data-testid=map-follow-previous]").click();
      cy.get("[data-testid=map-follow-stop][aria-current=step] [data-testid=map-follow-stop-title]").should("have.text", "Jerusalem");
      cy.get("[data-testid=map-follow-stop][data-n=4]").click();
      cy.get("[data-testid=map] [data-testid=map-pin][data-current=true]").should("contain", "Ephesus");
      cy.get("[data-testid=map-follow-close]").click();
      cy.get("[data-testid=map-follow]").should("not.exist");
      cy.get("[data-testid=map-journeys]").should("have.focus").and("have.attr", "data-active", "0");
      cy.get("[data-testid=map] .map-route").should("not.exist");
      mapSettled();
      cy.get("[data-testid=map]").should("have.attr", "data-center", before.center).and("have.attr", "data-zoom", before.zoom);
    });
    cy.tutorialNext();

    // 8. Measure from Jerusalem's card to Rome: a line, the straight-line
    //    distance and the height; Escape ends it, back on the Map (PLAN §57).
    cy.tutorialStep(7);
    revealPin("Jerusalem");
    pin("Jerusalem").find(".map-pin").click({ force: true });
    cy.get("[data-testid=map-pin-card-measure]").click();
    cy.get("[data-testid=map-pin-card]").should("not.exist");
    cy.get("[data-testid=map-measure]").should("have.attr", "data-state", "choosing");
    cy.get("[data-testid=map-measure-help]").should("contain", "Jerusalem");
    showAll();
    revealPin("Rome");
    pin("Rome").find(".map-pin").click({ force: true });
    cy.get("[data-testid=map-measure]").should("have.attr", "data-state", "measured");
    cy.get("[data-testid=map-measure-between]").should("have.text", "Jerusalem to Rome");
    cy.get("[data-testid=map-measure-distance]")
      .should("contain", "in a straight line")
      .and(($d) => expect(Number($d.attr("data-distance"))).to.be.within(2295, 2315));
    cy.get("[data-testid=map-measure-height]").should("have.attr", "data-way", "lower");
    cy.get("[data-testid=map] [data-testid=map-measure-line]").should("exist");
    cy.get("[data-testid=map-measure]").type("{esc}");
    cy.get("[data-testid=map-measure]").should("not.exist");
    cy.get("[data-testid=map] .maplibregl-canvas").should("have.focus");
    showAll();
    cy.tutorialNext();

    // 9. New Place here: a right-click on empty land opens the New Place
    //    window with the point's position; Cancel writes nothing; Create keeps
    //    the Map, the new pin where pointed (PLAN §57).
    cy.tutorialStep(8);
    mapSettled();
    cy.query<{ id: string }[]>({ kind: "places" }).then((before) => {
      emptyLand().then((p) => {
        rightClickMap(p);
        cy.get("[data-testid=map-new-place-here]").should("have.focus").click();
        cy.get("[data-testid=new-doc-form]").should("be.visible");
        cy.get("[data-testid=new-doc-cancel]").click();
        cy.get("[data-testid=new-doc-form]").should("not.exist");
        cy.query<{ id: string }[]>({ kind: "places" }).should("have.length", before.length);
        rightClickMap(p);
        cy.get("[data-testid=map-new-place-here]").click();
        lngLatAt(p).then(({ lat, lng }) => {
          cy.get("[data-testid=new-lat]").should(($i) => expect(Number($i.val())).to.be.closeTo(lat, 0.02));
          cy.get("[data-testid=new-lon]").should(($i) => expect(Number($i.val())).to.be.closeTo(lng, 0.02));
        });
        cy.get("[data-testid=new-doc-title]").type("Pointed Place");
        cy.get("[data-testid=submit-doc]").click();
        cy.get("[data-testid=new-doc-form]").should("not.exist");
        cy.get("[data-testid=map]").should("exist");
        cy.get("[data-testid=map] .maplibregl-canvas").should("have.focus");
        revealPin("Pointed Place");
        pin("Pointed Place").should("exist");
      });
    });
    // Gone again, so the steps after see the demo's own Places fitted.
    cy.openDoc("Pointed Place");
    cy.hubTitle("Pointed Place");
    cy.get("button[aria-label='Delete']").first().click();
    cy.get("[data-testid=confirm-delete]").click();
    // Deleting goes back to the Map, the page the Hub was opened from.
    cy.get("[data-testid=map]").should("exist");
    pin("Pointed Place").should("not.exist");
    showAll();
    cy.tutorialNext();

    // 10. A Period, typed or dragged, shows the Events of those years beside
    //    their Places; the slider's ✕ closes it, the Period staying; the
    //    Timeline shows the same Period; its ✕ brings all back.
    cy.tutorialStep(9);
    cy.get("[data-testid=map] [data-testid=map-event], [data-testid=map] [data-testid=map-cluster-events]").should("not.exist");
    cy.get("[data-testid=period]").click();
    cy.get("[data-testid=period-from]").type("1100");
    cy.get("[data-testid=period-to]").type("1000");
    cy.closePopover();
    cy.get("[data-testid=period-text]").should("contain", "1100–1000 BCE");
    // A Cluster's one diamond lists its Places' Events, each with its Place;
    // choosing one opens its Place's card, that Event highlighted.
    showAll();
    cy.docByTitle("Jerusalem").then((jer) =>
      cy.get(`[data-testid=map] [data-testid=map-cluster-events][data-ids~="${jer.id}"]`).click({ force: true }),
    );
    cy.docByTitle("Solomon's temple built").then((ev) => {
      cy.get(`[data-testid=map-cluster-event][data-id="${ev.id}"]`).should("contain", "Jerusalem").click();
      cy.get(`[data-testid=map-pin-card-event][data-id="${ev.id}"]`).should("have.attr", "data-highlighted", "true");
      // Jerusalem out of the Cluster, its own diamonds stand beside its pin.
      cy.get(`[data-testid=map] [data-testid=map-event][data-id="${ev.id}"]`).should("exist");
    });
    cy.get("[data-testid=map-pin-card-close]").click();
    // A pin's card lists the Characters there in the Period.
    revealPin("Jerusalem");
    cy.contains("[data-testid=map-pin]", "Jerusalem").find(".map-pin").click({ force: true });
    cy.docByTitle("David").then((david) =>
      cy.get(`[data-testid=map-pin-card-character][data-id="${david.id}"]`).should("exist"),
    );
    cy.get("[data-testid=map-pin-card-close]").click();
    showAll();
    // Places draws only the Places picked.
    cy.get("[data-testid=period-places]").click();
    cy.get("[data-testid=period-places-search]").type("Jerusalem");
    cy.docByTitle("Jerusalem").then((p) =>
      cy.get(`[data-testid=period-place-option][data-id="${p.id}"]`).click(),
    );
    cy.closePopover();
    markers().should("have.length", 1);
    cy.get("[data-testid=period-place-remove]").click();
    // The slider's middle moves the Period whole.
    cy.get("[data-testid=period-slider-middle]").focus().type("{shift}{rightarrow}");
    cy.get("[data-testid=period-text]").should("contain", "1090–990 BCE");
    cy.get("[data-testid=period-slider-close]").click();
    cy.get("[data-testid=period-slider]").should("not.exist");
    cy.get("[data-testid=period-text]").should("contain", "1090–990 BCE");
    cy.get("[data-testid=nav-timeline]").click();
    cy.get("[data-testid=period-text]").should("contain", "1090–990 BCE");
    cy.runCommand("Go to Map");
    cy.get("[data-testid=period-clear]").click();
    cy.get("[data-testid=map] [data-testid=map-event]").should("not.exist");
    cy.tutorialNext();

    // 11. A Place's kind is picked on its Hub, or made there; the gazetteer fills
    //    in the rest, after naming what it would change.
    cy.tutorialStep(10);
    cy.openDoc("Patmos");
    cy.hubTitle("Patmos");
    cy.get("[data-testid=kind-picker]").should("have.attr", "data-kind", "region").click();
    cy.get("[data-testid=kind-new]").click();
    cy.get("[data-testid=kind-new-name]").type("Island");
    cy.get("[data-testid=kind-icon][data-icon=sailboat]").click();
    cy.get("[data-testid=kind-new-save]").click();
    cy.get("[data-testid=kind-picker]").should("have.attr", "data-kind", "Island");
    cy.runCommand("Go to Map");
    showAll(); // left close in on Jerusalem, the last Place picked
    revealPin("Patmos"); // in Ephesus's Cluster until then
    pin("Patmos").should("have.attr", "data-kind", "Island");
    cy.get("[data-testid=map-legend-kind]").should("contain", "Island");
    // Every demo Place already has a kind, so the gazetteer has nothing to add.
    cy.tutorialCommand("map.fill_kinds");
    cy.contains("Every Place the gazetteer knows already has a kind.").should("exist");
    cy.tutorialNext();

    // 12. Troas has no coordinates: Set location from the bundled list puts it on the Map.
    cy.tutorialStep(11);
    cy.get("[data-testid=map] .map-name").should("not.contain", "Troas");
    cy.openDoc("Troas");
    cy.hubTitle("Troas");
    cy.get("button[aria-label='Set location']").click();
    cy.get("[data-testid=set-location]").should("be.visible");
    // A Passage lists the places it names, in verse order: Troas at 16:8.
    cy.get("[data-testid=gazetteer] input").type("Ac 16:6-10");
    cy.get("[data-testid=gazetteer-option]")
      .contains("[data-testid=place-row-name]", /^Troas$/)
      .closest("[data-testid=gazetteer-option]")
      .find("[data-testid=place-row-verses]")
      .should("have.text", "Acts 16:8, 16:11, 20:5");
    cy.get("[data-testid=gazetteer] input").clear().type("Alexandria Troas");
    // Found by its modern name too; its row reads the verses that name it.
    cy.get("[data-testid=gazetteer-option]")
      .first()
      .within(() => {
        cy.get("[data-testid=place-row-name]").should("have.text", "Troas");
        cy.get("[data-testid=place-row-verses]").should("have.text", "Acts 16:8, 16:11, 20:5");
        cy.get("[data-testid=place-row-count]").should("have.text", "6 verses");
      });
    cy.get("[data-testid=gazetteer-option]").contains("[data-testid=place-row-name]", /^Troas$/).click();
    // The Coordinates field shows what the lookup picked; one could type them there too.
    cy.get("[data-testid=set-location-coords]").should("have.value", "39.7519, 26.1586");
    cy.contains("button", "Use this location").click();
    cy.get("[data-testid=set-location]").should("not.exist");
    cy.get("[data-testid=property-lat] input").should("have.value", "39.7519");
    cy.runCommand("Go to Map");
    cy.get("[data-testid=map] .map-name").should("contain", "Troas");
    cy.tutorialNext();

    // 13. A region's Border: drawn from its Hub, filled on the Map, edited, deleted.
    cy.tutorialStep(12);
    cy.openDoc("Egypt");
    cy.hubTitle("Egypt");
    cy.get("[data-testid=hub-border-draw]").should("contain", "Draw Border").click();
    cy.get("[data-testid=border-toolbar]").should("be.visible");
    placeCorners([[200, 150], [320, 150], [320, 260], [200, 260]]);
    cy.get("[data-testid=border-toolbar]").should("not.exist");
    egyptBorder().should("have.length", 1);
    cy.openDoc("Egypt");
    cy.get("[data-testid=hub-border-draw]").should("contain", "Edit Border").click();
    cy.get("[data-testid=border-corner]").should("have.length", 4);
    cy.get("[data-testid=border-save]").click();
    // Saved, the drawing closes: one started before then would close with it.
    cy.get("[data-testid=border-toolbar]").should("not.exist");
    cy.tutorialCommand("map.draw_border");
    cy.docByTitle("Egypt").then((egypt) => cy.get("[data-testid=border-region]").select(egypt.id));
    cy.get("[data-testid=border-delete]").click();
    cy.get("[data-testid=confirm-batch]").click();
    egyptBorder().should("not.exist");
    pin("Egypt").should("have.class", "no-pin");
    // Use the rough one that comes with the app: drawn, and said to be
    // approximate until it is edited. Deleted, it is offered again.
    cy.openDoc("Egypt");
    cy.hubTitle("Egypt");
    cy.tutorialCommand("map.rough_border");
    cy.get("[data-testid=border-rough]").should("contain", "approximate").and("contain", "OpenBible.info");
    cy.get("[data-testid=hub-border-rough]").should("not.exist");
    cy.runCommand("Go to Map");
    // On the Map: a soft, faded edge instead of a line, which the legend explains.
    egyptBorder().should("have.length", 1).and("have.attr", "data-rough", "true");
    cy.docByTitle("Egypt").then((egypt) =>
      cy.get(`[data-testid=map] [data-testid=map-border-edge][data-id="${egypt.id}"]`).should("have.length.greaterThan", 1),
    );
    cy.get("[data-testid=map-legend-rough-border]").should("contain", "Rough Border");
    cy.openDoc("Egypt");
    cy.get("[data-testid=hub-border-draw]").should("contain", "Edit Border").click();
    cy.get("[data-testid=border-corner]").should("have.length.greaterThan", 3);
    cy.get("[data-testid=border-save]").click();
    cy.get("[data-testid=border-toolbar]").should("not.exist");
    // Edited, it is drawn as any Border: a line, and nothing for the legend to explain.
    egyptBorder().should("have.length", 1).and("not.have.attr", "data-rough");
    cy.get("[data-testid=map] [data-testid=map-border-edge]").should("not.exist");
    cy.get("[data-testid=map-legend-rough-border]").should("not.exist");
    cy.openDoc("Egypt");
    cy.get("[data-testid=border-file]").should("exist");
    cy.get("[data-testid=border-rough]").should("not.exist");
    cy.get("[data-testid=hub-border-delete]").click();
    cy.get("[data-testid=confirm-batch]").click();
    cy.get("[data-testid=hub-border-rough]").should("exist");
    // Import one instead, from the region's page: both pieces are drawn.
    cy.tutorialCommand("map.import_border");
    cy.get("[data-testid=border-input]").selectFile("cypress/fixtures/egypt.geojson", { force: true });
    cy.get("[data-testid=border-file]").should("contain", "Egypt.geojson");
    cy.runCommand("Go to Map");
    egyptBorder().should("have.length", 1);
    cy.openDoc("Egypt");
    cy.get("[data-testid=hub-border-delete]").click();
    cy.get("[data-testid=confirm-batch]").click();
    cy.get("[data-testid=border-none]").should("exist");
    // A region known only by its Border has Show on map beside it, which fits
    // the Border with its card open. Its Border removed again, it leaves the Map.
    cy.runCommand("New Place");
    cy.get("[data-testid=new-doc-title]").type("Edom");
    cy.get("[data-testid=new-doc-form] [data-testid=kind-picker]").click();
    cy.get("[data-testid=kind-option][data-kind=region]").click();
    cy.get("[data-testid=new-doc-form]").contains("button", "Create").click();
    cy.hubTitle("Edom");
    cy.get("[data-testid=hub-border-rough]").click();
    cy.get("[data-testid=hub-map]").should("not.exist");
    cy.get("[data-testid=hub-border-show]").should("contain", "Show on map").click();
    mapSettled();
    cy.get("[data-testid=map-pin-card-title]").should("have.text", "Edom");
    cy.get("[data-testid=map-pin-card-close]").click();
    cy.openDoc("Edom", { exact: true });
    cy.get("[data-testid=hub-border-delete]").click();
    cy.get("[data-testid=confirm-batch]").click();
    cy.get("[data-testid=hub-border-show]").should("not.exist");
    cy.tutorialNext();

    // 14. A chosen region draws its Border and the Places inside it, and its
    //    Border only in the years of its own Dates.
    cy.tutorialStep(13);
    cy.runCommand("Go to Map");
    // Edom's Show on map left the Map on its Border: every Place again, Corinth included.
    mapFitted();
    cy.get("[data-testid=period-places]").click();
    cy.get("[data-testid=period-places-search]").type("Judah");
    cy.docByTitle("Judah").then((p) =>
      cy.get(`[data-testid=period-place-option][data-id="${p.id}"]`).click(),
    );
    cy.closePopover();
    cy.get("[data-testid=period]").click();
    cy.get("[data-testid=period-from]").type("640");
    cy.get("[data-testid=period-to]").type("580");
    cy.closePopover();
    cy.get("[data-testid=period-text]").should("contain", "640–580 BCE");
    cy.docByTitle("Judah").then((judah) =>
      cy.get(`[data-testid=map-border][data-id=${judah.id}]`).should("exist"),
    );
    for (const inside of ["Jerusalem", "Bethlehem", "Anathoth"])
      cy.docByTitle(inside).then((p) => cy.get(drawnSelector(p.id)).should("exist"));
    cy.docByTitle("Corinth").then((p) => cy.get(drawnSelector(p.id)).should("not.exist"));
    // Paul's day: the kingdom had ended; its Border is hidden, and the
    // Places inside it go with it.
    cy.get("[data-testid=period]").click();
    cy.get("[data-testid=period-from]").clear().type("30");
    cy.get("[data-testid=period-from-era]").click();
    cy.get("[data-testid=period-to]").clear().type("60");
    cy.get("[data-testid=period-to-era]").click();
    cy.closePopover();
    cy.get("[data-testid=period-text]").should("contain", "30–60 CE");
    cy.docByTitle("Judah").then((judah) =>
      cy.get(`[data-testid=map-border][data-id=${judah.id}]`).should("not.exist"),
    );
    cy.docByTitle("Anathoth").then((p) => cy.get(drawnSelector(p.id)).should("not.exist"));
    cy.get("[data-testid=period-clear]").click();
    cy.get("[data-testid=period-place-remove]").click();
    cy.docByTitle("Corinth").then((p) => cy.get(drawnSelector(p.id)).should("exist"));
    cy.tutorialNext();

    // 15. A picked Bible place says which it is, with Aliases, and carries its
    //     ID; the Stop picker then offers both Antiochs as the user's own (PLAN §43).
    cy.tutorialStep(14);
    cy.tutorialCommand("create.place");
    cy.get("[data-testid=gazetteer] input").type("Antioch");
    // The Vault has one of the places of this name; the others stay pickable.
    cy.get("[data-testid=place-known] [data-testid=place-known-place]")
      .should("have.length", 1)
      .and("contain", "You already have one of the places of this name: Antioch");
    cy.get("[data-testid=gazetteer-option][data-id=ae41ab4][data-recognized]").should("exist");
    cy.get("[data-testid=gazetteer-option]")
      .filter(":has([data-testid=place-row-note]:contains('in Pisidia'))")
      .click();
    cy.get("[data-testid=new-doc-title]").should("have.value", "Antioch (of Pisidia)");
    cy.get("[data-testid=new-doc-alias]").should(($a) =>
      expect([...$a].map((e) => (e as HTMLInputElement).value)).to.deep.equal(["Antioch", "Antioche"]),
    );
    cy.get("[data-testid=new-doc-form]").contains("button", "Create").click();
    cy.hubTitle("Antioch (of Pisidia)");
    cy.get("[data-testid=chips-aliases] [data-testid=chip]").should("contain", "Antioch").and("contain", "Antioche");
    // The ID is in the file, not in the Properties panel.
    cy.get("[data-testid=property-lat]").should("exist");
    cy.get("[data-testid=property-bible_place]").should("not.exist");
    cy.docByTitle("Antioch (of Pisidia)").then((d) => {
      cy.task<string>("file:read", vaultFile(d.path)).then((text) => {
        expect(text).to.match(/^bible_place: a6c704a$/m);
      });
    });
    // The demo Vault's Antioch (Syria) keeps its title.
    cy.docByTitle("Antioch").should("exist");
    cy.openDoc("Paul's second missionary journey");
    cy.hubTitle("Paul's second missionary journey");
    cy.get("[data-testid=journey-add-stop]").click();
    cy.get("[data-testid=journey-stop-input]").type("antioch");
    cy.get("[data-testid=journey-stop-option][data-kind=place][data-recognized]")
      .should("have.length", 2)
      .and("contain", "In your Vault");
    for (const id of ["ae41ab4", "a6c704a"])
      cy.get(`[data-testid=journey-stop-option][data-kind=gazetteer][data-id=${id}]`).should("not.exist");
    cy.get("[data-testid=journey-stop-close]").click();
    cy.tutorialNext();

    // 16. The New Place dialog says the Vault has Ephesus, by its French name,
    //     and opens it; a second one could still be created (PLAN §43).
    cy.tutorialStep(15);
    cy.tutorialCommand("create.place");
    cy.get("[data-testid=gazetteer] input").type("Éphèse");
    cy.get("[data-testid=place-known] [data-testid=place-known-place]")
      .should("have.length", 1)
      .and("contain", "You already have this Place: Ephesus");
    cy.get("[data-testid=new-doc-form]").contains("button", "Create").should("be.enabled");
    cy.get("[data-testid=place-known-open]").click();
    cy.get("[data-testid=new-doc-form]").should("not.exist");
    cy.hubTitle("Ephesus");
    cy.get("[data-testid=hub-header] [data-testid=doc-title]").should("have.focus");
    cy.tutorialNext();

    // 17. A link to a missing page: the dialog that creates it offers the
    //     Bible places list for a Place, searched by the link's name; the page
    //     keeps the link's title, so the link resolves to it (PLAN §43).
    cy.tutorialStep(16);
    cy.bridge("create_document", { docType: "note", title: "On the road to Lystra", fields: {}, body: "Paul came to [[Lystra]].\n" });
    cy.get("[data-testid=group-unresolved]").click();
    cy.get("[data-testid=unresolved-item]").contains("Lystra").click();
    cy.get("[data-testid=create-link]").should("exist");
    cy.get("[data-testid=new-doc-type-place]").click();
    cy.get("[data-testid=create-link] [data-testid=gazetteer] input").should("have.value", "Lystra");
    cy.get("[data-testid=gazetteer-option]").contains("[data-testid=place-row-name]", /^Lystra$/).click();
    cy.get("[data-testid=create-link-place]").should("contain", "Lystra");
    cy.get("[data-testid=create-link-create]").click();
    cy.get("[data-testid=create-link]").should("not.exist");
    cy.hubTitle("Lystra");
    cy.get("[data-testid=backlinks]").should("contain", "On the road to Lystra");
    cy.docByTitle("Lystra").then((d) => {
      cy.task<string>("file:read", vaultFile(d.path)).then((text) => {
        expect(text).to.match(/^bible_place: \w+$/m);
        expect(text).to.match(/^lat: /m);
      });
    });
    cy.runCommand("Go to Map");
    cy.get("[data-testid=map] .map-name").should("contain", "Lystra");
    cy.tutorialNext();

    // 18. Emmaus' possible sites: the main one and how sure it is, a swap that
    //     moves the Place and is taken back, the user's own word, and a site
    //     of the user's own added, edited and removed (PLAN §47).
    cy.tutorialStep(17);
    cy.openDoc("Emmaus", { exact: true });
    cy.hubTitle("Emmaus");
    const siteNames = (expected: string[]) =>
      cy
        .get("[data-testid=possible-site-name]")
        .should(($n) => expect([...$n].map((n) => n.textContent)).to.deep.equal(expected));
    const site = (name: string) => cy.contains("[data-testid=possible-site]", name);
    const emmausFile = (what: string, holds: (text: string) => boolean) =>
      cy.docByTitle("Emmaus").then((d) => until(what, () => cy.task<string>("file:read", vaultFile(d.path)), holds));
    const OWN = "Deir el Azar";
    siteNames(["Qalunya", "Emmaus Nicopolis", "El Qubeibeh", OWN]);
    cy.get("[data-testid=possible-site][data-main]").should("contain", "Qalunya").and("contain", "Main site");
    site(OWN).should("contain", "Yours");
    cy.get("[data-testid=site-certainty]").should("have.attr", "data-by", "list").and("contain", "Uncertain");
    cy.get("[data-testid=possible-sites-more]").should("contain", "Show more possible sites").click();
    cy.get("[data-testid=possible-site]").should("have.length", 7);
    cy.get("[data-testid=possible-sites-more]").click();
    // The Place moves to the site made main, in its file too, and back.
    site("Emmaus Nicopolis").find("[data-testid=site-use-main]").should("contain", "Use as main site").click();
    siteNames(["Emmaus Nicopolis", "Qalunya", "El Qubeibeh", OWN]);
    cy.get("[data-testid=property-lat] input").should("have.value", "31.8393");
    emmausFile("Emmaus moved to Nicopolis", (text) => /^lat: 31\.8393$/m.test(text) && /^lon: 34\.9895$/m.test(text));
    site("Qalunya").find("[data-testid=site-use-main]").click();
    siteNames(["Qalunya", "Emmaus Nicopolis", "El Qubeibeh", OWN]);
    // The user's word, then the list's again.
    cy.get("[data-testid=site-certainty-edit]").should("contain", "Change how sure").click();
    cy.get("[data-testid=site-certainty-likely]").click();
    cy.menuClosed();
    cy.get("[data-testid=site-certainty]").should("have.attr", "data-by", "user").and("contain", "Likely");
    cy.get("[data-testid=site-certainty-edit]").click();
    cy.get("[data-testid=site-certainty-back]").should("contain", "Back to the list").click();
    cy.menuClosed();
    cy.get("[data-testid=site-certainty]").should("have.attr", "data-by", "list");
    // A site of the user's own: added, renamed, removed. The list's have neither button.
    cy.get("[data-testid=site-add]").should("contain", "Add a possible site").click();
    cy.get("[data-testid=site-name]").type("Latrun");
    cy.get("[data-testid=set-location-coords]").type("31.838, 34.98");
    cy.get("[data-testid=set-location-use]").click();
    cy.get("[data-testid=set-location]").should("not.exist");
    siteNames(["Qalunya", "Emmaus Nicopolis", "El Qubeibeh", OWN, "Latrun"]);
    emmausFile("Latrun added", (text) => text.includes("Latrun (31.838, 34.98)"));
    site("El Qubeibeh").find("[data-testid=site-edit], [data-testid=site-remove]").should("not.exist");
    site("Latrun").find("[data-testid=site-edit]").click();
    cy.get("[data-testid=site-name]").clear().type("Latrun abbey");
    cy.get("[data-testid=set-location-use]").click();
    cy.get("[data-testid=set-location]").should("not.exist");
    site("Latrun abbey").find("[data-testid=site-remove]").click();
    siteNames(["Qalunya", "Emmaus Nicopolis", "El Qubeibeh", OWN]);
    emmausFile(
      "Emmaus as it was",
      (text) => /^lat: 31\.7929$/m.test(text) && !text.includes("Latrun") && text.includes("Deir el Azar (31.809, 35.1038)"),
    );
    cy.tutorialNext();

    // 19. The same doubt on the Map: a dashed pin the legend explains, and,
    //     while Emmaus' card is open, its other possible sites as named rings,
    //     one of which names itself and offers the Place's page; nothing is
    //     written from the Map (PLAN §48, item 14).
    cy.tutorialStep(18);
    cy.tutorialCommand("nav.map");
    mapSettled();
    showAll();
    pin("Mount Sinai").should("have.attr", "data-outline", "dashed");
    cy.get("[data-testid=map-legend-uncertain]").should("exist");
    revealPin("Emmaus");
    pin("Emmaus").should("have.attr", "data-outline", "dashed");
    const siteMarks = () => cy.get("[data-testid=map] [data-testid=map-site]");
    siteMarks().should("not.exist");
    cy.docByTitle("Emmaus").then((d) => cy.task<string>("file:read", vaultFile(d.path)).as("emmausBefore"));
    pin("Emmaus").find(".map-pin").click({ force: true });
    cy.get("[data-testid=map-pin-card-title]").should("have.text", "Emmaus");
    cy.get("[data-testid=map-pin-card-certainty]").should("contain", "Uncertain");
    mapSettled();
    // Drawn or counted off screen, they are the Hub's sites outside Show more.
    siteMarks().should("have.length.at.least", 1).each(($m) =>
      expect(["Emmaus Nicopolis", "El Qubeibeh", OWN]).to.include($m.attr("data-name")),
    );
    cy.get("[data-testid=map-pin-card-close]").click();
    siteMarks().should("not.exist");
    pin("Emmaus").find(".map-pin").click({ force: true });
    mapSettled();
    siteMarks().first().then(($m) => {
      const name = $m.attr("data-name")!;
      cy.wrap($m).find(".map-site-ring").click({ force: true });
      cy.get("[data-testid=map-pin-card-site]").should("contain", name);
    });
    cy.get("[data-testid=map-pin-card-title]").should("have.text", "Emmaus");
    cy.get("@emmausBefore").then((before) =>
      cy.docByTitle("Emmaus").then((d) => cy.task<string>("file:read", vaultFile(d.path)).should("equal", before)),
    );
    cy.get("[data-testid=map-pin-card-site-open]").click();
    cy.hubTitle("Emmaus");
    cy.tutorialNext();

    // 20. Two pages of one place made one (ADR 0032, PLAN §49): the files
    //     are named first, Troas is kept, and Undo brings both pages back.
    cy.tutorialStep(19);
    cy.tutorialCommand("create.place");
    cy.get("[data-testid=new-doc-title]").type("Alexandria Troas");
    cy.get("[data-testid=new-doc-form]").contains("button", "Create").click();
    cy.hubTitle("Alexandria Troas");
    cy.docByTitle("Alexandria Troas").then((other) => {
      cy.tutorialCommand("place.merge");
      cy.get("[data-testid=merge-other]").should("have.focus").type("Troas");
      cy.contains("[data-testid=picker-option]", "Troas").click();
      cy.get("[data-testid=merge-keep-other]").should("contain", "Keep Troas").click();
      cy.get("[data-testid=merge-file][data-change=kept]").should("contain", "Troas");
      cy.get("[data-testid=merge-file][data-change=removed]").should("contain", "Alexandria Troas");
      cy.task<boolean>("file:exists", vaultFile(other.path)).should("equal", true);
      cy.get("[data-testid=merge-confirm]").click();
      // Pointed at, the message stays while the files are read: it leaves
      // after 4 seconds, and a slow machine takes longer than that.
      const messages = "[data-sonner-toaster]";
      cy.get("[data-sonner-toast]").contains("button", "Undo").should("exist");
      cy.get(messages).trigger("mousemove", { force: true });
      cy.get("[data-testid=merge-dialog]").should("not.exist");
      cy.hubTitle("Troas");
      cy.get("[data-testid=chips-aliases] [data-testid=chip]").should("contain", "Alexandria Troas");
      cy.task<boolean>("file:exists", vaultFile(other.path)).should("equal", false);
      cy.docByTitle("Troas").then((troas) =>
        cy.task<string>("file:read", vaultFile(troas.path)).should("match", /^bible_place: a91c509$/m),
      );
      cy.get("[data-sonner-toast]").contains("button", "Undo").click();
      cy.get("[data-sonner-toast]").should("contain", "Undone.");
      cy.get(messages).trigger("mouseout", { force: true });
      cy.task<boolean>("file:exists", vaultFile(other.path)).should("equal", true);
      cy.get("[data-testid=chips-aliases] [data-testid=chip]").should("not.exist");
    });
    cy.tutorialNext();

    // 21. Show Places on map from a Note and from a Chapter: the Map on the
    //     Places they are about, the others dimmed, Back to the page, and ✕
    //     shows every Place again (PLAN §57).
    cy.tutorialStep(20);
    // An Event has the same title; only its row shows a Date.
    cy.palette("Paul in Ephesus");
    cy.get("[data-testid=palette] [data-testid=palette-doc]")
      .filter((_, el) => !el.querySelector("[data-testid=event-date]") && !!el.textContent?.includes("Paul in Ephesus"))
      .first()
      .click();
    cy.get("[data-testid=palette]").should("not.exist");
    cy.get("[data-testid=doc-title]").should("have.value", "Paul in Ephesus");
    cy.get("[data-testid=doc-places-map]").should("have.attr", "aria-disabled", "false");
    cy.tutorialCommand("doc.places_on_map");
    mapSettled();
    cy.get("[data-testid=map-places-of-title]").should("have.text", "Places of Paul in Ephesus");
    pin("Ephesus").should("not.have.class", "is-dimmed");
    cy.get("[data-testid=map] .is-dimmed").should("exist");
    cy.runCommand("Back");
    cy.get("[data-testid=doc-title]").should("have.value", "Paul in Ephesus");
    cy.tutorialCommand("nav.passage");
    cy.get("[data-testid=goto-passage] input").type("Acts 19{enter}");
    cy.hubTitle("Acts 19");
    cy.get("[data-testid=hub-places-map]").should("have.attr", "aria-disabled", "false");
    cy.tutorialCommand("doc.places_on_map");
    mapSettled();
    cy.get("[data-testid=map-places-of-title]").should("have.text", "Places of Acts 19");
    pin("Ephesus").should("not.have.class", "is-dimmed");
    cy.get("[data-testid=map-places-close]").click();
    cy.get("[data-testid=map-places-of]").should("not.exist");
    cy.get("[data-testid=map] .is-dimmed").should("not.exist");
    cy.tutorialNext();

    // 22. Do it once: a Journey through a Place the gazetteer makes, kind and all.
    cy.tutorialStep(21);
    cy.tutorialCommand("create.journey");
    cy.get("[data-testid=new-doc-title]").type("Paul's first journey");
    cy.get("[data-testid=new-doc-form]").contains("button", "Create").click();
    cy.hubTitle("Paul's first journey");
    cy.get("[data-testid=journey-add-stop]").click();
    // Places the Vault holds come first; a Bible place is created on the pick.
    const add = (query: string, kind: "place" | "gazetteer", name: string) => {
      cy.get("[data-testid=journey-stop-input]").type(query);
      cy.get(`[data-testid=journey-stop-option][data-kind=${kind}]`).contains(name).click();
      cy.get("[data-testid=journey-stop-input]").should("have.value", "");
    };
    add("antioch", "place", "Antioch");
    add("corinth", "place", "Corinth");
    add("philippi", "gazetteer", "Philippi");
    // Philippi came before Corinth: fix the order with the arrows.
    cy.get("[data-testid=journey-stop]").eq(2).find("button[aria-label='Move earlier']").click();
    cy.get("[data-testid=journey-stop]").should((rows) => {
      expect([...rows].map((r) => r.innerText.split("\n")[1])).to.deep.equal(["Antioch", "Philippi", "Corinth"]);
    });
    cy.get("[data-testid=journey-stop][data-status=ok]").should("have.length", 3);
    cy.get("[data-testid=journey-stop-close]").click();
    cy.get("[data-testid=journey-show-on-map]").click();
    cy.get("[data-testid=map] .map-route").should("have.length.greaterThan", 0);
    // Show on map follows it, from the first Stop.
    cy.get("[data-testid=map-follow-title]").should("have.text", "Paul's first journey");
    cy.get("[data-testid=map-follow-stop]").should("have.length", 3);
    cy.get("[data-testid=map-follow-stop][aria-current=step]").should("have.attr", "data-n", "1");
    // Fitted to the whole route: every Stop is on screen, so its pin is drawn.
    mapSettled();
    for (const title of ["Antioch", "Philippi", "Corinth"]) pin(title).should("exist");
    cy.get("[data-testid=map] .map-name").should("contain", "Philippi");
    pin("Philippi").should("have.attr", "data-kind", "settlement");
    cy.docByTitle("Paul's first journey").then((d) => {
      cy.task<string>("file:read", vaultFile(d.path)).then((text) => {
        expect(text).to.contain('places: ["[[Antioch]]", "[[Philippi]]", "[[Corinth]]"]');
      });
    });
    // Philippi, made from the list: its ID, and its French name as an Alias.
    cy.docByTitle("Philippi").then((d) => {
      cy.task<string>("file:read", vaultFile(d.path)).then((text) => {
        expect(text).to.match(/^bible_place: a49e1d0$/m);
        expect(text).to.contain("Philippes");
      });
    });
    cy.tutorialDone();
  });
});
