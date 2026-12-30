// The elements MarkerLayer puts on the Map (#418). MapLibre labels a marker
// "Map marker" and makes it a button when it has no role and name of its
// own, so each kind sets its own before it is added.
import { describe, expect, it } from "vitest";
import { heirOf, isMarkerTarget, markerElement, type MarkerSpec } from "../mapMarkers";

const spec = (more: Partial<MarkerSpec>): MarkerSpec => ({ key: "k", at: [31.8, 35.2], className: "c", html: "<span></span>", ...more });

describe("markerElement", () => {
  it("makes one that opens something a button named by its title", () => {
    const el = markerElement(spec({ title: "Corinth", onOpen: () => {} }));
    expect(el.getAttribute("role")).toBe("button");
    expect(el.getAttribute("aria-label")).toBe("Corinth");
    expect(el.tabIndex).toBe(0);
  });

  it("makes a name that opens nothing an image of that name, not a button", () => {
    const el = markerElement(spec({ title: "Egypt" }));
    expect(el.getAttribute("role")).toBe("img");
    expect(el.getAttribute("aria-label")).toBe("Egypt");
    expect(el.hasAttribute("tabindex")).toBe(false);
    // Its visible name already shows: no native tooltip doubles it.
    expect(el.title).toBe("");
  });

  it("hides a mark with no name, a route's arrow, from assistive tech", () => {
    const el = markerElement(spec({}));
    expect(el.getAttribute("aria-hidden")).toBe("true");
    // A role of its own, so MapLibre does not make it a button.
    expect(el.getAttribute("role")).toBe("presentation");
  });
});

describe("markerElement's input", () => {
  it("opens on a click, and on Enter saying it came from the keyboard", () => {
    const by: string[] = [];
    const el = markerElement(spec({ title: "Corinth", onOpen: (how) => by.push(how) }));
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(by).toEqual(["pointer", "keyboard"]);
  });

  it("opens on Enter and on Space, keeping the key from scrolling or panning", () => {
    for (const key of ["Enter", " "]) {
      const by: string[] = [];
      let reached = 0;
      const map = document.createElement("div");
      map.addEventListener("keydown", () => reached++);
      const el = markerElement(spec({ title: "Corinth", onOpen: (how) => by.push(how) }));
      map.appendChild(el);
      const down = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      el.dispatchEvent(down);
      expect(by, key).toEqual(["keyboard"]);
      expect(down.defaultPrevented, key).toBe(true);
      expect(reached, key).toBe(0);
    }
  });

  it("hands a double-click to onDouble, never to the map under it", () => {
    let doubled = 0;
    let reached = 0;
    const map = document.createElement("div");
    map.addEventListener("dblclick", () => reached++);
    const el = markerElement(spec({ title: "Corinth", onOpen: () => {}, onDouble: () => doubled++ }));
    map.appendChild(el);
    el.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(doubled).toBe(1);
    expect(reached).toBe(0);
  });
});

describe("isMarkerTarget", () => {
  it("tells an element inside a marker from one outside", () => {
    const box = document.createElement("div");
    box.innerHTML = `<div class="maplibregl-marker"><span id="in"></span></div><span id="out"></span>`;
    expect(isMarkerTarget(box.querySelector("#in"))).toBe(true);
    expect(isMarkerTarget(box.querySelector("#out"))).toBe(false);
    expect(isMarkerTarget(null)).toBe(false);
  });
});

describe("heirOf: where the focus goes when the Map redraws its marks", () => {
  const specs = [spec({ key: "jer" }), spec({ key: "cluster:beth", holds: ["beth", "ana"] }), spec({ key: "rome" })];

  it("stays on the same mark, drawn again", () => {
    expect(heirOf({ key: "rome" }, specs)?.key).toBe("rome");
  });

  it("goes to the Cluster a focused pin joined", () => {
    expect(heirOf({ key: "ana" }, specs)?.key).toBe("cluster:beth");
  });

  it("goes to the Place a Cluster split into that leads it, else the next of its Places", () => {
    expect(heirOf({ key: "cluster:jer", holds: ["jer", "geth"] }, specs)?.key).toBe("jer");
    expect(heirOf({ key: "cluster:x", holds: ["gone", "rome"] }, specs)?.key).toBe("rome");
  });

  it("finds none when the mark and all it stood for are gone", () => {
    expect(heirOf({ key: "gone", holds: ["also-gone"] }, specs)).toBeUndefined();
  });
});
