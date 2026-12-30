// Taps and double taps by finger, read from pointer events: the Map's Border
// drawing places a corner on a tap and closes the Border on a double tap, which
// the map library does not report as a double click the way Leaflet did.
import { describe, expect, it } from "vitest";
import { tapRecognizer, type TapPointer } from "../taps";

const finger = (x: number, y: number, t: number, id = 1): TapPointer => ({ id, type: "touch", x, y, t });

/** Down and up at one spot, `ms` apart. */
function tapAt(r: ReturnType<typeof tapRecognizer>, x: number, y: number, t: number, ms = 80) {
  r.down(finger(x, y, t));
  return r.up(finger(x, y, t + ms));
}

describe("tapRecognizer", () => {
  it("reads a finger put down and lifted in place as a tap where it was lifted", () => {
    const r = tapRecognizer();
    expect(tapAt(r, 100, 120, 0)).toEqual({ kind: "tap", x: 100, y: 120 });
  });

  it("reads a second tap close by, soon after, as a double tap", () => {
    const r = tapRecognizer();
    tapAt(r, 100, 120, 0);
    expect(tapAt(r, 106, 116, 250)).toEqual({ kind: "double", x: 106, y: 116 });
  });

  it("reads a third tap after a double tap as a tap again", () => {
    const r = tapRecognizer();
    tapAt(r, 100, 120, 0);
    tapAt(r, 100, 120, 200);
    expect(tapAt(r, 100, 120, 400)?.kind).toBe("tap");
  });

  it("keeps two taps far apart, or slow, as two taps", () => {
    const r = tapRecognizer();
    tapAt(r, 100, 120, 0);
    expect(tapAt(r, 200, 120, 200)?.kind).toBe("tap");
    expect(tapAt(r, 200, 120, 900)?.kind).toBe("tap");
  });

  it("reads no tap from a drag", () => {
    const r = tapRecognizer();
    r.down(finger(100, 120, 0));
    r.move(finger(130, 120, 40));
    expect(r.up(finger(100, 120, 80))).toBeNull();
  });

  it("reads no tap from a long press", () => {
    const r = tapRecognizer();
    expect(tapAt(r, 100, 120, 0, 900)).toBeNull();
  });

  it("reads no tap from a pinch, from either finger", () => {
    const r = tapRecognizer();
    r.down(finger(100, 120, 0, 1));
    r.down(finger(200, 120, 10, 2));
    expect(r.up(finger(100, 120, 60, 1))).toBeNull();
    expect(r.up(finger(200, 120, 70, 2))).toBeNull();
    // The next single finger taps again.
    expect(tapAt(r, 100, 120, 500)?.kind).toBe("tap");
  });

  it("reads no tap from a gesture the browser cancelled", () => {
    const r = tapRecognizer();
    r.down(finger(100, 120, 0));
    r.cancel(1);
    expect(r.up(finger(100, 120, 50))).toBeNull();
  });

  it("leaves a mouse or a pen to their own clicks", () => {
    const r = tapRecognizer();
    r.down({ id: 1, type: "mouse", x: 100, y: 120, t: 0 });
    expect(r.up({ id: 1, type: "mouse", x: 100, y: 120, t: 50 })).toBeNull();
    r.down({ id: 2, type: "pen", x: 100, y: 120, t: 100 });
    expect(r.up({ id: 2, type: "pen", x: 100, y: 120, t: 150 })).toBeNull();
  });
});
