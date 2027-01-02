// The Timeline's packed rows (spec #384, ADR 0031): the dated Subjects share
// rows in sections by kind, each named on its row, with no margin of names;
// Hide is in the picked Lane, and the filter row lists what is hidden.
import {
  dragStrip,
  eventCard,
  eventsLane,
  laneOf,
  ownMark,
  pickByName,
  pickLane,
  PLOT_LEFT,
  plot,
  pressEscape,
  stripWindow,
  subjects,
} from "../support/timeline";

const KINDS = ["character", "place", "journey", "concept", "translation", "artifact"];

/** The rows shown, each as the ids of every Subject it holds, drawn or off screen. */
const rowsShown = () =>
  cy
    .get("[data-testid=tl-row]")
    .then(($rows) => [...$rows].map((r) => r.getAttribute("data-subjects")).sort());

/** One section, by kind, and its title. */
const section = (kind: string) => `[data-testid=tl-section][data-kind=${kind}]`;
const titleOf = (kind: string) => `${section(kind)} [data-testid=tl-section-title]`;

describe("Timeline rows", () => {
  beforeEach(() => {
    cy.openApp();
    cy.get("[data-testid=nav-timeline]").click();
    cy.get(subjects()).should("have.length.greaterThan", 1);
  });
  // The folded sections are a Device setting, which outlives a test.
  afterEach(() => {
    cy.bridge("set_timeline_folded_sections", { kinds: [] });
  });

  it("draws the Subjects in packed rows, in titled sections by kind, every one named", () => {
    cy.get("[data-testid=tl-section]").then(($s) => {
      const kinds = [...$s].map((s) => s.getAttribute("data-kind"));
      // In kind order, each once: a kind with nothing to show has none.
      expect(kinds, "sections in kind order").to.deep.equal(
        KINDS.filter((k) => kinds.includes(k)),
      );
      expect(kinds).to.include("character");
    });
    cy.get(
      "[data-testid=tl-section][data-kind=character] [data-testid=tl-section-title]",
    ).should("have.text", "People");
    // The names' margin is gone: no hide button beside a name.
    cy.get("[data-testid=tl-lane-hide]").should("not.exist");
    cy.get("[data-testid=tl-subject]").each(($s) => {
      expect(
        $s.find("[data-testid=tl-subject-name]").text().trim(),
        "named",
      ).not.to.equal("");
      // Its own bar or point; a Character known only by Events has none.
      expect($s.find("[data-testid=tl-mark][data-own=true]"), "at most one own mark").to.have.length.at.most(1);
      expect($s.find("[data-testid=tl-mark], [data-testid=tl-cluster]"), "a mark at least").to.have.length.at.least(1);
      // A screen reader hears the mark, which names it; not the name twice.
      expect($s.find("[data-testid=tl-subject-name]").attr("aria-hidden"), "name hidden from screen readers").to.equal("true");
    });
    // Some row is shared, and no two Subjects in a row overlap, bars or names.
    cy.get("[data-testid=tl-section]").then(($sections) => {
      // A row's Subjects, by its number in its section.
      const shared = [...$sections].flatMap((sec) =>
        [...sec.querySelectorAll("[data-testid=tl-row]")]
          .map((r) => [...sec.querySelectorAll(`[data-testid=tl-subject][data-row="${r.getAttribute("data-row")}"]`)])
          .filter((subjects) => subjects.length > 1),
      );
      expect(
        shared.length,
        "rows shared by several Subjects",
      ).to.be.greaterThan(0);
      for (const r of shared) {
        const boxes = r
          .map((s) => s.getBoundingClientRect())
          .sort((a, b) => a.left - b.left);
        for (let i = 1; i < boxes.length; i++)
          expect(boxes[i].left, "apart in their row").to.be.gte(
            boxes[i - 1].right,
          );
      }
    });
  });

  it("keeps every row while moving through the years: arrow keys, a drag, the Overview strip", () => {
    cy.get("[data-testid=tl-zoom-in]").click().click();
    cy.get("[data-testid=tl-display]").click();
    cy.get("[data-testid=tl-in-view]").uncheck();
    cy.get("body").type("{esc}");
    /** Move the view with `act`, then find it moved and every row as before. */
    const movesNoRow = (act: () => void) =>
      cy.get(plot).then(($svg) => {
        const from = $svg.attr("data-from");
        rowsShown().then((before) => {
          act();
          cy.get(plot).should("not.have.attr", "data-from", from);
          rowsShown().should("deep.equal", before);
        });
      });
    movesNoRow(() => cy.get("[data-testid=timeline]").focus().type("{rightarrow}{rightarrow}"));
    movesNoRow(() =>
      cy.get(plot).then(($p) => {
        const r = $p[0].getBoundingClientRect();
        const [x, y] = [r.left + r.width / 2, r.top + 10];
        cy.get(plot)
          .trigger("pointerdown", { pointerId: 1, pointerType: "mouse", button: 0, clientX: x, clientY: y })
          .trigger("pointermove", { pointerId: 1, pointerType: "mouse", clientX: x - 60, clientY: y })
          .trigger("pointermove", { pointerId: 1, pointerType: "mouse", clientX: x - 120, clientY: y })
          .trigger("pointerup", { pointerId: 1, pointerType: "mouse", clientX: x - 120, clientY: y });
      }),
    );
    movesNoRow(() =>
      stripWindow().then((w) => dragStrip(w.left + w.width / 2, 40)),
    );
  });

  it("keeps every row while an Overview strip edge is dragged, and packs them again once let go", () => {
    cy.get("[data-testid=tl-display]").click();
    cy.get("[data-testid=tl-in-view]").uncheck();
    cy.get("body").type("{esc}");
    rowsShown().then((before) => {
      cy.get("[data-testid=tl-strip-to]").then(($g) => {
        const g = $g[0].getBoundingClientRect();
        const [x, y] = [g.left + 1, g.top + 4];
        const at = (dx: number) => ({ pointerId: 1, pointerType: "mouse", clientX: x + dx, clientY: y });
        cy.get(plot).then(($p) => {
          const from = $p.attr("data-to");
          cy.get("[data-testid=tl-strip]")
            .trigger("pointerdown", { ...at(0), button: 0 })
            .trigger("pointermove", at(-200))
            .trigger("pointermove", at(-400));
          cy.get(plot).should("not.have.attr", "data-to", from);
          rowsShown().should("deep.equal", before);
          cy.get("[data-testid=tl-strip]").trigger("pointerup", at(-400));
          cy.get("[data-testid=tl-row]").should(($rows) =>
            expect([...$rows].map((r) => r.getAttribute("data-subjects")).sort()).not.to.deep.equal(before),
          );
        });
      });
    });
  });

  it("keeps every row while a wheel zoom goes on, and packs them again once it settles", () => {
    cy.get("[data-testid=tl-display]").click();
    cy.get("[data-testid=tl-in-view]").uncheck();
    cy.get("body").type("{esc}");
    cy.get(plot).then(($svg) => {
      const from = $svg.attr("data-from");
      rowsShown().then((before) => {
        // One burst of Ctrl + wheel, each event well within the burst's gap
        // of the one before: a zoom still going on.
        for (let i = 0; i < 6; i++)
          cy.get("[data-testid=timeline]")
            .then(($t) => {
              const r = $t[0].getBoundingClientRect();
              $t[0].dispatchEvent(
                new WheelEvent("wheel", {
                  ctrlKey: true,
                  deltaY: -120,
                  clientX: r.left + r.width / 2,
                  clientY: r.top + 120,
                  bubbles: true,
                  cancelable: true,
                }),
              );
            })
            .wait(20);
        // Zoomed in, and still the rows of before.
        cy.get(plot).should(($p) => {
          expect($p.attr("data-from")).not.to.equal(from);
          const now = [...$p[0].ownerDocument.querySelectorAll("[data-testid=tl-row]")]
            .map((r) => r.getAttribute("data-subjects"))
            .sort();
          expect(now, "no row changed during the zoom").to.deep.equal(before);
        });
        // Settled: packed again at the new zoom.
        cy.get("[data-testid=tl-row]").should(($rows) =>
          expect([...$rows].map((r) => r.getAttribute("data-subjects")).sort()).not.to.deep.equal(before),
        );
      });
    });
  });

  it("keeps the rows held when a pinch starts within a wheel zoom's burst, until the pinch ends", () => {
    cy.get("[data-testid=tl-display]").click();
    cy.get("[data-testid=tl-in-view]").uncheck();
    cy.get("body").type("{esc}");
    rowsShown().then((before) => {
      cy.get("[data-testid=timeline]").then(($t) => {
        const el = $t[0];
        const r = el.getBoundingClientRect();
        for (let i = 0; i < 3; i++)
          el.dispatchEvent(
            new WheelEvent("wheel", {
              ctrlKey: true,
              deltaY: -120,
              clientX: r.left + r.width / 2,
              clientY: r.top + 120,
              bubbles: true,
              cancelable: true,
            }),
          );
        // A trackpad pinch (Safari's gesture events) begins before the burst settles.
        el.dispatchEvent(new Event("gesturestart", { bubbles: true, cancelable: true }));
      });
      // Well past the wheel's settle time: the pinch still goes on, so no repack.
      cy.wait(600);
      rowsShown().should("deep.equal", before);
      cy.get("[data-testid=timeline]").then(($t) =>
        $t[0].dispatchEvent(new Event("gestureend", { bubbles: true, cancelable: true })),
      );
      cy.get("[data-testid=tl-row]").should(($rows) =>
        expect([...$rows].map((r) => r.getAttribute("data-subjects")).sort()).not.to.deep.equal(before),
      );
    });
  });

  it("slides a Subject to its new row once a zoom ends, and moves it at once under reduced motion", () => {
    const tops = () =>
      cy.get("[data-testid=tl-subject]").then(($s) =>
        Object.fromEntries([...$s].map((el) => [el.getAttribute("data-subject"), el.getAttribute("data-top")])),
      );
    /** The Subjects a repack moved to another row: there is one, and each is checked. */
    const moved = (before: Record<string, string | null>, check: (st: CSSStyleDeclaration) => void) =>
      cy.get("[data-testid=tl-subject]").should(($s) => {
        const m = [...$s].filter((el) => {
          const was = before[el.getAttribute("data-subject")!];
          return was != null && was !== el.getAttribute("data-top");
        });
        expect(m.length, "a Subject changed rows").to.be.greaterThan(0);
        for (const el of m) check(getComputedStyle(el));
      });
    tops().then((before) => {
      cy.get("[data-testid=tl-zoom-in]").click().click();
      moved(before, (st) => {
        expect(st.transitionProperty).to.contain("transform");
        expect(parseFloat(st.transitionDuration), "it slides").to.be.greaterThan(0);
      });
    });
    cy.wrap(
      Cypress.automation("remote:debugger:protocol", {
        command: "Emulation.setEmulatedMedia",
        params: { features: [{ name: "prefers-reduced-motion", value: "reduce" }] },
      }),
    );
    tops().then((before) => {
      cy.get("[data-testid=tl-zoom-out]").click().click();
      moved(before, (st) => {
        const none = st.transitionProperty === "none" || parseFloat(st.transitionDuration) === 0;
        expect(none, "it moves at once").to.equal(true);
      });
    });
    cy.wrap(
      Cypress.automation("remote:debugger:protocol", {
        command: "Emulation.setEmulatedMedia",
        params: { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] },
      }),
    );
  });

  it("keeps each Subject's element in place in the page when a zoom repacks the rows, so it can slide", () => {
    cy.get("[data-testid=tl-display]").click();
    cy.get("[data-testid=tl-in-view]").uncheck();
    cy.get("body").type("{esc}");
    /** Each section's Subjects in page order, and their tops. */
    const order = () =>
      cy.get("[data-testid=tl-subject]").then(($s) => ({
        ids: [...$s].map((el) => el.getAttribute("data-subject")!),
        tops: [...$s].map((el) => el.getAttribute("data-top")),
      }));
    order().then((before) => {
      cy.get("[data-testid=tl-zoom-in]").click().click();
      cy.get("[data-testid=tl-subject]").should(($s) => {
        const ids = [...$s].map((el) => el.getAttribute("data-subject")!);
        const tops = [...$s].map((el) => el.getAttribute("data-top"));
        const moved = ids.filter((id, i) => {
          const was = before.ids.indexOf(id);
          return was >= 0 && before.tops[was] !== tops[i];
        });
        expect(moved.length, "a Subject changed rows").to.be.greaterThan(0);
        // Those drawn before and after are in the same order: none was moved
        // in the page, which would skip its slide.
        const kept = new Set(ids);
        expect(ids.filter((id) => before.ids.includes(id)), "page order").to.deep.equal(
          before.ids.filter((id) => kept.has(id)),
        );
      });
    });
  });

  it("draws only the rows in the scrolled viewport, keeps the focused Subject's, and scrolls a picked one into view", () => {
    // A short window, so the rows run on far below it.
    cy.viewport(1400, 420);
    cy.get("[data-testid=tl-display]").click();
    cy.get("[data-testid=tl-in-view]").uncheck();
    cy.get("body").type("{esc}");
    const body = "[data-testid=tl-body-plot]";
    cy.get(body).then(($b) => {
      const all = Number($b.attr("data-rows"));
      cy.get("[data-testid=tl-row]").should("have.length.greaterThan", 0).and("have.length.lessThan", all);
    });
    rowsShown().then((top) => {
      // The first Subject holds the focus while the rows scroll away from it.
      cy.get("[data-testid=tl-subject]").first().then(($first) => {
        const id = $first.attr("data-subject")!;
        const mark = `${laneOf(id)} [data-mark="${$first.find("[data-testid=tl-mark]").first().attr("data-mark")}"]`;
        cy.get(mark).focus();
        cy.get("[data-testid=timeline]").scrollTo("bottom");
        cy.get("[data-testid=tl-row]").should(($rows) => {
          const now = [...$rows].map((r) => r.getAttribute("data-subjects"));
          expect(now.filter((r) => !top.includes(r)), "rows drawn further down").not.to.be.empty;
        });
        cy.get(mark).should("have.focus");
        // Picked from the keyboard, it is scrolled back into view below the header.
        cy.focused().type("{enter}");
        cy.get(laneOf(id)).should("have.attr", "data-picked", "true");
        cy.get("[data-testid=timeline]").then(($t) => {
          cy.get("[data-testid=tl-head]").then(($head) => {
            cy.get(mark).should(($m) => {
              const r = $m[0].getBoundingClientRect();
              expect(r.top, "below the pinned header").to.be.gte($head[0].getBoundingClientRect().bottom - 1);
              expect(r.bottom, "above the window's bottom").to.be.lte($t[0].getBoundingClientRect().bottom + 1);
            });
          });
        });
      });
    });
  });

  it("moves Tab and Shift+Tab between Subject marks row by row over every row, drawing each before focusing it", () => {
    // Sixty more Characters alive at once, each on a row of its own, in a
    // short window: most rows are not drawn.
    for (let i = 0; i < 60; i++)
      cy.bridge("create_document", {
        docType: "character",
        title: `Cy Tab ${i}`,
        fields: { born: `${1400 + 2 * i} BCE`, died: `${900 - 2 * i} BCE` },
      });
    cy.openApp();
    cy.get("[data-testid=nav-timeline]").click();
    cy.viewport(1400, 420);
    cy.get("[data-testid=tl-display]").click();
    cy.get("[data-testid=tl-in-view]").uncheck();
    cy.get("body").type("{esc}");
    // Every Date on screen: the opening view stops about 100 CE (#680), and a
    // mark off screen takes no stop.
    cy.get("[data-testid=tl-fit]").click();
    const body = "[data-testid=tl-body-plot]";
    cy.get(body).should(($b) => expect(Number($b.attr("data-rows"))).to.be.greaterThan(60));
    cy.get(body).then(($b) => {
      const all = Number($b.attr("data-rows"));
      cy.get("[data-testid=tl-row]").its("length").should("be.lessThan", all / 2);
    });
    // A mark's stop is its Subject and its `data-mark`: Tab reaches each mark of a row.
    type Stop = { key: string; id: string; mark: string; section: number; row: number; left: number };
    const markOf = (s: Stop) => `${laneOf(s.id)} [data-mark="${s.mark}"]`;
    // The app's page, where the focus is.
    let doc = document;
    cy.document().then((d) => (doc = d));
    /** The stop holding the focus, or null outside the rows. */
    const stopNow = (): Stop | null => {
      const el = doc.activeElement;
      const sec = el?.closest("[data-testid=tl-section]");
      if (!el || !sec) return null;
      const section = [...doc.querySelectorAll("[data-testid=tl-section]")].indexOf(sec);
      if (el.matches("[data-testid=tl-section-title]"))
        return { key: `#${sec.getAttribute("data-kind")}`, id: "", mark: "", section, row: -1, left: -Infinity };
      const s = el.closest("[data-testid=tl-subject]")!;
      expect(el, "a Subject's mark, or its name").to.match("[data-testid=tl-mark], [data-testid=tl-cluster], [data-testid=tl-subject-name]");
      const [id, mark] = [s.getAttribute("data-subject")!, el.getAttribute("data-mark")!];
      return { key: `${id} ${mark}`, id, mark, section, row: Number(s.getAttribute("data-row")), left: el.getBoundingClientRect().left };
    };
    // Every row and Subject drawn on the way, to check the walk saw them all.
    const rowsSeen = new Set<string>();
    const subjectsSeen = new Set<string>();
    const note = () =>
      doc.querySelectorAll("[data-testid=tl-row]").forEach((r) => {
        rowsSeen.add(`${r.closest("[data-testid=tl-section]")!.getAttribute("data-kind")}:${r.getAttribute("data-row")}`);
        for (const id of r.getAttribute("data-subjects")!.split(" ")) subjectsSeen.add(id);
      });
    const forward: Stop[] = [];
    const tabOn = (): void => {
      cy.press(Cypress.Keyboard.Keys.TAB);
      cy.then(() => {
        note();
        const at = stopNow();
        if (!at) return;
        forward.push(at);
        expect(forward.length, "a walk that ends").to.be.lessThan(500);
        tabOn();
      });
    };
    cy.get("[data-testid=tl-section-title]").first().focus();
    cy.then(() => {
      note();
      forward.push(stopNow()!);
    });
    tabOn();
    cy.get(body).then(($b) => {
      // Past the last Subject, the focus left the rows as usual.
      expect($b[0].contains(doc.activeElement), "out of the rows").to.equal(false);
      const keys = forward.map((s) => s.key);
      expect(new Set(keys).size, "each stop once").to.equal(keys.length);
      expect(rowsSeen.size, "every row drawn on the way").to.equal(Number($b.attr("data-rows")));
      const reached = new Set(forward.filter((s) => s.id).map((s) => s.id));
      expect([...reached].sort(), "every Subject").to.deep.equal([...subjectsSeen].sort());
      // Section by section, row by row, left to right in a row (a point
      // reaches its radius left of its Date, a Cluster's a little more).
      for (let i = 1; i < forward.length; i++) {
        const [a, b] = [forward[i - 1], forward[i]];
        const order = b.section - a.section || b.row - a.row || (b.left >= a.left - 10 ? 1 : -1);
        expect(order, `${a.key} before ${b.key}`).to.be.greaterThan(0);
      }
      // Shift+Tab goes back the same way, from the last Subject to the first title.
      const last = forward.at(-1)!;
      cy.get(markOf(last)).focus();
      const back: string[] = [last.key];
      /** Shift+Tab on the focused element, as a key event; whether the Timeline took it. */
      const shiftTab = (el: Element) => {
        const ev = new (doc.defaultView as Window & typeof globalThis).KeyboardEvent("keydown", {
          key: "Tab",
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        });
        el.dispatchEvent(ev);
        return ev.defaultPrevented;
      };
      const tabBack = (): void => {
        cy.focused().then(($f) => {
          if (!shiftTab($f[0])) return;
          // Its row drawn, then focused.
          cy.focused().should(($n) => expect($n[0], "moved on").not.to.equal($f[0]));
          cy.then(() => {
            const at = stopNow();
            expect(at, "still in the rows").not.to.equal(null);
            back.push(at!.key);
            expect(back.length, "a walk that ends").to.be.lessThan(500);
            tabBack();
          });
        });
      };
      tabBack();
      // At the first stop, the first section's title, Shift+Tab is left to
      // the browser, which leaves the rows.
      cy.then(() => expect(back).to.deep.equal([...keys].reverse()));
      cy.get("[data-testid=tl-section-title]").first().should("have.focus");
      // From the first Subject, back to its section's title.
      const firstMark = forward.find((s) => s.id)!;
      cy.get(markOf(firstMark)).focus();
      cy.focused().then(($f) => expect(shiftTab($f[0]), "back to its section's title").to.equal(true));
      cy.get("[data-testid=tl-section-title]").first().should("have.focus");
    });
  });

  /**
   * Focus the mark of a Subject whose bar ends on screen, then move the years
   * on with the right arrow well past it; `then` gets its id and the plot's box.
   */
  const focusThenMovePast = (then: (id: string, box: DOMRect) => void) => {
    cy.get("[data-testid=tl-zoom-in]").click().click();
    cy.get("[data-testid=tl-body-plot]").then(($svg) => {
      const box = $svg[0].getBoundingClientRect();
      const [left, right] = [box.left + PLOT_LEFT, box.right - 40];
      // Every mark of it on screen, its own bar among them.
      const $s = Cypress.$("[data-testid=tl-subject]").filter((_, el) => {
        const marks = [...el.querySelectorAll("[data-testid=tl-mark], [data-testid=tl-cluster]")];
        return (
          el.querySelector("[data-own=true]") != null &&
          marks.every((m) => m.getBoundingClientRect().left > left && m.getBoundingClientRect().right < right)
        );
      });
      expect($s.length, "a Subject's bar ends on screen").to.be.greaterThan(0);
      const id = $s.first().attr("data-subject")!;
      cy.get(ownMark(id)).focus();
      // Each press moves a tenth of the view: twenty move it two screens on.
      for (let i = 0; i < 20; i++) cy.focused().type("{rightarrow}");
      cy.focused().should("not.match", "body");
      cy.wrap(null).then(() => then(id, box));
    });
  };

  it("keeps the keyboard focus on a Subject's mark moved off screen, its row kept", () => {
    cy.get("[data-testid=tl-display]").click();
    cy.get("[data-testid=tl-in-view]").uncheck();
    cy.get("body").type("{esc}");
    focusThenMovePast((id, box) => {
      cy.get(ownMark(id))
        .should("have.focus")
        .and(($m) => {
          expect($m[0].getBoundingClientRect().right, "off screen, left of the plot").to.be.lte(box.left + PLOT_LEFT);
        });
      // And back: still there, still focused.
      for (let i = 0; i < 20; i++) cy.focused().type("{leftarrow}");
      cy.get(ownMark(id)).should("have.focus");
    });
  });

  it("moves the keyboard focus to the Timeline when Only what's on screen leaves the focused Subject's row out", () => {
    cy.get("[data-testid=tl-display]").click();
    cy.get("[data-testid=tl-in-view]").should("be.checked");
    cy.get("body").type("{esc}");
    focusThenMovePast((id) => {
      // A row-mate still on screen keeps the row, and the mark the focus;
      // on until nothing of its row is left.
      const onUntilGone = (left: number): void => {
        if (Cypress.$(laneOf(id)).length === 0) return;
        expect(left, "its row left out at last").to.be.greaterThan(0);
        cy.get(ownMark(id)).should("have.focus").type("{rightarrow}");
        cy.then(() => onUntilGone(left - 1));
      };
      onUntilGone(60);
      cy.get(laneOf(id)).should("not.exist");
      cy.get("[data-testid=timeline]").should("have.focus");
      // The keys still move the years from there.
      cy.get(plot).then(($p) => {
        const from = $p.attr("data-from");
        cy.focused().type("{leftarrow}");
        cy.get(plot).should("not.have.attr", "data-from", from);
      });
    });
  });

  it("moves the keyboard focus to the Timeline when moving the years leaves the focused section title's section out", () => {
    cy.get("[data-testid=tl-zoom-in]").click().click();
    cy.get("[data-testid=tl-section-title]").last().then(($b) => {
      const el = $b[0];
      cy.wrap(Cypress.$(el)).focus().should("have.focus");
      // On through the years until nothing of its section is on screen.
      const onUntilGone = (left: number): void => {
        if (!el.isConnected) return;
        expect(left, "its section left out at last").to.be.greaterThan(0);
        cy.wrap(Cypress.$(el)).should("have.focus").type("{rightarrow}");
        cy.then(() => onUntilGone(left - 1));
      };
      onUntilGone(80);
      cy.get("[data-testid=timeline]").should("have.focus");
    });
  });

  it("opens no New Event on a press and hold on a Subject's name or an Event's title", () => {
    /** A finger held still past the hold on `el`'s middle. */
    const hold = (el: Element) => {
      const r = el.getBoundingClientRect();
      const at = { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
      const ev = (type: string) =>
        new PointerEvent(type, {
          pointerId: 1,
          pointerType: "touch",
          isPrimary: true,
          ...at,
          button: 0,
          buttons: type === "pointerup" ? 0 : 1,
          bubbles: true,
          cancelable: true,
        });
      el.dispatchEvent(ev("pointerdown"));
      cy.wait(700); // past the 500 ms hold, finger still
      cy.then(() => el.dispatchEvent(ev("pointerup")));
    };
    cy.get("[data-testid=tl-subject-name]").first().then(($n) => hold($n[0]));
    cy.get("[data-testid=new-doc-form]").should("not.exist");
    cy.get("[data-testid=tl-events-title]").first().then(($t) => hold($t[0]));
    cy.get("[data-testid=new-doc-form]").should("not.exist");
  });

  it("leaves out the rows with nothing on screen, moving none, and brings them back when off", () => {
    // Zoomed in, so much of the Vault is off screen; the rows are packed at
    // this zoom whether the cull is on or off.
    cy.get("[data-testid=tl-zoom-in]").click().click().click();
    cy.get("[data-testid=tl-display]").click();
    cy.get("[data-testid=tl-in-view]").should("be.checked");
    rowsShown().then((culled) => {
      cy.get("[data-testid=tl-in-view]").uncheck();
      cy.get("[data-testid=tl-row]").should("have.length.greaterThan", culled.length);
      // What stayed is whole rows of the same packing: no Subject moved.
      rowsShown().then((full) => {
        for (const r of culled) expect(full, "the same row").to.include(r);
      });
      cy.get("[data-testid=tl-in-view]").check();
      rowsShown().should("deep.equal", culled);
    });
  });

  it("keeps the name of a bar begun left of the screen in sight at the edge", () => {
    cy.docByTitle("David").then((david) => {
      pickByName(david.id);
      cy.get("[data-testid=tl-pick-zoom]").click();
      cy.get("[data-testid=tl-zoom-in]").click().click();
      cy.get(`${ownMark(david.id)} rect`).should(($r) => {
        const svg = ($r[0] as unknown as SVGGraphicsElement).ownerSVGElement!.getBoundingClientRect();
        expect(
          $r[0].getBoundingClientRect().left,
          "bar starts left of the plot",
        ).to.be.lessThan(svg.left + PLOT_LEFT);
      });
      cy.get(`${laneOf(david.id)} [data-testid=tl-subject-name]`).should(
        ($n) => {
          const svg = (
            $n[0] as unknown as SVGGraphicsElement
          ).ownerSVGElement!.getBoundingClientRect();
          expect($n[0].getBoundingClientRect().left, "name in sight").to.be.gte(
            svg.left + PLOT_LEFT,
          );
        },
      );
    });
  });

  it("shows the keyboard focus on the pinned name of a Subject whose mark is left of the plot", () => {
    // A single Date and a long name: moving on, its point leaves the plot
    // well before its name does.
    const title = "Cy a long name kept in sight";
    cy.bridge("create_document", { docType: "character", title, fields: { born: "1000 BCE" } });
    cy.docByTitle(title).then(({ id }) => {
      cy.openApp();
      cy.get("[data-testid=nav-timeline]").click();
      cy.get("[data-testid=tl-display]").click();
      cy.get("[data-testid=tl-in-view]").uncheck();
      cy.get("body").type("{esc}");
      const mark = ownMark(id);
      const ring = `${laneOf(id)} [data-testid=tl-name-focus-ring]`;
      const plotLeft = () => Cypress.$(plot).last()[0].getBoundingClientRect().left + PLOT_LEFT;
      // From a real Tab, so the focus is one the browser shows.
      cy.get("[data-testid=tl-section-title]").first().focus();
      cy.press(Cypress.Keyboard.Keys.TAB);
      cy.get(mark).focus();
      cy.get(`${laneOf(id)} [data-testid=tl-focus-ring]`).should("not.have.css", "display", "none");
      // Its mark in sight, the ring around it is enough.
      cy.get(ring).should("not.exist");
      // Zoomed in, so there are years to move on to.
      cy.focused().type("++");
      const onPast = (left: number): void => {
        if (Cypress.$(mark)[0].getBoundingClientRect().right <= plotLeft()) return;
        expect(left, "its mark left of the plot at last").to.be.greaterThan(0);
        cy.focused().type("{rightarrow}");
        cy.then(() => onPast(left - 1));
      };
      cy.then(() => onPast(60));
      cy.get(mark).should("have.focus");
      cy.get(`${laneOf(id)} [data-testid=tl-subject-name]`).should("not.have.text", "");
      cy.get(ring).should(($r) => {
        expect(getComputedStyle($r[0]).display, "the name shows the focus").not.to.equal("none");
        const r = $r[0].getBoundingClientRect();
        const n = $r.siblings("[data-testid=tl-subject-name]")[0].getBoundingClientRect();
        expect(r.left, "inside the plot").to.be.gte(plotLeft() - 1);
        expect(r.left, "around the name").to.be.lte(n.left);
        expect(r.right, "around the name").to.be.gte(n.left + 10);
      });
      // Only while it holds the focus.
      cy.get("[data-testid=timeline]").focus();
      cy.get(ring).should("have.css", "display", "none");
    });
  });

  it("hides a Subject from its picked Lane, and the filter row lists it with Show and Show all", () => {
    cy.docByTitle("David").then((david) => {
      pickByName(david.id);
      cy.get(`${pickLane} [data-testid=tl-pick-hide]`).click();
      cy.get(laneOf(david.id)).should("not.exist");
      cy.get(pickLane).should("not.exist");
      // The focus goes back to the Timeline, never to nowhere.
      cy.get("[data-testid=timeline]").should("have.focus");
      cy.get("[data-testid=tl-active-hidden-open]").click();
      cy.get(`[data-testid=tl-hidden-lane][data-id=${david.id}]`)
        .find("[data-testid=tl-hidden-show]")
        .click();
      cy.get(laneOf(david.id)).should("exist");
      cy.get("body").type("{esc}");
      pickByName(david.id);
      cy.get(`${pickLane} [data-testid=tl-pick-hide]`).click();
      cy.get(laneOf(david.id)).should("not.exist");
      cy.get("[data-testid=tl-active-hidden-open]").click();
      cy.get("[data-testid=tl-hidden-show-all]").click();
      cy.get(laneOf(david.id)).should("exist");
    });
  });

  it("folds a section to its title with its count from the title's button, keeps the focus there, and remembers it", () => {
    cy.get(`${section("character")} [data-testid=tl-row]`).then(($rows) => {
      // Every Character the filters leave, in rows on screen or not.
      const count = [...$rows]
        .map((r) => r.getAttribute("data-subjects")!.split(" ").length)
        .reduce((a, b) => a + b, 0);
      cy.get(titleOf("character"))
        .should("match", "button")
        .and("have.attr", "aria-expanded", "true")
        .click();
      cy.get(titleOf("character"))
        .should("have.text", `People · ${count}`)
        .and("have.attr", "aria-expanded", "false")
        .and("have.focus");
      cy.get(`${section("character")} [data-testid=tl-row]`).should("not.exist");
      cy.get(`${section("character")} [data-testid=tl-subject]`).should("not.exist");
      // The other sections stay open.
      cy.get("[data-testid=tl-row]").should("have.length.greaterThan", 0);
      cy.bridge<{ timeline_folded_sections?: string[] }>("get_settings")
        .its("timeline_folded_sections")
        .should("deep.equal", ["character"]);
      // Still folded after a reload.
      cy.reload();
      cy.get("[data-testid=nav-timeline]").click();
      cy.get(titleOf("character")).should("have.text", `People · ${count}`);
      cy.get(`${section("character")} [data-testid=tl-row]`).should("not.exist");
      // And open again from the same button, the focus still on it.
      cy.get(titleOf("character")).click();
      cy.get(titleOf("character"))
        .should("have.text", "People")
        .and("have.attr", "aria-expanded", "true")
        .and("have.focus");
      cy.get(`${section("character")} [data-testid=tl-row]`).should("have.length", $rows.length);
      cy.bridge<{ timeline_folded_sections?: string[] }>("get_settings")
        .its("timeline_folded_sections")
        .should("deep.equal", []);
    });
  });

  it("shows every section's title with all of them folded, and no empty message", () => {
    // Without the Events Lane, the folded titles are all there is.
    cy.get("[data-testid=tl-kinds]").click();
    cy.get("[data-testid=tl-filter-kinds] [data-value=event]").click();
    cy.get("body").type("{esc}");
    cy.get("[data-testid=tl-lane][data-lane=events]").should("not.exist");
    cy.get("[data-testid=tl-section]").then(($s) => {
      const kinds = [...$s].map((s) => s.getAttribute("data-kind")!);
      for (const k of kinds) cy.get(titleOf(k)).click();
      cy.get("[data-testid=tl-row]").should("not.exist");
      cy.get("[data-testid=tl-section-title]").should("have.length", kinds.length);
      for (const k of kinds) cy.get(titleOf(k)).should("contain.text", " · ").and("be.visible");
      cy.get("[data-testid=tl-empty]").should("not.exist");
    });
    // The Events back, as the next test expects them.
    cy.get("[data-testid=tl-kinds]").click();
    cy.get("[data-testid=tl-filter-kinds] [data-value=event]").click();
    cy.get("body").type("{esc}");
    cy.get("[data-testid=tl-lane][data-lane=events]").should("exist");
  });
});

// A Character's own Events and Dates on its row (spec #587, ADR 0034): the
// Events shown only on its Lane and its other Dates, drawn without picking
// it, only its name written. The demo Vault has no reign as an Event, so the
// test adds its own to its copy.
describe("Timeline rows: a Character's own Events and Dates", () => {
  const mark = (subject: string, doc: string) => `${laneOf(subject)} [data-testid=tl-mark][data-doc="${doc}"]`;
  const ids: Record<string, string> = {};
  beforeEach(() => {
    cy.bridge("create_document", { docType: "character", title: "Cy King", fields: { anointed: "880 BCE", died: "850 BCE" } });
    const event = (title: string, fields: Record<string, unknown>) =>
      cy.bridge("create_document", { docType: "event", title, fields });
    event("Cy Reign", { start: "874 BCE", end: "853 BCE", characters: ["[[Cy King]]"] });
    event("Cy Vineyard", { start: "c. 860 BCE", characters: ["[[Cy King]]"] });
    // Two named: on everyone's Timeline, not on the rows.
    event("Cy Treaty", { start: "865 BCE", characters: ["[[Cy King]]", "[[David]]"] });
    // Two named, kept off everyone's Timeline: on each one's row.
    event("Cy Pact", { start: "857 BCE", characters: ["[[Cy King]]", "[[Elijah]]"], on_all_timelines: false });
    for (const title of ["Cy King", "Cy Reign", "Cy Vineyard", "Cy Treaty", "Cy Pact", "Elijah"])
      cy.docByTitle(title).then((d) => (ids[title] = d.id));
    cy.openApp();
    cy.get("[data-testid=nav-timeline]").click();
    cy.get(subjects()).should("have.length.greaterThan", 1);
    // Gone to its years from the search, then let go: nobody picked.
    cy.get("[data-testid=tl-search]").type("Cy King{enter}");
    cy.then(() => cy.get(pickLane).should("have.attr", "data-lane", ids["Cy King"]));
    pressEscape();
    cy.get(pickLane).should("not.exist");
  });
  afterEach(() => cy.resetTimelineFilters());

  it("draws the lasting and single Events shown only on its Lane, and its other Dates, nobody picked", () => {
    const king = ids["Cy King"];
    // The reign as a bar over its years, in the Event colour.
    cy.get(`${mark(king, ids["Cy Reign"])} rect`).first().should("have.attr", "fill", "var(--c-event)");
    cy.get(`${mark(king, ids["Cy Reign"])} title`).should("contain.text", "Cy Reign").and("contain.text", "874 BCE");
    // A single Event as a point, uncertain as it is elsewhere: hollow, dashed.
    cy.get(mark(king, ids["Cy Vineyard"]))
      .should("have.attr", "data-certainty", "approximate")
      .find("circle")
      .first()
      .should("have.attr", "stroke", "var(--c-event)");
    // Its own Dates, in the Character colour: Anointed, its own first mark, and Died.
    cy.get(ownMark(king)).should("have.attr", "data-mark", `${king}:anointed`);
    cy.get(mark(king, king)).should("have.length", 2).find("circle").should("have.attr", "stroke", "var(--c-character)");
    cy.get(`${laneOf(king)} [data-mark="${king}:died"]`).should("exist");
    // On everyone's Timeline: on the Events Lane, not repeated on the row.
    cy.get(mark(king, ids["Cy Treaty"])).should("not.exist");
    cy.get(`${eventsLane} [data-testid=tl-mark][data-doc="${ids["Cy Treaty"]}"]`).should("exist");
    // Kept off it with two named: on each one's row.
    cy.get(mark(king, ids["Cy Pact"])).should("exist");
    cy.get(mark(ids["Elijah"], ids["Cy Pact"])).should("exist");
    // Its name is the only text written, and the row is as high as any.
    cy.get(`${laneOf(king)} text`).should("have.length", 1).and("have.attr", "data-testid", "tl-subject-name");
    cy.get(laneOf(king)).should(($g) => expect($g[0].getBoundingClientRect().height).to.be.at.most(32));
  });

  it("picks what each part is: an Event's mark its Event, the name, the bar or a Date the Character; Enter too, Tab in order", () => {
    const king = ids["Cy King"];
    const died = `${laneOf(king)} [data-mark="${king}:died"]`;
    cy.get(mark(king, ids["Cy Reign"])).click({ force: true });
    cy.get(eventCard).should("have.attr", "data-event", ids["Cy Reign"]);
    cy.get(pickLane).should("not.exist");
    cy.get(died).click({ force: true });
    cy.get(pickLane).should("have.attr", "data-lane", king);
    pressEscape();
    cy.get(ownMark(king)).click({ force: true });
    cy.get(pickLane).should("have.attr", "data-lane", king);
    pressEscape();
    cy.get(`${laneOf(king)} [data-testid=tl-subject-name]`).click({ force: true });
    cy.get(pickLane).should("have.attr", "data-lane", king);
    pressEscape();
    cy.get(pickLane).should("not.exist");
    // Tab reaches each mark, left to right: Anointed, the reign, the
    // vineyard, the pact, Died.
    cy.get(ownMark(king)).focus();
    for (const doc of [ids["Cy Reign"], ids["Cy Vineyard"], ids["Cy Pact"]]) {
      cy.press(Cypress.Keyboard.Keys.TAB);
      cy.focused().should("have.attr", "data-doc", doc).and("match", `${laneOf(king)} *`);
    }
    cy.press(Cypress.Keyboard.Keys.TAB);
    cy.get(died).should("have.focus");
    // Enter does what a click does.
    cy.get(mark(king, ids["Cy Vineyard"])).focus().type("{enter}");
    cy.get(eventCard).should("have.attr", "data-event", ids["Cy Vineyard"]);
    cy.get(died).focus().type("{enter}");
    cy.get(pickLane).should("have.attr", "data-lane", king);
  });

  it("makes a Cluster of a row's marks too close to draw apart, which opens as Clusters do; a bar never joins one", () => {
    const king = ids["Cy King"];
    // Zoomed out to the whole Vault: the Pact, Died and the Vineyard crowd.
    cy.get("[data-testid=tl-zoom-out]").click().click().click();
    cy.get(`${laneOf(king)} [data-testid=tl-cluster]`)
      .should("have.length.at.least", 1)
      .then(($c) => expect($c.attr("data-docs")).not.to.contain(ids["Cy Reign"]));
    cy.get(mark(king, ids["Cy Reign"])).should("exist");
    cy.get(plot).then(($svg) => {
      const before = $svg.attr("data-from");
      cy.get(`${laneOf(king)} [data-testid=tl-cluster]`).first().click({ force: true });
      cy.get(plot).should(($after) => {
        const listed = Cypress.$("[data-testid=tl-cluster-card]").length > 0;
        expect(listed || $after.attr("data-from") !== before, "zoomed or listed").to.equal(true);
      });
    });
  });

  // A lifespan carrying a long rule begun on its Reign start, a short siege
  // in it, a call in its life and an exile after it.
  describe("over its Born to Died bar", () => {
    const lord: Record<string, string> = {};
    beforeEach(() => {
      cy.bridge("create_document", { docType: "character", title: "Cy Lord", fields: { born: "900 BCE", died: "840 BCE", reign_start: "880 BCE" } });
      const event = (title: string, fields: Record<string, unknown>) =>
        cy.bridge("create_document", { docType: "event", title, fields: { ...fields, characters: ["[[Cy Lord]]"] } });
      event("Cy Rule", { start: "880 BCE", end: "850 BCE" });
      event("Cy Siege", { start: "870 BCE", end: "866 BCE" });
      event("Cy Call", { start: "895 BCE" });
      event("Cy Exile", { start: "820 BCE" });
      for (const title of ["Cy Lord", "Cy Rule", "Cy Siege", "Cy Exile"])
        cy.docByTitle(title).then((d) => (lord[title] = d.id));
      cy.openApp();
      cy.get("[data-testid=nav-timeline]").click();
      cy.get("[data-testid=tl-search]").type("Cy Lord{enter}");
      cy.then(() => cy.get(pickLane).should("have.attr", "data-lane", lord["Cy Lord"]));
      pressEscape();
      cy.get(pickLane).should("not.exist");
    });
    /** The mark of the row under page point (x, y), what a click there reaches. */
    const markAt = (x: number, y: number) =>
      cy.document().then((d) => d.elementFromPoint(x, y)?.closest("[data-testid=tl-mark], [data-testid=tl-cluster]"));
    const barOf = (sel: string) => cy.get(`${sel} rect:not([data-testid])`).then(($r) => $r[0].getBoundingClientRect());

    it("draws the shorter of two overlapping lasting Events thinner over the longer, both clickable, the own bar under them", () => {
      const id = lord["Cy Lord"];
      const rule = mark(id, lord["Cy Rule"]);
      const siege = mark(id, lord["Cy Siege"]);
      barOf(ownMark(id)).then((own) =>
        barOf(rule).then((r) =>
          barOf(siege).then((sg) => {
            expect(r.height, "the rule thinner than the own bar").to.be.lessThan(own.height);
            expect(sg.height, "the siege thinner than the rule").to.be.lessThan(r.height);
            // Each reached where it shows: the siege in its middle, the rule
            // above it, the own bar at its bottom edge.
            markAt(sg.left + sg.width / 2, sg.top + sg.height / 2).should("match", siege);
            markAt(sg.left + sg.width / 2, r.top + 1).should("match", rule);
            markAt(sg.left + sg.width / 2, own.bottom - 1).should("match", ownMark(id));
          }),
        ),
      );
      cy.get(siege).click({ force: true });
      cy.get(eventCard).should("have.attr", "data-event", lord["Cy Siege"]);
      cy.get(laneOf(id)).should(($g) => expect($g[0].getBoundingClientRect().height).to.be.at.most(32));
    });

    it("joins its marks apart from its bar with a thin line, none along the bar", () => {
      const id = lord["Cy Lord"];
      barOf(ownMark(id)).then((own) =>
        cy.get(mark(id, lord["Cy Exile"])).then(($ex) => {
          const ex = $ex[0].getBoundingClientRect();
          cy.get(`${laneOf(id)} [data-testid=tl-join]`)
            .should("have.length", 1)
            .then(($j) => {
              const j = $j[0].getBoundingClientRect();
              expect(j.left, "from the bar's end").to.be.closeTo(own.right, 1);
              expect(j.right, "to the exile").to.be.closeTo(ex.left + ex.width / 2, 1);
            });
        }),
      );
    });

    it("keeps the own bar in sight under its marks zoomed all the way out, the lasting Event over a Date at its end", () => {
      const id = lord["Cy Lord"];
      const reignStart = `${laneOf(id)} [data-mark="${id}:reign_start"]`;
      // Near enough, Reign start and the rule begun on it both show.
      cy.get(reignStart).should("exist");
      cy.get(mark(id, lord["Cy Rule"])).should("exist");
      for (let i = 0; i < 6; i++) cy.get("[data-testid=tl-zoom-out]").click();
      barOf(ownMark(id)).then((own) => {
        expect(own.width, "drawn however far out").to.be.at.least(3);
        markAt(own.left + own.width / 2, own.bottom - 1).should("match", ownMark(id));
      });
      // Too far out for both: the rule shows, Reign start not.
      cy.get(mark(id, lord["Cy Rule"])).should("exist");
      cy.get(reignStart).should("not.exist");
    });
  });

  it("shows a Character known only by Events as those Events, with no point of its own", () => {
    cy.bridge("create_document", { docType: "character", title: "Cy Only", fields: {} });
    cy.bridge("create_document", {
      docType: "event",
      title: "Cy Only's call",
      fields: { start: "870 BCE", characters: ["[[Cy Only]]"] },
    });
    cy.docByTitle("Cy Only").then((only) =>
      cy.docByTitle("Cy Only's call").then((call) => {
        cy.openApp();
        cy.get("[data-testid=nav-timeline]").click();
        cy.get(laneOf(only.id)).should("exist");
        cy.get(`${laneOf(only.id)} [data-testid=tl-mark]`).should("have.length", 1).and("have.attr", "data-doc", call.id);
        cy.get(`${laneOf(only.id)} [data-own=true]`).should("not.exist");
        cy.get(`${laneOf(only.id)} [data-testid=tl-subject-name]`).click({ force: true });
        cy.get(pickLane).should("have.attr", "data-lane", only.id);
      }),
    );
  });

  it("makes the name of a Character known only by Events its first Tab stop, which picks the Character", () => {
    cy.bridge("create_document", { docType: "character", title: "Cy Only", fields: {} });
    cy.bridge("create_document", {
      docType: "event",
      title: "Cy Only's call",
      fields: { start: "870 BCE", characters: ["[[Cy Only]]"] },
    });
    cy.docByTitle("Cy Only").then((only) => {
      cy.openApp();
      cy.get("[data-testid=nav-timeline]").click();
      const name = `${laneOf(only.id)} [data-testid=tl-subject-name]`;
      cy.get(name).should("exist");
      // Tab from the Characters' title until the focus reaches its row.
      let doc = document;
      cy.document().then((d) => (doc = d));
      cy.get(titleOf("character")).focus();
      const tabToRow = (left: number): void => {
        cy.press(Cypress.Keyboard.Keys.TAB);
        cy.then(() => {
          if (doc.activeElement?.closest(`[data-testid=tl-subject][data-subject="${only.id}"]`)) return;
          expect(left, "its row reached by Tab").to.be.greaterThan(0);
          tabToRow(left - 1);
        });
      };
      tabToRow(200);
      // Its name first, said as the Character, not hidden from a screen reader.
      cy.get(name)
        .should("have.focus")
        .and("have.attr", "role", "button")
        .and("have.attr", "aria-label", "Cy Only")
        .and("not.have.attr", "aria-hidden");
      cy.get(`${laneOf(only.id)} [data-testid=tl-name-focus-ring]`).should("be.visible");
      // Then its Event, then on: one stop for the name, none other.
      cy.press(Cypress.Keyboard.Keys.TAB);
      cy.focused().should("have.attr", "data-testid", "tl-mark").and("match", `${laneOf(only.id)} *`);
      cy.get(name).focus().type("{enter}");
      cy.get(pickLane).should("have.attr", "data-lane", only.id).and("have.focus");
    });
  });
});

// Opened straight from a Hub, the Timeline not yet loaded: the pick comes
// before the rows do.
describe("Timeline rows, opened from a Hub", () => {
  beforeEach(() => {
    // A short window, so the Journeys run on below it.
    cy.viewport(1400, 420);
    cy.openApp();
  });

  it("scrolls a Subject picked from its Hub's Open in Timeline into view, below the pinned header", () => {
    cy.docByTitle("The Exodus route").then((journey) => {
      cy.openDoc("The Exodus route");
      cy.get("[data-testid=tl-open-full]").click();
      cy.get(laneOf(journey.id)).should("have.attr", "data-picked", "true");
      // Its row is below the fold, so the Timeline scrolled down to it.
      cy.get("[data-testid=timeline]").its("0.scrollTop").should("be.greaterThan", 0);
      cy.get("[data-testid=timeline]").then(($t) => {
        cy.get("[data-testid=tl-head]").then(($head) => {
          cy.get(`${laneOf(journey.id)} [data-testid=tl-mark]`).should(($m) => {
            const r = $m[0].getBoundingClientRect();
            expect(r.top, "below the pinned header").to.be.gte($head[0].getBoundingClientRect().bottom - 1);
            expect(r.bottom, "above the window's bottom").to.be.lte($t[0].getBoundingClientRect().bottom + 1);
          });
        });
      });
    });
  });
});

// Scrollbars that take room, as on Windows and Linux: the suite hides them.
describe("Timeline rows, with classic scrollbars", () => {
  const scrollbars = (hidden: boolean) =>
    cy.then(() =>
      Cypress.automation("remote:debugger:protocol", {
        command: "Emulation.setScrollbarsHidden",
        params: { hidden },
      }),
    );
  beforeEach(() => {
    scrollbars(false);
    cy.viewport(1400, 420);
    cy.openApp();
    cy.get("[data-testid=nav-timeline]").click();
    cy.get(subjects()).should("have.length.greaterThan", 1);
  });
  afterEach(() => {
    scrollbars(true);
  });

  it("packs no row again when moving through the years leaves too few rows to scroll", () => {
    cy.get("[data-testid=tl-zoom-in]").click().click();
    cy.get("[data-testid=tl-display]").click();
    cy.get("[data-testid=tl-in-view]").should("be.checked");
    cy.get("body").type("{esc}");
    const box = () => Cypress.$("[data-testid=timeline]")[0];
    const overflows = () => box().scrollHeight > box().clientHeight;
    /** The row each Subject was first seen in, and the plot's width then. */
    const rowOf = new Map<string, string>();
    let width = 0;
    const checkRows = () => {
      expect(box().clientWidth, "the plot's room").to.equal(width);
      Cypress.$("[data-testid=tl-row]").each((_, r) => {
        const row = `${r.closest("[data-testid=tl-section]")!.getAttribute("data-kind")} ${r.getAttribute("data-row")}`;
        for (const id of r.getAttribute("data-subjects")!.split(" ")) {
          if (!rowOf.has(id)) rowOf.set(id, row);
          expect(rowOf.get(id), `the row of ${id}`).to.equal(row);
        }
      });
    };
    cy.get("[data-testid=timeline]").should(($t) => {
      expect($t[0].scrollHeight, "rows to scroll").to.be.greaterThan($t[0].clientHeight);
      expect($t[0].offsetWidth, "a scrollbar that takes room").to.be.greaterThan($t[0].clientWidth);
      width = $t[0].clientWidth;
    });
    cy.then(checkRows);
    cy.get("[data-testid=timeline]").focus();
    const onUntilShort = (left: number): void => {
      if (!overflows()) return;
      expect(left, "too few rows to scroll at last").to.be.greaterThan(0);
      cy.focused().type("{rightarrow}");
      cy.then(checkRows);
      cy.then(() => onUntilShort(left - 1));
    };
    cy.then(() => onUntilShort(80));
    // A repack would come with the resize, just after.
    cy.wait(300);
    cy.then(checkRows);
    // And back, the rows scrolling again.
    cy.focused().type("{leftarrow}{leftarrow}{leftarrow}");
    cy.wait(300);
    cy.then(() => {
      expect(overflows(), "rows to scroll again").to.equal(true);
      checkRows();
    });
  });
});
