// Real input through the DevTools protocol, for what a synthetic event never
// does: scrolling with a key, and a press that moves the focus before its click.

/** Where `el`'s middle is in the runner's window, which the DevTools protocol's input goes to: the app is in a scaled frame there. */
function screenPoint(el: HTMLElement) {
  const r = el.getBoundingClientRect();
  const aut = el.ownerDocument.defaultView!;
  const frame = [...window.top!.document.querySelectorAll("iframe")].find((f) => f.contentWindow === aut)!;
  const f = frame.getBoundingClientRect();
  const scale = f.width / aut.innerWidth;
  return { x: f.left + (r.left + Math.min(r.width / 2, 40)) * scale, y: f.top + (r.top + r.height / 2) * scale };
}

export const cdp = (command: string, params: Record<string, unknown>) =>
  cy.then(() => Cypress.automation("remote:debugger:protocol", { command, params }));

/** A press and release of the mouse on `el`. */
export function realClick(el: HTMLElement) {
  const { x, y } = screenPoint(el);
  for (const type of ["mousePressed", "mouseReleased"]) {
    cdp("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  }
}

/** A finger's tap on `el`. */
export function realTap(el: HTMLElement) {
  const point = screenPoint(el);
  cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
  cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

/** A turn of the mouse wheel over `el`, down by `deltaY`. */
export function realWheel(el: HTMLElement, deltaY: number) {
  cdp("Input.dispatchMouseEvent", { type: "mouseWheel", ...screenPoint(el), deltaX: 0, deltaY });
}
