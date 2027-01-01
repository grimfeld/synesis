// Places whose site is uncertain, and their other possible sites (ADR 0033, #417).
import { drawnIds, mapSettled, showAll } from "../support/map";
import { card, marker, openMap, pin, showOnly, switchJourney, titleFilter } from "../support/mapPage";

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
