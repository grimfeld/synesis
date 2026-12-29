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
