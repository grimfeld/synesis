/// <reference types="cypress" />
// What the Timeline specs share (timeline.cy.ts, tutorials/timeline.cy.ts).

/** The scrolling rows' SVG, which carries the years on screen. */
export const plot = "[data-testid=timeline] > svg";

/** The years on screen, read off the scrolling rows' SVG. */
export const view = ($svg: JQuery<HTMLElement>) => ({
  from: Number($svg.attr("data-from")),
  to: Number($svg.attr("data-to")),
  span: Number($svg.attr("data-to")) - Number($svg.attr("data-from")),
});

/** The picked Subject's Lane, pinned under the Events Lane (CONTEXT.md, Pick). */
export const pickLane = "[data-testid=tl-head] [data-testid=tl-pick]";

/** The picked Lane on a phone, in its sheet from the bottom. */
export const pickSheet = "[data-testid=tl-pick-sheet] [data-testid=tl-pick]";

/** The picked Event's card, under the Events Lane (spec #445). */
export const eventCard = "[data-testid=tl-head] [data-testid=tl-event-card]";

/** The picked Event's card on a phone, in the sheet from the bottom. */
export const eventSheet = "[data-testid=tl-pick-sheet] [data-testid=tl-event-card]";

/** The Events Lane, pinned at the top. */
export const eventsLane = "[data-testid=tl-lane][data-lane=events]";

/** A Subject in its packed row (spec #384), by its document id: its mark and its name. */
export const laneOf = (id: string) => `[data-testid=tl-subject][data-subject=${id}]`;

/**
 * A Subject's own bar or point in its packed row, by its document id. A
 * Character's row also draws its other Dates and the Events shown only on its
 * Lane (ADR 0034): this is the one mark it showed alone before.
 */
export const ownMark = (id: string) => `${laneOf(id)} [data-testid=tl-mark][data-own=true]`;

/** Every Subject in the rows, or those of one kind. */
export const subjects = (type?: string) =>
  type ? `[data-testid=tl-subject][data-type=${type}]` : "[data-testid=tl-subject]";

/** Pick a Subject by a click on its name in its row, and wait for its pinned Lane. */
export const pickByName = (id: string) => {
  cy.get(`${laneOf(id)} [data-testid=tl-subject-name]`).click();
  return cy.get(pickLane).should("have.attr", "data-lane", id);
};

/**
 * Hide a Subject as a user does: pick it by its name, then Hide in its Lane
 * (spec #384: the rows have no hide button). `lane` is where the picked Lane
 * opens: `pickSheet` on a phone. The Subject's row mark is gone after.
 */
export const hideFromLane = (id: string, lane = pickLane) => {
  cy.get(`${laneOf(id)} [data-testid=tl-subject-name]`).click({ force: true });
  cy.get(lane).should("have.attr", "data-lane", id);
  cy.get(`${lane} [data-testid=tl-pick-hide]`).click();
  return cy.get(laneOf(id)).should("not.exist");
};

/**
 * Pick an Event on the picked Subject's Lane where it shares its moment with
 * one of the Subject's own Dates (Abraham's crossing of the Euphrates, David's
 * anointing): the two are one Cluster there, so open it and choose the Event
 * in its list, as a user would (PLAN §16.7).
 */
export const pickClusteredEvent = (id: string) => {
  cy.get(`${pickLane} [data-testid=tl-pick-cluster][data-docs~="${id}"]`).click({ force: true });
  cy.get(`[data-testid=tl-cluster-item][data-doc=${id}]`).click();
  return cy.get(eventCard).should("have.attr", "data-event", id);
};

/**
 * Press Escape where the focus is, as a user does. Not `.type("{esc}")` on the
 * Timeline: that clicks its middle first, which can pick the Subject drawn
 * there (spec #384), and Escape then closes that pick.
 */
export const pressEscape = () => cy.press(Cypress.Keyboard.Keys.ESC);

/**
 * Fit all, after a Period moved the view to its years (PLAN §53): with "Only
 * what's on screen" on, whoever is still missing is left out by the filters,
 * not by the years shown.
 */
export const fitAll = () => cy.get("[data-testid=tl-fit]").click();

/** The Overview strip's window, in page pixels. */
export const stripWindow = () =>
  cy.get("[data-testid=tl-strip-window]").then(($w) => $w[0].getBoundingClientRect());

/** Press at `x` on the Overview strip's band and drag `dx` pixels, as a mouse does. */
export const dragStrip = (x: number, dx: number) =>
  cy.get("[data-testid=tl-strip]").then(($s) => {
    const y = $s[0].getBoundingClientRect().top + 9;
    cy.get("[data-testid=tl-strip]")
      .trigger("pointerdown", { pointerId: 1, pointerType: "mouse", button: 0, clientX: x, clientY: y })
      .trigger("pointermove", { pointerId: 1, pointerType: "mouse", clientX: x + dx / 2, clientY: y })
      .trigger("pointermove", { pointerId: 1, pointerType: "mouse", clientX: x + dx, clientY: y })
      .trigger("pointerup", { pointerId: 1, pointerType: "mouse", clientX: x + dx, clientY: y });
  });

/** The Device's own wheel-hint setting, while a test has it unseen. */
let hintWas: boolean | undefined;

/**
 * Make the wheel hint due again on this Device (a per-Device setting). Put
 * the Device's own value back with `restoreWheelHint` in an `afterEach`, so
 * a failed test leaves it as it was.
 */
export function unseeWheelHint() {
  cy.bridge<{ timeline_wheel_hint_seen?: boolean }>("get_settings").then((st) => {
    if (hintWas === undefined) hintWas = st.timeline_wheel_hint_seen ?? false;
    cy.bridge("set_timeline_wheel_hint_seen", { seen: false });
  });
}

/** Put back the setting `unseeWheelHint` changed; nothing when it did not run. */
export function restoreWheelHint() {
  if (hintWas === undefined) return;
  cy.bridge("set_timeline_wheel_hint_seen", { seen: hintWas });
  hintWas = undefined;
}

/** A Start Date a spot gives: the exact year ("33 CE") or a rounded one ("c. 1500 BCE"). */
export const SPOT_EXACT = /^\d+ (BCE|CE)$/;
export const SPOT_APPROX = /^c\. \d+ (BCE|CE)$/;
/** Either Start Date a spot gives, whichever the zoom allows. */
export const SPOT_ANY = (text: string) => SPOT_EXACT.test(text) || SPOT_APPROX.test(text);

/** The astronomical year an English year text names ("2 BCE" is -1): there is no year 0. */
export const astronomical = (text: string) => {
  const m = /(\d+) (BCE|CE)$/.exec(text);
  expect(m, `a year in "${text}"`).to.exist;
  const n = Number(m![1]);
  return m![2] === "BCE" ? 1 - n : n;
};

/** The plot's left edge: it has no margin of names, at any width. */
export const PLOT_LEFT = 8;

/**
 * A point on the year axis, an empty spot of the pinned header's plot, at
 * `share` of the way across the plot (past its `gutter`), in the plot's own
 * pixels.
 */
export const axisSpot = ($svg: JQuery<HTMLElement>, gutter: number = PLOT_LEFT, share = 0.5) => {
  const w = $svg[0].getBoundingClientRect().width;
  return { x: gutter + (w - gutter - 24) * share, y: 6 };
};

/** How many Events the Vault holds. */
export const eventCount = () =>
  cy.query<unknown[]>({ kind: "list", docType: "event" }).then((l) => l.length);
