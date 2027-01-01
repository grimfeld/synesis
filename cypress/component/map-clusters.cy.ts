// Clusters (PLAN §48): pins that would overlap drawn as one, which a click zooms
// apart or lists. Their colours and Events are in map-events.cy.ts.
import { clusterHolding, clusterSelector, mapSettled, openClusterList, revealPin } from "../support/map";
import { announce, card, clickEmptyLand, openMap, pin, switchJourney } from "../support/mapPage";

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
