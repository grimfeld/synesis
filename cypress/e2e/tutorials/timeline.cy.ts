// Walks the Timeline Tutorial (docs/tutorials/timeline.en.md) step by step on
// the demo vault, so a change to the Timeline that outdates the Tutorial fails
// here (PLAN §25.13).
import {
  axisSpot,
  dragStrip,
  eventCard,
  eventCount,
  eventsLane,
  hideFromLane,
  laneOf,
  pickByName,
  pickClusteredEvent,
  pickLane,
  plot,
  PLOT_LEFT,
  SPOT_ANY,
  subjects,
  view,
} from "../../support/timeline";

describe("Tutorial: Timeline", () => {
  // Kinds and the cull persist in settings, so start and end unfiltered, as
  // timeline.cy.ts does.
  beforeEach(() => {
    cy.resetTimelineFilters();
    cy.openApp();
  });
  afterEach(() => cy.resetTimelineFilters());

  it("can be followed to the end", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.get("h1").should("contain", "Timeline");
    cy.openTutorial("timeline");

    // 1. The Events Lane on top, then the dated Subjects in packed rows, by kind.
    cy.tutorialStep(0);
    cy.tutorialCommand("nav.timeline");
    cy.get("[data-testid=tl-head] [data-testid=tl-lane]").should("have.attr", "data-lane", "events");
    cy.get(subjects("character")).should("have.length.greaterThan", 1);
    cy.get("[data-testid=tl-section]").first().should("have.attr", "data-kind", "character");
    // Job's bar fades at each unsure end: a guessed birth, an approximate death.
    cy.docByTitle("Job").then((job) =>
      cy
        .get(`[data-testid=tl-subject][data-subject=${job.id}] [data-testid=tl-mark][data-doc=${job.id}]`)
        .should("have.attr", "data-from-certainty", "guess")
        .and("have.attr", "data-to-certainty", "approximate"),
    );
    // Each Event's title sits under its mark on the Events Lane.
    cy.get(`${eventsLane} [data-testid=tl-events-title]`).should("have.length.greaterThan", 0);
    // An Event's line crosses the rows only while it is pointed at, until
    // Event lines in Filter draws them all (off at first, spec #384).
    cy.get("[data-testid=tl-event-line]").should("not.exist");
    cy.get(`${eventsLane} [data-testid=tl-mark]`)
      .first()
      .as("mark")
      .invoke("attr", "data-doc")
      .then((id) => {
        cy.get("@mark").trigger("pointerover", { force: true, pointerType: "mouse" });
        cy.get("[data-testid=tl-event-line]").should("have.length", 1).and("have.attr", "data-doc", id);
        cy.get("@mark").trigger("pointerout", { force: true, pointerType: "mouse" });
        cy.get("[data-testid=tl-event-line]").should("not.exist");
      });
    cy.get("[data-testid=tl-filter]").click();
    cy.get("[data-testid=tl-event-lines-toggle]").should("not.be.checked").check();
    cy.get("[data-testid=tl-event-line]").should("have.length.greaterThan", 1);
    cy.get("[data-testid=tl-event-lines-toggle]").uncheck();
    cy.get("[data-testid=tl-event-line]").should("not.exist");
    cy.closePopover();
    // A section's title folds it to one line with its count, and back.
    cy.get("[data-testid=tl-section][data-kind=place]").within(() => {
      cy.get("[data-testid=tl-section-title]").should("have.attr", "aria-expanded", "true").click();
      cy.get("[data-testid=tl-section-title]")
        .should("have.attr", "aria-expanded", "false")
        .invoke("text")
        .should("match", / · \d+$/);
      cy.get("[data-testid=tl-subject]").should("not.exist");
      cy.get("[data-testid=tl-section-title]").click().should("have.attr", "aria-expanded", "true");
      cy.get("[data-testid=tl-subject]").should("exist");
    });
    // An Event naming only Paul sits on Paul's Lane, not on the Events Lane
    // (searched for, so no Cluster hides its mark): the search brings Paul's
    // row, and his Lane, picked, carries it.
    cy.get("[data-testid=tl-search]").type("conversion");
    cy.docByTitle("Paul's conversion").then((ev) => {
      cy.get(`${eventsLane} [data-testid=tl-mark][data-doc=${ev.id}]`).should("not.exist");
      cy.docByTitle("Paul").then((paul) => {
        pickByName(paul.id);
        cy.get(`${pickLane} [data-doc=${ev.id}], ${pickLane} [data-docs~="${ev.id}"]`).should("exist");
        cy.get("[data-testid=tl-pick-close]").click();
      });
    });
    cy.get("[data-testid=tl-search]").clear();
    cy.tutorialNext();

    // 2. Ctrl + wheel, the buttons and the keys zoom; the plain wheel only
    //    scrolls, under the pinned years and Events Lane; crowded Dates form
    //    Clusters at fit zoom.
    cy.tutorialStep(1);
    cy.get("[data-testid=tl-lane][data-lane=events] [data-testid=tl-cluster]").should("exist");
    cy.get(plot).then(($svg) => {
      const all = view($svg);
      cy.get(plot).trigger("wheel", { deltaY: 200, clientX: 600, clientY: 200 });
      cy.get(plot).should(($z) => expect(view($z)).to.deep.equal(all));
      cy.get("[data-testid=tl-head]").should("have.attr", "data-pinned", "events");
      cy.get(plot).trigger("wheel", { deltaY: -100, ctrlKey: true, clientX: 600, clientY: 200 });
      cy.get(plot).should(($z) => expect(view($z).span).to.be.lessThan(all.span));
      cy.get("[data-testid=tl-fit]").click();
      cy.get(plot).should(($z) => expect(view($z)).to.deep.equal(all));
      cy.get("[data-testid=tl-zoom-in]").click();
      cy.get(plot).should(($z) => expect(view($z).span).to.be.lessThan(all.span));
      cy.get("[data-testid=timeline]").focus().type("-");
      cy.get(plot).should(($z) => expect(view($z).span).to.be.closeTo(all.span, 2));
      cy.get("[data-testid=timeline]").type("+0");
      cy.get(plot).should(($z) => expect(view($z)).to.deep.equal(all));
    });
    cy.tutorialNext();

    // 3. Shift + wheel, a sideways swipe, a drag and the arrows move through
    //    the years, width kept, and no Subject changes row; the range above
    //    writes them out.
    cy.tutorialStep(2);
    cy.get("[data-testid=tl-zoom-in]").click();
    const moves = (act: () => void, later: boolean) =>
      cy.get(plot).then(($svg) => {
        const start = view($svg);
        act();
        cy.get(plot).should(($m) => {
          expect(view($m).span).to.be.closeTo(start.span, start.span * 0.02);
          if (later) expect(view($m).from).to.be.greaterThan(start.from);
          else expect(view($m).from).to.be.lessThan(start.from);
        });
      });
    moves(() => cy.get(plot).trigger("wheel", { deltaY: 200, shiftKey: true, clientX: 600, clientY: 200 }), true);
    // Moving never changes anyone's row: note each Subject's row here.
    const rowOf = new Map<string, string>();
    cy.get(subjects()).each(($s) => {
      rowOf.set($s.attr("data-subject")!, $s.attr("data-row")!);
    });
    moves(() => cy.get(plot).trigger("wheel", { deltaX: -300, deltaY: 10, clientX: 600, clientY: 200 }), false);
    moves(
      () =>
        cy.get(plot).then(($svg) => {
          const r = $svg[0].getBoundingClientRect();
          const x = r.left + r.width * 0.7;
          const y = r.top + 40;
          cy.get(plot)
            .trigger("pointerdown", { pointerId: 1, pointerType: "mouse", button: 0, clientX: x, clientY: y })
            .trigger("pointermove", { pointerId: 1, pointerType: "mouse", clientX: x - 50, clientY: y })
            .trigger("pointermove", { pointerId: 1, pointerType: "mouse", clientX: x - 100, clientY: y })
            .trigger("pointerup", { pointerId: 1, pointerType: "mouse", clientX: x - 100, clientY: y });
        }),
      true,
    );
    moves(() => cy.get("[data-testid=timeline]").focus().type("{rightarrow}"), true);
    moves(() => cy.get("[data-testid=timeline]").type("{leftarrow}"), false);
    cy.get(subjects()).should(($all) => {
      $all.each((_, el) => {
        const id = el.getAttribute("data-subject")!;
        if (rowOf.has(id)) expect(el.getAttribute("data-row"), id).to.equal(rowOf.get(id));
      });
    });
    cy.get("[data-testid=tl-range]")
      .invoke("text")
      .should("match", /^\d+ (BCE|CE) – \d+ (BCE|CE) · [\d,]+ years?$/);
    cy.get("[data-testid=tl-fit]").click();
    cy.tutorialNext();

    // 4. The Overview strip spans the whole chronology, whatever the filters;
    //    dragging its window moves the view; Back steps back, never off the
    //    Timeline.
    cy.tutorialStep(3);
    cy.get(plot).then(($svg) => {
      const all = view($svg);
      cy.get("[data-testid=tl-strip]").should(($s) => {
        expect(Number($s.attr("data-from"))).to.equal(all.from);
        expect(Number($s.attr("data-to"))).to.equal(all.to);
      });
      cy.get("[data-testid=tl-strip-mark]").should("have.length.greaterThan", 0);
      // A search narrows the Lanes, never the strip.
      cy.get("[data-testid=tl-search]").type("Paul");
      cy.get("[data-testid=tl-strip]").should(($s) => {
        expect(Number($s.attr("data-from"))).to.equal(all.from);
        expect(Number($s.attr("data-to"))).to.equal(all.to);
      });
      cy.get("[data-testid=tl-search]").clear();
      // Back holds this visit's views: leaving the Timeline starts it again.
      cy.get("[data-testid=tl-back]").should("not.be.disabled");
      cy.get("[data-testid=nav-coverage]").click();
      cy.get("[data-testid=nav-timeline]").click();
      cy.get("[data-testid=tl-back]").should("be.disabled");
      cy.get(plot).should(($z) => expect(view($z)).to.deep.equal(all));
      cy.get("[data-testid=tl-zoom-in]").click();
      cy.get(plot).then(($z) => {
        const zoomed = view($z);
        cy.get("[data-testid=tl-strip-window]").then(($w) => {
          const w = $w[0].getBoundingClientRect();
          dragStrip(w.left + w.width / 2, 60);
        });
        cy.get(plot).should(($m) => {
          expect(view($m).from).to.be.greaterThan(zoomed.from);
          expect(view($m).span).to.be.closeTo(zoomed.span, 2);
        });
        cy.get("[data-testid=tl-back]").click();
        cy.get(plot).should(($b) => expect(view($b)).to.deep.equal(zoomed));
        cy.get("[data-testid=tl-back]").click();
        cy.get(plot).should(($b) => expect(view($b)).to.deep.equal(all));
        cy.get("[data-testid=tl-back]").should("be.disabled");
        cy.get("h1").should("contain", "Timeline");
      });
    });
    cy.tutorialNext();

    // 5. Search narrows the Subjects; Clear filters restores them.
    cy.tutorialStep(4);
    cy.get(subjects()).its("length").then((all) => {
      cy.get("[data-testid=tl-search]").type("Paul");
      cy.get("[data-testid=tl-subject][data-type=character]").should("have.length", 1).and("contain", "Paul");
      cy.get("[data-testid=tl-filter]").should("have.attr", "data-active", "1").click();
      cy.get("[data-testid=tl-in-view]").should("be.checked");
      cy.get("[data-testid=tl-filter-clear]").click();
      cy.get(subjects()).should("have.length", all);
    });
    cy.closePopover();
    cy.tutorialNext();

    // 6. Hide a Subject from its Lane, and bring it back from Filter.
    cy.tutorialStep(5);
    cy.docByTitle("Paul").then((paul) => {
      hideFromLane(paul.id);
      // Paul's conversion showed only on his Lane, so it goes with it.
      cy.docByTitle("Paul's conversion").then((ev) =>
        cy.get(`[data-testid=tl-mark][data-doc=${ev.id}]`).should("not.exist"),
      );
      cy.get("[data-testid=tl-filter]").click();
      cy.get(`[data-testid=tl-hidden-lane][data-id=${paul.id}] [data-testid=tl-hidden-show]`).click();
      cy.get(`[data-testid=tl-subject][data-subject=${paul.id}]`).should("exist");
      cy.get("[data-testid=tl-hidden-lanes]").should("not.exist");
    });
    cy.closePopover();
    cy.tutorialNext();

    // 7. A Period narrows to what overlaps it, and clears in one click.
    cy.tutorialStep(6);
    cy.get("[data-testid=period]").click();
    cy.get("[data-testid=period-from]").type("1100");
    cy.get("[data-testid=period-to]").type("1000");
    cy.closePopover();
    cy.get("[data-testid=period-text]").should("contain", "1100–1000 BCE");
    cy.docByTitle("David").then((david) =>
      cy.get(`[data-testid=tl-subject][data-subject=${david.id}]`).should("exist"),
    );
    cy.docByTitle("Moses").then((moses) =>
      cy.get(`[data-testid=tl-subject][data-subject=${moses.id}]`).should("not.exist"),
    );
    // Places narrow further: David names Bethlehem in his `places`.
    cy.get("[data-testid=period-places]").click();
    cy.get("[data-testid=period-places-search]").type("Bethlehem");
    cy.docByTitle("Bethlehem").then((p) =>
      cy.get(`[data-testid=period-place-option][data-id="${p.id}"]`).click(),
    );
    cy.closePopover();
    cy.docByTitle("David").then((david) =>
      cy.get(`[data-testid=tl-subject][data-subject=${david.id}]`).should("exist"),
    );
    cy.docByTitle("Solomon").then((solomon) =>
      cy.get(`[data-testid=tl-subject][data-subject=${solomon.id}]`).should("not.exist"),
    );
    cy.get("[data-testid=period-place-remove]").click();
    cy.get("[data-testid=period-clear]").click();
    cy.docByTitle("Moses").then((moses) =>
      cy.get(`[data-testid=tl-subject][data-subject=${moses.id}]`).should("exist"),
    );
    cy.tutorialNext();

    // 8. A region takes in every Place inside its Border: prophets in Judah,
    //    640–580 BCE, is Jeremiah alone.
    cy.tutorialStep(7);
    const lane = (title: string) =>
      cy.docByTitle(title).then((d) => cy.get(`[data-testid=tl-subject][data-subject=${d.id}]`));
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
    cy.get("[data-testid=tl-subject][data-type=character]")
      .should("have.length", 1)
      .and("contain", "Jeremiah");
    lane("Isaiah").should("not.exist");
    cy.get("[data-testid=period-clear]").click();
    cy.get("[data-testid=period-place-remove]").click();
    cy.get("[data-testid=period-tag-remove]").click();
    lane("Moses").should("exist");
    cy.tutorialNext();

    // 9. A click picks a Subject, and on his Lane an Event, whose card says
    //    who was alive then and steps to his other Events; a double-click opens its Hub, whose Open in
    //    Timeline comes back with it picked and its years on screen.
    cy.tutorialStep(8);
    cy.get("[data-testid=tl-fit]").click();
    cy.docByTitle("David").then((david) => {
      pickByName(david.id);
      cy.get("[data-testid=tl-pick-band]").should("exist");
      cy.get("[data-testid=tl-subject][data-dimmed=true]").should("exist");
      cy.get("[data-testid=tl-pick-hub]").should("be.visible");
      // Zoom to its years: born c. 1107 BCE, died 1037 BCE (astronomical -1106, -1036).
      cy.get("[data-testid=tl-pick-zoom]").click();
      cy.get(plot).should(($svg) => {
        const v = view($svg);
        expect(v.from).to.be.at.most(-1106);
        expect(v.to).to.be.at.least(-1036);
        expect(v.span).to.be.below(200);
      });
      // David anointed king, c. 1077 BCE, on his Lane: he was about thirty.
      // It shares that year with his Anointed Date, so it is chosen from
      // their Cluster's list.
      cy.docByTitle("David anointed king").then((ev) => {
        pickClusteredEvent(ev.id);
        cy.get("[data-testid=tl-event-places]").should("contain", "Bethlehem");
        cy.get(`[data-testid=tl-event-alive-item][data-doc=${david.id}]`)
          .should("have.attr", "data-age", "30")
          .and("have.attr", "data-about", "true");
        cy.get("[data-testid=tl-pick-moment]").should("exist");
        // Next goes on to his other Event, David king over all Israel, 1070
        // BCE, his Lane still open; it is his last, and Previous comes back.
        cy.docByTitle("David king over all Israel").then((king) => {
          cy.get("[data-testid=tl-event-previous]").should("be.disabled");
          cy.get("[data-testid=tl-event-next]").click();
          cy.get(eventCard).should("have.attr", "data-event", king.id);
          cy.get(pickLane).should("have.attr", "data-lane", david.id);
          cy.get("[data-testid=tl-event-next]").should("be.disabled");
          cy.get("[data-testid=tl-event-previous]").should("have.focus").click();
          cy.get(eventCard).should("have.attr", "data-event", ev.id);
        });
        // Escape closes the card; his Lane stays.
        cy.get("[data-testid=timeline]").type("{esc}");
        cy.get(eventCard).should("not.exist");
        cy.get(pickLane).should("have.attr", "data-lane", david.id);
      });
      // Hide takes him out of the rows and closes the pick; Filter lists him.
      cy.get("[data-testid=tl-pick-hide]").click();
      cy.get(pickLane).should("not.exist");
      cy.get(laneOf(david.id)).should("not.exist");
      cy.get("[data-testid=tl-filter]").click();
      cy.get(`[data-testid=tl-hidden-lane][data-id=${david.id}] [data-testid=tl-hidden-show]`).click();
      cy.closePopover();
      cy.get("[data-testid=tl-fit]").click();
      cy.get(`${laneOf(david.id)} [data-testid=tl-subject-name]`).dblclick();
      cy.hubTitle("David");
      cy.get("[data-testid=hub-minitimeline]").should("be.visible");
      cy.get("[data-testid=tl-open-full]").click();
      cy.get("h1").should("contain", "Timeline");
      cy.get(pickLane).should("have.attr", "data-lane", david.id);
      cy.get("[data-testid=tl-search]").should("have.value", "");
      cy.get(plot).should(($svg) => {
        const v = view($svg);
        expect(v.from).to.be.at.most(-1106);
        expect(v.to).to.be.at.least(-1036);
        expect(v.span).to.be.below(200);
      });
      cy.get("[data-testid=tl-pick-close]").click();
    });
    cy.tutorialNext();

    // 10. An Event naming only David shows on his Lane; the switch puts it on
    //    everyone's Timeline, and back.
    cy.tutorialStep(9);
    const where = "[data-testid=event-shows-where]";
    const toggle = "[data-testid=event-on-all-timelines]";
    const onEventsLane = (id: string) =>
      cy.get(`[data-testid=tl-lane][data-lane=events] [data-testid=tl-mark][data-doc=${id}]`);
    cy.openDoc("David anointed king");
    cy.get(where).should("have.attr", "data-everyone", "false").and("contain", "David");
    cy.get(toggle).should("have.attr", "aria-checked", "false").click();
    cy.get(where).should("have.attr", "data-everyone", "true");
    cy.get("[data-testid=nav-timeline]").click();
    cy.get("[data-testid=tl-fit]").click();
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
      // David's row is brought by it; his Lane, picked, carries it.
      cy.docByTitle("David").then((david) => {
        pickByName(david.id);
        cy.get(`${pickLane} [data-doc=${ev.id}], ${pickLane} [data-docs~="${ev.id}"]`).should("exist");
        cy.get("[data-testid=tl-pick-close]").click();
      });
      cy.get("[data-testid=tl-search]").clear();
    });
    cy.tutorialNext();

    // 11. A double-click on an empty spot opens a new Event with the Start Date
    //     there; on David's picked Lane, David is its Character. Cancel writes nothing.
    cy.tutorialStep(10);
    const startIs = () =>
      cy
        .get("[data-testid=new-start]")
        .invoke("val")
        .should((v) => expect(String(v)).to.satisfy(SPOT_ANY));
    eventCount().then((before) => {
      cy.get("[data-testid=tl-head-plot]").then(($h) => {
        const at = axisSpot($h, PLOT_LEFT, 0.3);
        cy.get("[data-testid=tl-head-plot]").dblclick(at.x, at.y, { force: true });
      });
      startIs();
      cy.get("[data-testid=new-doc-cancel]").click();
      cy.get("[data-testid=new-doc-form]").should("not.exist");
      cy.docByTitle("David").then((david) => {
        pickByName(david.id);
        cy.get("[data-testid=tl-pick-plot]").then(($p) => {
          // Below the picked Lane's marks, at the axis spot's x.
          const { x } = axisSpot($p, PLOT_LEFT, 0.3);
          cy.get("[data-testid=tl-pick-plot]").dblclick(x, $p[0].getBoundingClientRect().height - 3, { force: true });
        });
        startIs();
        cy.get(`[data-testid=new-characters-row][data-id=${david.id}]`).should("exist");
        cy.get("[data-testid=new-doc-cancel]").click();
        cy.get("[data-testid=new-doc-form]").should("not.exist");
        cy.get("[data-testid=tl-pick-close]").click();
      });
      eventCount().should("equal", before);
    });
    cy.tutorialNext();

    // 12. Do it once: a new Event with a Start Date lands on the Events Lane.
    cy.tutorialStep(11);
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
    cy.get("[data-testid=tl-fit]").click();
    cy.get("[data-testid=tl-search]").type("shipwrecked");
    cy.docByTitle("Paul shipwrecked on Malta").then((ev) => {
      expect(ev.path).to.match(/^Events\//);
      cy.get(`[data-testid=tl-lane][data-lane=events] [data-testid=tl-mark][data-doc=${ev.id}]`).should("exist");
      // Its title under its mark.
      cy.get(`${eventsLane} [data-testid=tl-events-title][data-doc=${ev.id}]`).should("exist");
    });
    cy.get("[data-testid=tl-search]").clear();
    cy.tutorialDone();
  });
});
