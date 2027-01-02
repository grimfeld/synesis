// Walks the Hubs & Backlinks Tutorial (docs/tutorials/hubs.en.md) step by step
// on the demo vault, so a change to Hubs that outdates the Tutorial fails here
// (PLAN §25.13).
import { mapSettled, showAll } from "../../support/map";
import { until } from "../../support/until";
import { vaultFile } from "../../support/vault";

describe("Tutorial: Hubs & Backlinks", () => {
  beforeEach(() => cy.openApp());

  it("can be followed to the end", () => {
    // Every Hub lists it; start from a Character's.
    cy.openDoc("Paul");
    cy.hubTitle("Paul");
    cy.openTutorial("hubs");

    // 1. Open a Hub by name with Search, or from a pin on the Map.
    cy.tutorialStep(0);
    cy.tutorialCommand("nav.search");
    cy.get("[data-testid=palette] input[cmdk-input]").type("Antioch");
    cy.contains("[data-testid=palette] [data-testid=palette-doc]", "Antioch").click();
    cy.get("[data-testid=palette]").should("not.exist");
    cy.hubTitle("Antioch");
    cy.get("[data-testid=hub-header]").should("contain", "Place");
    // A Place's map: Show on map goes to it on the Map, its card open.
    cy.get("[data-testid=hub-map]").click();
    mapSettled();
    cy.docByTitle("Antioch").then((p) => cy.get("[data-testid=map-pin-card]").should("have.attr", "data-id", p.id));
    cy.get("[data-testid=map-pin-card-open]").click();
    cy.hubTitle("Antioch");
    // Or from the Map: a double-click on a pin, or Open Hub on its card.
    cy.tutorialCommand("nav.map");
    showAll();
    cy.contains("[data-testid=map-pin]", "Corinth").find(".map-pin").dblclick({ force: true });
    cy.hubTitle("Corinth");
    cy.tutorialCommand("nav.map");
    cy.contains("[data-testid=map-pin]", "Antioch").find(".map-pin").click({ force: true });
    cy.get("[data-testid=map-pin-card-open]").click();
    cy.hubTitle("Antioch");
    cy.tutorialNext();

    // 2. Backlinks: one row per document, its Mentions behind the arrow.
    // "Paul's second missionary journey" names Antioch twice, out and back.
    cy.tutorialStep(1);
    cy.get("[data-testid=backlinks] [data-testid=backlink-row]")
      .filter(':contains("second missionary journey")')
      .should("have.length", 1)
      .as("row");
    cy.get("@row").find("[data-testid=backlink-count]").should("contain", "2 mentions");
    cy.get("@row").find("[data-testid=backlink-expand]").click();
    cy.get("@row").find("[data-testid=backlink-occurrences] li").should("have.length", 2);
    cy.tutorialNext();

    // 3. A Backlink opens its document; Back returns to the Hub.
    cy.tutorialStep(2);
    cy.get("@row").find("button").first().click();
    cy.hubTitle("Paul's second missionary journey");
    cy.tutorialCommand("nav.back");
    cy.hubTitle("Antioch");
    cy.tutorialNext();

    // 4. Add an Event from a Character's Hub: a name that matches nothing opens
    // the short form in place, Jeremiah filled in; Create stays on his Hub.
    cy.tutorialStep(3);
    const discovery = "Discovery of the book of the law";
    cy.openDoc("Jeremiah");
    cy.hubTitle("Jeremiah");
    cy.get("[data-testid=hub-events] [data-testid=hub-event-row]").should("not.exist");
    cy.get("[data-testid=hub-events-add]").click();
    cy.get("[data-testid=tie-picker-input]").type(discovery);
    cy.get("[data-testid=hub-events-picker] [data-testid=picker-create]").should("contain", "New Event").click();
    cy.get("[data-testid=hub-event-form-title]").should("have.value", discovery);
    cy.docByTitle("Jeremiah").then((jeremiah) =>
      cy.get("[data-testid=hub-event-form-characters-row]").should("have.length", 1).and("have.attr", "data-id", jeremiah.id),
    );
    cy.get("[data-testid=hub-event-form-start]").type("622 BCE");
    cy.get("[data-testid=hub-event-form-place-add]").click();
    cy.get("[data-testid=hub-event-form-place-picker]").within(() => {
      cy.get("[data-testid=tie-picker-input]").type("Jerusalem");
      cy.contains("[data-testid=picker-option]", "Jerusalem").click();
    });
    cy.get("[data-testid=hub-event-form-create]").click();
    cy.get("[data-testid=hub-event-form]").should("not.exist");
    cy.hubTitle("Jeremiah");
    cy.contains("[data-testid=hub-event-row]", discovery).within(() => {
      cy.get("[data-testid=event-date]").should("have.text", "622 BCE");
      cy.get("[data-testid=hub-event-row-place]").should("contain", "Jerusalem");
    });
    cy.docByTitle(discovery).then((d) =>
      until(
        "the new Event's Place and Characters",
        () => cy.task<string>("file:read", vaultFile(d.path)),
        // The Book of Jeremiah carries the same title: the Character is tied by its path.
        (text) =>
          /^place: "\[\[Jerusalem\]\]"$/m.test(text) &&
          text.includes('\ncharacters: ["[[Characters/jeremiah|Jeremiah]]"]\n'),
      ),
    );
    cy.tutorialNext();

    // 5. A birth Place beside Born: Jeremiah, from Anathoth. The Date's text
    // stays; Anathoth's row under Places now says Born beside his whole life.
    cy.tutorialStep(4);
    cy.hubTitle("Jeremiah");
    cy.get("[data-testid=life-place-born-row]").should("not.exist");
    cy.get("[data-testid=life-place-born-add]").click();
    cy.get("[data-testid=life-place-born-picker]").within(() => {
      cy.get("[data-testid=tie-picker-input]").type("Anathoth");
      cy.contains("[data-testid=picker-option]", "Anathoth").click();
    });
    cy.get("[data-testid=life-place-born-row]").should("contain", "Anathoth");
    cy.get("[data-testid=date-input-born]").should("have.value", "c. 667 BCE");
    cy.contains("[data-testid=hub-ties] [data-testid=hub-tie] > button", /^Anathoth$/)
      .parent()
      .within(() => {
        cy.get("[data-testid=hub-tie-lifelong]").should("exist");
        cy.get("[data-testid=hub-tie-life][data-kind=born]").should("contain", "c. 667 BCE");
      });
    cy.docByTitle("Jeremiah").then((d) =>
      until(
        "Jeremiah's birth Place",
        () => cy.task<string>("file:read", vaultFile(d.path)),
        (text) => /^born_place: "\[\[Anathoth\]\]"$/m.test(text) && /^born: "c\. 667 BCE"$/m.test(text),
      ),
    );
    cy.tutorialNext();

    // 6. Turn a Date into an Event: Solomon's Reign start, with Jerusalem as
    // its Place. The Event is under Events and the Date leaves Dates.
    cy.tutorialStep(5);
    const reign = "Solomon: Reign start";
    cy.openDoc("Solomon");
    cy.hubTitle("Solomon");
    cy.get("[data-testid=date-to-event-reign_start]").click();
    cy.get("[data-testid=date-event-form-title]").should("have.value", reign);
    cy.get("[data-testid=date-event-form-start]").should("have.value", "1037 BCE");
    cy.docByTitle("Solomon").then((solomon) =>
      cy.get("[data-testid=date-event-form-characters-row]").should("have.length", 1).and("have.attr", "data-id", solomon.id),
    );
    cy.get("[data-testid=date-event-form-place-add]").click();
    cy.get("[data-testid=date-event-form-place-picker]").within(() => {
      cy.get("[data-testid=tie-picker-input]").type("Jerusalem");
      cy.contains("[data-testid=picker-option]", "Jerusalem").click();
    });
    cy.get("[data-testid=date-event-form-create]").click();
    cy.get("[data-testid=date-event-form]").should("not.exist");
    cy.hubTitle("Solomon");
    cy.get("[data-testid=date-reign_start]").should("not.exist");
    // The engine takes the colon out of a title: it is the file name too.
    cy.contains("[data-testid=hub-event-row]", "Solomon Reign start").within(() => {
      cy.get("[data-testid=event-date]").should("have.text", "1037 BCE");
      cy.get("[data-testid=hub-event-row-place]").should("contain", "Jerusalem");
    });
    cy.docByTitle("Solomon").then((d) =>
      until(
        "reign_start removed from Solomon",
        () => cy.task<string>("file:read", vaultFile(d.path)),
        (text) => !text.includes("reign_start") && text.includes('died: "c. 998 BCE"'),
      ),
    );
    cy.tutorialNext();

    // 7. The verses that name a Place: Jerusalem's Books closed with their
    // counts, Acts opened, the verse the Vault cites marked, and its page.
    cy.tutorialStep(6);
    cy.openDoc("Jerusalem");
    cy.hubTitle("Jerusalem");
    cy.get("[data-testid=place-verses]").should("contain", "Named in the Bible").and("contain", "955 verses");
    cy.get("[data-testid=place-verse]").should("not.exist");
    cy.contains("[data-testid=place-verses-book]", "Acts").click().should("have.attr", "aria-expanded", "true");
    cy.get("[data-testid=place-verses-legend]").should("contain", "Cited in one of your documents");
    cy.get('[data-testid=place-verse][data-verse="44:1.4"]').should("not.have.attr", "data-cited");
    cy.get('[data-testid=place-verse][data-verse="44:16.4"]').should("have.attr", "data-cited", "true").click();
    cy.hubTitle("Acts 16:4");
    cy.tutorialNext();

    // 8. Follow a Character on the Map: Jesus' Places in date order, Emmaus
    // undated last, no line; Open their page comes back to his Hub.
    cy.tutorialStep(7);
    cy.openDoc("Jesus");
    cy.hubTitle("Jesus");
    cy.get("[data-testid=character-show-on-map]").scrollIntoView().click();
    mapSettled();
    cy.get("[data-testid=map-follow-title]").should("have.text", "Jesus");
    cy.get("[data-testid=map-follow-stop-title]").then(($p) =>
      expect([...$p].map((el) => el.textContent)).to.deep.equal(["Bethlehem", "Egypt", "Jerusalem", "Emmaus"]),
    );
    cy.get("[data-testid=map-follow-stop][data-n=4]").should("have.attr", "data-mark", "undated");
    cy.get("[data-testid=map-follow-stop][data-n=2] [data-testid=map-follow-tie]").should("have.text", "Flight into Egypt · c. 1 BCE");
    cy.get("[data-testid=map] .map-route").should("not.exist");
    cy.get("[data-testid=map-follow-next]").click();
    cy.get("[data-testid=map-follow-status]").should("have.text", "Place 2 of 4: Egypt");
    cy.get("[data-testid=map-follow-previous]").click();
    cy.get("[data-testid=map-follow-status]").should("have.text", "Place 1 of 4: Bethlehem");
    cy.get("[data-testid=map-follow-stop][data-n=3]").click();
    cy.get("[data-testid=map-follow-status]").should("have.text", "Place 3 of 4: Jerusalem");
    cy.get("[data-testid=map-follow-edit]").should("contain", "Open their page").click();
    cy.hubTitle("Jesus");
    cy.tutorialNext();

    // 9. A Dashboard about a Source, from the Command its Dashboards line's
    // button is: named after it, one List card; Back, and the line lists it.
    cy.tutorialStep(8);
    const source = "Jesus, the Way";
    cy.openDoc(source);
    cy.hubTitle(source);
    cy.get("[data-testid=hub-dashboard]").should("not.exist");
    cy.get("[data-testid=hub-dashboard-new]").should("be.visible");
    cy.tutorialCommand("doc.new_dashboard");
    cy.get("[data-testid=dashboard-page] [data-testid=doc-title]").should("have.value", source);
    cy.get("[data-testid=dashboard-card]").should("have.length", 1).and("have.attr", "data-kind", "list");
    cy.get("[data-testid=list-card-item]").should("have.length.greaterThan", 0);
    cy.tutorialCommand("nav.back");
    cy.hubTitle(source);
    cy.get("[data-testid=hub-dashboard]").should("have.length", 1).and("contain", source);
    cy.tutorialNext();

    // 10. Do it once: write an About on a Hub whose About is empty.
    cy.tutorialStep(9);
    cy.openDoc("Timothy");
    cy.hubTitle("Timothy");
    cy.get("[data-testid=hub-about] button").contains("Add a note about Timothy").click();
    cy.get("[data-testid=hub-about] .cm-content").should("be.visible").type("Paul's companion from Lystra, Ac 16:1.");
    cy.get("[data-testid=hub-about] .cm-passage").should("contain", "Ac 16:1");
    cy.wait(1000); // the Hub's save is debounced
    cy.docByTitle("Timothy").then((d) => {
      cy.task<string>("file:read", vaultFile(d.path)).then((text) =>
        expect(text).to.contain("Paul's companion from Lystra"),
      );
    });
    cy.tutorialDone();
  });
});
