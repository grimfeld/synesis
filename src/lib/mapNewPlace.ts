// New Place here on the Map (#567): right-clicking empty land, or a finger
// held still on it, offers a New Place at that point. What tells a hold from
// a drag, and the position the New Place window is given.
import { HOLD_MS } from "./timelineInput";

/**
 * How far a held finger may tremble, in pixels, and still be held still:
 * past it the press is a drag, which moves the Map and offers nothing.
 */
export const HOLD_SLOP = 8;

/**
 * A finger held still on the Map for `HOLD_MS` (the Timeline's hold, #446):
 * fed the Map's touch presses by pointer id, it calls `onHold` once with
 * where the finger went down. A drag, a second finger, a lift before its time
 * or `cancel` (the browser took the touch, the Map began to move) hear nothing.
 */
export class HoldWatch {
  private fingers = new Set<number>();
  private press: { id: number; x: number; y: number } | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private fired = false;

  constructor(
    private readonly onHold: (at: { x: number; y: number }) => void,
    private readonly ms = HOLD_MS,
  ) {}

  down(id: number, x: number, y: number) {
    this.fingers.add(id);
    this.cancel();
    this.fired = false;
    if (this.fingers.size !== 1) return;
    const press = (this.press = { id, x, y });
    this.timer = setTimeout(() => {
      this.timer = null;
      this.press = null;
      this.fired = true;
      this.onHold({ x: press.x, y: press.y });
    }, this.ms);
  }

  move(id: number, x: number, y: number) {
    const p = this.press;
    if (p && p.id === id && Math.hypot(x - p.x, y - p.y) > HOLD_SLOP) this.cancel();
  }

  /** The finger lifted: whether its press was a hold, so what lifting it would do is the hold's. */
  up(id: number): boolean {
    this.fingers.delete(id);
    this.cancel();
    const held = this.fired;
    this.fired = false;
    return held;
  }

  /** No hold now: the press waiting is dropped. */
  cancel() {
    if (this.timer != null) clearTimeout(this.timer);
    this.timer = null;
    this.press = null;
  }

  /** Every finger gone, as when the Map goes away. */
  reset() {
    this.cancel();
    this.fingers.clear();
    this.fired = false;
  }
}

/** Five decimals: about a metre, finer than any Place is known. */
const DECIMALS = 5;

const decimal = (n: number) => String(Number(n.toFixed(DECIMALS)));

/**
 * The New Place window's position for a point on the Map: its latitude and
 * longitude as the window's fields hold them, the longitude of a world drawn
 * again beside the first brought back between -180 and 180.
 */
export function newPlaceFields(at: { lat: number; lng: number }): { lat: string; lon: string } {
  const lng = ((((at.lng + 180) % 360) + 360) % 360) - 180;
  return { lat: decimal(at.lat), lon: decimal(lng) };
}
