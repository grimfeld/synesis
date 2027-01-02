// Where the Map looks: the view it opens on, kept from one visit to the next,
// and when a filter moves it.
import { drawnSelector, mapSettled, mapSettledAt } from "../support/map";
import { showOnly } from "../support/mapPage";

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
          // The track spans every year the demo Vault's Dates name, so aim at a year
          // inside Zed North's Span (60 BCE to 96 CE) rather than at a fixed fraction.
          const min = Number($h.attr("aria-valuemin"));
          const max = Number($h.attr("aria-valuemax"));
          const north = (20 - min) / (max - min);
          cy.wrap($h)
            .trigger("pointerdown", { clientX: x, clientY: y, pointerId: 1, button: 0, force: true })
            .trigger("pointermove", { clientX: to(north / 2), clientY: y, pointerId: 1, force: true })
            .trigger("pointermove", { clientX: to(north), clientY: y, pointerId: 1, force: true });
          // Held: Zed South has gone from the Period, Zed North is off screen, and the Map has not moved.
          cy.contains("[data-testid=map] [data-testid=map-pin]", "Zed South").should("not.exist");
          cy.get("[data-testid=period-slider-from]")
            .invoke("attr", "aria-valuenow")
            .then(Number)
            .should("be.within", -59, 96);
          cy.get("[data-testid=map]").should("not.have.attr", "data-moving");
          view().should("equal", before);
          cy.wrap($h).trigger("pointerup", { clientX: to(north), clientY: y, pointerId: 1, force: true });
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

  it("widens the time slider to an Artifact's Made, as the Timeline draws it", () => {
    /** The Period slider's years, first to last, as `min..max`. */
    const extent = () => {
      cy.runCommand("Go to Map");
      mapSettled();
      cy.get("[data-testid=period]").click();
      cy.closePopover();
      return cy
        .get("[data-testid=period-slider-from]")
        .then(($h) => `${$h.attr("aria-valuemin")}..${$h.attr("aria-valuemax")}`);
    };
    extent().then((before) => {
      // The Timeline draws an Artifact's Made (spec #669), so the slider spans it too.
      cy.bridge("create_document", { docType: "artifact", title: "Far Shard", fields: { made: "9000 BCE" } });
      cy.openApp();
      extent().should("not.equal", before);
      cy.get("[data-testid=period-slider-from]").invoke("attr", "aria-valuemin").then(Number).should("be.lte", -8999);
    });
  });
});
