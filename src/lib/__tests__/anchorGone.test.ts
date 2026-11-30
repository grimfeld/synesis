// Whether the row a picker stands beside has left the sidebar (spec #200):
// removed by sync, folded away, or slid off with the collapsed sidebar.
import { afterEach, describe, expect, it } from "vitest";
import { anchorGone } from "../anchorGone";

const WINDOW = { width: 1280 };

/** A row in the document, laid out at `rect`. */
const row = (rect: { x: number; y: number; width: number; height: number }) => {
  const el = document.createElement("li");
  document.body.append(el);
  el.getBoundingClientRect = () => DOMRect.fromRect(rect);
  return el;
};

afterEach(() => document.body.replaceChildren());

describe("anchorGone", () => {
  it("keeps a row that is shown in the sidebar", () => {
    expect(anchorGone(row({ x: 8, y: 120, width: 240, height: 28 }), WINDOW)).toBe(false);
  });

  it("drops a row taken out of the document (sync removed it, its Folder folded)", () => {
    const el = row({ x: 8, y: 120, width: 240, height: 28 });
    el.remove();
    expect(anchorGone(el, WINDOW)).toBe(true);
  });

  it("drops a row still in the document but laid out at no size (hidden)", () => {
    expect(anchorGone(row({ x: 0, y: 0, width: 0, height: 0 }), WINDOW)).toBe(true);
  });

  // The collapsed sidebar slides off the left edge, its rows still laid out.
  it("drops a row slid off the window's side, and one already on its way", () => {
    expect(anchorGone(row({ x: -250, y: 120, width: 240, height: 28 }), WINDOW)).toBe(true);
    expect(anchorGone(row({ x: -12, y: 120, width: 240, height: 28 }), WINDOW)).toBe(true);
    expect(anchorGone(row({ x: 1290, y: 120, width: 240, height: 28 }), WINDOW)).toBe(true);
  });

  it("keeps a row scrolled up or down in the sidebar: the picker follows it there", () => {
    expect(anchorGone(row({ x: 8, y: -40, width: 240, height: 28 }), WINDOW)).toBe(false);
  });
});
