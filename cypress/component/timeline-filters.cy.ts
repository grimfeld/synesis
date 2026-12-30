// The Timeline's search and filters (PLAN §48, spec #385). Search goes to a
// Subject or an Event and hides nothing; only "Show only matches for '…'"
// narrows the Timeline by title.
import { eventCard, eventsLane, hideFromLane, laneOf, pickLane, plot, subjects, view } from "../support/timeline";

const search = "[data-testid=tl-search]";
const option = "[data-testid=tl-search-option]";
const only = "[data-testid=tl-search-only]";
const list = "[data-testid=tl-search-list]";
const optionOf = (id: string) => `${option}[data-doc="${id}"]`;

describe("Timeline search", () => {
  const open = () => {
    cy.openApp();
    cy.get("[data-testid=nav-timeline]").click();
    cy.get(subjects()).should("have.length.greaterThan", 1);
  };
  beforeEach(open);
  // The kinds are a Device setting, which outlives a test.
  afterEach(() => cy.resetTimelineFilters());

  /** The filters in force, as the Filter button counts them. */
  const active = (n: number) => cy.get("[data-testid=tl-filter]").should("have.attr", "data-active", String(n));

  it("lists the matching Subjects and Events with their kind and Dates, best first, and hides nothing", () => {
    cy.get(subjects()).then(($s) => {
      cy.get(list).should("not.exist");
      cy.get(search).type("PÀUL");
      cy.get(option).first().should("contain", "Paul").and("contain", "Character").and("contain", "c. 65 CE");
      cy.get(option).then(($o) => {
        const titles = [...$o].map((o) => o.querySelector("[data-testid=tl-search-title]")!.textContent!);
        const starts = titles.map((t) => t.startsWith("Paul"));
        expect(starts, titles.join(", ")).to.deep.equal([...starts].sort((a, b) => Number(b) - Number(a)));
      });
      cy.docByTitle("Paul in Ephesus").then((ev) => cy.get(optionOf(ev.id)).should("contain", "Event"));
      active(0);
      cy.get(subjects()).should("have.length", $s.length);
    });
  });

  it("goes to the Subject chosen: picked, its years on screen, the focus on its Lane, one Back undoing the move", () => {
    cy.get(plot).then(($svg) => {
      const all = view($svg);
      cy.docByTitle("David").then((david) => {
        cy.get(search).type("david");
        cy.get(optionOf(david.id)).click();
        cy.get(pickLane).should("have.attr", "data-lane", david.id).and("have.focus");
        cy.get(search).should("have.value", "");
        cy.get(list).should("not.exist");
        active(0);
        // Born c. 1107 BCE, died 1037 BCE: all on screen, and close.
        cy.get(plot).should(($v) => {
          expect(view($v).from).to.be.at.most(-1106);
          expect(view($v).to).to.be.at.least(-1036);
          expect(view($v).span).to.be.below(200);
        });
        cy.get("[data-testid=tl-back]").click();
        cy.get(plot).should(($v) => expect(view($v)).to.deep.equal(all));
        cy.get("[data-testid=tl-back]").should("be.disabled");
        // Chosen again while picked, it still goes there.
        cy.get(pickLane).should("have.attr", "data-lane", david.id);
        cy.get(search).type("david{enter}");
        cy.get(plot).should(($v) => expect(view($v).span).to.be.below(200));
        cy.get(pickLane).should("have.focus");
      });
    });
  });

  it("goes to the Event chosen, one shown only on its Character's Lane too", () => {
    cy.docByTitle("Paul's conversion").then((ev) => {
      cy.get(search).type("conversion");
      cy.get(option).should("have.length", 1);
      cy.get(search).type("{enter}");
      cy.get(eventCard).should("have.attr", "data-event", ev.id).and("have.focus");
      cy.get(plot).should(($v) => {
        expect(view($v).from).to.be.below(34);
        expect(view($v).to).to.be.above(34);
        expect(view($v).span).to.be.below(50);
      });
    });
  });

  it("is used from the keyboard: arrows, Enter on the first match, Escape for the list, then for the text", () => {
    cy.docByTitle("David").then((david) => {
      cy.get(search).type("david{enter}");
      cy.get(pickLane).should("have.attr", "data-lane", david.id);
      cy.get(search).type("paul");
      cy.get(search).type("{downarrow}{downarrow}");
      cy.get(option).eq(1).should("have.attr", "aria-selected", "true").invoke("attr", "id").then((id) => {
        cy.get(search).should("have.attr", "aria-activedescendant", id);
      });
      // Up from the first is the last: "Show only matches".
      cy.get(search).type("{uparrow}{uparrow}");
      cy.get(only).should("have.attr", "aria-selected", "true");
      // Escape is the list's, then the box's, and only then the pick's.
      cy.get(search).type("{esc}");
      cy.get(list).should("not.exist");
      cy.get(search).should("have.value", "paul").and("have.focus");
      cy.get(pickLane).should("exist");
      cy.get(search).type("{esc}").should("have.value", "").and("have.focus");
      cy.get(pickLane).should("exist");
      cy.get(search).type("{esc}");
      cy.get(pickLane).should("not.exist");
    });
  });

  it("lists a match hidden by hand or filtered off, says which, and still shows it", () => {
    cy.docByTitle("Abraham").then((abraham) => {
      cy.docByTitle("The Exodus").then((exodus) => {
        hideFromLane(abraham.id);
        cy.get("[data-testid=tl-filter]").click();
        cy.get("[data-testid=tl-filter-kinds] [data-value=event]").click();
        cy.closePopover();
        cy.get(eventsLane).should("not.exist");
        active(2);
        cy.get(search).type("abraham");
        cy.get(optionOf(abraham.id)).should("have.attr", "data-state", "hidden").and("contain", "Hidden").click();
        cy.get(pickLane).should("have.attr", "data-lane", abraham.id);
        cy.get(laneOf(abraham.id)).should("not.exist");
        cy.get(search).type("exodus");
        cy.get(optionOf(exodus.id)).should("have.attr", "data-state", "filtered").and("contain", "Filtered off").click();
        cy.get(eventCard).should("have.attr", "data-event", exodus.id).and("have.focus");
        active(2);
        // Out of view is not filtered off.
        cy.docByTitle("Paul").then((paul) => {
          cy.get(laneOf(paul.id)).should("not.exist");
          cy.get(search).type("paul");
          cy.get(optionOf(paul.id)).should("have.attr", "data-state", "shown");
        });
      });
    });
  });

  it("says when a match has no Date to show, and opens its Hub", () => {
    cy.bridge("create_document", { docType: "character", title: "Cy Undated", fields: {} });
    cy.bridge("create_document", { docType: "event", title: "Cy Unread", fields: { start: "long ago" } });
    open();
    cy.get(search).type("cy un");
    cy.get(option).should("have.length", 2).each(($o) => {
      expect($o.attr("data-state")).to.equal("undrawn");
      expect($o.text()).to.contain("No Date the Timeline can show");
    });
    cy.get(option).eq(1).should("contain", "long ago");
    cy.get(option).eq(0).click();
    cy.hubTitle("Cy Undated");
    cy.get("[data-testid=hub-page]").should("have.focus");
  });

  it("narrows the Timeline only by \"Show only matches\", one-Character Events included", () => {
    cy.get(search).type("conversion");
    cy.get(only).should("contain", "Show only matches for “conversion”").click();
    cy.get(search).should("have.value", "").and("have.focus");
    cy.get(list).should("not.exist");
    active(1);
    cy.get(eventsLane).should("not.exist");
    cy.docByTitle("Paul's conversion").then((ev) =>
      cy.docByTitle("Paul").then((paul) => {
        cy.get(subjects()).should("have.length", 1).and("have.attr", "data-subject", paul.id);
        cy.get(`${laneOf(paul.id)} [data-testid=tl-subject-name]`).click();
        cy.get(`${pickLane} [data-doc=${ev.id}], ${pickLane} [data-docs~="${ev.id}"]`).should("exist");
      }),
    );
    // Typing again, or emptying the box, changes no filter.
    cy.get(search).type("david").clear();
    active(1);
    cy.get(subjects()).should("have.length", 1);
  });

  it("says when nothing matches, with nothing to choose", () => {
    cy.get(search).type("zzz");
    cy.get("[data-testid=tl-search-none]").should("be.visible").and("contain", "No Subject or Event matches “zzz”");
    cy.get(option).should("not.exist");
    cy.get(only).should("not.exist");
    cy.get(search).type("{enter}").should("have.value", "zzz").and("have.focus");
    active(0);
  });

  it("lists the first fifty of many matches, and says how many more there are", () => {
    for (let i = 1; i <= 53; i++)
      cy.bridge("create_document", { docType: "concept", title: `Cy Many ${String(i).padStart(2, "0")}`, fields: {} });
    open();
    cy.get(search).type("cy many");
    cy.get(option).should("have.length", 50);
    cy.get("[data-testid=tl-search-more]").should("contain", "3 more matches");
    cy.get(only).should("exist");
  });
});
