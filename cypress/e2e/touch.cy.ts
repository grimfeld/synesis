// Touch input on a phone: the Timeline pans and pinches and adds an Event
// where a finger is held still, the Graph pans, pinches and opens a node by
// tap, the Map keeps the view the reader chose and draws a Border by tap, and
// a Board pans with one finger and moves a card only after a long press.
// Cypress only dispatches the events, so these drive pointer events (and, for
// the map library's own corner drag, touch events) directly.
import { mapFitted, mapSettled, tapCorners, touchDragCorner } from "../support/map";
import { emptyLand, holdOnMap, lngLatAt } from "../support/mapPoint";
import { vaultFile } from "../support/vault";

import { axisSpot, eventCount, SPOT_ANY } from "../support/timeline";

type Pt = { id: number; x: number; y: number };

const pointer = (
  el: Element,
  type: string,
  { id, x, y }: Pt,
  extra: Record<string, unknown> = {},
) =>
  el.dispatchEvent(
    new PointerEvent(type, {
      pointerId: id,
      pointerType: "touch",
      isPrimary: id === 1,
      clientX: x,
      clientY: y,
      button: 0,
      buttons: type === "pointerup" ? 0 : 1,
      bubbles: true,
      cancelable: true,
      ...extra,
    }),
  );

/** One finger down, dragged to (x2,y2), up. */
function swipe(el: Element, x1: number, y1: number, x2: number, y2: number) {
  const steps = 8;
  pointer(el, "pointerdown", { id: 1, x: x1, y: y1 });
  for (let i = 1; i <= steps; i++)
    pointer(el, "pointermove", {
      id: 1,
      x: x1 + ((x2 - x1) * i) / steps,
      y: y1 + ((y2 - y1) * i) / steps,
    });
  pointer(el, "pointerup", { id: 1, x: x2, y: y2 });
}

/** Two fingers around (cx,cy) moving from `from` px apart to `to` px apart. */
function pinch(el: Element, cx: number, cy: number, from: number, to: number) {
  const steps = 8;
  const at = (d: number) => [cx - d / 2, cx + d / 2];
  const [l0, r0] = at(from);
  pointer(el, "pointerdown", { id: 1, x: l0, y: cy });
  pointer(el, "pointerdown", { id: 2, x: r0, y: cy });
  for (let i = 1; i <= steps; i++) {
    const [l, r] = at(from + ((to - from) * i) / steps);
    pointer(el, "pointermove", { id: 1, x: l, y: cy });
    pointer(el, "pointermove", { id: 2, x: r, y: cy });
  }
  const [l1, r1] = at(to);
  pointer(el, "pointerup", { id: 1, x: l1, y: cy });
  pointer(el, "pointerup", { id: 2, x: r1, y: cy });
}

const tap = (el: Element, x: number, y: number) => {
  pointer(el, "pointerdown", { id: 1, x, y });
  pointer(el, "pointerup", { id: 1, x, y });
};

const span = ($svg: JQuery<HTMLElement>) =>
  Number($svg.attr("data-to")) - Number($svg.attr("data-from"));
const from = ($svg: JQuery<HTMLElement>) => Number($svg.attr("data-from"));

describe("Touch", () => {
  beforeEach(() => {
    cy.viewport(390, 844);
    cy.openApp();
  });

  /** On a phone the views live behind the sidebar sheet. */
  const goTo = (view: string) => {
    cy.get("[data-sidebar=trigger]").first().click();
    cy.get(`[data-testid=nav-${view}]`).click();
    cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
  };

  it("pans and pinch-zooms the Timeline with one and two fingers", () => {
    goTo("timeline");
    cy.get("[data-testid=timeline] > svg").then(($svg) => {
      const el = $svg[0];
      const start = { from: from($svg), span: span($svg) };
      // The browser must not claim the horizontal drag for its own scrolling.
      expect(getComputedStyle(el).touchAction).to.match(/pan-y/);

      swipe(el, 320, 300, 120, 300);
      cy.get("[data-testid=timeline] > svg").should(($z) => {
        // A pan moves the window without resizing it.
        expect(span($z)).to.be.closeTo(start.span, start.span * 0.02);
        expect(from($z)).to.be.greaterThan(start.from);
      });

      cy.get("[data-testid=timeline] > svg").then(($p) => {
        const before = span($p);
        pinch($p[0], 200, 400, 80, 300);
        cy.get("[data-testid=timeline] > svg").should(($z) => {
          expect(span($z)).to.be.lessThan(before / 2);
        });
      });
    });
  });

  it("gives each Timeline swipe one job: sideways moves, up-down scrolls, a pinch zooms", () => {
    goTo("timeline");
    // The pinned header takes the same gestures as the Lanes below it.
    cy.get("[data-testid=tl-head-plot]").should(($h) =>
      expect(getComputedStyle($h[0]).touchAction).to.match(/pan-y/),
    );
    cy.get("[data-testid=timeline] > svg").then(($svg) => {
      const start = { from: from($svg), span: span($svg) };
      // Up and down is the browser's scroll: the years stay where they are.
      swipe($svg[0], 250, 500, 250, 200);
      cy.get("[data-testid=timeline] > svg").should(($z) => {
        expect(from($z)).to.equal(start.from);
        expect(span($z)).to.equal(start.span);
      });
      // A pinch on the pinned axis zooms, nothing else.
      cy.get("[data-testid=tl-head-plot]").then(($h) => {
        pinch($h[0], 250, 20, 60, 200);
        cy.get("[data-testid=timeline] > svg").should(($z) => {
          expect(span($z)).to.be.lessThan(start.span / 2);
        });
      });
    });
  });

  it("opens New Event where a finger is held still on an empty spot of the Timeline, and Cancel writes nothing", () => {
    goTo("timeline");
    eventCount().then((before) => {
      cy.get("[data-testid=tl-head-plot]").then(($h) => {
        const el = $h[0];
        const r = el.getBoundingClientRect();
        // The plot has no margin of names, on a phone too.
        const at = axisSpot($h);
        pointer(el, "pointerdown", { id: 1, x: r.left + at.x, y: r.top + at.y });
        cy.wait(700); // past the 500 ms hold, finger still
        cy.then(() => pointer(el, "pointerup", { id: 1, x: r.left + at.x, y: r.top + at.y }));
      });
      cy.get("[data-testid=new-doc-form]").should("be.visible");
      cy.get("[data-testid=new-doc-type-event]").should("have.attr", "data-state", "on");
      cy.get("[data-testid=new-start]")
        .invoke("val")
        .should((v) => expect(String(v)).to.satisfy(SPOT_ANY));
      cy.get("[data-testid=new-doc-cancel]").click();
      cy.get("[data-testid=new-doc-form]").should("not.exist");
      cy.get("[data-testid=timeline]").should("have.focus");
      eventCount().should("equal", before);
    });
  });

  it("adds nothing when the held finger travels first, or is held on a mark", () => {
    goTo("timeline");
    cy.get("[data-testid=tl-head-plot]").then(($h) => {
      const el = $h[0];
      const r = el.getBoundingClientRect();
      const at = axisSpot($h);
      const x = r.left + at.x;
      const y = r.top + at.y;
      // A swipe that then stays still is a move, never an Event.
      pointer(el, "pointerdown", { id: 1, x, y });
      pointer(el, "pointermove", { id: 1, x: x + 30, y });
      cy.wait(700);
      cy.then(() => pointer(el, "pointerup", { id: 1, x: x + 30, y }));
    });
    // A mark or a Cluster, whichever the phone's width drew.
    cy.get("[data-testid=tl-lane][data-lane=events] [data-mark]")
      .first()
      .then(($m) => {
        const r = $m[0].getBoundingClientRect();
        const x = r.left + r.width / 2;
        const y = r.top + r.height / 2;
        pointer($m[0], "pointerdown", { id: 1, x, y });
        cy.wait(700);
        cy.then(() => pointer($m[0], "pointerup", { id: 1, x, y }));
      });
    cy.get("[data-testid=new-doc-form]").should("not.exist");
  });

  it("still pans when the finger rests on a mark past the hold, then moves", () => {
    goTo("timeline");
    cy.get("[data-testid=timeline] > svg").then(($svg) => {
      const start = from($svg);
      cy.get("[data-testid=tl-lane][data-lane=events] [data-mark]")
        .first()
        .then(($m) => {
          const r = $m[0].getBoundingClientRect();
          const x = r.left + r.width / 2;
          const y = r.top + r.height / 2;
          pointer($m[0], "pointerdown", { id: 1, x, y });
          cy.wait(700); // past the 500 ms hold, on a mark: the hold leaves the press
          cy.then(() => {
            for (let i = 1; i <= 8; i++) pointer($m[0], "pointermove", { id: 1, x: x - i * 15, y });
            pointer($m[0], "pointerup", { id: 1, x: x - 120, y });
          });
        });
      cy.get("[data-testid=timeline] > svg").should(($z) => expect(from($z)).to.be.greaterThan(start));
      cy.get("[data-testid=new-doc-form]").should("not.exist");
    });
  });

  it("adds nothing when a second finger joins the held one, or the touch is cancelled", () => {
    goTo("timeline");
    eventCount().then((before) => {
      cy.get("[data-testid=tl-head-plot]").then(($h) => {
        const el = $h[0];
        const r = el.getBoundingClientRect();
        const at = axisSpot($h);
        const x = r.left + at.x;
        const y = r.top + at.y;
        // A pinch held still is a pinch, never a hold.
        pointer(el, "pointerdown", { id: 1, x, y });
        pointer(el, "pointerdown", { id: 2, x: x + 40, y });
        cy.wait(700);
        cy.then(() => {
          pointer(el, "pointerup", { id: 1, x, y });
          pointer(el, "pointerup", { id: 2, x: x + 40, y });
        });
        cy.get("[data-testid=new-doc-form]").should("not.exist");
        // A touch the browser cancelled holds nothing either.
        cy.then(() => {
          pointer(el, "pointerdown", { id: 1, x, y });
          pointer(el, "pointercancel", { id: 1, x, y }, { buttons: 0 });
        });
        cy.wait(700);
        cy.get("[data-testid=new-doc-form]").should("not.exist");
      });
      eventCount().should("equal", before);
    });
  });

  it("pans, pinch-zooms and opens a node in the Graph", () => {
    goTo("graph");
    cy.get("[data-testid=graph-canvas]").should("exist");
    // Nothing may hand the gesture to the browser.
    cy.get("[data-testid=graph-canvas]").should(
      "have.css",
      "touch-action",
      "none",
    );

    // The canvas has no DOM to assert on, so compare a digest of its pixels.
    // Drawing is coalesced onto an animation frame, so the digest has to retry.
    const digestNow = (c: HTMLCanvasElement) => {
      const px = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
      let h = 0;
      for (let i = 0; i < px.length; i += 997) h = (h * 31 + px[i]) | 0;
      return h;
    };
    const repaints = (gesture: (c: HTMLCanvasElement) => void) =>
      cy.get("[data-testid=graph-canvas]").then(($c) => {
        const c = $c[0] as HTMLCanvasElement;
        const before = digestNow(c);
        gesture(c);
        cy.get("[data-testid=graph-canvas]").should(($a) =>
          expect(digestNow($a[0] as HTMLCanvasElement)).to.not.equal(before),
        );
      });

    cy.wait(2000); // let the force simulation settle
    repaints((c) => swipe(c, 300, 600, 120, 450));
    repaints((c) => pinch(c, 200, 500, 100, 320));

    // Fit the whole Graph back on screen: the pan and pinch above may leave
    // only a node or two in view, depending on where the layout put them.
    cy.get("[data-testid=graph-fit]").click();
    // The canvas has no elements to click: rank blobs of node-coloured pixels,
    // densest first and well apart, and tap them in turn until one opens its
    // Hub. A single guess hangs on where the layout happened to put the nodes.
    cy.get("[data-testid=graph-canvas]").then(($c) => {
      const c = $c[0] as HTMLCanvasElement;
      const r = c.getBoundingClientRect();
      const ctx = c.getContext("2d")!;
      const dpr = c.width / r.width;
      const px = ctx.getImageData(0, 0, c.width, c.height).data;
      const scored: [number, number, number][] = [];
      for (let y = 8; y < c.height - 8; y += 4)
        for (let x = 8; x < c.width - 8; x += 4) {
          let n = 0;
          for (let dy = -8; dy <= 8; dy += 4)
            for (let dx = -8; dx <= 8; dx += 4) {
              const i = ((y + dy) * c.width + (x + dx)) * 4;
              const hi = Math.max(px[i], px[i + 1], px[i + 2]);
              const lo = Math.min(px[i], px[i + 1], px[i + 2]);
              if (hi > 120 && hi - lo > 50) n++;
            }
          if (n > 0) scored.push([n, x, y]);
        }
      scored.sort((a, b) => b[0] - a[0]);
      const picks: [number, number][] = [];
      for (const [, x, y] of scored) {
        if (picks.some(([px2, py2]) => Math.hypot(px2 - x, py2 - y) < 24 * dpr)) continue;
        picks.push([x, y]);
        if (picks.length === 12) break;
      }
      expect(picks.length, "nodes on the canvas").to.be.greaterThan(0);
      const tryTap = (i: number): void => {
        cy.get("body").then(($b) => {
          if ($b.find("[data-testid=graph-canvas]").length === 0) return;
          expect(i, "a tap that opens a node").to.be.lessThan(picks.length);
          tap(c, r.left + picks[i][0] / dpr, r.top + picks[i][1] / dpr);
          cy.wait(300);
          tryTap(i + 1);
        });
      };
      tryTap(0);
    });
    cy.get("[data-testid=graph-canvas]").should("not.exist");
  });

  it("keeps the Map where the reader left it when the store changes", () => {
    goTo("map");
    cy.get("[data-testid=map]").should("have.attr", "data-ready");
    // What the map draws is not in the page, so read the view it reports.
    const view = () =>
      cy
        .get("[data-testid=map]")
        .then(($m) => `${$m.attr("data-zoom")}@${$m.attr("data-center")}`);

    // The Map opens on Israel and the Jordan valley; Show all moves it to
    // every Place: wait for that to finish, so the zoom below starts from it.
    cy.get("[data-testid=map] [data-testid=map-pin]").should(
      "have.length.greaterThan",
      1,
    );
    mapFitted();
    cy.get("[data-testid=map]")
      .invoke("attr", "data-zoom")
      .then((fitted) => {
        cy.get("[data-testid=map] .maplibregl-ctrl-zoom-in").click().click();
        cy.get("[data-testid=map]").should(($m) =>
          expect(Number($m.attr("data-zoom"))).to.be.greaterThan(
            Number(fitted),
          ),
        );
      });
    mapSettled();
    view().then((zoomed) => {
      // Any store update re-renders the view; the map must not refit itself.
      cy.get("[data-sidebar=trigger]").first().click();
      cy.get("[data-sidebar=sidebar][data-mobile=true]").should("be.visible");
      cy.get("body").type("{esc}");
      cy.get("[data-sidebar=sidebar][data-mobile=true]").should("not.exist");
      view().should("equal", zoomed);
    });
  });

  it("offers New Place here where a finger is held still on the Map; Cancel writes nothing", () => {
    goTo("map");
    mapSettled();
    cy.query<unknown[]>({ kind: "list", docType: "place" }).then((before) => {
      emptyLand().then((p) => {
        holdOnMap(p);
        cy.get("[data-testid=map-new-place-here]").should("be.visible").click();
        cy.get("[data-testid=new-doc-form]").should("be.visible");
        lngLatAt(p).then(({ lat }) =>
          cy.get("[data-testid=new-lat]").invoke("val").then((v) => expect(Number(v)).to.be.closeTo(lat, 0.02)),
        );
      });
      cy.get("[data-testid=new-doc-cancel]").click();
      cy.get("[data-testid=new-doc-form]").should("not.exist");
      cy.get("[data-testid=map] .maplibregl-canvas").should("have.focus");
      cy.query<unknown[]>({ kind: "list", docType: "place" }).should("have.length", before.length);
    });
  });
  describe("drawing a Border", () => {
    // Egypt is the demo's region with no Border; each test starts it with none.
    beforeEach(() => {
      cy.docByTitle("Egypt").then((egypt) => cy.bridge("delete_border", { id: egypt.id }));
    });
    const egyptFile = () =>
      cy.docByTitle("Egypt").then((egypt) => vaultFile(`${egypt.path.replace(/[^/]+$/, "")}Egypt.geojson`));
    const startDrawing = () => {
      cy.openDoc("Egypt");
      cy.hubTitle("Egypt");
      cy.get("[data-testid=hub-border-draw]").click();
      cy.get("[data-testid=border-toolbar]").should("be.visible");
    };

    it("places corners by tap and closes the Border by double tap", () => {
      startDrawing();
      tapCorners([[80, 260], [300, 260], [300, 460], [80, 460]]);
      cy.get("[data-testid=border-toolbar]").should("not.exist");
      cy.docByTitle("Egypt").then((egypt) => cy.get(`[data-testid=map-border][data-id=${egypt.id}]`).should("exist"));
      egyptFile().then((file) =>
        cy.task<string | null>("file:read", file).then((text) => {
          // Four corners and the repeat that closes the ring: the double tap added none.
          expect(JSON.parse(text ?? "{}").features[0].geometry.coordinates[0]).to.have.length(5);
        }),
      );
    });

    it("moves a corner dragged by a finger, and a drag places no corner", () => {
      startDrawing();
      tapCorners([[80, 260], [300, 260], [190, 460]]);
      cy.get("[data-testid=border-toolbar]").should("not.exist");
      egyptFile().then((file) =>
        cy.task<string>("file:read", file).then((before) => {
          // Edit Border, from the Hub.
          startDrawing();
          cy.get("[data-testid=border-corner]").should("have.length", 3);
          mapSettled();
          touchDragCorner(0, -40, 60);
          cy.get("[data-testid=border-corner]").should("have.length", 3);
          cy.get("[data-testid=border-save]").click();
          cy.get("[data-testid=border-toolbar]").should("not.exist");
          cy.task<string>("file:read", file).should("not.equal", before);
        }),
      );
    });
  });

  describe("on a Board", () => {
    // The demo Board's bubble "Trials feel like…" (talk on endurance.canvas).
    const TRIALS = "a1b2c3d4e5f60002";
    const card = () => cy.contains("[data-testid=board-canvas] div", "Trials feel like the opposite of joy.");
    const savedTrials = () =>
      cy.docByTitle("Talk on endurance").then((d) =>
        cy.bridge<{ nodes: { id: string; x: number; y: number }[] }>("get_board", { id: d.id }).then((b) => b.nodes.find((n) => n.id === TRIALS)!),
      );
    const openBoard = () => {
      cy.openDoc("Talk on endurance");
      cy.get("[data-testid=tab-board]").click();
      card().should("exist");
    };

    it("keeps the arranging tools that fit a phone", () => {
      openBoard();
      // Pan, zoom and add notes; groups, connections and the Material list
      // need a larger screen (PLAN §17.15).
      cy.get("[data-testid=board-add-note]").should("exist");
      cy.get("[aria-label='Zoom in']").should("exist");
      cy.get("[aria-label='Add group']").should("not.exist");
      cy.get("[data-testid=board-drawer]").should("not.exist");
      card().then(($c) => {
        const r = $c[0].getBoundingClientRect();
        tap($c[0], r.left + r.width / 2, r.top + r.height / 2);
      });
      cy.get("[data-testid=board-selection]").should("not.exist");
      cy.get("[aria-label='Draw a connection']").should("not.exist");
    });

    it("pans with one finger, even when the swipe starts on a card", () => {
      openBoard();
      savedTrials().then((before) => {
        card().then(($c) => {
          const r = $c[0].getBoundingClientRect();
          const x = r.left + r.width / 2;
          const y = r.top + r.height / 2;
          swipe($c[0], x, y, x - 80, y + 60);
          // The whole Board moved under the finger...
          card().should(($a) => {
            const a = $a[0].getBoundingClientRect();
            expect(a.left).to.be.closeTo(r.left - 80, 4);
            expect(a.top).to.be.closeTo(r.top + 60, 4);
          });
        });
        // ...and the card did not move on it.
        cy.wait(700); // past the save debounce, so a move would have landed
        savedTrials().should((after) => expect([after.x, after.y]).to.deep.equal([before.x, before.y]));
      });
    });

    it("moves a card after a long press", () => {
      openBoard();
      savedTrials().then((before) => {
        card().then(($c) => {
          const el = $c[0];
          const r = el.getBoundingClientRect();
          const x = r.left + r.width / 2;
          const y = r.top + r.height / 2;
          pointer(el, "pointerdown", { id: 1, x, y });
          cy.wait(600); // past the 400ms long press, finger still
          cy.then(() => {
            for (let i = 1; i <= 8; i++) pointer(el, "pointermove", { id: 1, x: x + 8 * i, y: y + 6 * i });
            pointer(el, "pointerup", { id: 1, x: x + 64, y: y + 48 });
          });
        });
        cy.wait(700); // the Board save is debounced
        savedTrials().should((after) => {
          expect(after.x, "moved right").to.be.greaterThan(before.x);
          expect(after.y, "moved down").to.be.greaterThan(before.y);
        });
      });
    });

    it("cancels the long press when the finger travels first", () => {
      openBoard();
      savedTrials().then((before) => {
        card().then(($c) => {
          const el = $c[0];
          const r = el.getBoundingClientRect();
          const x = r.left + r.width / 2;
          const y = r.top + r.height / 2;
          // Travel past the slop at once, then hold: it stays a pan.
          pointer(el, "pointerdown", { id: 1, x, y });
          pointer(el, "pointermove", { id: 1, x: x + 30, y });
          cy.wait(600);
          cy.then(() => {
            pointer(el, "pointermove", { id: 1, x: x + 90, y: y + 40 });
            pointer(el, "pointerup", { id: 1, x: x + 90, y: y + 40 });
          });
        });
        cy.wait(700);
        savedTrials().should((after) => expect([after.x, after.y]).to.deep.equal([before.x, before.y]));
      });
    });
  });
});
