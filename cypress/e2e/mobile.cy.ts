// Mobile layout: the sidebar is a sheet over the page. It must close once a pick
// changed the view, and it must stay above the map (Leaflet's panes use z-index 400+).
describe("Mobile sidebar", () => {
  beforeEach(() => {
    cy.viewport(390, 844);
    cy.openApp();
  });

  const openSheet = () => {
    cy.get("[data-sidebar=trigger]").first().click();
    cy.get("[data-sidebar=sidebar][data-mobile=true]").should("be.visible");
  };

  it("closes after navigating to a view or a document", () => {
    openSheet();
    cy.get("[data-testid=nav-coverage]").click();
    cy.get("h1").should("contain", "Coverage");
    cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");

    openSheet();
    cy.get("[data-testid=group-source]").click();
    cy.get("[data-testid=source-folder][data-shelf=periodical]").click();
    cy.contains("[data-testid=doc-item]", /^The Watchtower$/)
      .parent()
      .find("[data-testid=source-node-toggle]")
      .click();
    cy.get("[data-testid=doc-item]").contains("The Watchtower 2024-03").click();
    cy.hubTitle("The Watchtower 2024-03");
    cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
  });

  // iOS: the Sheet is a fixed overlay outside #root's padding, so its panel
  // pads the edges it touches by the safe area (--safe-*, index.css); its
  // backdrop still covers the screen.
  it("keeps the sheet's content below a top inset, its backdrop from the top", () => {
    cy.document().then((d) => d.documentElement.style.setProperty("--safe-top", "40px"));
    openSheet();
    cy.get("[data-slot=sheet-overlay]").then(($o) => {
      expect($o[0].getBoundingClientRect().top).to.eq(0);
    });
    cy.get("[data-sidebar=sidebar][data-mobile=true]").then(($s) => {
      expect($s[0].getBoundingClientRect().top).to.eq(0);
      // The sheet's own content: its first box sits below the inset.
      const content = $s[0].querySelector("[data-testid=sidebar-mobile-content]");
      expect(content?.getBoundingClientRect().top).to.be.gte(40);
    });
  });

  it("shows the side panel as a sheet that can be closed again", () => {
    openSheet();
    cy.get("[data-testid=doc-item]").contains("Endurance in trials").click();
    // On a phone the panel would leave no room for the editor, so it starts closed.
    cy.get("[data-testid=right-panel]").should("not.exist");

    cy.get("button[aria-label='Toggle side panel']").click();
    cy.get("[data-testid=right-panel]").should("be.visible");
    cy.get("[data-slot=sheet-content] [data-slot=sheet-close]").click();
    cy.get("[data-testid=right-panel]").should("not.exist");

    // Tapping outside it closes it too.
    cy.get("button[aria-label='Toggle side panel']").click();
    cy.get("[data-testid=right-panel]").should("be.visible");
    cy.get("[data-slot=sheet-overlay]").click("left", { force: true });
    cy.get("[data-testid=right-panel]").should("not.exist");
  });

  it("stays above the map so pages can still be switched", () => {
    openSheet();
    cy.get("[data-testid=nav-map]").click();
    cy.get("[data-testid=map] .leaflet-pane").should("exist");
    cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");

    openSheet();
    // Leaflet tiles have pointer-events: none, so hit-testing over the sheet falls
    // through them even when they are painted on top. The zoom control keeps
    // pointer-events and sits at z-index 1000 under the sheet's area, so the element
    // at its centre tells which of the two is painted above the other.
    cy.get(".leaflet-control-zoom-in").then(($zoom) => {
      const doc = $zoom[0].ownerDocument;
      const r = $zoom[0].getBoundingClientRect();
      const hit = doc.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      expect(hit?.closest("[data-mobile=true]"), "sheet above the map").to.exist;
    });
    cy.get("[data-testid=nav-home]").click();
    cy.get("h1").should("contain", "Home");
    cy.get("[data-testid=map]").should("not.exist");
  });

  // The Map's own overlays (legend, border-drawing bar…) sit at z-index 1000 to
  // beat Leaflet's controls; the Map area is isolated so they stay under the sheet.
  // The element at the centre of the overlay's part under the sheet panel tells
  // which one is painted above. An open modal (sheet or dialog) sets
  // `pointer-events: none` on the body, which hit-testing skips whatever is
  // painted, so the overlay gets `pointer-events: auto` while it is probed.
  const hitOver = (el: HTMLElement, x: number, y: number) => {
    const before = el.style.pointerEvents;
    el.style.pointerEvents = "auto";
    const hit = el.ownerDocument.elementFromPoint(x, y);
    el.style.pointerEvents = before;
    return hit;
  };

  const expectUnderSheet = (overlay: string) => {
    cy.get("[data-sidebar=sidebar][data-mobile=true]").then(($sheet) => {
      cy.get(overlay).then(($o) => {
        const s = $sheet[0].getBoundingClientRect();
        const o = $o[0].getBoundingClientRect();
        const left = Math.max(s.left, o.left);
        const right = Math.min(s.right, o.right);
        const top = Math.max(s.top, o.top);
        const bottom = Math.min(s.bottom, o.bottom);
        expect(right - left, "overlay lies partly under the sheet").to.be.greaterThan(0);
        expect(bottom - top, "overlay lies partly under the sheet").to.be.greaterThan(0);
        const hit = hitOver($o[0], (left + right) / 2, (top + bottom) / 2);
        expect(hit?.closest("[data-mobile=true]"), `sheet above ${overlay}`).to.exist;
      });
    });
  };

  const mapWithLegend = (state: "open" | "closed") => {
    cy.window().then((w) => w.localStorage.setItem("synesis.mapLegend", state));
    cy.openApp();
    openSheet();
    cy.get("[data-testid=nav-map]").click();
    cy.get("[data-testid=map] .leaflet-pane").should("exist");
    cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
  };

  it("covers the open Map legend", () => {
    mapWithLegend("open");
    cy.get("[data-testid=map-legend]").should("be.visible");
    openSheet();
    expectUnderSheet("[data-testid=map-legend]");
    cy.get("[data-testid=nav-home]").click();
    cy.get("h1").should("contain", "Home");
    cy.get("[data-testid=map]").should("not.exist");
  });

  it("covers the collapsed Map legend", () => {
    mapWithLegend("closed");
    cy.get("[data-testid=map-legend-open]").should("be.visible");
    openSheet();
    expectUnderSheet("[data-testid=map-legend-open]");
    cy.get("[data-testid=nav-home]").click();
    cy.get("h1").should("contain", "Home");
    cy.get("[data-testid=map]").should("not.exist");
  });

  it("covers the border-drawing bar", () => {
    cy.openDoc("Egypt");
    cy.hubTitle("Egypt");
    cy.get("[data-testid=hub-border-draw]").click();
    cy.get("[data-testid=border-toolbar]").should("be.visible");
    openSheet();
    expectUnderSheet("[data-testid=border-toolbar]");
  });

  it("lets a dialog over the Map cover its legend", () => {
    mapWithLegend("open");
    cy.get("[data-testid=map-legend]").should("be.visible");
    cy.get("[data-testid=map-new-place]").click();
    cy.get("[data-testid=new-doc-form]").should("be.visible");
    cy.get("[data-testid=map-legend]").then(($l) => {
      const r = $l[0].getBoundingClientRect();
      const hit = hitOver($l[0], r.x + r.width / 2, r.y + r.height / 2);
      expect(hit?.closest("[role=dialog], [data-slot=dialog-overlay]"), "dialog above the legend").to.exist;
    });
  });
});
