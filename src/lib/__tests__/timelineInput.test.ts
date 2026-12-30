// One job per gesture on the Timeline (#382): wheel, keys, the wheel hint.
// Vitest: `npm run test:unit`.
import { describe, expect, it } from "vitest";
import {
  dragStarted,
  keyGesture,
  timelineKey,
  wheelBurst,
  WHEEL_GESTURE_MS,
  wheelHintDue,
  wheelIntent,
  spotDate,
  yearUnder,
} from "../timelineInput";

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
  it("leaves alone a key from outside the Timeline, such as a popover it opened", () => {
    const host = document.createElement("div");
    const inside = document.createElement("button");
    host.appendChild(inside);
    // A portaled popover's list: React bubbles its keys to the Timeline.
    const popover = document.createElement("button");
    document.body.append(host, popover);
    const press = (target: EventTarget) =>
      timelineKey({ key: "ArrowLeft", ctrlKey: false, metaKey: false, altKey: false, target }, host);
    expect(press(popover)).toBe(null);
    expect(press(inside)).toEqual({ kind: "pan", dir: -1 });
    expect(press(host)).toEqual({ kind: "pan", dir: -1 });
  });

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

/** A fresh gesture id each call, as the view's counter gives them. */
const counter = () => {
  let n = 0;
  return () => `g-${++n}`;
};

describe("wheelBurst", () => {
  it("keeps one id for wheel events of one kind closer than the pause", () => {
    const next = counter();
    const a = wheelBurst(null, "zoom", 1000, next);
    const b = wheelBurst(a, "zoom", 1000 + WHEEL_GESTURE_MS - 1, next);
    const c = wheelBurst(b, "zoom", 1000 + 2 * WHEEL_GESTURE_MS - 2, next);
    expect([a.id, b.id, c.id]).toEqual(["g-1", "g-1", "g-1"]);
    expect(WHEEL_GESTURE_MS).toBe(300);
  });

  it("starts a new gesture after a pause", () => {
    const next = counter();
    const a = wheelBurst(null, "pan", 1000, next);
    expect(wheelBurst(a, "pan", 1000 + WHEEL_GESTURE_MS, next).id).toBe("g-2");
  });

  it("starts a new gesture when the kind changes, a move after a zoom", () => {
    const next = counter();
    const a = wheelBurst(null, "zoom", 1000, next);
    const b = wheelBurst(a, "pan", 1010, next);
    expect(b.id).toBe("g-2");
    expect(wheelBurst(b, "zoom", 1020, next).id).toBe("g-3");
  });
});

describe("keyGesture", () => {
  it("makes a held key one step, its repeats keeping the id", () => {
    const next = counter();
    const a = keyGesture(null, false, next);
    const b = keyGesture(a, true, next);
    const c = keyGesture(b, true, next);
    expect([a, b, c]).toEqual(["g-1", "g-1", "g-1"]);
  });

  it("makes each new press a step of its own", () => {
    const next = counter();
    const a = keyGesture(null, false, next);
    expect(keyGesture(a, false, next)).toBe("g-2");
    // A repeat with no press before it (focus came mid-hold) starts one.
    expect(keyGesture(null, true, next)).toBe("g-3");
  });
});

describe("yearUnder", () => {
  const plot = { gutter: 150, width: 600 };

  it("gives the year under a pointer over the plot", () => {
    expect(yearUnder(150, [-1000, 200], plot)).toBe(-1000);
    expect(yearUnder(450, [-1000, 200], plot)).toBe(-400);
    expect(yearUnder(750, [-1000, 200], plot)).toBe(200);
  });

  it("gives none over the gutter, so a zoom there keeps the view's centre", () => {
    expect(yearUnder(149, [-1000, 200], plot)).toBeUndefined();
    expect(yearUnder(0, [-1000, 200], plot)).toBeUndefined();
  });
});

describe("spotDate", () => {
  const plot = { gutter: 150, width: 600 };
  /** The pixel over astronomical `year` in `view`. */
  const at = (year: number, [from, to]: [number, number]) =>
    plot.gutter + ((year - from) / (to - from)) * plot.width;

  it("gives the exact year clicked when single years are wide enough to aim at", () => {
    // 30 px a year: the year whose width holds the pointer.
    expect(spotDate(at(33.5, [32, 52]), [32, 52], plot)).toEqual({
      era_year: 33,
      bce: false,
      certainty: "exact",
    });
    expect(spotDate(at(33.02, [32, 52]), [32, 52], plot)?.era_year).toBe(33);
  });

  it("counts BCE years as people say them: there is no year 0", () => {
    // Astronomical 0 is 1 BCE, -1 is 2 BCE.
    expect(spotDate(at(0.5, [-10, 10]), [-10, 10], plot)).toEqual({
      era_year: 1,
      bce: true,
      certainty: "exact",
    });
    expect(spotDate(at(-0.5, [-10, 10]), [-10, 10], plot)).toEqual({
      era_year: 2,
      bce: true,
      certainty: "exact",
    });
    expect(spotDate(at(1.5, [-10, 10]), [-10, 10], plot)).toEqual({
      era_year: 1,
      bce: false,
      certainty: "exact",
    });
  });

  it("gives a rounded approximate year when single years are too close to aim at", () => {
    // 0.6 px a year: rounded to 25 years. Astronomical -1490.2 is 1492 BCE.
    expect(spotDate(at(-1490.2, [-2000, -1000]), [-2000, -1000], plot)).toEqual({
      era_year: 1500,
      bce: true,
      certainty: "approximate",
    });
    // 3 px a year: rounded to 5 years.
    expect(spotDate(at(1013.4, [1000, 1200]), [1000, 1200], plot)).toEqual({
      era_year: 1015,
      bce: false,
      certainty: "approximate",
    });
  });

  it("rounds to a coarser step the further it is zoomed out", () => {
    // 6000 years on 600 px: 0.1 px a year, rounded to 100 years.
    const all: [number, number] = [-4000, 2000];
    expect(spotDate(at(-1012.5, all), all, plot)).toEqual({
      era_year: 1000,
      bce: true,
      certainty: "approximate",
    });
    // 6 px a year, just short of aiming at one: rounded to 5 years.
    expect(spotDate(at(-1012.5, [-1050, -950]), [-1050, -950], plot)?.era_year).toBe(1015);
    // 8 px a year: the exact year.
    expect(spotDate(at(-1012.5, [-1050, -975]), [-1050, -975], plot)).toEqual({
      era_year: 1014,
      bce: true,
      certainty: "exact",
    });
  });

  it("never rounds to a year 0: it keeps the side of the era clicked", () => {
    const view: [number, number] = [-500, 500];
    expect(spotDate(at(3.5, view), view, plot)).toEqual({
      era_year: 1,
      bce: false,
      certainty: "approximate",
    });
    expect(spotDate(at(-4.5, view), view, plot)).toEqual({
      era_year: 1,
      bce: true,
      certainty: "approximate",
    });
  });

  it("gives none over the gutter", () => {
    expect(spotDate(100, [32, 52], plot)).toBeUndefined();
  });
});

describe("dragStarted", () => {
  const press = { x: 100, y: 50 };
  it("leaves a press that barely moves a click", () => {
    expect(dragStarted(press, press)).toBe(false);
    expect(dragStarted(press, { x: 102, y: 52 })).toBe(false);
  });
  it("is a drag once the pointer has left the click slop, any way", () => {
    expect(dragStarted(press, { x: 104, y: 50 })).toBe(true);
    expect(dragStarted(press, { x: 96, y: 50 })).toBe(true);
    expect(dragStarted(press, { x: 100, y: 55 })).toBe(true);
    expect(dragStarted(press, { x: 103, y: 53 })).toBe(true);
  });
});
