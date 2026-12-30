// Taps and double taps by finger, read from pointer events. The Map's Border
// drawing places a corner on a tap and closes the Border on a double tap; the
// map library only reports double clicks of a mouse, and a phone's synthesized
// clicks do not come on every platform, so a finger is read here instead.
// Pure, so it is tested once (`test:unit`).

/** One pointer event: its pointer, its kind (`pointerType`), where and when (ms). */
export type TapPointer = { id: number; type: string; x: number; y: number; t: number };

export type Tap = { kind: "tap" | "double"; x: number; y: number };

/** Farther than this from where it went down, the finger dragged. */
const SLOP = 10;
/** Held longer than this, it was a press, not a tap. */
const TAP_MS = 500;
/** A second tap within this time... */
const DOUBLE_MS = 350;
/** ...and this distance of the first makes a double tap. */
const DOUBLE_SLOP = 30;

export function tapRecognizer() {
  // The finger down now, if a single one is: a second finger spoils the tap.
  let down: (TapPointer & { moved: boolean }) | null = null;
  let fingers = 0;
  let spoiled = false;
  let last: { x: number; y: number; t: number } | null = null;

  return {
    down(p: TapPointer) {
      if (p.type !== "touch") return;
      fingers++;
      if (fingers > 1) spoiled = true;
      else {
        spoiled = false;
        down = { ...p, moved: false };
      }
    },
    move(p: TapPointer) {
      if (!down || p.id !== down.id) return;
      if (Math.hypot(p.x - down.x, p.y - down.y) > SLOP) down.moved = true;
    },
    up(p: TapPointer): Tap | null {
      if (p.type !== "touch") return null;
      fingers = Math.max(0, fingers - 1);
      const d = down;
      if (!d || p.id !== d.id) return null;
      down = null;
      if (spoiled || d.moved || Math.hypot(p.x - d.x, p.y - d.y) > SLOP || p.t - d.t > TAP_MS) return null;
      const double = !!last && p.t - last.t <= DOUBLE_MS && Math.hypot(p.x - last.x, p.y - last.y) <= DOUBLE_SLOP;
      last = double ? null : { x: p.x, y: p.y, t: p.t };
      return { kind: double ? "double" : "tap", x: p.x, y: p.y };
    },
    cancel(id: number) {
      fingers = Math.max(0, fingers - 1);
      if (down?.id === id) down = null;
    },
  };
}
