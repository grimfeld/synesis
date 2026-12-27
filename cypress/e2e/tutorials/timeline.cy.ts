// Walks the Timeline Tutorial (docs/tutorials/timeline.en.md) step by step on
// the demo vault, so a change to the Timeline that outdates the Tutorial fails
// here (PLAN §25.13).
describe("Tutorial: Timeline", () => {
  // Kinds and the cull persist in settings, so start and end unfiltered, as
  // timeline.cy.ts does.
  beforeEach(() => {
    cy.resetTimelineFilters();
    cy.openApp();
  });
  afterEach(() => cy.resetTimelineFilters());

  const span = ($svg: JQuery) => Number($svg.attr("data-to")) - Number($svg.attr("data-from"));

  it("can be followed to the end", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.get("h1").should("contain", "Timeline");
    cy.openTutorial("timeline");

    // 1. The Events Lane on top, then a Lane per dated Subject.
    cy.tutorialStep(0);
    cy.tutorialCommand("nav.timeline");
    cy.get("[data-testid=tl-lane]").first().should("have.attr", "data-lane", "events");
    cy.get("[data-testid=tl-lane][data-type=character]").should("have.length.greaterThan", 1);
    // Job's bar fades at each unsure end: a guessed birth, an approximate death.
    cy.docByTitle("Job").then((job) =>
      cy
        .get(`[data-testid=tl-lane][data-lane=${job.id}] [data-testid=tl-mark][data-doc=${job.id}]`)
        .should("have.attr", "data-from-certainty", "guess")
        .and("have.attr", "data-to-certainty", "approximate"),
    );
    // Each Event shown draws its faint line down through the Lanes.
    cy.get("[data-testid=tl-event-line]").should("have.length.greaterThan", 1);
    // An Event naming only Paul sits on Paul's Lane, not on the Events Lane
    // (searched for, so no Cluster hides its mark).
    cy.get("[data-testid=tl-search]").type("conversion");
    cy.docByTitle("Paul's conversion").then((ev) => {
      cy.get(`[data-testid=tl-lane][data-lane=events] [data-testid=tl-mark][data-doc=${ev.id}]`).should("not.exist");
      cy.docByTitle("Paul").then((paul) =>
        cy.get(`[data-testid=tl-lane][data-lane=${paul.id}] [data-testid=tl-mark][data-doc=${ev.id}]`).should("exist"),
      );
    });
    cy.get("[data-testid=tl-search]").clear();
    cy.tutorialNext();

    // 2. Zoom in and fit back; crowded Dates form Clusters at fit zoom.
    cy.tutorialStep(1);
    cy.get("[data-testid=tl-lane][data-lane=events] [data-testid=tl-cluster]").should("exist");
    cy.get("[data-testid=timeline] > svg").then(($svg) => {
      const all = span($svg);
      cy.get("button[aria-label='Zoom in']").click();
      cy.get("[data-testid=timeline] > svg").should(($z) => expect(span($z)).to.be.lessThan(all));
      cy.get("button[aria-label='Fit all']").click();
      cy.get("[data-testid=timeline] > svg").should(($z) => expect(span($z)).to.equal(all));
    });
    cy.tutorialNext();

    // 3. Search narrows the Lanes; Clear filters restores them.
    cy.tutorialStep(2);
    cy.get("[data-testid=tl-lane]").its("length").then((all) => {
      cy.get("[data-testid=tl-search]").type("Paul");
      cy.get("[data-testid=tl-lane][data-type=character]").should("have.length", 1).and("contain", "Paul");
      cy.get("[data-testid=tl-filter]").should("have.attr", "data-active", "1").click();
      cy.get("[data-testid=tl-in-view]").should("be.checked");
      cy.get("[data-testid=tl-filter-clear]").click();
      cy.get("[data-testid=tl-lane]").should("have.length", all);
    });
    cy.closePopover();
    cy.tutorialNext();

    // 4. Hide a Lane, and bring it back from Filter.
    cy.tutorialStep(3);
    cy.docByTitle("Paul").then((paul) => {
      cy.get(`[data-testid=tl-lane][data-lane=${paul.id}] [data-testid=tl-lane-hide]`).click({ force: true });
      cy.get(`[data-testid=tl-lane][data-lane=${paul.id}]`).should("not.exist");
      // Paul's conversion showed only on his Lane, so it goes with it.
      cy.docByTitle("Paul's conversion").then((ev) =>
        cy.get(`[data-testid=tl-mark][data-doc=${ev.id}]`).should("not.exist"),
      );
      cy.get("[data-testid=tl-filter]").click();
      cy.get(`[data-testid=tl-hidden-lane][data-id=${paul.id}] [data-testid=tl-hidden-show]`).click();
      cy.get(`[data-testid=tl-lane][data-lane=${paul.id}]`).should("exist");
      cy.get("[data-testid=tl-hidden-lanes]").should("not.exist");
    });
    cy.closePopover();
    cy.tutorialNext();

    // 5. A Period narrows to what overlaps it, and clears in one click.
    cy.tutorialStep(4);
    cy.get("[data-testid=period]").click();
    cy.get("[data-testid=period-from]").type("1100");
    cy.get("[data-testid=period-to]").type("1000");
    cy.closePopover();
    cy.get("[data-testid=period-text]").should("contain", "1100–1000 BCE");
    cy.docByTitle("David").then((david) =>
      cy.get(`[data-testid=tl-lane][data-lane=${david.id}]`).should("exist"),
    );
    cy.docByTitle("Moses").then((moses) =>
      cy.get(`[data-testid=tl-lane][data-lane=${moses.id}]`).should("not.exist"),
    );
    // Places narrow further: David names Bethlehem in his `places`.
    cy.get("[data-testid=period-places]").click();
    cy.get("[data-testid=period-places-search]").type("Bethlehem");
    cy.docByTitle("Bethlehem").then((p) =>
      cy.get(`[data-testid=period-place-option][data-id="${p.id}"]`).click(),
    );
    cy.closePopover();
    cy.docByTitle("David").then((david) =>
      cy.get(`[data-testid=tl-lane][data-lane=${david.id}]`).should("exist"),
    );
    cy.docByTitle("Solomon").then((solomon) =>
      cy.get(`[data-testid=tl-lane][data-lane=${solomon.id}]`).should("not.exist"),
    );
    cy.get("[data-testid=period-place-remove]").click();
    cy.get("[data-testid=period-clear]").click();
    cy.docByTitle("Moses").then((moses) =>
      cy.get(`[data-testid=tl-lane][data-lane=${moses.id}]`).should("exist"),
    );
    cy.tutorialNext();

    // 6. A region takes in every Place inside its Border: prophets in Judah,
    //    640–580 BCE, is Jeremiah alone.
    cy.tutorialStep(5);
    const lane = (title: string) =>
      cy.docByTitle(title).then((d) => cy.get(`[data-testid=tl-lane][data-lane=${d.id}]`));
    cy.get("[data-testid=period-places]").click();
    cy.get("[data-testid=period-places-search]").type("Judah");
    cy.docByTitle("Judah").then((p) =>
      cy.get(`[data-testid=period-place-option][data-id="${p.id}"]`).click(),
    );
    cy.closePopover();
    lane("David").should("exist");
    lane("Jeremiah").should("exist");
    lane("Moses").should("not.exist");
    cy.get("[data-testid=tl-filter]").click();
    cy.get("[data-slot=popover-content]").contains("button", "prophet").click();
    cy.closePopover();
    cy.get("[data-testid=period]").click();
    cy.get("[data-testid=period-from]").type("640");
    cy.get("[data-testid=period-to]").type("580");
    cy.closePopover();
    cy.get("[data-testid=period-text]").should("contain", "640–580 BCE");
    cy.get("[data-testid=tl-lane][data-type=character]")
      .should("have.length", 1)
      .and("contain", "Jeremiah");
    lane("Isaiah").should("not.exist");
    cy.get("[data-testid=period-clear]").click();
    cy.get("[data-testid=period-place-remove]").click();
    cy.get("[data-testid=period-tag-remove]").click();
    lane("Moses").should("exist");
    cy.tutorialNext();

    // 7. A mark opens its Hub, which shows its Lane in miniature.
    cy.tutorialStep(6);
    cy.get("[data-testid=tl-search]").type("Death of Jesus");
    cy.docByTitle("Death of Jesus").then((ev) => {
      cy.get(`[data-testid=tl-lane][data-lane=events] [data-testid=tl-mark][data-doc=${ev.id}]`).click({ force: true });
    });
    cy.hubTitle("Death of Jesus");
    cy.get("[data-testid=hub-minitimeline]").should("be.visible");
    cy.get("[data-testid=tl-open-full]").click();
    cy.get("h1").should("contain", "Timeline");
    cy.get("[data-testid=tl-search]").should("have.value", "Death of Jesus").clear();
    cy.tutorialNext();

    // 8. An Event naming only David shows on his Lane; the switch puts it on
    //    everyone's Timeline, and back.
    cy.tutorialStep(7);
    const where = "[data-testid=event-shows-where]";
    const toggle = "[data-testid=event-on-all-timelines]";
    const onEventsLane = (id: string) =>
      cy.get(`[data-testid=tl-lane][data-lane=events] [data-testid=tl-mark][data-doc=${id}]`);
    cy.openDoc("David anointed king");
    cy.get(where).should("have.attr", "data-everyone", "false").and("contain", "David");
    cy.get(toggle).should("have.attr", "aria-checked", "false").click();
    cy.get(where).should("have.attr", "data-everyone", "true");
    cy.get("[data-testid=nav-timeline]").click();
    cy.get("button[aria-label='Fit all']").click();
    cy.get("[data-testid=tl-search]").type("David anointed");
    cy.docByTitle("David anointed king").then((ev) => {
      onEventsLane(ev.id).should("exist");
      cy.get("[data-testid=tl-search]").clear();
      cy.openDoc("David anointed king");
      cy.get(toggle).should("have.attr", "aria-checked", "true").click();
      cy.get(where).should("have.attr", "data-everyone", "false");
      cy.get("[data-testid=nav-timeline]").click();
      cy.get("[data-testid=tl-search]").type("David anointed");
      onEventsLane(ev.id).should("not.exist");
      cy.docByTitle("David").then((david) =>
        cy.get(`[data-testid=tl-lane][data-lane=${david.id}] [data-testid=tl-mark][data-doc=${ev.id}]`).should("exist"),
      );
      cy.get("[data-testid=tl-search]").clear();
    });
    cy.tutorialNext();

    // 9. Do it once: a new Event with a Start Date lands on the Events Lane.
    cy.tutorialStep(8);
    cy.tutorialCommand("create.event");
    cy.get("[data-testid=new-doc-form]").should("contain", "Event");
    cy.get("[data-testid=new-doc-form] input").first().type("Paul shipwrecked on Malta");
    // Picked with the Date picker beside the field; typing it works as well.
    cy.get("[data-testid=new-date-picker-start-open]").click();
    cy.get("[data-testid=new-date-picker-start-certainty-approximate]").click();
    cy.get("[data-testid=new-date-picker-start-year]").type("58");
    cy.get("[data-testid=new-date-picker-start-era-ce]").click();
    cy.get("[data-testid=new-start]").should("have.value", "c. 58 CE");
    cy.get("[data-testid=new-date-picker-start-open]").click();
    cy.get("[data-testid=new-date-picker-start]").should("not.exist");
    cy.get("[data-testid=new-doc-form]").contains("button", "Create").click();
    cy.hubTitle("Paul shipwrecked on Malta");
    cy.get("[data-testid=nav-timeline]").click();
    // Open in Timeline left the range on 33 CE; fit back to see everything.
    cy.get("button[aria-label='Fit all']").click();
    cy.get("[data-testid=tl-search]").type("shipwrecked");
    cy.docByTitle("Paul shipwrecked on Malta").then((ev) => {
      expect(ev.path).to.match(/^Events\//);
      cy.get(`[data-testid=tl-lane][data-lane=events] [data-testid=tl-mark][data-doc=${ev.id}]`).should("exist");
    });
    cy.get("[data-testid=tl-search]").clear();
    cy.tutorialDone();
  });
});
