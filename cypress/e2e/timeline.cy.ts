import {
  astronomical,
  axisSpot,
  dragStrip,
  eventCard,
  eventCount,
  eventsLane,
  fitAll,
  hideFromLane,
  laneOf,
  ownMark,
  pickByName,
  pickClusteredEvent,
  pickLane,
  PLOT_LEFT,
  plot,
  pressEscape,
  restoreWheelHint,
  SPOT_ANY,
  SPOT_APPROX,
  SPOT_EXACT,
  stripWindow,
  subjects,
  unseeWheelHint,
  view,
} from "../support/timeline";
import { until } from "../support/until";
import { drawnSelector } from "../support/map";

// Timeline view: Events lane on top, the Subjects in packed rows by kind (spec #384), zoom and pan.
describe("Timeline", () => {
  beforeEach(() => {
    // The type chips, the viewport cull, Event lines and the Vault's hidden Lanes
    // persist in settings, so reset them before each test rather than inheriting
    // the previous one's filters.
    cy.resetTimelineFilters();
    cy.openApp();
  });

  // They persist, so no test may leave the Vault filtered, nor the Device's
  // wheel hint unseen.
  afterEach(() => {
    cy.resetTimelineFilters();
    restoreWheelHint();
  });

  it("draws an Events lane and the dated Subjects in packed rows, earliest first", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.get("h1").should("contain", "Timeline");
    cy.get("[data-testid=tl-head] [data-testid=tl-lane]").should("have.attr", "data-lane", "events");
    // Each Character that carries a Date once in the rows, counted from the
    // index so demo Characters can come and go; Adam leads the first row,
    // Noah follows him in it. A Place with a Date is in the rows too.
    cy.query<{ doc: { id: string; type: string }; date: unknown }[]>({ kind: "timeline" }).then((rows) => {
      const dated = new Set(rows.filter((r) => r.doc.type === "character" && r.date).map((r) => r.doc.id));
      expect(dated.size, "dated Characters in the demo vault").to.be.greaterThan(13);
      cy.get(subjects("character")).should("have.length", dated.size);
    });
    cy.get("[data-testid=tl-section]").first().should("have.attr", "data-kind", "character");
    // A row's Subjects are drawn after the rows, by id, carrying its number.
    cy.get('[data-testid=tl-section][data-kind=character] [data-testid=tl-subject][data-row="0"]')
      .find("[data-testid=tl-subject-name]")
      // The name as drawn: its text holds a tooltip too, the SVG `<title>`.
      .then(($n) => [...$n].map((n) => [...n.childNodes].filter((c) => c.nodeType === 3).map((c) => c.textContent).join("")))
      .should(($names) => expect($names.slice(0, 2)).to.deep.equal(["Adam", "Noah"]));
    // Jerusalem, and Judah, the region whose Border holds it.
    cy.get("[data-testid=tl-subject][data-type=place]").should("have.length", 2);
    cy.contains("[data-testid=tl-subject][data-type=place]", "Jerusalem").should("exist");
    cy.contains("[data-testid=tl-subject][data-type=place]", "Judah").should("exist");
    // At fit zoom the 1st-century Events collapse into Clusters, so the Lane's
    // marks and the counts on its Clusters together still account for all 17:
    // of the demo's 22 dated Events, five show on their one Character's Lane
    // only (Flight into Egypt on Jesus'), and the undated Emmaus not at all.
    cy.get("[data-testid=tl-lane][data-lane=events]").then(($lane) => {
      const single = $lane.find("[data-testid=tl-mark]").length;
      const clustered = [...$lane.find("[data-testid=tl-cluster]")].reduce(
        (n, el) => n + Number(el.getAttribute("data-count")),
        0,
      );
      expect(single + clustered).to.equal(17);
      expect(clustered).to.be.greaterThan(0);
    });
    // Narrowing to Paul leaves few enough Events that none of them Cluster.
    cy.showOnlyMatches("Paul");
    cy.docByTitle("Paul in Ephesus").then((ev) => {
      // The Event sits on the Events lane, and in the Lanes of the Characters
      // it names once one is picked; it is not repeated on their rows, which
      // show only the Events no one else's Timeline has (ADR 0034).
      cy.get(
        `[data-testid=tl-lane][data-lane=events] [data-testid=tl-mark][data-doc=${ev.id}]`,
      ).should("have.length", 1);
      cy.docByTitle("Paul").then((paul) => {
        cy.get(`${laneOf(paul.id)} [data-doc=${ev.id}], ${laneOf(paul.id)} [data-docs~="${ev.id}"]`).should("not.exist");
        // Over the whole Vault's years his death (c. 65 CE) and his conversion
        // (c. 34 CE), an Event naming him alone, are one Cluster on his row; a
        // click zooms them apart, his own point and the Event's.
        cy.docByTitle("Paul's conversion").then((conversion) => {
          cy.get(`${laneOf(paul.id)} [data-testid=tl-cluster]`)
            .should("have.attr", "data-docs", `${conversion.id} ${paul.id}`)
            .click();
          cy.get(ownMark(paul.id)).should("have.length", 1).and("have.attr", "data-doc", paul.id);
          cy.get(`${laneOf(paul.id)} [data-testid=tl-mark][data-doc=${conversion.id}]`).should("have.length", 1);
          cy.get(`${laneOf(paul.id)} [data-testid=tl-mark]`).should("have.length", 2);
        });
        fitAll();
        pickByName(paul.id);
        cy.get(`${pickLane} [data-doc=${ev.id}], ${pickLane} [data-docs~="${ev.id}"]`).should("exist");
        cy.get("[data-testid=tl-pick-close]").click();
      });
      cy.docByTitle("David").then((david) => {
        cy.get(`[data-testid=tl-subject][data-subject=${david.id}]`).should(
          "not.exist",
        );
      });
    });
    // Approximate Dates are drawn faded, once nothing Clusters over them.
    cy.showOnlyMatches("anointed");
    // This Event names David alone, so it sits on his Lane, not the Events
    // Lane; the search brings David's row, drawing it.
    cy.docByTitle("David anointed king").then((ev) => {
      cy.docByTitle("David").then((david) => {
        cy.get(`${laneOf(david.id)} [data-testid=tl-mark][data-doc=${ev.id}]`).should(
          "have.attr",
          "data-certainty",
          "approximate",
        );
        pickByName(david.id);
        cy.get(`${pickLane} [data-docs~="${ev.id}"], ${pickLane} [data-testid=tl-pick-mark][data-doc=${ev.id}]`).should(
          "exist",
        );
        cy.get("[data-testid=tl-pick-close]").click();
      });
      cy.get(`[data-testid=tl-lane][data-lane=events] [data-doc=${ev.id}]`).should("not.exist");
    });
    cy.clearTimelineFilters();
  });

  it("fades each uncertain end of a bar on its own, here and in the Hub", () => {
    // Job: born "2000? BCE" (a guess), died "c. 1800 BCE" (approximate).
    cy.get("[data-testid=nav-timeline]").click();
    cy.showOnlyMatches("Job");
    cy.docByTitle("Job").then((job) => {
      cy.get(`[data-testid=tl-subject][data-subject=${job.id}] [data-testid=tl-mark][data-doc=${job.id}]`)
        .should("have.attr", "data-from-certainty", "guess")
        .and("have.attr", "data-to-certainty", "approximate")
        .and("have.attr", "data-certainty", "guess")
        // Faded along the bar, never the whole mark.
        .and("not.have.attr", "opacity", "0.55")
        .find("rect")
        .should("have.attr", "fill")
        .and("match", /^url\(#/);
      // Its hover card and tooltip carry the Date as written, "?" included.
      cy.get(`[data-testid=tl-subject][data-subject=${job.id}] [data-testid=tl-mark][data-doc=${job.id}] title`)
        .should("contain", "2000? BCE");
    });
    cy.clearTimelineFilters();
    // David: born "c. 1107 BCE", died "1037 BCE". Only the start is unsure.
    cy.docByTitle("David").then((david) => {
      cy.get(`[data-testid=tl-subject][data-subject=${david.id}] [data-testid=tl-mark][data-doc=${david.id}][data-from-certainty]`)
        .should("have.attr", "data-from-certainty", "approximate")
        .and("have.attr", "data-to-certainty", "exact");
    });
    // The Hub's mini timeline draws the same bar the same way.
    cy.openDoc("Job");
    cy.get("[data-testid=hub-minitimeline] [data-testid=mini-mark][data-from-certainty]")
      .should("have.attr", "data-from-certainty", "guess")
      .and("have.attr", "data-to-certainty", "approximate");
  });

  it("zooms with the buttons and Ctrl + wheel, fits back, and picks a mark", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.get("[data-testid=timeline] > svg").then(($svg) => {
      const span =
        Number($svg.attr("data-to")) - Number($svg.attr("data-from"));
      expect(span).to.be.greaterThan(2000);
      cy.get("[data-testid=tl-zoom-in]").click();
      cy.get("[data-testid=timeline] > svg").should(($z) => {
        expect(
          Number($z.attr("data-to")) - Number($z.attr("data-from")),
        ).to.be.lessThan(span);
      });
      // Ctrl + wheel zooms (the plain wheel scrolls the Lanes instead).
      cy.get("[data-testid=timeline] > svg").trigger("wheel", {
        deltaY: -600,
        ctrlKey: true,
        clientX: 700,
        clientY: 100,
      });
      cy.get("[data-testid=timeline] > svg").should(($z) => {
        expect(
          Number($z.attr("data-to")) - Number($z.attr("data-from")),
        ).to.be.lessThan(span / 2);
      });
      // Fit all shows every Date: wider than the opening view, which stops
      // at about 100 CE (#680).
      cy.get("[data-testid=tl-fit]").click();
      cy.get("[data-testid=timeline] > svg").should(($z) => {
        expect(
          Number($z.attr("data-to")) - Number($z.attr("data-from")),
        ).to.be.greaterThan(span);
      });
    });
    // Narrow first: at fit zoom this Event sits inside a Cluster.
    cy.showOnlyMatches("Death of Jesus");
    cy.docByTitle("Death of Jesus").then((ev) => {
      cy.get(
        `[data-testid=tl-lane][data-lane=events] [data-testid=tl-mark][data-doc=${ev.id}]`,
      ).click({ force: true });
      // A click picks the Event; its card's Open Hub opens it.
      cy.get(eventCard).should("have.attr", "data-event", ev.id);
      cy.get("[data-testid=tl-event-hub]").click();
    });
    cy.get("[data-testid=hub-header]").should("contain", "Event");
    cy.hubTitle("Death of Jesus");
  });

  it("keeps the year axis and the Events Lane pinned while the Lanes scroll", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.get("[data-testid=tl-head]")
      .should("have.attr", "data-pinned", "events")
      .within(() => {
        cy.get("[data-testid=tl-year]").should("have.length.greaterThan", 0);
        cy.get("[data-testid=tl-lane]").should("have.length", 1).and("have.attr", "data-lane", "events");
      });
    cy.get(plot).then(($svg) => {
      const before = view($svg);
      cy.get("[data-testid=timeline]").scrollTo(0, 300, { ensureScrollable: true });
      cy.get("[data-testid=timeline]").should(($h) => expect($h[0].scrollTop).to.be.greaterThan(0));
      // Scrolled down, the header still sits at the top of the plot.
      cy.get("[data-testid=timeline]").then(($h) => {
        const top = $h[0].getBoundingClientRect().top;
        cy.get("[data-testid=tl-head]").should(($head) =>
          expect($head[0].getBoundingClientRect().top).to.be.closeTo(top, 1),
        );
      });
      cy.get("[data-testid=tl-head] [data-testid=tl-year]").first().should("be.visible");
      cy.get("[data-testid=tl-head] [data-testid=tl-lane][data-lane=events] [data-testid=tl-lane-name]").should(
        "be.visible",
      );
      // Scrolling never changes the years.
      cy.get(plot).should(($z) => expect(view($z)).to.deep.equal(before));
    });
    // Without an Events Lane, the axis stays alone.
    cy.get("[data-testid=tl-kinds]").click();
    cy.get("[data-slot=popover-content]").contains("button", "Events").click();
    cy.closePopover();
    cy.get("[data-testid=tl-head]")
      .should("have.attr", "data-pinned", "axis")
      .find("[data-testid=tl-lane]")
      .should("not.exist");
    cy.get("[data-testid=tl-head] [data-testid=tl-year]").should("have.length.greaterThan", 0);
  });

  it("gives each wheel gesture one job: scroll, move through the years, or zoom", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.get("[data-testid=tl-zoom-in]").click();
    cy.get(plot).then(($svg) => {
      const start = view($svg);
      // The plain wheel leaves the years alone (the browser scrolls the Lanes).
      cy.get(plot).trigger("wheel", { deltaY: 200, clientX: 600, clientY: 200 });
      cy.get(plot).should(($z) => expect(view($z)).to.deep.equal(start));
      // Shift + wheel moves later without resizing the view.
      cy.get(plot).trigger("wheel", { deltaY: 200, shiftKey: true, clientX: 600, clientY: 200 });
      cy.get(plot).should(($z) => {
        expect(view($z).span).to.be.closeTo(start.span, start.span * 0.02);
        expect(view($z).from).to.be.greaterThan(start.from);
      });
    });
    cy.get(plot).then(($svg) => {
      const start = view($svg);
      // Two fingers sideways (a horizontal delta) move earlier.
      cy.get(plot).trigger("wheel", { deltaX: -300, deltaY: 10, clientX: 600, clientY: 200 });
      cy.get(plot).should(($z) => {
        expect(view($z).span).to.be.closeTo(start.span, start.span * 0.02);
        expect(view($z).from).to.be.lessThan(start.from);
      });
    });
    // Ctrl + wheel (also a trackpad pinch) zooms and keeps the year under the pointer.
    cy.get("[data-testid=timeline]").then(($h) => {
      const left = $h[0].getBoundingClientRect().left;
      const width = $h[0].clientWidth;
      const gutter = PLOT_LEFT;
      const plotW = Math.max(200, width - gutter - 24);
      const clientX = left + gutter + plotW * 0.75;
      const yearAt = (v: ReturnType<typeof view>) => v.from + ((clientX - left - gutter) / plotW) * v.span;
      cy.get(plot).then(($svg) => {
        const start = view($svg);
        const year = yearAt(start);
        cy.get(plot).trigger("wheel", { deltaY: -100, ctrlKey: true, clientX, clientY: 200 });
        cy.get(plot).should(($z) => {
          const z = view($z);
          expect(z.span).to.be.lessThan(start.span * 0.75);
          expect(yearAt(z)).to.be.closeTo(year, start.span * 0.02);
        });
        cy.get(plot).trigger("wheel", { deltaY: 100, metaKey: true, clientX, clientY: 200 });
        cy.get(plot).should(($z) => expect(view($z).span).to.be.closeTo(start.span, start.span * 0.02));
      });
    });
  });

  it("moves, scrolls, zooms and fits with the keys on the focused Timeline, never in a field", () => {
    cy.get("[data-testid=nav-timeline]").click();
    // From Fit all, which 0 shows: the Timeline opens short of it (#680).
    cy.get("[data-testid=tl-fit]").click();
    cy.get("[data-testid=tl-strip]").then(($s) =>
      cy.get(plot).should("have.attr", "data-to", $s.attr("data-to")),
    );
    cy.get(plot).then(($svg) => {
      const all = view($svg);
      cy.get("[data-testid=timeline]").focus().type("+");
      cy.get(plot).should(($z) => expect(view($z).span).to.be.closeTo(all.span / 2, 2));
      cy.get(plot).then(($z) => {
        const zoomed = view($z);
        cy.get("[data-testid=timeline]").type("{rightarrow}");
        cy.get(plot).should(($m) => {
          expect(view($m).from).to.be.greaterThan(zoomed.from);
          expect(view($m).span).to.be.closeTo(zoomed.span, 2);
        });
        cy.get("[data-testid=timeline]").type("{leftarrow}");
        cy.get(plot).should(($m) => expect(view($m).from).to.be.closeTo(zoomed.from, 2));
      });
      cy.get("[data-testid=timeline]").type("-");
      cy.get(plot).should(($z) => expect(view($z).span).to.be.closeTo(all.span, 2));
      cy.get("[data-testid=timeline]").type("+0");
      cy.get(plot).should(($z) => expect(view($z)).to.deep.equal(all));
      // ↓ scrolls the Lanes; the years stay.
      cy.get("[data-testid=timeline]").type("{downarrow}");
      cy.get("[data-testid=timeline]").should(($h) => expect($h[0].scrollTop).to.be.greaterThan(0));
      cy.get("[data-testid=timeline]").type("{uparrow}");
      cy.get("[data-testid=timeline]").should(($h) => expect($h[0].scrollTop).to.equal(0));
      cy.get(plot).should(($z) => expect(view($z)).to.deep.equal(all));
      // Typed in the search field, none of them moves the Timeline.
      cy.get("[data-testid=tl-search]").type("0+-{leftarrow}{rightarrow}");
      cy.get("[data-testid=tl-search]").should("have.value", "0+-").clear();
      cy.get(plot).should(($z) => expect(view($z)).to.deep.equal(all));
    });
  });

  it("shows how to zoom at the first plain wheel on a Device, then never again", () => {
    // A per-Device setting: the afterEach puts the Device's own value back.
    unseeWheelHint();
    cy.openApp();
    cy.get("[data-testid=nav-timeline]").click();
    cy.get("[data-testid=tl-wheel-hint]").should("not.exist");
    // A zoom or a move is no plain wheel: no hint.
    cy.get(plot).trigger("wheel", { deltaY: -50, ctrlKey: true, clientX: 600, clientY: 200 });
    cy.get(plot).trigger("wheel", { deltaY: 50, shiftKey: true, clientX: 600, clientY: 200 });
    cy.get("[data-testid=tl-wheel-hint]").should("not.exist");
    cy.get(plot).trigger("wheel", { deltaY: 100, clientX: 600, clientY: 200 });
    cy.get("[data-testid=tl-wheel-hint]")
      .should("be.visible")
      .invoke("text")
      .should("match", /⌘|Ctrl/);
    until(
      "the hint remembered as seen",
      () => cy.bridge<{ timeline_wheel_hint_seen?: boolean }>("get_settings"),
      (s) => s.timeline_wheel_hint_seen === true,
    );
    cy.get("[data-testid=tl-wheel-hint-close]").click();
    cy.get("[data-testid=tl-wheel-hint]").should("not.exist");
    cy.get(plot).trigger("wheel", { deltaY: 100, clientX: 600, clientY: 200 });
    cy.get("[data-testid=tl-wheel-hint]").should("not.exist");
    // Not after a restart either.
    cy.openApp();
    cy.get("[data-testid=nav-timeline]").click();
    cy.get(plot).trigger("wheel", { deltaY: 100, clientX: 600, clientY: 200 });
    cy.get("[data-testid=tl-wheel-hint]").should("not.exist");
  });

  it("writes round axis years and never zooms past the drawing limits", () => {
    cy.get("[data-testid=nav-timeline]").click();
    // Years as people say them: "4000 BCE", "1 CE", never "4001 BCE" or a year 0.
    cy.get("[data-testid=tl-year]").each(($t) => {
      const m = /^(\d+) (BCE|CE)$/.exec($t.text());
      expect(m, `axis year "${$t.text()}"`).to.not.equal(null);
      const n = Number(m![1]);
      expect(n, "no year 0").to.be.greaterThan(0);
      if (!(n === 1 && m![2] === "CE")) expect(n % 2, `${$t.text()} is round`).to.equal(0);
    });
    // Zooming far out stops at 5000 BCE (astronomical -4999) and 2500 CE.
    for (let i = 0; i < 6; i++) cy.get("[data-testid=tl-zoom-out]").click();
    cy.get("[data-testid=timeline] > svg").should(($z) => {
      expect(Number($z.attr("data-from"))).to.equal(-4999);
      expect(Number($z.attr("data-to"))).to.equal(2500);
    });
    // The closest zoom is one year across.
    for (let i = 0; i < 14; i++) cy.get("[data-testid=tl-zoom-in]").click();
    cy.get("[data-testid=timeline] > svg").should(($z) => {
      expect(Number($z.attr("data-to")) - Number($z.attr("data-from"))).to.equal(1);
    });
  });

  it("moves and zooms the view from the Overview strip, whatever the filters", () => {
    cy.get("[data-testid=nav-timeline]").click();
    // From Fit all: the Timeline opens short of it, about 100 CE (#680).
    cy.get("[data-testid=tl-fit]").click();
    cy.get("[data-testid=tl-strip]").then(($s) =>
      cy.get(plot).should("have.attr", "data-to", $s.attr("data-to")),
    );
    cy.get(plot).then(($svg) => {
      const all = view($svg);
      // The strip runs over the years Fit all shows, its window the whole of it.
      cy.get("[data-testid=tl-strip]").should(($s) => {
        expect(Number($s.attr("data-from"))).to.equal(all.from);
        expect(Number($s.attr("data-to"))).to.equal(all.to);
      });
      cy.get("[data-testid=tl-strip-mark]").should("have.length.greaterThan", 5);
      cy.get("[data-testid=tl-strip]").then(($s) => {
        const strip = $s[0].getBoundingClientRect();
        stripWindow().then((w) => expect(w.width).to.be.closeTo(strip.width, 2));
        // The years on screen, written out.
        cy.get("[data-testid=tl-range]")
          .invoke("text")
          .should("match", /^\d+ BCE – \d+ (BCE|CE) · [\d,]+ years$/);
        cy.get("[data-testid=tl-zoom-in]").click();
        cy.get("[data-testid=tl-zoom-in]").click();
        cy.get(plot).then(($z) => {
          const zoomed = view($z);
          // Dragging the window moves the view later, its width kept.
          stripWindow().then((w) => dragStrip(w.left + w.width / 2, 60));
          cy.get(plot).should(($m) => {
            expect(view($m).from).to.be.greaterThan(zoomed.from);
            expect(view($m).span).to.be.closeTo(zoomed.span, 2);
          });
          // Dragging its right edge zooms out, its left edge staying put.
          cy.get(plot).then(($m) => {
            const moved = view($m);
            stripWindow().then((w) => dragStrip(w.right, 40));
            cy.get(plot).should(($e) => {
              expect(view($e).from).to.be.closeTo(moved.from, 1);
              expect(view($e).span).to.be.greaterThan(moved.span);
            });
          });
          // A click elsewhere centres the view there, its width kept.
          cy.get(plot).then(($e) => {
            const before = view($e);
            dragStrip(strip.left + 4, 0);
            cy.get(plot).should(($c) => {
              expect(view($c).from).to.be.lessThan(before.from);
              expect(view($c).span).to.be.closeTo(before.span, 2);
            });
          });
        });
      });
      // Filters never change the strip's years or its marks.
      cy.get("[data-testid=tl-strip-mark]").its("length").then((marks) => {
        cy.showOnlyMatches("Paul");
        cy.get("[data-testid=tl-strip]").should(($s) => {
          expect(Number($s.attr("data-from"))).to.equal(all.from);
          expect(Number($s.attr("data-to"))).to.equal(all.to);
        });
        cy.get("[data-testid=tl-strip-mark]").should("have.length", marks);
        cy.clearTimelineFilters();
      });
    });
  });

  it("extends the strip with an earlier Date, and leaves out a Date past the limits", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.get("[data-testid=tl-outside]").should("not.exist");
    cy.get("[data-testid=tl-strip]").then(($s) => {
      const from = Number($s.attr("data-from"));
      cy.bridge<{ summary: { id: string } }>("create_document", {
        docType: "character",
        title: "Cy Early",
        fields: { born: "4500 BCE" },
      }).then(({ summary: early }) => {
        cy.bridge<{ summary: { id: string } }>("create_document", {
          docType: "character",
          title: "Cy Before Time",
          fields: { born: "9000 BCE" },
        }).then(({ summary: far }) => {
          // The bridge's writes do not reach the open page: reload it.
          cy.openApp();
          cy.get("[data-testid=nav-timeline]").click();
          // An earlier Date stretches the strip; one past 5000 BCE does not.
          cy.get("[data-testid=tl-strip]").should(($t) => {
            expect(Number($t.attr("data-from"))).to.be.lessThan(from);
            expect(Number($t.attr("data-from"))).to.be.within(-4999, -4500);
          });
          cy.get(`[data-testid=tl-subject][data-subject=${far.id}]`).should("not.exist");
          // The note counts it and lists it; the item opens its Hub.
          cy.get("[data-testid=tl-outside]")
            .should("have.attr", "data-count", "1")
            .invoke("text")
            .should("match", /^1 Date outside 5000 BCE – 2500 CE$/);
          cy.get("[data-testid=tl-outside]").click();
          cy.get("[data-testid=tl-outside-item]").should("have.length", 1).and("have.attr", "data-doc", far.id);
          cy.get("[data-testid=tl-outside-item]").click();
          cy.hubTitle("Cy Before Time");
          // No Date is changed.
          cy.bridge<unknown>("get_document", { id: far.id }).then((d) =>
            expect(JSON.stringify(d)).to.contain("9000 BCE"),
          );
          cy.bridge("delete_document", { id: far.id });
          cy.bridge("delete_document", { id: early.id });
        });
      });
    });
  });

  it("goes Back through the views, one step per gesture, and never leaves the Timeline", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.get("[data-testid=tl-undo]").should("be.disabled");
    cy.get(plot).then(($svg) => {
      // The opening view, where the last Back returns, not Fit all (#680).
      const opening = view($svg);
      cy.get("[data-testid=tl-zoom-in]").click();
      cy.get("[data-testid=tl-undo]").should("not.be.disabled");
      cy.get(plot).then(($z) => {
        const zoomed = view($z);
        // One drag of many moves is one step.
        cy.get(plot)
          .trigger("pointerdown", { pointerId: 1, pointerType: "mouse", button: 0, clientX: 700, clientY: 200 })
          .trigger("pointermove", { pointerId: 1, pointerType: "mouse", clientX: 650, clientY: 200 })
          .trigger("pointermove", { pointerId: 1, pointerType: "mouse", clientX: 600, clientY: 200 })
          .trigger("pointermove", { pointerId: 1, pointerType: "mouse", clientX: 550, clientY: 200 })
          .trigger("pointerup", { pointerId: 1, pointerType: "mouse", clientX: 550, clientY: 200 });
        cy.get(plot).should(($m) => expect(view($m).from).to.be.greaterThan(zoomed.from));
        cy.get("[data-testid=tl-undo]").click();
        cy.get(plot).should(($b) => expect(view($b)).to.deep.equal(zoomed));
        cy.get("[data-testid=tl-undo]").click();
        cy.get(plot).should(($b) => expect(view($b)).to.deep.equal(opening));
        cy.get("[data-testid=tl-undo]").should("be.disabled");
        cy.get("h1").should("contain", "Timeline");
      });
    });
  });

  it("records no Back step for a move that changes nothing", () => {
    // Dates near both limits, so Fit all already shows 5000 BCE – 2500 CE.
    cy.bridge<{ summary: { id: string } }>("create_document", {
      docType: "character",
      title: "Cy At Start",
      fields: { born: "4990 BCE" },
    }).then(({ summary: early }) => {
      cy.bridge<{ summary: { id: string } }>("create_document", {
        docType: "character",
        title: "Cy At End",
        fields: { born: "2490 CE" },
      }).then(({ summary: late }) => {
        // The bridge's writes do not reach the open page: reload it.
        cy.openApp();
        cy.get("[data-testid=nav-timeline]").click();
        // It opens short of 2490 CE (#680): Fit all is one step from there.
        cy.get(plot).should(($o) => {
          expect(view($o).from).to.equal(-4999);
          expect(view($o).to).to.be.lessThan(2490);
        });
        cy.get(plot).then(($o) => {
          const opening = view($o);
          cy.get("[data-testid=tl-fit]").click();
          cy.get(plot).should(($z) => {
            expect(view($z).from).to.equal(-4999);
            expect(view($z).to).to.equal(2500);
          });
          // From Fit all, Zoom out at the limits and Fit all again change
          // nothing: one Back returns to the opening view, and that is all.
          cy.get("[data-testid=tl-zoom-out]").click();
          cy.get("[data-testid=tl-fit]").click();
          cy.get("[data-testid=tl-undo]").click();
          cy.get(plot).should(($z) => expect(view($z)).to.deep.equal(opening));
          cy.get("[data-testid=tl-undo]").should("be.disabled");
        });
        cy.bridge("delete_document", { id: late.id });
        cy.bridge("delete_document", { id: early.id });
      });
    });
  });

  it("is reachable from the Command Palette", () => {
    cy.runCommand("Timeline");
    cy.get("h1").should("contain", "Timeline");
  });

  it("filters the Subjects by kind, Tag, Date Property and title, and clears them", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.get(subjects()).its("length").as("all", { type: "static" });
    // Title search narrows to the Subjects that match, badge counts the restriction.
    cy.showOnlyMatches("Paul");
    cy.get("[data-testid=tl-subject][data-type=character]")
      .should("have.length", 1)
      .and("contain", "Paul");
    cy.get("[data-testid=tl-filter-row]").should("have.attr", "data-active", "1");
    cy.clearTimelineFilters();
    cy.get("@all").then((all) => {
      cy.get(subjects()).should("have.length", Number(all));
    });
    // Kinds are chips; hiding Characters leaves the Places and the Events Lane.
    cy.get("[data-testid=tl-kinds]").click();
    cy.get("[data-slot=popover-content]").contains("button", "People").click();
    cy.get("[data-testid=tl-subject][data-type=character]").should("not.exist");
    cy.get("[data-testid=tl-lane][data-lane=events]").should("exist");
    cy.get("[data-slot=popover-content]").contains("button", "People").click();
    cy.get("[data-testid=tl-subject][data-type=character]").should("exist");
    // A Date Property filters both axes: only Lanes carrying `died`. The chip
    // reads "Died" — a built-in Property is labelled in the reader's language,
    // while the filter itself still holds the front-matter name.
    cy.closePopover();
    cy.get("[data-testid=tl-dates]").click();
    cy.get("[data-slot=popover-content]").contains("button", "Died").click();
    cy.get("@all").then((all) => {
      cy.get(subjects()).should("have.length.lessThan", Number(all));
    });
    cy.get("[data-testid=tl-filter-clear]").click();
    cy.get("@all").then((all) => {
      cy.get(subjects()).should("have.length", Number(all));
    });
  });

  it("hides one Subject from its Lane, and keeps its Events on the Events Lane and other Lanes", () => {
    cy.get("[data-testid=nav-timeline]").click();
    // The rows have no hide button (spec #384): Hide is in the picked Lane.
    cy.get("[data-testid=tl-lane-hide]").should("not.exist");
    cy.docByTitle("Paul in Ephesus").then((ev) => {
      cy.docByTitle("Timothy").then((timothy) => {
        cy.docByTitle("Paul").then((paul) => {
          pickByName(paul.id);
          cy.get(`${pickLane} [data-testid=tl-pick-hide]`).should("have.attr", "aria-label", "Hide Paul").click();
          cy.get(pickLane).should("not.exist");
          cy.get(`[data-testid=tl-subject][data-subject=${paul.id}]`).should("not.exist");
          cy.get(
            `[data-testid=tl-lane][data-lane=events] [data-testid=tl-mark][data-doc=${ev.id}], [data-testid=tl-lane][data-lane=events] [data-testid=tl-cluster]`,
          ).should("exist");
          cy.get(`[data-testid=tl-subject][data-subject=${timothy.id}]`).should("exist");
          // Timeline -> Hub -> back keeps the Lane hidden (store state).
          cy.get(`[data-testid=tl-subject][data-subject=${timothy.id}] [data-testid=tl-subject-name]`).dblclick();
          cy.hubTitle("Timothy");
          cy.get("[data-testid=nav-timeline]").click();
          cy.get(subjects()).should("exist");
          cy.get(`[data-testid=tl-subject][data-subject=${paul.id}]`).should("not.exist");
          // Narrowed to the Event's own title, nothing Clusters it away.
          cy.showOnlyMatches("Ephesus");
          cy.get(`[data-testid=tl-lane][data-lane=events] [data-testid=tl-mark][data-doc=${ev.id}]`).should("exist");
        });
      });
    });
  });

  // One hide after another, each from its picked Lane: both stick.
  it("hides one Subject after another from their Lanes", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.docByTitle("Timothy").then((timothy) => {
      cy.docByTitle("Paul").then((paul) => {
        hideFromLane(paul.id);
        hideFromLane(timothy.id);
        cy.get(`[data-testid=tl-subject][data-subject=${paul.id}]`).should("not.exist");
        cy.get(pickLane).should("not.exist");
      });
    });
  });

  it("lists hidden Lanes in the filter row, sorted, and shows one or all of them back", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.get("[data-testid=tl-filter-row]").should("have.attr", "data-active", "0");
    // Nothing hidden: no entry.
    cy.get("[data-testid=tl-active-hidden]").should("not.exist");
    cy.docByTitle("Timothy").then((timothy) => {
      cy.docByTitle("Paul").then((paul) => {
        for (const d of [timothy, paul]) hideFromLane(d.id);
        // Two hidden Lanes count as one filter.
        cy.get("[data-testid=tl-filter-row]").should("have.attr", "data-active", "1");
        cy.get("[data-testid=tl-active-hidden-open]").click();
        cy.get("[data-testid=tl-hidden-lanes] [data-testid=tl-hidden-lane]")
          .should("have.length", 2)
          .then(($rows) => [...$rows].map((r) => r.getAttribute("data-id")))
          .should("deep.equal", [paul.id, timothy.id]);
        cy.get("[data-testid=tl-hidden-lanes]").should("contain", "Person");
        // Show one: only that Lane comes back.
        cy.get(`[data-testid=tl-hidden-lane][data-id=${paul.id}] [data-testid=tl-hidden-show]`)
          .should("have.attr", "aria-label", "Show Paul")
          .click();
        cy.get(`[data-testid=tl-subject][data-subject=${paul.id}]`).should("exist");
        cy.get(`[data-testid=tl-subject][data-subject=${timothy.id}]`).should("not.exist");
        cy.get("[data-testid=tl-hidden-lane]").should("have.length", 1);
        // Hide Paul again, then Show all.
        cy.closePopover();
        hideFromLane(paul.id);
        cy.get("[data-testid=tl-active-hidden-open]").click();
        cy.get("[data-testid=tl-hidden-lane]").should("have.length", 2);
        cy.get("[data-testid=tl-hidden-show-all]").click();
        cy.get("[data-testid=tl-hidden-lanes]").should("not.exist");
        cy.get("[data-testid=tl-filter-row]").should("have.attr", "data-active", "0");
        cy.get(`[data-testid=tl-subject][data-subject=${paul.id}]`).should("exist");
        cy.get(`[data-testid=tl-subject][data-subject=${timothy.id}]`).should("exist");
        // Clear brings hidden Lanes back too.
        hideFromLane(paul.id);
        cy.get("[data-testid=tl-filter-clear]").click();
        cy.get(`[data-testid=tl-subject][data-subject=${paul.id}]`).should("exist");
        cy.get("[data-testid=tl-filter-row]").should("have.attr", "data-active", "0");
      });
    });
  });

  it("remembers hidden Lanes across a reload, for this Vault only", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.docByTitle("Timothy").then((timothy) => {
      cy.docByTitle("Paul").then((paul) => {
        // One after the other: both stick.
        hideFromLane(timothy.id);
        hideFromLane(paul.id);
        cy.get(`[data-testid=tl-subject][data-subject=${paul.id}]`).should("not.exist");
        cy.get(`[data-testid=tl-subject][data-subject=${timothy.id}]`).should("not.exist");
        // Saved for this Vault, under its id.
        cy.bridge<{ meta: { id: string } }>("vault_info").then((info) => {
          // One save per Lane, so the first answer may hold only one of them.
          until(
            "both hidden Lanes saved",
            () => cy.bridge<{ timeline_hidden_lanes: Record<string, string[]> }>("get_settings"),
            (s) => s.timeline_hidden_lanes[info.meta.id]?.length === 2,
          )
            .its("timeline_hidden_lanes")
            .its(info.meta.id)
            .should("have.members", [paul.id, timothy.id]);
        });
        cy.openApp();
        cy.get("[data-testid=nav-timeline]").click();
        cy.get(subjects()).should("exist");
        cy.get(`[data-testid=tl-subject][data-subject=${paul.id}]`).should("not.exist");
        cy.get(`[data-testid=tl-subject][data-subject=${timothy.id}]`).should("not.exist");
        cy.get("[data-testid=tl-filter-row]").should("have.attr", "data-active", "1");

        // Another Vault on this Device hides nothing.
        cy.task<string>("vault:seed").then((other) => {
          cy.bridge("open_vault", { path: other });
          cy.openApp();
          cy.get("[data-testid=nav-timeline]").click();
          cy.get(`[data-testid=tl-subject][data-subject=${paul.id}]`).should("exist");
          cy.get("[data-testid=tl-filter-row]").should("have.attr", "data-active", "0");
          // Back to this spec's copy, which still hides both. The support
          // hooks forget and remove the second copy.
          cy.bridge("open_vault", { path: Cypress.expose("vault") as string });
          cy.openApp();
          cy.get("[data-testid=nav-timeline]").click();
          cy.get(subjects()).should("exist");
          cy.get(`[data-testid=tl-subject][data-subject=${paul.id}]`).should("not.exist");
        });
      });
    });
  });

  it("folds a section to its title and count, and remembers it across a reload", () => {
    cy.get("[data-testid=nav-timeline]").click();
    const section = "[data-testid=tl-section][data-kind=place]";
    const title = `${section} [data-testid=tl-section-title]`;
    cy.get(`${section} [data-testid=tl-row]`).should("have.length.greaterThan", 0);
    cy.get(title).should("have.text", "Places").click();
    cy.get(title)
      .should("have.attr", "aria-expanded", "false")
      .and("have.focus")
      .invoke("text")
      .should("match", /^Places · \d+$/);
    cy.get(`${section} [data-testid=tl-row]`).should("not.exist");
    // The other sections keep their rows.
    cy.get("[data-testid=tl-section][data-kind=character] [data-testid=tl-row]").should("exist");
    until(
      "the folded section saved",
      () => cy.bridge<{ timeline_folded_sections?: string[] }>("get_settings"),
      (s) => s.timeline_folded_sections?.includes("place") === true,
    );
    cy.openApp();
    cy.get("[data-testid=nav-timeline]").click();
    cy.get(subjects("character")).should("exist");
    cy.get(title).should("have.attr", "aria-expanded", "false");
    cy.get(`${section} [data-testid=tl-row]`).should("not.exist");
    cy.get(title).click();
    cy.get(title).should("have.text", "Places").and("have.focus");
    cy.get(`${section} [data-testid=tl-row]`).should("have.length.greaterThan", 0);
  });

  it("says when the search matches only hidden Lanes, and shows them from there", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.docByTitle("Zilpah").then((zilpah) => {
      hideFromLane(zilpah.id);
      cy.showOnlyMatches("Zilpah");
      cy.get("[data-testid=tl-empty]").should("contain", "1 matching Lane is hidden.");
      cy.get("[data-testid=tl-empty-clear]").should("be.visible");
      cy.get("[data-testid=tl-empty-show-hidden]").click();
      cy.get(`[data-testid=tl-subject][data-subject=${zilpah.id}]`).should("exist");
      cy.get("[data-testid=tl-filter-row]").should("have.attr", "data-active", "1");
    });
  });

  it("picks a hidden Subject when its Hub opens it in the Timeline, and keeps its Lane hidden", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.docByTitle("Abraham").then((abraham) => {
      hideFromLane(abraham.id);
      cy.get(`[data-testid=tl-subject][data-subject=${abraham.id}]`).should("not.exist");
      cy.openDoc("Abraham");
      cy.get("[data-testid=tl-open-full]").click();
      cy.get(pickLane).should("have.attr", "data-lane", abraham.id);
      cy.get(`[data-testid=tl-subject][data-subject=${abraham.id}]`).should("not.exist");
      cy.get("[data-testid=tl-filter-row]").should("have.attr", "data-active", "1");
    });
  });

  // Where an Event shows (ADR 0028). In the demo Vault, Paul's conversion
  // names Paul alone, at Damascus (a Place with no Lane), and John on Patmos
  // names John alone and carries the "endurance" Tag, which John does not.
  /** The Event brought its Character into the rows; its picked Lane carries the Event. */
  const onLaneOf = (character: string, event: string) =>
    cy.docByTitle(character).then((c) =>
      cy.docByTitle(event).then((ev) => {
        pickByName(c.id);
        return cy.get(
          `${pickLane} [data-testid=tl-pick-mark][data-doc=${ev.id}], ${pickLane} [data-testid=tl-pick-cluster][data-docs~="${ev.id}"]`,
        );
      }),
    );
  /** Only the Event brought the Character: its row draws its Events, none of its own Dates (ADR 0034). */
  const ownDatesGone = (character: string) =>
    cy.docByTitle(character).then((c) => {
      cy.get(`${laneOf(c.id)} [data-testid=tl-mark], ${laneOf(c.id)} [data-testid=tl-cluster]`).should("exist");
      cy.get(`${laneOf(c.id)} [data-testid=tl-mark][data-doc=${c.id}]`).should("not.exist");
    });

  it("shows a one-Character Event matching the search on its Character's Lane, though the Character does not match", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.showOnlyMatches("conversion");
    onLaneOf("Paul", "Paul's conversion").should("have.length", 1);
    ownDatesGone("Paul");
    cy.docByTitle("Paul's conversion").then((ev) =>
      cy.get(`[data-testid=tl-lane][data-lane=events] [data-doc=${ev.id}]`).should("not.exist"),
    );
  });

  it("shows a one-Character Event carrying the chosen Tag on its Character's Lane", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.get("[data-testid=tl-tags]").click();
    cy.get("[data-testid=tl-filter-tags] [data-value=endurance]").click();
    cy.closePopover();
    onLaneOf("John", "John on Patmos").should("have.length", 1);
    ownDatesGone("John");
  });

  it("shows a one-Character Event in a Period that holds it on its Character's Lane", () => {
    cy.get("[data-testid=nav-timeline]").click();
    // 30–38 CE holds Paul's conversion (c. 34 CE) but not Paul, dated by his
    // death alone (c. 65 CE).
    cy.get("[data-testid=period]").click();
    cy.get("[data-testid=period-from]").type("30");
    cy.get("[data-testid=period-from-era]").click().should("have.attr", "data-bce", "false");
    cy.get("[data-testid=period-to]").type("38");
    cy.get("[data-testid=period-to-era]").click().should("have.attr", "data-bce", "false");
    cy.closePopover();
    onLaneOf("Paul", "Paul's conversion").should("have.length", 1);
    ownDatesGone("Paul");
  });

  it("removes the Characters' Lanes with their one-Character Events when the kind is off", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.get("[data-testid=tl-kinds]").click();
    cy.get("[data-testid=tl-filter-kinds] [data-value=character]").click();
    cy.closePopover();
    cy.get("[data-testid=tl-subject][data-type=character]").should("not.exist");
    // Its own match brings no Lane back: Damascus has none either.
    cy.showOnlyMatches("conversion");
    cy.get("[data-testid=tl-lane], [data-testid=tl-subject]").should("not.exist");
    cy.get("[data-testid=tl-empty]").should("be.visible");
  });

  it("hides the Events shown only on a Lane hidden by hand, offers the Lane back when one matches, and brings them back with it", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.showOnlyMatches("conversion");
    cy.docByTitle("Paul").then((paul) => {
      hideFromLane(paul.id);
      // The Event's own match does not bring back a Lane hidden by hand.
      cy.get("[data-testid=tl-lane], [data-testid=tl-subject]").should("not.exist");
      cy.get("[data-testid=tl-empty]").should("contain", "1 matching Lane is hidden.");
      cy.get("[data-testid=tl-empty-show-hidden]").click();
      onLaneOf("Paul", "Paul's conversion").should("have.length", 1);
      cy.get("[data-testid=tl-filter-row]").should("have.attr", "data-active", "1");
    });
  });

  it("picks a one-Character Event when its Hub opens it in the Timeline, and keeps its Character's Lane hidden", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.docByTitle("Paul").then((paul) =>
      cy.docByTitle("Paul's conversion").then((ev) => {
        hideFromLane(paul.id);
        cy.get("[data-testid=tl-filter-row]").invoke("attr", "data-active").then((active) => {
          cy.openDoc("Paul's conversion");
          cy.get("[data-testid=hub-minitimeline] [data-testid=tl-open-full]").click();
          cy.get(eventCard).should("have.attr", "data-event", ev.id);
          // A pick, not a filter: no search, Paul's Lane still hidden.
          cy.get(`[data-testid=tl-subject][data-subject=${paul.id}]`).should("not.exist");
          cy.get("[data-testid=tl-filter-row]").should("have.attr", "data-active", active);
        });
      }),
    );
  });

  it("says so when the filters match nothing, and clears them from there", () => {
    cy.get("[data-testid=nav-timeline]").click();
    // The Characters' kind off, and only a Character's title: nothing is left.
    cy.get("[data-testid=tl-kinds]").click();
    cy.get("[data-testid=tl-filter-kinds] [data-value=character]").click();
    cy.closePopover();
    cy.showOnlyMatches("Zilpah");
    cy.get("[data-testid=tl-empty]")
      .should("be.visible")
      .and("not.contain", "Nothing dated yet");
    // The plot stays: an empty result must still pan and zoom back into range.
    cy.get("[data-testid=timeline] > svg").should("exist");
    cy.get("[data-testid=tl-empty-clear]").click();
    cy.get(subjects()).should("exist");
  });

  it("draws only the rows the view reaches, until the cull is turned off", () => {
    cy.get("[data-testid=nav-timeline]").click();
    // Zooming in leaves rows with nothing in the visible years; they are left
    // out, the others keep their Subjects (spec #384).
    cy.get("[data-testid=tl-zoom-in]").click().click().click();
    cy.get("[data-testid=tl-display]").click();
    cy.get("[data-testid=tl-row]").its("length").then((culled) => {
      cy.get("[data-testid=tl-in-view]").uncheck();
      cy.get("[data-testid=tl-row]").should("have.length.greaterThan", culled);
      cy.get("[data-testid=tl-in-view]").check();
      cy.get("[data-testid=tl-row]").should("have.length", culled);
    });
  });

  it("narrows to a Period, counts the undated, combines Tags, and clears it", () => {
    // Every Character in the demo vault is dated; Jael is not.
    cy.bridge("create_document", { docType: "character", title: "Jael", fields: {} });
    cy.openApp();
    cy.get("[data-testid=nav-timeline]").click();
    cy.get("[data-testid=period-text]").should("not.exist");
    cy.get("[data-testid=period-clear]").should("not.exist");
    // 1100–1000 BCE: David (1107–1037 BCE) overlaps it, Moses (1593–1473 BCE)
    // lies wholly before it. Both fields start in BCE.
    cy.get("[data-testid=period]").click();
    cy.get("[data-testid=period-from-era]").should("have.attr", "data-bce", "true");
    cy.get("[data-testid=period-from]").type("1100");
    cy.get("[data-testid=period-to]").type("1000");
    cy.closePopover();
    fitAll();
    cy.get("[data-testid=period-text]").should("contain", "1100–1000 BCE");
    cy.docByTitle("David").then((david) =>
      cy.get(`[data-testid=tl-subject][data-subject=${david.id}]`).should("exist"),
    );
    cy.docByTitle("Moses").then((moses) =>
      cy.get(`[data-testid=tl-subject][data-subject=${moses.id}]`).should("not.exist"),
    );
    // Jael, and the demo Vault's Event with no Date (Jesus on the road to Emmaus).
    cy.get("[data-testid=period-undated]").should("contain", "2 undated not shown");
    // The Period stays set across a trip to another view and back.
    cy.get("[data-testid=nav-home]").click();
    cy.get("[data-testid=nav-timeline]").click();
    cy.get("[data-testid=period-text]").should("contain", "1100–1000 BCE");
    // A Tag narrows further: of the Events, only the Temple is tagged "prayer"
    // within the Period, and no Character carries it.
    cy.get("[data-testid=tl-tags]").click();
    cy.get("[data-slot=popover-content]").contains("button", "prayer").click();
    cy.closePopover();
    cy.get("[data-testid=tl-subject][data-type=character]").should("not.exist");
    cy.docByTitle("Solomon's temple built").then((ev) =>
      cy
        .get(`[data-testid=tl-lane][data-lane=events] [data-doc=${ev.id}]`)
        .should("exist"),
    );
    // Neither Jael nor the Emmaus Event carries the "prayer" Tag, so the Period
    // no longer leaves them out.
    cy.get("[data-testid=period-undated]").should("not.exist");
    // Clearing the Period brings the whole chronology back; the Tag stays.
    cy.get("[data-testid=period-clear]").click();
    cy.get("[data-testid=period-text]").should("not.exist");
    cy.docByTitle("The Exodus").then((ev) =>
      cy
        .get(`[data-testid=tl-lane][data-lane=events] [data-doc=${ev.id}]`)
        .should("exist"),
    );
  });

  // Places in the shared filter (CONTEXT.md: Period, Character): a Character
  // is in a Place for life through its `places`, or for an Event's time
  // through an Event naming both.
  const pickPlace = (title: string) => {
    cy.get("[data-testid=period-places]").click();
    cy.get("[data-testid=period-places-search]").clear().type(title);
    cy.docByTitle(title).then((p) =>
      cy.get(`[data-testid=period-place-option][data-id="${p.id}"]`).click(),
    );
    cy.closePopover();
  };
  const lane = (title: string) =>
    cy.docByTitle(title).then((d) => cy.get(`[data-testid=tl-subject][data-subject=${d.id}]`));
  const eventMark = (title: string) =>
    cy
      .docByTitle(title)
      .then((ev) => cy.get(`[data-testid=tl-lane][data-lane=events] [data-doc=${ev.id}]`));

  it("narrows to the Places chosen, any of them, and what is tied to them", () => {
    cy.get("[data-testid=nav-timeline]").click();
    // David names Bethlehem in his `places`; David is anointed there.
    pickPlace("Bethlehem");
    cy.docByTitle("Bethlehem").then((p) =>
      cy.get(`[data-testid=period-place][data-id="${p.id}"]`).should("exist"),
    );
    lane("David").should("exist");
    lane("Moses").should("not.exist");
    // It names David alone, so it brings him, placed at it: the Place leaves
    // the Event in, or he would be gone here. His Lane, picked, carries it.
    cy.showOnlyMatches("David anointed");
    ownDatesGone("David");
    onLaneOf("David", "David anointed king").should("have.length", 1);
    cy.get("[data-testid=tl-pick-close]").click();
    // Only the title goes: Bethlehem stays chosen.
    cy.get("[data-testid=tl-active-title-remove]").click();
    cy.get("[data-testid=period-place]").should("have.length", 1);
    eventMark("Solomon's temple built").should("not.exist");
    // Several Places are any of them: Paul is in Ephesus during his stay.
    pickPlace("Ephesus");
    lane("David").should("exist");
    lane("Paul").should("exist");
    eventMark("Paul in Ephesus").should("exist");
    // In 1100–1000 BCE only Bethlehem's ties hold.
    cy.get("[data-testid=period]").click();
    cy.get("[data-testid=period-from]").type("1100");
    cy.get("[data-testid=period-to]").type("1000");
    cy.closePopover();
    fitAll();
    lane("David").should("exist");
    lane("Paul").should("not.exist");
    // Removing Bethlehem leaves nothing tied to Ephesus in those years.
    cy.docByTitle("Bethlehem").then((p) =>
      cy.get(`[data-testid=period-place][data-id="${p.id}"] [data-testid=period-place-remove]`).click(),
    );
    cy.get("[data-testid=tl-subject][data-type=character]").should("not.exist");
    cy.get("[data-testid=tl-empty-clear]").click();
    cy.get("[data-testid=period-place]").should("not.exist");
    lane("Moses").should("exist");
  });

  it("keeps a Character born at a chosen Place only in a Period holding that Date", () => {
    cy.get("[data-testid=nav-timeline]").click();
    // Jesus was born in Bethlehem in 2 BCE (`born_place`), and is tied to it
    // at that Date alone, never for life.
    pickPlace("Bethlehem");
    lane("Jesus").should("exist");
    cy.get("[data-testid=period]").click();
    cy.get("[data-testid=period-from]").type("5");
    cy.get("[data-testid=period-to]").type("1");
    cy.closePopover();
    lane("Jesus").should("exist");
    cy.get("[data-testid=period]").click();
    cy.get("[data-testid=period-from]").clear().type("10");
    cy.get("[data-testid=period-from-era]").click().should("have.attr", "data-bce", "false");
    cy.get("[data-testid=period-to]").clear().type("20");
    cy.get("[data-testid=period-to-era]").click().should("have.attr", "data-bce", "false");
    cy.closePopover();
    lane("Jesus").should("not.exist");
    cy.get("[data-testid=period-clear]").click();
    cy.docByTitle("Bethlehem").then((p) =>
      cy.get(`[data-testid=period-place][data-id="${p.id}"] [data-testid=period-place-remove]`).click(),
    );
  });

  // A region takes in every Place inside its Border (ADR 0023): the demo
  // vault's Judah holds Jerusalem, Bethlehem and Anathoth.
  it("answers prophets in Judah, 640–580 BCE, through Judah's Border", () => {
    cy.get("[data-testid=nav-timeline]").click();
    pickPlace("Judah");
    // Jeremiah names Anathoth and Jerusalem, both inside Judah's Border;
    // David names Bethlehem and Jerusalem. Moses names no Place in it.
    lane("Jeremiah").should("exist");
    lane("David").should("exist");
    lane("Moses").should("not.exist");
    cy.get("[data-testid=tl-tags]").click();
    cy.get("[data-slot=popover-content]").contains("button", "prophet").click();
    cy.closePopover();
    lane("David").should("not.exist");
    lane("Isaiah").should("exist");
    cy.get("[data-testid=period]").click();
    cy.get("[data-testid=period-from]").type("640");
    cy.get("[data-testid=period-to]").type("580");
    cy.closePopover();
    fitAll();
    cy.get("[data-testid=period-text]").should("contain", "640–580 BCE");
    // Isaiah died long before; Jeremiah is the prophet of those years.
    cy.get("[data-testid=tl-subject][data-type=character]")
      .should("have.length", 1)
      .and("contain", "Jeremiah");
    // The same question on the Map: Judah's Border, and the Places in it
    // where a prophet is in those years.
    cy.runCommand("Go to Map");
    cy.docByTitle("Judah").then((judah) =>
      cy.get(`[data-testid=map-border][data-id="${judah.id}"]`).should("exist"),
    );
    // Drawn alone or in a Cluster (PLAN §48).
    cy.docByTitle("Jerusalem").then((p) => cy.get(drawnSelector(p.id)).should("exist"));
    cy.docByTitle("Bethlehem").then((p) => cy.get(drawnSelector(p.id)).should("not.exist"));
    cy.docByTitle("Corinth").then((p) => cy.get(drawnSelector(p.id)).should("not.exist"));
  });

  it("keeps the Places chosen on the Timeline when the Map opens", () => {
    cy.get("[data-testid=nav-timeline]").click();
    pickPlace("Jerusalem");
    cy.runCommand("Go to Map");
    cy.docByTitle("Jerusalem").then((p) => {
      cy.get(`[data-testid=period-place][data-id="${p.id}"]`).should("exist");
      cy.get("[data-testid=map] [data-testid=map-pin]")
        .should("have.length", 1)
        .and("have.attr", "data-id", p.id);
    });
  });

  it("draws a faint line for each Event shown with Event lines on, following the Events Lane", () => {
    // Every line, not only the Event pointed at (spec #384): Event lines on.
    cy.bridge("set_timeline_filters", { hiddenTypes: [], inView: true, eventLines: true });
    // An approximate, single Date on the Events Lane: the demo Vault has none.
    const title = "Famine in Canaan";
    cy.bridge("create_document", {
      docType: "event",
      title,
      fields: { start: "c. 1200 BCE" },
      body: "",
    });
    cy.openApp();
    cy.get("[data-testid=nav-timeline]").click();
    // One line per Event on the Events Lane, each Cluster member its own.
    cy.get("[data-testid=tl-lane][data-lane=events]").then(($lane) => {
      const single = $lane.find("[data-testid=tl-mark]").length;
      const clustered = [...$lane.find("[data-testid=tl-cluster]")].reduce(
        (n, el) => n + Number(el.getAttribute("data-count")),
        0,
      );
      expect(clustered, "Events in Clusters at fit zoom").to.be.greaterThan(0);
      cy.get("[data-testid=tl-event-line]").should("have.length", single + clustered);
    });
    // One layer, inside the plot clip, blind to the pointer, and drawn before
    // every Lane's marks so it sits behind them.
    cy.get("[data-testid=tl-event-lines]")
      .should("have.attr", "clip-path", "url(#tl-plot)")
      .and("have.css", "pointer-events", "none")
      .then(($layer) => {
        const lane = Cypress.$("[data-testid=tl-lane]").first()[0];
        expect(
          $layer[0].compareDocumentPosition(lane) & Node.DOCUMENT_POSITION_FOLLOWING,
          "the Lanes come after the lines",
        ).to.not.equal(0);
      });
    // A search narrows the lines with the marks; an approximate Date is dashed.
    cy.showOnlyMatches(title);
    cy.docByTitle(title).then((ev) => {
      cy.get("[data-testid=tl-event-line]")
        .should("have.length", 1)
        .and("have.attr", "data-doc", ev.id)
        .and("have.attr", "data-certainty", "approximate")
        .and("have.attr", "stroke-dasharray");
      // A double-click on the mark opens its Hub.
      cy.get(
        `[data-testid=tl-lane][data-lane=events] [data-testid=tl-mark][data-doc=${ev.id}]`,
      ).dblclick({ force: true });
      cy.hubTitle(title);
    });
    cy.get("[data-testid=nav-timeline]").click();
    cy.clearTimelineFilters();
    cy.get("[data-testid=tl-event-line]").should("have.length.greaterThan", 1);
    // Hiding the Events kind removes every line.
    cy.get("[data-testid=tl-kinds]").click();
    cy.get("[data-slot=popover-content]").contains("button", "Events").click();
    cy.get("[data-testid=tl-lane][data-lane=events]").should("not.exist");
    cy.get("[data-testid=tl-event-line]").should("not.exist");
  });

  it("draws Event lines only for the Event pointed at until Event lines is on, then all, remembered", () => {
    cy.get("[data-testid=nav-timeline]").click();
    // Off for everyone at first (spec #384): no line crosses the rows.
    cy.get("[data-testid=tl-lane][data-lane=events] [data-testid=tl-mark]").should("have.length.greaterThan", 1);
    cy.get("[data-testid=tl-event-line]").should("not.exist");
    cy.get("[data-testid=tl-filter-row]").should("have.attr", "data-active", "0");
    cy.get("[data-testid=tl-display]").click();
    cy.get("[data-testid=tl-event-lines-toggle]").should("not.be.checked").check();
    cy.get("[data-testid=tl-event-line]").should("have.length.greaterThan", 1);
    // A display option, not a restriction: not counted, so no Clear either.
    cy.get("[data-testid=tl-filter-row]").should("have.attr", "data-active", "0");
    cy.get("[data-testid=tl-filter-clear]").should("not.exist");
    // Clear leaves it as it is.
    cy.showOnlyMatches("Paul");
    cy.get("[data-testid=tl-filter-row]").should("have.attr", "data-active", "1");
    cy.get("[data-testid=tl-filter-clear]").click();
    cy.get("[data-testid=tl-filter-row]").should("have.attr", "data-active", "0");
    cy.get("[data-testid=tl-event-line]").should("have.length.greaterThan", 1);
    // Remembered across a restart.
    cy.openApp();
    cy.get("[data-testid=nav-timeline]").click();
    cy.get("[data-testid=tl-lane][data-lane=events]").should("exist");
    cy.get("[data-testid=tl-event-line]").should("have.length.greaterThan", 1);
    cy.get("[data-testid=tl-filter-row]").should("have.attr", "data-active", "0");
    cy.get("[data-testid=tl-display]").click();
    cy.get("[data-testid=tl-event-lines-toggle]").should("be.checked").uncheck();
    cy.get("[data-testid=tl-event-line]").should("not.exist");
  });

  it("draws and strengthens an Event's line while a mouse is over its mark, never on touch", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.get("[data-testid=tl-event-line][data-active]").should("not.exist");
    cy.get("[data-testid=tl-lane][data-lane=events] [data-testid=tl-mark]")
      .first()
      .as("mark")
      .invoke("attr", "data-doc")
      .then((id) => {
        // Hovered with a mouse: that Event's line, and only it.
        cy.get("@mark").trigger("pointerover", { force: true, pointerType: "mouse" });
        cy.get("[data-testid=tl-event-line][data-active=true]")
          .should("have.length", 1)
          .and("have.attr", "data-doc", id);
        // Leaving takes it away: Event lines is off (spec #384).
        cy.get("@mark").trigger("pointerout", { force: true, pointerType: "mouse" });
        cy.get("[data-testid=tl-event-line]").should("not.exist");
        // Touch gets no emphasis.
        cy.get("@mark").trigger("pointerover", { force: true, pointerType: "touch" });
        cy.get("[data-testid=tl-event-line][data-active]").should("not.exist");
        cy.get("@mark").trigger("pointerout", { force: true, pointerType: "touch" });
        // Clicking picks the Event.
        cy.get("@mark").click({ force: true });
        cy.get(eventCard).should("have.attr", "data-event", id);
        cy.get("[data-testid=tl-event-close]").click();
      });
    // A Cluster lights every member's line while its card is open.
    cy.get("[data-testid=tl-lane][data-lane=events] [data-testid=tl-cluster]")
      .first()
      .as("cluster")
      .invoke("attr", "data-count")
      .then((n) => {
        cy.get("@cluster").trigger("pointerover", { force: true, pointerType: "mouse" });
        cy.get("@cluster").trigger("pointerout", { force: true, pointerType: "mouse" });
        cy.get("[data-testid=tl-cluster-card]").should("be.visible");
        cy.get("[data-testid=tl-event-line][data-active=true]").should(
          "have.length",
          Number(n),
        );
        cy.get("[data-testid=tl-cluster-card]").trigger("pointerout", { force: true });
        cy.get("[data-testid=tl-cluster-card]").should("not.exist");
        cy.get("[data-testid=tl-event-line][data-active]").should("not.exist");
      });
  });

  // Picking a Subject (CONTEXT.md, Pick; spec #444). In the demo Vault, Jesus
  // was born in Bethlehem (2 BCE) and died in Jerusalem (33 CE); Adam lived
  // long before, and Timothy was born in his time (c. 15 CE).
  it("picks a Subject with a click: its whole Lane pinned under the Events, its years banded, the rest dimmed", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.get(subjects()).its("length").as("lanes");
    cy.docByTitle("Jesus").then((jesus) =>
      cy.docByTitle("Bethlehem").then((bethlehem) =>
        cy.docByTitle("Jerusalem").then((jerusalem) =>
          cy.docByTitle("Adam").then((adam) =>
            cy.docByTitle("Timothy").then((timothy) => {
              cy.get(pickLane).should("not.exist");
              // A click on the Subject's own bar picks it; no Hub opens.
              cy.get(`${laneOf(jesus.id)} [data-testid=tl-mark][data-doc=${jesus.id}]`).click({ force: true });
              cy.get("h1").should("contain", "Timeline");
              cy.get(pickLane)
                .should("have.attr", "data-lane", jesus.id)
                .and("have.attr", "aria-label", "Picked: Jesus");
              cy.get("[data-testid=tl-pick-title]").should("have.text", "Jesus");
              // The pinned Lane comes right after the Events Lane, in the header.
              cy.get("[data-testid=tl-head]").should("have.attr", "data-pinned", "events");
              // Its own bar, labelled, and the Places beside its born and died ends.
              cy.get(`${pickLane} [data-testid=tl-pick-mark][data-doc=${jesus.id}]`).should("exist");
              cy.contains(`${pickLane} [data-testid=tl-pick-label]`, "Jesus").should("exist");
              cy.get(`${pickLane} [data-testid=tl-pick-place][data-place=${bethlehem.id}]`).should(
                "have.text",
                "Bethlehem",
              );
              cy.get(`${pickLane} [data-testid=tl-pick-place][data-place=${jerusalem.id}]`).should(
                "have.text",
                "Jerusalem",
              );
              // Every Event naming Jesus is on it, one mark each or counted in a Cluster.
              cy.query<{ event: string; subject: string }[]>({ kind: "eventLinks" }).then((links) =>
                cy.query<{ doc: { id: string }; date: unknown }[]>({ kind: "timeline" }).then((rows) => {
                  const dated = new Set(rows.filter((r) => r.date).map((r) => r.doc.id));
                  const named = new Set(
                    links.filter((l) => l.subject === jesus.id && dated.has(l.event)).map((l) => l.event),
                  );
                  expect(named.size, "Events naming Jesus").to.be.greaterThan(1);
                  cy.get(pickLane).should(($p) => {
                    const marks = [...$p.find("[data-testid=tl-pick-mark]")].filter((m) =>
                      named.has(m.getAttribute("data-doc") ?? ""),
                    ).length;
                    const clustered = [...$p.find("[data-testid=tl-pick-cluster]")].reduce(
                      (n, el) => n + Number(el.getAttribute("data-count")),
                      0,
                    );
                    // A Cluster may hold the Subject's own Dates too.
                    expect(marks + clustered).to.be.at.least(named.size);
                  });
                }),
              );
              // Labels take more than one line where they crowd.
              cy.get(pickLane).should(($p) => expect(Number($p.attr("data-lines"))).to.be.greaterThan(1));
              // A band through every Lane: the header, the pinned Lane, the Lanes below.
              cy.get("[data-testid=tl-pick-band]").should("have.length", 3);
              // Adam shares no year with Jesus and is dimmed; Timothy is not. Nothing is hidden.
              cy.get(laneOf(adam.id)).should("have.attr", "data-dimmed", "true");
              cy.get(laneOf(timothy.id)).should("not.have.attr", "data-dimmed");
              cy.get(laneOf(jesus.id)).should("have.attr", "data-picked", "true");
              cy.get("@lanes").then((n) => cy.get(subjects()).should("have.length", Number(n)));
              // It stays in place while the Lanes scroll under it.
              cy.get("[data-testid=timeline]").scrollTo("bottom");
              cy.get(pickLane).should("be.visible");
              // A click on another Subject's name picks that one instead.
              pickByName(timothy.id);
              cy.get(laneOf(adam.id)).should("have.attr", "data-dimmed", "true");
              // Nothing was written: Jesus's Dates are as the file has them.
              cy.bridge<unknown>("get_document", { id: jesus.id }).then((d) => {
                expect(JSON.stringify(d)).to.contain("2 BCE").and.to.contain("14 Nisan 33 CE");
              });
            }),
          ),
        ),
      ),
    );
  });

  it("closes the pick with its close button or Escape, the focus back on the Timeline", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.docByTitle("David").then((david) => {
      pickByName(david.id);
      cy.get("[data-testid=tl-pick-close]").should("have.attr", "aria-label", "Close David").click();
      cy.get(pickLane).should("not.exist");
      cy.get("[data-testid=tl-pick-band]").should("not.exist");
      cy.get("[data-testid=tl-subject][data-dimmed]").should("not.exist");
      cy.get("[data-testid=timeline]").should("have.focus");
      pickByName(david.id);
      cy.get("[data-testid=timeline]").should("have.focus");
      pressEscape();
      cy.get(pickLane).should("not.exist");
      cy.get("[data-testid=timeline]").should("have.focus");
    });
  });

  it("opens a Subject's or an Event's Hub on a double-click", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.docByTitle("David").then((david) => {
      cy.get(`${laneOf(david.id)} [data-testid=tl-mark][data-doc=${david.id}]`).first().dblclick({ force: true });
      cy.hubTitle("David");
    });
    cy.get("[data-testid=nav-timeline]").click();
    cy.showOnlyMatches("Ephesus");
    cy.docByTitle("Paul in Ephesus").then((ev) => {
      cy.get(`[data-testid=tl-lane][data-lane=events] [data-testid=tl-mark][data-doc=${ev.id}]`).dblclick({
        force: true,
      });
      cy.hubTitle("Paul in Ephesus");
    });
  });

  // A real double-click: its first click picks, and the picked Lane opening
  // in the header moves what is under the pointer before the second click.
  it("opens the Hub of the Subject the first click of a double-click picked, whatever moved under the pointer", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.docByTitle("Adam").then((adam) => {
      cy.get(`${laneOf(adam.id)} [data-testid=tl-mark][data-doc=${adam.id}]`)
        .first()
        .then(($m) => {
          const r = $m[0].getBoundingClientRect();
          const at = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
          cy.wrap($m).click({ force: true });
          cy.get(pickLane).should("have.attr", "data-lane", adam.id);
          cy.document().then((doc) => {
            const el = doc.elementFromPoint(at.x, at.y) ?? doc.body;
            // The second click and the double-click land on whatever is there now.
            cy.wrap(el).trigger("click", { detail: 2, clientX: at.x, clientY: at.y, force: true });
            cy.wrap(el).trigger("dblclick", { detail: 2, clientX: at.x, clientY: at.y, force: true });
          });
          cy.hubTitle("Adam");
        });
    });
  });

  // Adding on an empty spot (#446): nothing is written before Create, and no
  // gesture on the Timeline changes a Date.
  const head = "[data-testid=tl-head-plot]";
  const GUTTER = PLOT_LEFT;

  it("opens New Event on a double-click on an empty spot, the Start Date rounded to the zoom, and Cancel writes nothing", () => {
    cy.get("[data-testid=nav-timeline]").click();
    eventCount().then((before) => {
      // Zoomed out, single years are too close to aim at: a rounded, approximate year.
      cy.get(head).then(($h) => {
        const at = axisSpot($h, GUTTER);
        cy.get(head).dblclick(at.x, at.y);
      });
      cy.get("[data-testid=new-doc-form]").should("be.visible");
      cy.get("[data-testid=new-doc-type-event]").should("have.attr", "data-state", "on");
      cy.get("[data-testid=new-start]")
        .invoke("val")
        .should("match", SPOT_APPROX)
        .then((v) => expect(Number(/\d+/.exec(String(v))?.[0]) % 5, "a rounded year").to.equal(0));
      cy.get("[data-testid=new-end]").should("have.value", "");
      // Cancel writes nothing and gives the focus back to the Timeline.
      cy.get("[data-testid=new-doc-cancel]").click();
      cy.get("[data-testid=new-doc-form]").should("not.exist");
      cy.get("[data-testid=timeline]").should("have.focus");
      eventCount().should("equal", before);
    });
    // Zoomed in until a year is wide: the exact year under the pointer.
    cy.get("[data-testid=timeline]").focus().type("++++++++++");
    cy.get(plot).should(($p) => expect(view($p).span).to.be.lessThan(20));
    cy.get(plot).then(($p) => {
      const { from, to } = view($p);
      cy.get(head).then(($h) => {
        const at = axisSpot($h, GUTTER);
        cy.get(head).dblclick(at.x, at.y);
      });
      cy.get("[data-testid=new-start]")
        .invoke("val")
        .should("match", SPOT_EXACT)
        .then((v) => expect(astronomical(String(v))).to.be.closeTo((from + to) / 2, 1.5));
      cy.get("[data-testid=new-doc-cancel]").click();
      cy.get("[data-testid=new-doc-form]").should("not.exist");
    });
  });

  it("opens New Event on a double-click on an empty spot of the scrolling Lanes", () => {
    cy.get("[data-testid=nav-timeline]").click();
    const body = "[data-testid=tl-body-plot]";
    cy.get(body).then(($b) => {
      const r = $b[0].getBoundingClientRect();
      const w = r.width - GUTTER - 24;
      // The first spot, along the Lanes' rows, with no mark, Cluster or Lane name on it.
      const spots = [0.5, 0.3, 0.7, 0.1, 0.9].flatMap((share) =>
        [0.2, 0.5, 0.8].map((down) => ({ x: GUTTER + w * share, y: Math.min(r.height, 400) * down })),
      );
      const spot = spots.find(({ x, y }) => {
        const el = $b[0].ownerDocument.elementFromPoint(r.left + x, r.top + y);
        return (
          el != null &&
          !el.closest("[data-mark], foreignObject, button") &&
          el.closest("svg[data-plot]") === $b[0]
        );
      });
      expect(spot, "an empty spot on the Lanes").to.exist;
      cy.get(body).dblclick(spot!.x, spot!.y);
    });
    cy.get("[data-testid=new-doc-form]").should("be.visible");
    cy.get("[data-testid=new-doc-type-event]").should("have.attr", "data-state", "on");
    cy.get("[data-testid=new-start]").invoke("val").should("satisfy", (v: unknown) => SPOT_ANY(String(v)));
    cy.get("[data-testid=new-doc-cancel]").click();
    cy.get("[data-testid=new-doc-form]").should("not.exist");
  });

  it("creates the Event a double-click on an empty spot opened, with the Start Date it was given", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.get(head).then(($h) => {
      const at = axisSpot($h, GUTTER, 0.3);
      cy.get(head).dblclick(at.x, at.y);
    });
    cy.get("[data-testid=new-start]")
      .invoke("val")
      .then((start) => {
        cy.get("[data-testid=new-doc-title]").type("Cy spot Event");
        cy.get("[data-testid=submit-doc]").click();
        cy.get("[data-testid=new-doc-form]").should("not.exist");
        cy.docByTitle("Cy spot Event").then((ev: { id: string }) =>
          cy.bridge<{ frontmatter: Record<string, unknown> }>("get_document", { id: ev.id }).then((d) => {
            expect(d.frontmatter.start).to.equal(start);
          }),
        );
      });
  });

  it("fills in the picked Character or Place on a double-click on an empty spot of its Lane", () => {
    cy.get("[data-testid=nav-timeline]").click();
    /** A double-click below the picked Lane's marks, where only its labels are. */
    const onPickedLane = () =>
      cy.get("[data-testid=tl-pick-plot]").then(($p) => {
        const { x } = axisSpot($p, GUTTER, 0.97);
        cy.get("[data-testid=tl-pick-plot]").dblclick(x, $p[0].getBoundingClientRect().height - 3);
      });
    cy.docByTitle("David").then((david: { id: string }) => {
      pickByName(david.id);
      onPickedLane();
      cy.get("[data-testid=new-start]").invoke("val").should("match", /\d+ (BCE|CE)$/);
      cy.get(`[data-testid=new-characters-row][data-id=${david.id}]`).should("exist");
      cy.get("[data-testid=new-place-row]").should("not.exist");
      cy.get("[data-testid=new-doc-cancel]").click();
      cy.get("[data-testid=new-doc-form]").should("not.exist");
    });
    cy.docByTitle("Judah").then((judah: { id: string }) => {
      pickByName(judah.id);
      onPickedLane();
      cy.get(`[data-testid=new-place-row][data-id=${judah.id}]`).should("contain", "Judah");
      cy.get("[data-testid=new-characters-row]").should("not.exist");
      cy.get("[data-testid=new-doc-cancel]").click();
    });
    // Off the picked Lane, the window has neither.
    cy.get(head).then(($h) => {
      const at = axisSpot($h, GUTTER);
      cy.get(head).dblclick(at.x, at.y);
    });
    cy.get("[data-testid=new-doc-form]").should("be.visible");
    cy.get("[data-testid=new-place-row]").should("not.exist");
    cy.get("[data-testid=new-characters-row]").should("not.exist");
  });

  it("adds nothing on a double-click on a Cluster, a section's title or the plot's edge", () => {
    cy.get("[data-testid=nav-timeline]").click();
    eventCount().then((before) => {
      cy.get("[data-testid=tl-section-title]").first().dblclick();
      cy.get("[data-testid=tl-lane][data-lane=events] [data-testid=tl-cluster]").first().dblclick({ force: true });
      cy.wait(300); // the engine writes the Date before the window opens
      cy.get("[data-testid=new-doc-form]").should("not.exist");
      // The plot's left edge, in a narrow window: in a wide one the sidebar's rail,
      // which opens and closes it, lies over those 8 pixels.
      cy.viewport(700, 900);
      cy.get("[data-sidebar=rail]").should("not.exist");
      cy.get(head).dblclick(GUTTER / 2, 6);
      cy.wait(300);
      cy.get("[data-testid=new-doc-form]").should("not.exist");
      cy.get("h1").should("contain", "Timeline");
      eventCount().should("equal", before);
    });
  });

  // An Event's mark is not an empty spot: its first click picks the Event,
  // and the double-click opens its Hub, whatever the card moved under the
  // pointer; no New Event opens.
  it("picks an Event on the first click of a double-click on its mark, opens its Hub, and adds nothing", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.showOnlyMatches("Ephesus");
    eventCount().then((before) => {
      cy.docByTitle("Paul in Ephesus").then((ev) => {
        cy.get(`[data-testid=tl-lane][data-lane=events] [data-testid=tl-mark][data-doc=${ev.id}]`).then(($m) => {
          const r = $m[0].getBoundingClientRect();
          const at = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
          cy.wrap($m).click({ force: true });
          cy.get(eventCard).should("have.attr", "data-event", ev.id);
          cy.document().then((doc) => {
            const el = doc.elementFromPoint(at.x, at.y) ?? doc.body;
            cy.wrap(el).trigger("click", { detail: 2, clientX: at.x, clientY: at.y, force: true });
            cy.wrap(el).trigger("dblclick", { detail: 2, clientX: at.x, clientY: at.y, force: true });
          });
          cy.hubTitle("Paul in Ephesus");
          cy.get("[data-testid=new-doc-form]").should("not.exist");
        });
      });
      eventCount().should("equal", before);
    });
  });

  it("rings a mark and a Cluster that hold the keyboard focus", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.docByTitle("David").then((david) => {
      const shown = ($el: JQuery<HTMLElement>) => {
        const ring = $el.find("[data-testid=tl-focus-ring]")[0];
        expect(ring, "a focus ring").to.exist;
        expect(getComputedStyle(ring).display).not.to.equal("none");
      };
      const hidden = ($el: JQuery<HTMLElement>) =>
        expect(getComputedStyle($el.find("[data-testid=tl-focus-ring]")[0]).display).to.equal("none");
      cy.get(`${laneOf(david.id)} [data-testid=tl-mark][data-doc=${david.id}]`).first().as("mark").should(hidden);
      cy.get("@mark").focus().should("have.focus").and(shown);
      cy.get("[data-testid=tl-lane][data-lane=events] [data-testid=tl-cluster]").first().focus().should(shown);
      cy.get("@mark").should(hidden);
    });
  });

  it("keeps the keyboard focus on the first member when Enter zooms a Cluster apart", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.get("[data-testid=tl-lane][data-lane=events] [data-testid=tl-cluster]")
      .first()
      .then(($c) => {
        const first = $c.attr("data-mark");
        expect(first, "the Cluster's first member").to.be.a("string");
        cy.get(plot).then(($svg) => {
          const before = view($svg);
          cy.wrap($c).focus().type("{enter}");
          cy.get(plot).should(($z) => expect(view($z).span).to.be.lessThan(before.span));
        });
        cy.focused()
          .should("match", "[data-testid=tl-lane][data-lane=events] :is([data-testid=tl-mark], [data-testid=tl-cluster])")
          .and("have.attr", "data-mark", first);
      });
  });

  it("closes the pick when its document is deleted", () => {
    cy.bridge<{ summary: { id: string } }>("create_document", {
      docType: "character",
      title: "Cy Picked",
      fields: { born: "1000 BCE" },
    }).then(({ summary: doc }) => {
      // The bridge's writes do not reach the open page: reload it.
      cy.openApp();
      cy.get("[data-testid=nav-timeline]").click();
      pickByName(doc.id);
      cy.openDoc("Cy Picked");
      cy.get("button[aria-label=Delete]").click();
      cy.get("[data-testid=confirm-delete]").click();
      // Deleting goes Back, to the Timeline it was opened from.
      cy.get("h1").should("contain", "Timeline");
      cy.get(subjects()).should("exist");
      cy.get(pickLane).should("not.exist");
    });
  });

  // The picked Lane's actions (spec #444, #449). David: born c. 1107 BCE, died 1037 BCE.
  it("opens the picked Subject's Hub and zooms to its years from its Lane", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.docByTitle("David").then((david) => {
      pickByName(david.id);
      cy.get(plot).then(($svg) => {
        const before = view($svg);
        cy.get("[data-testid=tl-pick-zoom]").click();
        cy.get(plot).should(($z) => {
          const after = view($z);
          expect(after.span, "zoomed in").to.be.lessThan(before.span);
          // His years, born to died, with some to spare.
          expect(after.from, "from").to.be.lessThan(-1106);
          expect(after.to, "to").to.be.greaterThan(-1036);
          expect(after.span, "not much more than his years").to.be.lessThan(120);
        });
      });
      // The zoom leaves the pick and the button where they were.
      cy.get(pickLane).should("have.attr", "data-lane", david.id);
      cy.get("[data-testid=tl-pick-zoom]").should("have.focus");
      cy.get("[data-testid=tl-pick-hub]").click();
      cy.hubTitle("David");
      // The pick waits on the Timeline.
      cy.get("[data-testid=nav-timeline]").click();
      cy.get(pickLane).should("have.attr", "data-lane", david.id);
    });
  });

  it("hides the picked Subject from its Lane, closes the pick, and lists it in Filter", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.docByTitle("David").then((david) => {
      pickByName(david.id);
      cy.get("[data-testid=tl-pick-hide]").should("have.attr", "aria-label", "Hide David").click();
      cy.get(pickLane).should("not.exist");
      cy.get(laneOf(david.id)).should("not.exist");
      cy.get("[data-testid=tl-pick-band]").should("not.exist");
      // The button went with the pick: the focus goes to the Timeline.
      cy.get("[data-testid=timeline]").should("have.focus");
      cy.get("[data-testid=tl-active-hidden-open]").click();
      cy.get(`[data-testid=tl-hidden-lane][data-id=${david.id}]`).should("exist");
      // Shown back from there.
      cy.get(`[data-testid=tl-hidden-lane][data-id=${david.id}] [data-testid=tl-hidden-show]`).click();
      cy.get(laneOf(david.id)).should("exist");
    });
  });

  it("picks a Subject's mark or name from the keyboard, its title and Date read out", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.docByTitle("David").then((david) => {
      cy.get(`${laneOf(david.id)} [data-testid=tl-mark][data-doc=${david.id}]`)
        .first()
        .should("have.attr", "tabindex", "0")
        .and("have.attr", "role", "button")
        .and("have.attr", "aria-label")
        .and("match", /^David, .*1107 BCE/);
      cy.get(`${laneOf(david.id)} [data-testid=tl-mark][data-doc=${david.id}]`).first().focus().type("{enter}");
      cy.get(pickLane).should("have.attr", "data-lane", david.id);
      // The focus goes to what Enter opened: the picked Lane, its actions next.
      cy.get(pickLane).should("have.focus");
      pressEscape();
      cy.get(pickLane).should("not.exist");
      // The mark reads out his title and all his own Dates; his name on the
      // row is no second stop (spec #384), a click on it picks him too.
      cy.get(ownMark(david.id))
        .should("have.attr", "aria-label")
        .and("match", /^David, .*1107 BCE.*1037 BCE/);
      cy.get(`${laneOf(david.id)} [data-testid=tl-subject-name]`).should("not.have.attr", "tabindex");
      pickByName(david.id);
      // Nothing was written: his Dates are as the file has them.
      cy.bridge<unknown>("get_document", { id: david.id }).then((d) => {
        expect(JSON.stringify(d)).to.contain("c. 1107 BCE").and.to.contain("1037 BCE");
      });
    });
  });

  it("lists a Cluster of identical Dates in the picked Lane instead of zooming, and a Subject chosen there is picked", () => {
    cy.bridge<{ summary: { id: string } }>("create_document", {
      docType: "character",
      title: "Cy Twin",
      fields: { born: "1000 BCE", anointed: "1000 BCE" },
    }).then(({ summary: doc }) => {
      cy.openApp();
      cy.get("[data-testid=nav-timeline]").click();
      // Its row and its Lane, picked, have both Dates as one Cluster.
      cy.get(`${laneOf(doc.id)} [data-testid=tl-cluster]`).should("have.attr", "data-count", "2");
      pickByName(doc.id);
      cy.get(plot).then(($svg) => {
        const before = view($svg);
        cy.get(`${pickLane} [data-testid=tl-pick-cluster]`).should("have.attr", "data-count", "2").click({ force: true });
        cy.get("[data-testid=tl-cluster-card]").should("be.visible");
        // No zoom: none would split it.
        cy.get(plot).should(($z) => expect(view($z).span).to.equal(before.span));
      });
      cy.get(`[data-testid=tl-cluster-item][data-doc=${doc.id}]`).first().click();
      cy.get("[data-testid=tl-cluster-card]").should("not.exist");
      cy.get(pickLane).should("have.attr", "data-lane", doc.id).and("have.focus");
      cy.get("h1").should("contain", "Timeline");
      // From the keyboard too: Enter on the Cluster opens the list, its first entry focused.
      cy.get(`${pickLane} [data-testid=tl-pick-cluster]`)
        .should("have.attr", "tabindex", "0")
        .focus()
        .type("{enter}");
      cy.get("[data-testid=tl-cluster-item]").first().should("have.focus");
      // Escape closes the list, the focus back on the Cluster.
      cy.focused().type("{esc}");
      cy.get("[data-testid=tl-cluster-card]").should("not.exist");
      cy.get(`${pickLane} [data-testid=tl-pick-cluster]`).should("have.focus");
    });
  });

  it("gathers crowded Dates into a Cluster that opens and zooms apart", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.get("[data-testid=tl-lane][data-lane=events] [data-testid=tl-cluster]")
      .first()
      .as("cluster");
    cy.get("@cluster").should("have.attr", "data-count");
    // Hovering lists the members; choosing an Event there picks it.
    cy.get("@cluster").trigger("pointerover", { force: true });
    cy.get("[data-testid=tl-cluster-card]").should("be.visible");
    cy.get("[data-testid=tl-cluster-item]")
      .first()
      .invoke("attr", "data-doc")
      .then((id) => {
        cy.get("[data-testid=tl-cluster-item]").first().click();
        cy.get("[data-testid=tl-cluster-card]").should("not.exist");
        cy.get(eventCard).should("have.attr", "data-event", id).and("have.focus");
        cy.get("h1").should("contain", "Timeline");
        pressEscape();
        cy.get(eventCard).should("not.exist");
      });
    // Clicking a Cluster zooms to its own extent, which splits it.
    cy.get("[data-testid=timeline] > svg").then(($svg) => {
      const span = Number($svg.attr("data-to")) - Number($svg.attr("data-from"));
      cy.get("[data-testid=tl-lane][data-lane=events] [data-testid=tl-cluster]")
        .first()
        .click({ force: true });
      cy.get("[data-testid=timeline] > svg").should(($z) => {
        expect(
          Number($z.attr("data-to")) - Number($z.attr("data-from")),
        ).to.be.lessThan(span);
      });
    });
  });

  // Picking an Event (CONTEXT.md, Pick; spec #445). In the demo Vault,
  // Abraham crosses the Euphrates c. 1943 BCE, an Event naming him alone, so
  // it sits on his Lane (ADR 0028). Terah (2148 – 1943 BCE), Abraham
  // (2018 – 1843 BCE), Sarah (2008 – 1881 BCE) and Job (2000? – c. 1800 BCE)
  // were alive then; Hagar has a birth Date alone and is not counted.
  const euphrates = "Abraham crosses the Euphrates";
  /**
   * Narrow to `title`, so its mark is drawn alone, and click it on the Events
   * Lane, or on the Lane of the Subject `lane` once picked (a row shows only
   * its Subject's bar), where it shares a Cluster with one of its own Dates.
   */
  const clickEvent = (title: string, lane = "events") =>
    cy.docByTitle(title).then((ev) => {
      cy.showOnlyMatches(title);
      if (lane === "events")
        cy.get(`${eventsLane} [data-testid=tl-mark][data-doc=${ev.id}]`).click({ force: true });
      else {
        pickByName(lane);
        pickClusteredEvent(ev.id);
      }
      return cy.get(eventCard).should("have.attr", "data-event", ev.id).then(() => ev);
    });

  it("picks an Event with a click: its card with its Date, Characters and who was alive then, its moment through every Lane", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.docByTitle("Abraham").then((abraham) =>
      cy.docByTitle("Terah").then((terah) =>
        cy.docByTitle("Sarah").then((sarah) =>
          cy.docByTitle("Job").then((job) =>
            cy.docByTitle("Hagar").then((hagar) =>
              clickEvent(euphrates, abraham.id).then((ev) => {
                // No Hub opens.
                cy.get("h1").should("contain", "Timeline");
                cy.get(eventCard).should("have.attr", "aria-label", `Picked Event: ${euphrates}`);
                cy.get("[data-testid=tl-event-title]").should("have.text", euphrates);
                cy.get("[data-testid=tl-event-date]").should("have.text", "c. 1943 BCE");
                cy.get("[data-testid=tl-event-characters]").should("contain", "Abraham");
                // It names no Place: that row is left out.
                cy.get("[data-testid=tl-event-places]").should("not.exist");
                // Who was alive, eldest first, though the search leaves their Lanes out;
                // every Date used is year-only or approximate, so every age is about.
                cy.get("[data-testid=tl-event-alive-item]").then(($items) => {
                  expect([...$items].map((el) => el.getAttribute("data-doc"))).to.deep.equal([
                    terah.id,
                    abraham.id,
                    sarah.id,
                    job.id,
                  ]);
                  expect([...$items].map((el) => el.getAttribute("data-age"))).to.deep.equal([
                    "205",
                    "75",
                    "65",
                    "57",
                  ]);
                });
                cy.get(`[data-testid=tl-event-alive-item][data-doc=${abraham.id}]`)
                  .should("have.attr", "data-about", "true")
                  .and("have.text", "Abraham (about 75)");
                cy.get(`[data-testid=tl-event-alive-item][data-doc=${hagar.id}]`).should("not.exist");
                cy.get("[data-testid=tl-event-alive-all]").should("not.exist");
                // Its moment, through the header, Abraham's Lane kept open
                // above its card, and the rows below.
                cy.get("[data-testid=tl-pick-moment]")
                  .should("have.length", 3)
                  .each(($m) => expect($m.attr("data-doc")).to.equal(ev.id));
                // A pick is no filter: the search is as it was.
                cy.get("[data-testid=tl-filter-row]").should("have.attr", "data-active", "1");
                // Open Hub opens it; the pick waits on the Timeline.
                cy.get("[data-testid=tl-event-hub]").click();
                cy.hubTitle(euphrates);
                cy.get("[data-testid=nav-timeline]").click();
                cy.get(eventCard).should("have.attr", "data-event", ev.id);
              }),
            ),
          ),
        ),
      ),
    );
  });

  it("leaves out an Event's empty rows, and says so when no one was alive then", () => {
    cy.get("[data-testid=nav-timeline]").click();
    // Moses died the year of the Entry, 1473 BCE: a year-only Date holds it.
    cy.docByTitle("Moses").then((moses) => {
      clickEvent("Entry into the Promised Land");
      cy.get("[data-testid=tl-event-places]").should("not.exist");
      cy.get("[data-testid=tl-event-characters]").should("not.exist");
      cy.get("[data-testid=tl-event-alive-item]")
        .should("have.length", 1)
        .and("have.attr", "data-doc", moses.id)
        .and("have.text", "Moses (about 120)");
    });
    cy.get("[data-testid=tl-event-close]").click();
    cy.clearTimelineFilters();
    // 537 BCE: Jeremiah died c. 580 BCE, and no one else with both Dates lived then.
    clickEvent("Return from exile");
    cy.get("[data-testid=tl-event-places]").should("contain", "Jerusalem");
    cy.get("[data-testid=tl-event-characters]").should("not.exist");
    cy.get("[data-testid=tl-event-alive-item]").should("not.exist");
    cy.get("[data-testid=tl-event-alive-none]").should("be.visible");
  });

  it("closes the Event's card with its close button or Escape; picked on a Subject's Lane, that Lane stays", () => {
    cy.get("[data-testid=nav-timeline]").click();
    clickEvent("Return from exile");
    cy.get("[data-testid=tl-event-close]")
      .should("have.attr", "aria-label", "Close Return from exile")
      .click();
    cy.get(eventCard).should("not.exist");
    cy.get("[data-testid=tl-pick-moment]").should("not.exist");
    cy.get("[data-testid=timeline]").should("have.focus");
    cy.clearTimelineFilters();
    cy.docByTitle("Abraham").then((abraham) =>
      cy.docByTitle(euphrates).then((ev) => {
        pickByName(abraham.id);
        // On his Lane it shares its year with his Crossed Euphrates Date:
        // chosen from their Cluster's list.
        cy.get("[data-testid=tl-pick-zoom]").click();
        pickClusteredEvent(ev.id);
        // His Lane stays open above the card, his years still banded; the
        // moment runs through it too.
        cy.get(pickLane).should("have.attr", "data-lane", abraham.id);
        cy.get("[data-testid=tl-pick-band]").should("exist");
        cy.get("[data-testid=tl-pick-moment]").should("have.length", 3);
        // Escape closes the card first, the focus on his Lane; then his Lane.
        cy.get(eventCard).should("have.focus");
        pressEscape();
        cy.get(eventCard).should("not.exist");
        cy.get(pickLane).should("have.attr", "data-lane", abraham.id).and("have.focus");
        pressEscape();
        cy.get(pickLane).should("not.exist");
        cy.get("[data-testid=timeline]").should("have.focus");
        // An Event not on the picked Lane closes that Lane. It is a thousand
        // years past his: Fit all brings it back on screen first.
        pickByName(abraham.id);
        cy.get("[data-testid=tl-fit]").click();
        cy.get(pickLane).should("have.attr", "data-lane", abraham.id);
        clickEvent("Return from exile");
        cy.get(pickLane).should("not.exist");
      }),
    );
  });

  it("picks an Event from the keyboard, its title and Date read out", () => {
    cy.get("[data-testid=nav-timeline]").click();
    cy.showOnlyMatches("Return from exile");
    cy.docByTitle("Return from exile").then((ev) => {
      cy.get(`[data-testid=tl-lane][data-lane=events] [data-testid=tl-mark][data-doc=${ev.id}]`)
        .should("have.attr", "tabindex", "0")
        .and("have.attr", "role", "button")
        .and("have.attr", "aria-label", "Return from exile, 537 BCE")
        .focus()
        .type("{enter}");
      // The focus goes to what Enter opened: the card, its actions next.
      cy.get(eventCard).should("have.attr", "data-event", ev.id).and("have.focus");
      pressEscape();
      cy.get(eventCard).should("not.exist");
      cy.get("[data-testid=timeline]").should("have.focus");
    });
  });

  it("cuts a long list of who was alive, and shows it all on request", () => {
    // Eleven alive in 850 BCE: these ten, and Elisha (c. 950 – c. 845 BCE).
    for (let i = 1; i <= 10; i++)
      cy.bridge("create_document", {
        docType: "character",
        title: `Cy Alive ${String(i).padStart(2, "0")}`,
        fields: { born: "900 BCE", died: "800 BCE" },
      });
    cy.bridge("create_document", { docType: "event", title: "Cy Moment", fields: { start: "850 BCE" } });
    cy.openApp();
    cy.get("[data-testid=nav-timeline]").click();
    clickEvent("Cy Moment");
    cy.get("[data-testid=tl-event-alive-item]").should("have.length", 8);
    cy.get("[data-testid=tl-event-alive-all]").should("have.text", "Show all 11").click();
    cy.get("[data-testid=tl-event-alive-item]").should("have.length", 11);
    cy.get("[data-testid=tl-event-alive-all]").should("not.exist");
    // The button went as it showed them: the focus is on the first it showed.
    cy.get("[data-testid=tl-event-alive-item]").eq(8).should("have.focus");
    // Elisha first, the eldest; born and died the same years, the rest come in title order, at fifty.
    cy.get("[data-testid=tl-event-alive-item]")
      .eq(8)
      .should("have.text", "Cy Alive 08 (about 50)");
  });

  it("steps to the Event before and after by Date, those on one Date by title, through the Events Lane as filtered", () => {
    // Two on one Date, one later; the search narrows the Events Lane to them.
    cy.bridge("create_document", { docType: "event", title: "Cy Step 2", fields: { start: "900 BCE" } });
    cy.bridge("create_document", { docType: "event", title: "Cy Step 1", fields: { start: "900 BCE" } });
    cy.bridge("create_document", { docType: "event", title: "Cy Step 3", fields: { start: "300 BCE" } });
    cy.openApp();
    cy.get("[data-testid=nav-timeline]").click();
    cy.docByTitle("Cy Step 1").then((one) =>
      cy.docByTitle("Cy Step 2").then((two) =>
        cy.docByTitle("Cy Step 3").then((three) => {
          cy.showOnlyMatches("Cy Step");
          cy.get(`[data-testid=tl-lane][data-lane=events] [data-testid=tl-mark][data-doc=${three.id}]`).click({
            force: true,
          });
          cy.get(eventCard).should("have.attr", "data-event", three.id);
          // The last one: Next is disabled.
          cy.get("[data-testid=tl-event-next]").should("be.disabled");
          cy.get("[data-testid=tl-event-previous]").should("have.attr", "title", "Cy Step 2").click();
          cy.get(eventCard).should("have.attr", "data-event", two.id);
          cy.get("[data-testid=tl-event-previous]").should("have.focus").click();
          cy.get(eventCard).should("have.attr", "data-event", one.id);
          // The first: Previous is disabled, and the focus goes on to Next, never to the page.
          cy.get("[data-testid=tl-event-previous]").should("be.disabled");
          cy.get("[data-testid=tl-event-next]").should("have.focus");
          // The view moved to it: 900 BCE is the astronomical -899.
          cy.get(plot).should(($svg) => {
            const v = view($svg);
            expect(v.from).to.be.below(-899);
            expect(v.to).to.be.above(-899);
          });
          // A pick is no filter: the search is as it was.
          cy.get("[data-testid=tl-filter-row]").should("have.attr", "data-active", "1");
          cy.get("[data-testid=tl-event-next]").click();
          cy.get(eventCard).should("have.attr", "data-event", two.id);
          cy.get("[data-testid=tl-event-next]").click();
          cy.get(eventCard).should("have.attr", "data-event", three.id);
          cy.get("[data-testid=tl-event-next]").should("be.disabled");
          cy.get("[data-testid=tl-event-previous]").should("have.focus");
        }),
      ),
    );
  });

  it("steps through the picked Subject's Events only, its Lane kept open", () => {
    // Abraham crosses the Euphrates c. 1943 BCE; this one names him too, and
    // the other, between them, does not.
    cy.bridge("create_document", {
      docType: "event",
      title: "Cy Abraham Event",
      fields: { start: "1900 BCE", characters: ["[[Abraham]]"] },
    });
    cy.bridge("create_document", { docType: "event", title: "Cy Between", fields: { start: "1920 BCE" } });
    cy.openApp();
    cy.get("[data-testid=nav-timeline]").click();
    cy.docByTitle("Abraham").then((abraham) =>
      cy.docByTitle(euphrates).then((ev) =>
        cy.docByTitle("Cy Abraham Event").then((later) => {
          pickByName(abraham.id);
          cy.get("[data-testid=tl-pick-zoom]").click();
          pickClusteredEvent(ev.id);
          cy.get("[data-testid=tl-event-previous]").should("be.disabled");
          cy.get("[data-testid=tl-event-next]").click();
          // Over Cy Between, to his next Event; his Lane stays open.
          cy.get(eventCard).should("have.attr", "data-event", later.id);
          cy.get(pickLane).should("have.attr", "data-lane", abraham.id);
          cy.get("[data-testid=tl-event-next]").should("be.disabled");
          cy.get("[data-testid=tl-event-previous]").should("have.focus").click();
          cy.get(eventCard).should("have.attr", "data-event", ev.id);
          // Closing the card goes back to his Lane.
          cy.get("[data-testid=tl-event-close]").click();
          cy.get(pickLane).should("have.attr", "data-lane", abraham.id);
        }),
      ),
    );
  });

  it("closes the Event's card when the Event is deleted", () => {
    cy.bridge("create_document", { docType: "event", title: "Cy Picked Event", fields: { start: "1000 BCE" } });
    cy.openApp();
    cy.get("[data-testid=nav-timeline]").click();
    clickEvent("Cy Picked Event");
    cy.get("[data-testid=tl-event-hub]").click();
    cy.hubTitle("Cy Picked Event");
    cy.get("button[aria-label=Delete]").click();
    cy.get("[data-testid=confirm-delete]").click();
    cy.get("h1").should("contain", "Timeline");
    cy.get(eventCard).should("not.exist");
    cy.get("[data-testid=tl-pick-moment]").should("not.exist");
  });
});
