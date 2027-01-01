// The wheel over a drawing that zooms with it is the drawing's alone: left to
// the browser as well, it scrolls (on a Mac, drags) the whole app. The browser
// scrolls unless the event is cancelled, so that is what is asserted; Chromium
// has nothing to scroll here, the app's root being clipped.

/** Turn the wheel over the middle of `el`, by a mouse or by a trackpad's two fingers. */
function wheel(el: HTMLElement, init: WheelEventInit): WheelEvent {
  const win = el.ownerDocument.defaultView as Window & { WheelEvent: typeof WheelEvent };
  const r = el.getBoundingClientRect();
  const e = new win.WheelEvent("wheel", {
    bubbles: true,
    cancelable: true,
    clientX: r.left + r.width / 2,
    clientY: r.top + r.height / 2,
    ...init,
  });
  (el.ownerDocument.elementFromPoint(e.clientX, e.clientY) ?? el).dispatchEvent(e);
  return e;
}

function keepsTheWheel(drawing: string) {
  cy.get(drawing).should("be.visible").then(($d) => {
    const turns: [string, WheelEventInit][] = [
      ["a mouse wheel", { deltaY: 120 }],
      ["a trackpad, up", { deltaY: -3.5 }],
      ["a trackpad, sideways", { deltaX: 12 }],
      ["a trackpad pinch", { deltaY: -4, ctrlKey: true }],
    ];
    for (const [name, init] of turns) expect(wheel($d[0], init).defaultPrevented, `${name} kept from the app`).to.equal(true);
  });
}

describe("The wheel over a drawing", () => {
  beforeEach(() => {
    cy.viewport(1280, 800);
    cy.openApp();
  });

  it("zooms the Family tree, and scrolls nothing else", () => {
    cy.runCommand("Go to Family tree");
    cy.get("[data-testid=family-tree]").invoke("attr", "data-zoom").then((before) => {
      keepsTheWheel("[data-testid=family-tree]");
      cy.get("[data-testid=family-tree]").should("not.have.attr", "data-zoom", before);
    });
  });

  it("is kept by the Graph", () => {
    cy.runCommand("Go to Graph");
    keepsTheWheel("[data-testid=graph-canvas]");
  });

  it("is kept by a Board", () => {
    cy.openDoc("Talk on endurance");
    cy.get("[data-testid=tab-board]").click();
    keepsTheWheel("[data-testid=board-canvas]");
  });

  it("is kept by the Map", () => {
    cy.runCommand("Go to Map");
    keepsTheWheel(".maplibregl-canvas");
  });
});
