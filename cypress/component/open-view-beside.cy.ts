// Cmd/Ctrl-click on a page's button that leads to a view (#604, spec #580):
// the view opens in the other Pane, on what the button asks for, and the page
// stays in its Pane. A plain click opens in place; where two Panes don't fit,
// so does a Cmd/Ctrl-click.
import { mapSettledAt } from "../support/map";
import { withEdom } from "../support/mapPage";
import { pickLane } from "../support/timeline";

const paneAt = (i: number) => `[data-testid=pane][data-pane=${i}]`;
const mapAt = (i: number) => `${paneAt(i)} [data-testid=map]`;
/** The page is still in the first Pane: the button pressed is still there. */
const pageStays = (testId: string) => cy.get(`${paneAt(0)} [data-testid=${testId}]`).should("exist");

describe("Opening a view beside the page", () => {
  beforeEach(() => cy.openApp());

  it("Cmd-click on Show on map opens the Map in the other Pane on that Place, the page staying", () => {
    cy.openDoc("Rome");
    cy.get("[data-testid=hub-map]").scrollIntoView().click({ metaKey: true });
    mapSettledAt(mapAt(1));
    cy.get(`${paneAt(1)} [data-testid=map-pin-card-title]`).should("have.text", "Rome");
    // The focus goes with what opened: the Place's card.
    cy.get(`${paneAt(1)} [data-testid=map-pin-card]`).should("have.focus");
    cy.get(`${paneAt(0)} [data-testid=map]`).should("not.exist");
    pageStays("hub-map");
    cy.hubTitle("Rome");
  });

  it("a plain click on Show on map opens the Map in place", () => {
    cy.openDoc("Rome");
    cy.get("[data-testid=hub-map]").scrollIntoView().click();
    mapSettledAt(mapAt(0));
    cy.get(paneAt(1)).should("not.exist");
    cy.get("[data-testid=hub-map]").should("not.exist");
  });

  it("where two Panes don't fit, Ctrl-click on Show on map opens the Map in place", () => {
    cy.viewport(390, 800);
    cy.openDoc("Rome");
    cy.get("[data-testid=hub-map]").scrollIntoView().click({ ctrlKey: true });
    mapSettledAt(mapAt(0));
    cy.get(`${paneAt(0)} [data-testid=map-pin-card-title]`).should("have.text", "Rome");
    cy.get("[data-testid=pane]").should("have.length", 1);
    cy.get("[data-testid=hub-map]").should("not.exist");
  });

  // Every other button that leads to a view: the page it is on, the button,
  // and what the other Pane then shows.
  // `shows` gets the page's id; `open` opens a page that is not a document
  // of that title, after any Vault of its own.
  const buttons: {
    name: string;
    doc: string;
    exact?: boolean;
    open?: () => void;
    button: string;
    shows: (id: string) => void;
  }[] = [
    {
      name: "Show on map on an Event",
      doc: "Paul in Rome",
      button: "event-show-on-map",
      shows: () => {
        mapSettledAt(mapAt(1));
        cy.get(`${paneAt(1)} [data-testid=map-pin-card-title]`).should("have.text", "Rome");
      },
    },
    {
      name: "Show on map on a Journey",
      doc: "The Exodus route",
      button: "journey-show-on-map",
      shows: () => cy.get(`${paneAt(1)} [data-testid=map-follow-title]`).should("have.text", "The Exodus route"),
    },
    {
      name: "Show on map on a Character",
      doc: "Jesus",
      exact: true,
      button: "character-show-on-map",
      shows: () => cy.get(`${paneAt(1)} [data-testid=map-follow-title]`).should("contain", "Jesus"),
    },
    {
      name: "Show Places on map on a Note",
      doc: "Gethsemane and prayer",
      button: "doc-places-map",
      shows: () =>
        cy.get(`${paneAt(1)} [data-testid=map-places-of-title]`).should("contain", "Gethsemane and prayer"),
    },
    {
      name: "the local graph on a Note",
      doc: "Endurance in trials",
      button: "open-local-graph",
      shows: (id) => cy.get(`${paneAt(1)} [data-testid=graph-canvas]`).should("have.attr", "data-focus", id),
    },
    {
      name: "the local graph on a Hub",
      doc: "Rome",
      button: "open-local-graph",
      shows: (id) => cy.get(`${paneAt(1)} [data-testid=graph-canvas]`).should("have.attr", "data-focus", id),
    },
    {
      name: "the Family tree on a Character",
      doc: "Jacob",
      exact: true,
      button: "hub-family-tree",
      shows: (id) => cy.get(`${paneAt(1)} [data-testid=family-tree]`).should("have.attr", "data-focus", id),
    },
    {
      name: "the small timeline on a Character",
      doc: "Abraham",
      button: "tl-open-full",
      // The Lane picked is the Subject's.
      shows: (id) => cy.get(`${paneAt(1)} ${pickLane}`).should("have.attr", "data-lane", id),
    },
    {
      name: "Show Places on map on a Chapter's page",
      doc: "1 Thessalonians 5",
      open: () => {
        cy.restartEngine({
          "Notes/thessalonica.md":
            '---\ntype: note\ntitle: "Watchful"\n---\nFrom [[Corinth]] to [[Jerusalem]] (1Th 5:6).\n',
        });
        cy.openApp();
        cy.runCommand("Open a Passage");
        cy.get("[data-testid=goto-passage] input").type("1Th 5{enter}");
        cy.hubTitle("1 Thessalonians 5");
      },
      button: "hub-places-map",
      shows: () => cy.get(`${paneAt(1)} [data-testid=map-places-of-title]`).should("contain", "5"),
    },
    {
      name: "Show on map on a region's Border",
      doc: "Edom",
      open: () => {
        withEdom([[35.2, 30.9], [35.8, 30.9], [35.8, 30.2], [35.2, 30.2], [35.2, 30.9]]);
        cy.openDoc("Edom");
      },
      button: "hub-border-show",
      shows: () => {
        mapSettledAt(mapAt(1));
        cy.get(`${paneAt(1)} [data-testid=map-pin-card-title]`).should("have.text", "Edom");
      },
    },
  ];
  for (const b of buttons) {
    it(`Cmd-click on ${b.name} opens its view in the other Pane, the page staying`, () => {
      if (b.open) b.open();
      else cy.openDoc(b.doc, b.exact ? { exact: true } : undefined);
      cy.get(`[data-testid=${b.button}]`).scrollIntoView().click({ metaKey: true });
      cy.get(paneAt(1)).should("exist");
      if (b.open) b.shows("");
      else cy.docByTitle(b.doc).then((d) => b.shows(d.id));
      pageStays(b.button);
    });
  }
});
