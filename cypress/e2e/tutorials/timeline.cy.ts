// Walks the Timeline Tutorial (docs/tutorials/timeline.en.md) step by step on
// the demo vault, so a change to the Timeline that outdates the Tutorial fails
// here (PLAN §25.13).
import {
  axisSpot,
  dragStrip,
  eventCard,
  eventCount,
  eventsLane,
  fitAll,
  hideFromLane,
  laneOf,
  pickByName,
  pickClusteredEvent,
  pickLane,
  plot,
  PLOT_LEFT,
  pressEscape,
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
    // Event lines under Display draws them all (off at first, spec #384).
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
    cy.get("[data-testid=tl-display]").click();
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
    // An Event naming only Paul is not on the Events Lane (searched for, so no
    // Cluster hides its mark): the search brings Paul's row, which carries it
    // without picking him (ADR 0034), alone or in a row Cluster with his death,
    // and his Lane, picked, carries it too.
    cy.showOnlyMatches("conversion");
    cy.docByTitle("Paul's conversion").then((ev) => {
      cy.get(`${eventsLane} [data-testid=tl-mark][data-doc=${ev.id}]`).should("not.exist");
      cy.docByTitle("Paul").then((paul) => {
        cy.get(`${laneOf(paul.id)} [data-doc=${ev.id}], ${laneOf(paul.id)} [data-docs~="${ev.id}"]`).should("exist");
        cy.get(pickLane).should("not.exist");
        pickByName(paul.id);
        cy.get(`${pickLane} [data-doc=${ev.id}], ${pickLane} [data-docs~="${ev.id}"]`).should("exist");
        cy.get("[data-testid=tl-pick-close]").click();
      });
    });
    cy.clearTimelineFilters();
    cy.tutorialNext();

    // 2. Ctrl + wheel, the buttons and the keys zoom; the plain wheel only
    //    scrolls, under the pinned years and Events Lane; crowded Dates form
    //    Clusters at fit zoom.
    cy.tutorialStep(1);
    cy.get("[data-testid=tl-lane][data-lane=events] [data-testid=tl-cluster]").should("exist");
    cy.get(plot).then(($svg) => {
      const opening = view($svg);
      cy.get(plot).trigger("wheel", { deltaY: 200, clientX: 600, clientY: 200 });
      cy.get(plot).should(($z) => expect(view($z)).to.deep.equal(opening));
      cy.get("[data-testid=tl-head]").should("have.attr", "data-pinned", "events");
      cy.get(plot).trigger("wheel", { deltaY: -100, ctrlKey: true, clientX: 600, clientY: 200 });
      cy.get(plot).should(($z) => expect(view($z).span).to.be.lessThan(opening.span));
      // Fit all shows every Date, wider than the opening view (#680).
      cy.get("[data-testid=tl-fit]").click();
      cy.get(plot).should(($z) => expect(view($z).span).to.be.greaterThan(opening.span));
      cy.get(plot).then(($f) => {
        const all = view($f);
        cy.get("[data-testid=tl-zoom-in]").click();
        cy.get(plot).should(($z) => expect(view($z).span).to.be.lessThan(all.span));
        cy.get("[data-testid=timeline]").focus().type("-");
        cy.get(plot).should(($z) => expect(view($z).span).to.be.closeTo(all.span, 2));
        cy.get("[data-testid=timeline]").type("+0");
        cy.get(plot).should(($z) => expect(view($z)).to.deep.equal(all));
      });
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
    //    dragging its window moves the view; Undo zoom or move steps back,
    //    never off the Timeline; the page's Back leaves it.
    cy.tutorialStep(3);
    cy.get(plot).then(($svg) => {
      const all = view($svg);
      cy.get("[data-testid=tl-strip]").should(($s) => {
        expect(Number($s.attr("data-from"))).to.equal(all.from);
        expect(Number($s.attr("data-to"))).to.equal(all.to);
      });
      cy.get("[data-testid=tl-strip-mark]").should("have.length.greaterThan", 0);
      // A search narrows the Lanes, never the strip.
      cy.showOnlyMatches("Paul");
      cy.get("[data-testid=tl-strip]").should(($s) => {
        expect(Number($s.attr("data-from"))).to.equal(all.from);
        expect(Number($s.attr("data-to"))).to.equal(all.to);
      });
      cy.clearTimelineFilters();
      // Undo zoom or move holds this visit's views: leaving the Timeline starts it again.
      cy.get("[data-testid=tl-undo]").should("not.be.disabled");
      cy.get("[data-testid=nav-coverage]").click();
      cy.get("[data-testid=nav-timeline]").click();
      cy.get("[data-testid=tl-undo]").should("be.disabled");
      // It opens again on the Bible's years, short of Fit all (#680).
      cy.get(plot).should(($z) => {
        expect(view($z).from).to.be.within(all.from, all.from + 0.1 * all.span);
        expect(view($z).to).to.be.lessThan(all.to);
      });
      cy.get(plot).then(($o) => {
        const opening = view($o);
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
          cy.get("[data-testid=tl-undo]").click();
          cy.get(plot).should(($b) => expect(view($b)).to.deep.equal(zoomed));
          cy.get("[data-testid=tl-undo]").click();
          cy.get(plot).should(($b) => expect(view($b)).to.deep.equal(opening));
          cy.get("[data-testid=tl-undo]").should("be.disabled");
          cy.get("h1").should("contain", "Timeline");
          // Back, the straight arrow in the header as the step's Command link,
          // leaves for the page before; Forward comes back.
          cy.get("[data-testid=view-back]").should("not.be.disabled");
          cy.tutorialCommand("nav.back");
          cy.get("h1").should("contain", "Coverage");
          cy.get("[data-testid=view-forward]").click();
          cy.get("h1").should("contain", "Timeline");
        });
      });
    });
    cy.tutorialNext();

    // 5. Search goes to a Subject: picked, on his years, nobody filtered out;
    //    "Show only matches" narrows to the title, and its ✕ undoes it.
    cy.tutorialStep(4);
    const lane = (title: string) => cy.docByTitle(title).then((d) => cy.get(laneOf(d.id)));
    const noLane = (title: string) => cy.docByTitle(title).then((d) => cy.get(laneOf(d.id)).should("not.exist"));
    const active = (n: number) => cy.get("[data-testid=tl-filter-row]").should("have.attr", "data-active", String(n));
    /** Years `from` to `to` (astronomical) are on screen, in a view under `span` years wide. */
    const showsYears = (from: number, to: number, span: number) =>
      cy.get(plot).should(($v) => {
        expect(view($v).from).to.be.at.most(from);
        expect(view($v).to).to.be.at.least(to);
        expect(view($v).span).to.be.below(span);
      });
    cy.docByTitle("Jeremiah").then((jeremiah) => {
      cy.get("[data-testid=tl-search]").type("Jeremiah");
      cy.get(`[data-testid=tl-search-option][data-doc="${jeremiah.id}"]`)
        .should("contain", "Person")
        .and("contain", "c. 667 BCE")
        .and("contain", "c. 580 BCE");
      cy.get("[data-testid=tl-search]").type("{downarrow}{enter}");
      cy.get(pickLane).should("have.attr", "data-lane", jeremiah.id);
      showsYears(-666, -579, 200);
      active(0);
      // Judah, a kingdom in his day, stays in the rows; Paul is only off screen.
      lane("Jeremiah").should("exist");
      lane("Judah").should("exist");
      noLane("Paul");
      cy.showOnlyMatches("Jeremiah");
      active(1);
      cy.get("[data-testid=tl-active-title]").should("contain", "Only matches for “Jeremiah”");
      cy.get(subjects("character")).should("have.length", 1).and("contain", "Jeremiah");
      noLane("Judah");
      cy.get("[data-testid=tl-active-title-remove]").click();
      active(0);
      lane("Judah").should("exist");
      fitAll();
      lane("Paul").should("exist");
      cy.get("[data-testid=tl-pick-close]").click();
    });
    cy.tutorialNext();

    // 6. Each filter is written out with its ✕, and Clear filters drops them
    //    all, never Display's two options; a hidden Subject comes back from
    //    "1 hidden".
    cy.tutorialStep(5);
    const hidePlaces = () => {
      cy.get("[data-testid=tl-kinds]").click();
      cy.get("[data-testid=tl-filter-kinds] [data-value=place]").click();
      pressEscape();
      cy.get("[data-slot=popover-content]").should("not.exist");
      cy.get("[data-testid=tl-active-kind]").should("contain", "Places hidden");
      cy.get(subjects("place")).should("not.exist");
    };
    cy.get("[data-testid=tl-dates]").should("be.visible");
    hidePlaces();
    active(1);
    cy.get("[data-testid=tl-active-kind-remove]").click();
    active(0);
    cy.get(subjects("place")).should("exist");
    hidePlaces();
    cy.get("[data-testid=tl-tags]").click();
    cy.get("[data-slot=popover-content]").contains("button", "prophet").click();
    cy.closePopover();
    cy.get("[data-testid=period-tag]").should("contain", "prophet");
    active(2);
    cy.clearTimelineFilters();
    active(0);
    cy.get(subjects("place")).should("exist");
    // Zoomed in, no Place has anything on screen: Only what's on screen leaves
    // their rows out, and without it they stay, empty.
    const placeRows = "[data-testid=tl-section][data-kind=place]";
    cy.get("[data-testid=tl-zoom-in]").click().click();
    cy.get(placeRows).should("not.exist");
    cy.get("[data-testid=tl-display]").click();
    cy.get("[data-testid=tl-event-lines-toggle]").should("not.be.checked");
    cy.get("[data-testid=tl-in-view]").should("be.checked").uncheck();
    cy.get(placeRows).should("exist");
    active(0);
    cy.get("[data-testid=tl-in-view]").check();
    cy.get(placeRows).should("not.exist");
    cy.closePopover();
    fitAll();
    cy.docByTitle("Paul").then((paul) => {
      // Paul's conversion shows only on his row and his Lane, so it goes with him.
      cy.docByTitle("Paul's conversion").then((ev) =>
        cy.get(`${laneOf(paul.id)} [data-doc=${ev.id}], ${laneOf(paul.id)} [data-docs~="${ev.id}"]`).should("exist"),
      );
      hideFromLane(paul.id);
      cy.docByTitle("Paul's conversion").then((ev) =>
        cy.get(`[data-testid=tl-mark][data-doc=${ev.id}], [data-docs~="${ev.id}"]`).should("not.exist"),
      );
      cy.get("[data-testid=tl-active-hidden-open]").should("have.text", "1 hidden").click();
      cy.get("[data-testid=tl-hidden-show-all]").should("be.visible");
      cy.get(`[data-testid=tl-hidden-lane][data-id=${paul.id}] [data-testid=tl-hidden-show]`).click();
      cy.get(laneOf(paul.id)).should("exist");
      cy.get("[data-testid=tl-hidden-lanes]").should("not.exist");
    });
    active(0);
    cy.tutorialNext();

    // 7. A Period moves the view to it and narrows to what overlaps it; Undo
    //    zoom or move returns; its ✕ leaves the years where they are; "Use the years on
    //    screen" sets it without moving.
    cy.tutorialStep(6);
    const outside = "[data-testid=tl-strip-outside]";
    cy.get(outside).should("not.exist");
    cy.get(plot).then(($svg) => {
      const all = view($svg);
      cy.get("[data-testid=period]").click();
      cy.get("[data-testid=period-from]").type("1100");
      cy.get("[data-testid=period-to]").type("1000{enter}");
      showsYears(-1099, -999, 200);
      pressEscape();
      cy.get("[data-slot=popover-content]").should("not.exist");
      cy.get("[data-testid=period-text]").should("contain", "1100–1000 BCE");
      cy.get(outside).should("have.length", 2);
      lane("David").should("exist");
      cy.get("[data-testid=tl-undo]").click();
      cy.get(plot).should(($v) => expect(view($v)).to.deep.equal(all));
    });
    // The whole chronology on screen: who is missing is left out by the Period.
    lane("David").should("exist");
    noLane("Moses");
    // Places narrow further: David names Bethlehem in his `places`.
    cy.get("[data-testid=period-places]").click();
    cy.get("[data-testid=period-places-search]").type("Bethlehem");
    cy.docByTitle("Bethlehem").then((p) =>
      cy.get(`[data-testid=period-place-option][data-id="${p.id}"]`).click(),
    );
    cy.closePopover();
    lane("David").should("exist");
    noLane("Solomon");
    cy.get("[data-testid=period-place-remove]").click();
    lane("Solomon").should("exist");
    const keepsView = (act: () => void) =>
      cy.get(plot).then(($svg) => {
        const v = view($svg);
        act();
        cy.get(plot).should(($after) => expect(view($after)).to.deep.equal(v));
      });
    cy.get("[data-testid=tl-zoom-in]").click();
    keepsView(() => {
      cy.get("[data-testid=period-clear]").click();
      cy.get(outside).should("not.exist");
    });
    fitAll();
    lane("Moses").should("exist");
    // The other way round: the years on screen become the Period.
    cy.get("[data-testid=tl-zoom-in]").click();
    keepsView(() => {
      cy.get("[data-testid=period]").click();
      cy.get("[data-testid=period-use-view]").should("have.text", "Use the years on screen").click();
      pressEscape();
      cy.get("[data-slot=popover-content]").should("not.exist");
      cy.get("[data-testid=period-text]").should("exist");
      cy.get(outside).should("exist");
    });
    cy.get("[data-testid=period-clear]").click();
    fitAll();
    active(0);
    cy.tutorialNext();

    // 8. A region takes in every Place inside its Border: prophets in Judah,
    //    640–580 BCE, is Jeremiah alone.
    cy.tutorialStep(7);
    cy.get("[data-testid=period-places]").click();
    cy.get("[data-testid=period-places-search]").type("Judah");
    cy.docByTitle("Judah").then((p) =>
      cy.get(`[data-testid=period-place-option][data-id="${p.id}"]`).click(),
    );
    cy.closePopover();
    lane("David").should("exist");
    lane("Jeremiah").should("exist");
    noLane("Moses");
    cy.get("[data-testid=tl-tags]").click();
    cy.get("[data-slot=popover-content]").contains("button", "prophet").click();
    cy.closePopover();
    lane("Isaiah").should("exist");
    cy.get("[data-testid=period]").click();
    cy.get("[data-testid=period-from]").type("640");
    cy.get("[data-testid=period-to]").type("580");
    cy.closePopover();
    cy.get("[data-testid=period-text]").should("contain", "640–580 BCE");
    // Isaiah is out by the Period, not by the years on screen.
    fitAll();
    cy.get(subjects("character")).should("have.length", 1).and("contain", "Jeremiah");
    noLane("Isaiah");
    cy.clearTimelineFilters();
    active(0);
    fitAll();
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
          cy.get("[data-testid=tl-event-next]").should("have.focus");
        });
        // Escape closes the card; his Lane stays.
        pressEscape();
        cy.get(eventCard).should("not.exist");
        cy.get(pickLane).should("have.attr", "data-lane", david.id);
      });
      // Hide takes him out of the rows and closes the pick; "1 hidden" lists him.
      cy.get("[data-testid=tl-pick-hide]").click();
      cy.get(pickLane).should("not.exist");
      cy.get(laneOf(david.id)).should("not.exist");
      cy.get("[data-testid=tl-active-hidden-open]").click();
      cy.get(`[data-testid=tl-hidden-lane][data-id=${david.id}] [data-testid=tl-hidden-show]`).click();
      cy.closePopover();
      cy.get("[data-testid=tl-fit]").click();
      cy.get(`${laneOf(david.id)} [data-testid=tl-subject-name]`).dblclick();
      cy.hubTitle("David");
      cy.get("[data-testid=hub-minitimeline]").should("be.visible");
      cy.get("[data-testid=tl-open-full]").click();
      cy.get("h1").should("contain", "Timeline");
      cy.get(pickLane).should("have.attr", "data-lane", david.id);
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
    cy.showOnlyMatches("David anointed");
    cy.docByTitle("David anointed king").then((ev) => {
      onEventsLane(ev.id).should("exist");
      cy.clearTimelineFilters();
      cy.openDoc("David anointed king");
      cy.get(toggle).should("have.attr", "aria-checked", "true").click();
      cy.get(where).should("have.attr", "data-everyone", "false");
      cy.get("[data-testid=nav-timeline]").click();
      cy.showOnlyMatches("David anointed");
      onEventsLane(ev.id).should("not.exist");
      // David's row is brought by it; his Lane, picked, carries it.
      cy.docByTitle("David").then((david) => {
        pickByName(david.id);
        cy.get(`${pickLane} [data-doc=${ev.id}], ${pickLane} [data-docs~="${ev.id}"]`).should("exist");
        cy.get("[data-testid=tl-pick-close]").click();
      });
      cy.clearTimelineFilters();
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

    // 12. Do it once: a new Event with a Start Date is found by the search, on
    //     the Events Lane.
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
    // The search goes to it, filtering nothing.
    cy.get("[data-testid=tl-search]").type("Paul shipwrecked on Malta");
    cy.docByTitle("Paul shipwrecked on Malta").then((ev) => {
      expect(ev.path).to.match(/^Events\//);
      cy.get(`[data-testid=tl-search-option][data-doc="${ev.id}"]`).click();
      cy.get(eventCard).should("have.attr", "data-event", ev.id);
      showsYears(58, 58, 100);
      active(0);
      cy.get(`[data-testid=tl-lane][data-lane=events] [data-testid=tl-mark][data-doc=${ev.id}]`).should("exist");
      // Its title under its mark.
      cy.get(`${eventsLane} [data-testid=tl-events-title][data-doc=${ev.id}]`).should("exist");
    });
    cy.tutorialDone();
  });
});
