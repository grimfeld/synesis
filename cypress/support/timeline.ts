/// <reference types="cypress" />
// What the Timeline specs share (timeline.cy.ts, tutorials/timeline.cy.ts).

/** The scrolling Lanes' SVG, which carries the years on screen. */
export const plot = "[data-testid=timeline] > svg";

/** The years on screen, read off the scrolling Lanes' SVG. */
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

/** A Subject's own Lane among the scrolling ones, by its document id. */
export const laneOf = (id: string) => `[data-testid=tl-lane][data-lane=${id}]`;

/** Pick a Subject by a click on its Lane's name, and wait for its pinned Lane. */
export const pickByName = (id: string) => {
  cy.get(`${laneOf(id)} [data-testid=tl-lane-name]`).click();
  return cy.get(pickLane).should("have.attr", "data-lane", id);
};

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
