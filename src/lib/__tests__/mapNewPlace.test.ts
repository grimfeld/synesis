// New Place here on the Map (#567): a finger held still offers it, a drag
// never does, and the point pressed becomes the New Place window's position.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HOLD_SLOP, HoldWatch, newPlaceFields } from "../mapNewPlace";
import { HOLD_MS } from "../timelineInput";

describe("HoldWatch", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const watch = () => {
    const held: { x: number; y: number }[] = [];
    return { held, w: new HoldWatch((at) => held.push(at)) };
  };

  it("hears a finger held still for the hold's time, where it was put down", () => {
    const { held, w } = watch();
    w.down(1, 100, 200);
    vi.advanceTimersByTime(HOLD_MS - 1);
    expect(held).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(held).toEqual([{ x: 100, y: 200 }]);
    expect(w.up(1)).toBe(true);
  });

  it("allows a finger's tremble, within the slop", () => {
    const { held, w } = watch();
    w.down(1, 100, 200);
    w.move(1, 100 + HOLD_SLOP - 1, 200);
    vi.advanceTimersByTime(HOLD_MS);
    expect(held).toHaveLength(1);
  });

  it("hears nothing from a drag, even one that then stays still", () => {
    const { held, w } = watch();
    w.down(1, 100, 200);
    w.move(1, 100 + HOLD_SLOP + 1, 200);
    w.move(1, 100, 200);
    vi.advanceTimersByTime(HOLD_MS * 2);
    expect(held).toEqual([]);
    expect(w.up(1)).toBe(false);
  });

  it("hears nothing from a press lifted before its time", () => {
    const { held, w } = watch();
    w.down(1, 100, 200);
    vi.advanceTimersByTime(HOLD_MS - 100);
    expect(w.up(1)).toBe(false);
    vi.advanceTimersByTime(HOLD_MS);
    expect(held).toEqual([]);
  });

  it("hears nothing when a second finger joins: a pinch held still is a pinch", () => {
    const { held, w } = watch();
    w.down(1, 100, 200);
    w.down(2, 160, 200);
    vi.advanceTimersByTime(HOLD_MS * 2);
    w.up(1);
    vi.advanceTimersByTime(HOLD_MS * 2);
    expect(held).toEqual([]);
  });

  it("hears nothing once cancelled: the browser took the touch, or the Map began to move", () => {
    const { held, w } = watch();
    w.down(1, 100, 200);
    w.cancel();
    vi.advanceTimersByTime(HOLD_MS * 2);
    expect(held).toEqual([]);
  });

  it("ignores another finger's move", () => {
    const { held, w } = watch();
    w.down(1, 100, 200);
    w.move(7, 400, 400);
    vi.advanceTimersByTime(HOLD_MS);
    expect(held).toHaveLength(1);
  });

  it("starts afresh on the next press", () => {
    const { held, w } = watch();
    w.down(1, 100, 200);
    w.move(1, 160, 200);
    w.up(1);
    w.down(2, 10, 20);
    vi.advanceTimersByTime(HOLD_MS);
    expect(held).toEqual([{ x: 10, y: 20 }]);
  });
});

describe("newPlaceFields", () => {
  it("gives the New Place window the point's latitude and longitude, to about a metre", () => {
    expect(newPlaceFields({ lat: 31.778_123_456, lng: 35.235_987_654 })).toEqual({ lat: "31.77812", lon: "35.23599" });
  });

  it("drops the zeros a round number would carry", () => {
    expect(newPlaceFields({ lat: 30, lng: 35.5 })).toEqual({ lat: "30", lon: "35.5" });
  });

  it("brings a longitude from a world drawn again beside the first back between -180 and 180", () => {
    expect(newPlaceFields({ lat: 10, lng: 395.25 })).toEqual({ lat: "10", lon: "35.25" });
    expect(newPlaceFields({ lat: -10, lng: -324.75 })).toEqual({ lat: "-10", lon: "35.25" });
  });
});
