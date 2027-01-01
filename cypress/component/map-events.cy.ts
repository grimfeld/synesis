// The Map's Events in a Period: an Event's own mark (#438), and a Cluster's,
// which stands for all the Events of its Places (PLAN §48).
import { clusterSelector, mapSettled, revealPin } from "../support/map";
import { card, openMap, pin } from "../support/mapPage";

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
