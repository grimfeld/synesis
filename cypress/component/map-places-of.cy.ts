// Show Places on map (#563, spec #561): a Note, a Clipping or a Composition
// opens the Map on the Places it links to in its text. The Map fits them, dims
// the others, and a strip names the page, counts its Places with no position
// and, with ✕, puts back the view from before.
import { mapFitted, mapSettled } from "../support/map";

/** A Note linking Places three ways, a Place with no position, and pages linking none or only on a Board. */
const FILES: Record<string, string> = {
  "Places/philippi.md":
    '---\ntype: place\ntitle: "Philippi"\naliases: ["Philippoi"]\nkind: settlement\nlat: 41.0136\nlon: 24.2836\n---\n',
  "Places/lystra.md": '---\ntype: place\ntitle: "Lystra"\nkind: settlement\n---\nNo position yet.\n',
  "Notes/paul abroad.md":
    '---\ntype: note\ntitle: "Paul abroad"\n---\nFrom [[Jerusalem]] to [[Rome]], by [[Philippoi]] and [[Antioch|the city]], ' +
    "then [[Lystra]]. Then [[Paul]] again, and [[Rome]].\n",
  "Notes/lystra only.md": '---\ntype: note\ntitle: "Lystra only"\n---\nSee [[Lystra]].\n',
  // Cites Acts 16 (#564): the Chapter's page and the Book's reach Philippi, by its Alias, and Lystra.
  "Notes/second journey.md":
    '---\ntype: note\ntitle: "Second journey"\n---\nFrom [[Lystra]] to [[Philippoi]] (Ac 16:1-12).\n',
  "Clippings/acts 16.md":
    '---\ntype: clipping\nsource: "[[Insight: Ephesus]]"\nlocator: "p. 9"\n---\n> Paul crossed to [[Philippi]].\n',
  "Compositions/board only.md": '---\ntype: composition\ntitle: "Board only"\n---\nNothing linked here.\n',
  "Compositions/board only.canvas": JSON.stringify({
    nodes: [{ id: "n1", type: "file", x: 0, y: 0, width: 300, height: 120, file: "Places/corinth.md" }],
    edges: [],
  }),
};

const strip = () => cy.get("[data-testid=map-places-of]");
/** The Map holds the keyboard focus: the button pressed went with its page. */
const mapFocused = () => cy.get("[data-testid=map] .maplibregl-canvas").should("have.focus");
const pinOf = (title: string) => cy.contains("[data-testid=map] [data-testid=map-pin]", title);
/** The Map's centre once it rests, as [lat, lon], and its zoom. */
const at = () =>
  cy.get("[data-testid=map]").then(($m) => {
    const [lat, lon] = $m.attr("data-center")!.split(",").map(Number);
    return { lat, lon, zoom: Number($m.attr("data-zoom")) };
  });

/** Open the page of a Chapter or a Book through Open a Passage. */
function openPassage(passage: string) {
  cy.runCommand("Open a Passage");
  cy.get("[data-testid=goto-passage] input").type(`${passage}{enter}`);
  cy.hubTitle(passage);
}

/** From the page open now, Show Places on map by its header button, and wait for the Map to rest. */
function showPlaces() {
  cy.get("[data-testid=doc-places-map]").should("have.attr", "aria-disabled", "false").click();
  mapSettled();
}

describe("Map: the Places of a page", () => {
  beforeEach(() => {
    cy.restartEngine(FILES);
    cy.openApp();
  });

  it("from a Note fits the Places it links to, by title and by Alias, and dims the others", () => {
    cy.openDoc("Paul abroad");
    showPlaces();
    strip().find("[data-testid=map-places-of-title]").should("have.text", "Places of Paul abroad");
    mapFocused();
    // Jerusalem, Rome, Philippi (by its Alias) and Antioch, none dimmed; Corinth between them, dimmed.
    for (const title of ["Jerusalem", "Rome", "Philippi", "Antioch"]) pinOf(title).should("not.have.class", "is-dimmed");
    pinOf("Corinth").should("have.class", "is-dimmed");
    at().should(({ lat, lon, zoom }) => {
      expect(lat, "between Jerusalem and Philippi").to.be.within(31.7, 41.9);
      expect(lon, "between Rome and Antioch").to.be.within(12.4, 36.2);
      expect(zoom, "all four in view").to.be.lessThan(6);
    });
  });

  it("counts its Place with no position in the strip, and lists it", () => {
    cy.openDoc("Paul abroad");
    // Until the Map has loaded, the strip does not say that none has a position.
    cy.document().then((doc) => {
      const seen = { none: false };
      const watch = new doc.defaultView!.MutationObserver(() => {
        if (doc.querySelector("[data-testid=map-places-unplaced]")?.textContent?.includes("None has a position"))
          seen.none = true;
      });
      watch.observe(doc.body, { subtree: true, childList: true, characterData: true });
      cy.wrap(seen).as("seen");
    });
    showPlaces();
    cy.get("@seen").its("none").should("equal", false);
    cy.get("[data-testid=map-places-unplaced]").should("contain", "1 with no position").and("have.attr", "aria-expanded", "false");
    cy.get("[data-testid=map-places-unplaced-list]").should("not.exist");
    cy.get("[data-testid=map-places-unplaced]").click().should("have.attr", "aria-expanded", "true");
    cy.get("[data-testid=map-places-unplaced-item]").should("have.length", 1).and("have.text", "Lystra").click();
    cy.hubTitle("Lystra");
  });

  it("✕ puts back the view from before, undims every pin and leaves the focus on the Map", () => {
    cy.runCommand("Go to Map");
    mapFitted();
    cy.get("[data-testid=map]").then(($m) => {
      const before = { center: $m.attr("data-center"), zoom: $m.attr("data-zoom") };
      cy.openDoc("Paul abroad");
      showPlaces();
      cy.get("[data-testid=map]").should("not.have.attr", "data-center", before.center);
      cy.get("[data-testid=map-places-close]").click();
      strip().should("not.exist");
      mapFocused();
      mapSettled();
      cy.get("[data-testid=map]").should("have.attr", "data-center", before.center).and("have.attr", "data-zoom", before.zoom);
      cy.get("[data-testid=map] .is-dimmed").should("not.exist");
    });
  });

  it("leaving the Map with the strip up keeps the view from before for the next visit", () => {
    cy.runCommand("Go to Map");
    mapFitted();
    cy.get("[data-testid=map]").then(($m) => {
      const before = $m.attr("data-center");
      cy.openDoc("Paul abroad");
      showPlaces();
      cy.runCommand("Go to Timeline");
      cy.get("[data-testid=map]").should("not.exist");
      cy.runCommand("Go to Map");
      mapSettled();
      strip().should("not.exist");
      cy.get("[data-testid=map]").should("have.attr", "data-center", before);
    });
  });

  it("shows one Place with its surroundings, not at the closest zoom", () => {
    cy.openDoc("2026-09-01 10.30");
    showPlaces();
    strip().should("contain", "Places of 2026-09-01 10.30");
    cy.get("[data-testid=map-places-unplaced]").should("not.exist");
    at().should(({ lat, lon, zoom }) => {
      expect(lat, "Corinth's latitude").to.be.closeTo(37.9, 0.1);
      expect(lon, "Corinth's longitude").to.be.closeTo(22.9, 0.1);
      expect(zoom, "close, but not on the Place alone").to.be.within(6, 8.01);
    });
  });

  it("keeps the filters set, and shows a Place of the page they would hide", () => {
    cy.runCommand("Go to Map");
    mapSettled();
    cy.get("[data-testid=map-search]").type("Babylon");
    cy.get("[data-testid=map-search-only]").click();
    cy.openDoc("Paul abroad");
    showPlaces();
    pinOf("Rome").should("exist").and("not.have.class", "is-dimmed");
    cy.get("[data-testid=map-active-title]").should("contain", "Babylon");
    cy.get("[data-testid=map-places-close]").click();
    pinOf("Rome").should("not.exist");
    cy.get("[data-testid=map-active-title]").should("contain", "Babylon");
  });

  it("says so when none of the page's Places has a position, and stays where it was", () => {
    cy.runCommand("Go to Map");
    mapFitted();
    cy.get("[data-testid=map]").then(($m) => {
      const before = $m.attr("data-center");
      cy.openDoc("Lystra only");
      showPlaces();
      cy.get("[data-testid=map-places-unplaced]").should("contain", "None has a position");
      mapFocused();
      cy.get("[data-testid=map]").should("have.attr", "data-center", before);
    });
  });

  it("is a Command too, on a Note", () => {
    cy.openDoc("Paul abroad");
    cy.runCommand("Show Places on map");
    mapSettled();
    strip().should("contain", "Places of Paul abroad");
  });

  it("from a Clipping names it by its Citation", () => {
    cy.openDoc("Paul crossed to");
    showPlaces();
    strip().find("[data-testid=map-places-of-title]").should("have.text", "Places of Insight: Ephesus · p. 9");
    pinOf("Philippi").should("not.have.class", "is-dimmed");
  });

  it("from a Composition shows the Places of its text", () => {
    cy.openDoc("Student talk on prayer");
    showPlaces();
    strip().should("contain", "Places of Student talk on prayer");
    pinOf("Gethsemane").should("not.have.class", "is-dimmed");
  });

  it("is off on a page that links to no Place, a Place on its Board not counting, and the Command says so", () => {
    cy.openDoc("Board only");
    // Off, its name saying why; a click goes nowhere.
    cy.get("[data-testid=doc-places-map]")
      .should("have.attr", "aria-disabled", "true")
      .and("have.attr", "aria-label", "This page links to no Place")
      .click();
    cy.get("[data-testid=map]").should("not.exist");
    cy.runCommand("Show Places on map");
    cy.contains("[data-sonner-toast]", "links to no Place").should("be.visible");
    cy.get("[data-testid=map]").should("not.exist");
  });

  it("on a phone, sits in the page's menu and the strip wraps inside the screen", () => {
    cy.viewport(320, 700);
    cy.openDoc("Paul abroad");
    cy.get("[data-testid=doc-more]").click();
    cy.get("[data-testid=doc-places-map]").click();
    mapSettled();
    mapFocused();
    strip().then(($s) => {
      const s = $s[0].getBoundingClientRect();
      expect(s.right, "inside the screen").to.be.at.most($s[0].ownerDocument.defaultView!.innerWidth + 0.5);
    });
    cy.get("[data-testid=map-places-close]").should("be.visible").click();
    mapFocused();
  });

  it("from a Chapter fits the Places linked to by what cites it, and Back returns to the Chapter", () => {
    openPassage("Acts 16");
    cy.get("[data-testid=hub-places-map]").should("have.attr", "aria-disabled", "false").click();
    mapSettled();
    strip().find("[data-testid=map-places-of-title]").should("have.text", "Places of Acts 16");
    pinOf("Philippi").should("not.have.class", "is-dimmed");
    pinOf("Babylon").should("have.class", "is-dimmed");
    // Lystra, linked by the citing Note, has no position.
    cy.get("[data-testid=map-places-unplaced]").click();
    cy.contains("[data-testid=map-places-unplaced-item]", "Lystra").should("exist");
    // The Map's own Back, in its header.
    cy.get("[data-testid=view-back]").click();
    cy.hubTitle("Acts 16");
  });

  it("from a Book's page, by its button or its Command, names the Book", () => {
    openPassage("Acts 16");
    cy.get("button[aria-label='Up one level']").click();
    cy.hubTitle("Acts");
    cy.get("[data-testid=hub-places-map]").should("have.attr", "aria-disabled", "false").click();
    mapSettled();
    strip().find("[data-testid=map-places-of-title]").should("have.text", "Places of Acts");
    pinOf("Philippi").should("not.have.class", "is-dimmed");
    cy.get("[data-testid=map-places-close]").click();
    strip().should("not.exist");
    openPassage("Acts 16");
    cy.runCommand("Show Places on map");
    mapSettled();
    strip().find("[data-testid=map-places-of-title]").should("have.text", "Places of Acts 16");
  });

  it("is off on a Chapter nothing citing links a Place from, and the Command says so", () => {
    openPassage("Leviticus 3");
    cy.get("[data-testid=hub-places-map]")
      .should("have.attr", "aria-disabled", "true")
      .and("have.attr", "aria-label", "Nothing citing this links to a Place")
      .click();
    cy.get("[data-testid=map]").should("not.exist");
    cy.runCommand("Show Places on map");
    cy.contains("[data-sonner-toast]", "Nothing citing this links to a Place").should("be.visible");
    cy.get("[data-testid=map]").should("not.exist");
  });
});
