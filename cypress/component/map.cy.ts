// A Place's card on the Map (PLAN §48): a click on a pin, or on a region's
// name, opens it over the Map; a double-click or Open Hub goes to the Hub.
// How it opens and closes, where it stands on a desktop and a phone, and the
// keyboard's way to it. What it holds (#437) is in map-card-contents.cy.ts and
// an Event mark's (#438) in map-events.cy.ts; the Map's other subjects have a
// file each, map-*.cy.ts.
import { mapFitted, mapSettled, showAll } from "../support/map";
import { announce, card, clickEmptyLand, marker, openMap, pin, withEdom } from "../support/mapPage";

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
