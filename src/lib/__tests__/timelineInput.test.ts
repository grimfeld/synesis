// One job per gesture on the Timeline (#382): wheel, keys, the wheel hint.
// Vitest: `npm run test:unit`.
import { describe, expect, it } from "vitest";
import { timelineKey, wheelHintDue, wheelIntent } from "../timelineInput";

const wheel = (over: Partial<Parameters<typeof wheelIntent>[0]> = {}) => ({
  deltaX: 0,
  deltaY: 0,
  deltaMode: 0,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  ...over,
});

describe("wheelIntent", () => {
  it("leaves the plain vertical wheel to the browser's scroll", () => {
    expect(wheelIntent(wheel({ deltaY: 100 }))).toEqual({ kind: "scroll" });
    expect(wheelIntent(wheel({ deltaY: -3, deltaX: 1 }))).toEqual({ kind: "scroll" });
  });

  it("moves through the years with Shift + wheel, whichever delta the browser filled", () => {
    expect(wheelIntent(wheel({ shiftKey: true, deltaY: 120 }))).toEqual({ kind: "pan", px: 120 });
    // macOS turns Shift + wheel into a sideways delta itself.
    expect(wheelIntent(wheel({ shiftKey: true, deltaX: -80 }))).toEqual({ kind: "pan", px: -80 });
  });

  it("moves through the years with two fingers sideways", () => {
    expect(wheelIntent(wheel({ deltaX: 40, deltaY: 5 }))).toEqual({ kind: "pan", px: 40 });
  });

  it("zooms with Ctrl or ⌘ + wheel, and with a trackpad pinch (Ctrl + wheel)", () => {
    const zin = wheelIntent(wheel({ ctrlKey: true, deltaY: -10 }));
    expect(zin.kind).toBe("zoom");
    expect(zin.kind === "zoom" && zin.factor).toBeCloseTo(Math.exp(-0.1));
    const zout = wheelIntent(wheel({ metaKey: true, deltaY: 10 }));
    expect(zout.kind === "zoom" && zout.factor).toBeCloseTo(Math.exp(0.1));
  });

  it("never zooms more than twofold in one wheel event", () => {
    const a = wheelIntent(wheel({ ctrlKey: true, deltaY: -600 }));
    const b = wheelIntent(wheel({ ctrlKey: true, deltaY: 600 }));
    expect(a.kind === "zoom" && a.factor).toBeCloseTo(0.5);
    expect(b.kind === "zoom" && b.factor).toBeCloseTo(2);
  });

  it("reads line and page deltas as pixels", () => {
    expect(wheelIntent(wheel({ shiftKey: true, deltaY: 3, deltaMode: 1 }))).toEqual({
      kind: "pan",
      px: 48,
    });
    expect(wheelIntent(wheel({ deltaX: 1, deltaMode: 2 }), 500)).toEqual({ kind: "pan", px: 500 });
  });

  it("reads a delta an event leaves out as none (a synthetic event)", () => {
    const partial = { deltaY: 200, shiftKey: true } as unknown as Parameters<typeof wheelIntent>[0];
    expect(wheelIntent(partial)).toEqual({ kind: "pan", px: 200 });
    const plain = { deltaY: 200 } as unknown as Parameters<typeof wheelIntent>[0];
    expect(wheelIntent(plain)).toEqual({ kind: "scroll" });
  });

  it("does nothing for an empty sideways or zoom event", () => {
    expect(wheelIntent(wheel({ shiftKey: true }))).toEqual({ kind: "none" });
    expect(wheelIntent(wheel({ ctrlKey: true }))).toEqual({ kind: "none" });
  });
});

const key = (k: string, over: Partial<Parameters<typeof timelineKey>[0]> = {}) =>
  timelineKey({ key: k, ctrlKey: false, metaKey: false, altKey: false, target: null, ...over });

describe("timelineKey", () => {
  it("moves through the years with ← and →", () => {
    expect(key("ArrowLeft")).toEqual({ kind: "pan", dir: -1 });
    expect(key("ArrowRight")).toEqual({ kind: "pan", dir: 1 });
  });

  it("scrolls the Lanes with ↑ and ↓", () => {
    expect(key("ArrowUp")).toEqual({ kind: "scroll", dir: -1 });
    expect(key("ArrowDown")).toEqual({ kind: "scroll", dir: 1 });
  });

  it("zooms with + and − (= and _ too, the same keys unshifted or shifted) and fits with 0", () => {
    for (const k of ["+", "="]) expect(key(k)).toEqual({ kind: "zoom", factor: 0.5 });
    for (const k of ["-", "_", "−"]) expect(key(k)).toEqual({ kind: "zoom", factor: 2 });
    expect(key("0")).toEqual({ kind: "fit" });
  });

  it("leaves other keys and app shortcuts (Ctrl, ⌘, Alt) alone", () => {
    expect(key("a")).toBeNull();
    expect(key("ArrowLeft", { altKey: true })).toBeNull();
    expect(key("0", { metaKey: true })).toBeNull();
    expect(key("=", { ctrlKey: true })).toBeNull();
  });

  it("never acts while typing in a field", () => {
    const input = document.createElement("input");
    const area = document.createElement("textarea");
    expect(key("ArrowLeft", { target: input })).toBeNull();
    expect(key("0", { target: area })).toBeNull();
    // A button in the Timeline is not a field.
    expect(key("0", { target: document.createElement("button") })).toEqual({ kind: "fit" });
  });
});

describe("wheelHintDue", () => {
  it("is due on the first plain wheel on a Device, a missing setting being not seen", () => {
    expect(wheelHintDue({ kind: "scroll" }, undefined)).toBe(true);
    expect(wheelHintDue({ kind: "scroll" }, false)).toBe(true);
  });

  it("never comes back once seen", () => {
    expect(wheelHintDue({ kind: "scroll" }, true)).toBe(false);
  });

  it("is not due for a wheel that already zooms or moves", () => {
    expect(wheelHintDue({ kind: "zoom", factor: 2 }, false)).toBe(false);
    expect(wheelHintDue({ kind: "pan", px: 10 }, false)).toBe(false);
  });
});
