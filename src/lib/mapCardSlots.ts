// Which Map cards hold a live map (spec #627, ticket #630). A browser keeps
// only a few WebGL maps alive and blanks the oldest past that, so a page of
// Map cards never makes them all at once: a card that comes into view asks
// for a turn to draw its still picture (`want`), draws while it holds one,
// gives it back once the picture is taken (`drawn`), and shows the picture
// from then on. One card at most is live, the one last tapped or clicked
// (`wake`); waking another puts the first back to its picture. So a page never
// holds more than `limit` drawing maps, `limit` failed ones and one live one,
// whatever its size.
// A card whose map cannot be made, or whose picture cannot be taken, gives
// its turn back too (`failed`) and shows its map as it is, so one card never
// keeps the others from drawing; it tries again once it has left the view.
// No more than `limit` failed cards keep their map: the others are `spent`,
// showing the picture they had or saying they could not be drawn, so failures
// never add up to more maps than the browser keeps. A card that leaves the
// view (`sleep`) gives up its place in line and its turn, so the cards on
// screen are drawn first.

/**
 * `draw`: holds a turn to draw its picture; `live`: tapped, the map moves;
 * `failed`: its picture could not be drawn, it shows its map as it is;
 * `spent`: failed too, past the failed cards that keep a map: no map;
 * `wait`: in line; `idle`: none of these.
 */
export type MapCardPhase = "idle" | "wait" | "draw" | "live" | "failed" | "spent";

export interface MapCardSlots {
  /** Ask for a turn to draw (a card came into view without its picture). */
  want(id: string): void;
  /** The picture is taken: the turn goes to the next card in line. */
  drawn(id: string): void;
  /** Its map could not be made, or its picture taken: the turn goes to the next, and it asks no more while in view. */
  failed(id: string): void;
  /** Make `id` the live card; the one before goes back to its picture. */
  wake(id: string): void;
  /**
   * `id` left the view, or the page rests it: it stops being live, gives up
   * its place in line and its turn to draw, and one that failed may try again.
   */
  sleep(id: string): void;
  /** The card is gone: its turn, its place in line and its life go with it. */
  leave(id: string): void;
  phaseOf(id: string): MapCardPhase;
  subscribe(listener: () => void): () => void;
}

export function createMapCardSlots(limit: number): MapCardSlots {
  const waiting: string[] = [];
  const drawing = new Set<string>();
  // Failed cards, in the order they failed: the first `limit` keep their map.
  const failed: string[] = [];
  let live: string | null = null;
  const listeners = new Set<() => void>();

  const grant = () => {
    while (drawing.size < limit && waiting.length > 0) drawing.add(waiting.shift()!);
  };
  const changed = () => {
    grant();
    for (const l of [...listeners]) l();
  };
  const drop = (list: string[], id: string) => {
    const i = list.indexOf(id);
    if (i >= 0) list.splice(i, 1);
    return i >= 0;
  };
  const unqueue = (id: string) => drop(waiting, id);

  return {
    want(id) {
      if (live === id || drawing.has(id) || failed.includes(id) || waiting.includes(id)) return;
      waiting.push(id);
      changed();
    },
    drawn(id) {
      drawing.delete(id);
      unqueue(id);
      changed();
    },
    failed(id) {
      drawing.delete(id);
      unqueue(id);
      if (!failed.includes(id)) failed.push(id);
      changed();
    },
    wake(id) {
      // A card drawing keeps its map: it is live now, and its turn goes to the next.
      drawing.delete(id);
      unqueue(id);
      live = id;
      changed();
    },
    sleep(id) {
      const wasLive = live === id;
      if (wasLive) live = null;
      const gave = drawing.delete(id);
      const left = unqueue(id);
      if (drop(failed, id) || wasLive || gave || left) changed();
    },
    leave(id) {
      drawing.delete(id);
      unqueue(id);
      drop(failed, id);
      if (live === id) live = null;
      changed();
    },
    phaseOf(id) {
      if (live === id) return "live";
      if (drawing.has(id)) return "draw";
      const f = failed.indexOf(id);
      if (f >= 0) return f < limit ? "failed" : "spent";
      return waiting.includes(id) ? "wait" : "idle";
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/**
 * The app's one set: two cards draw at a time, two failed ones keep their map,
 * plus the live one and an enlarged Map: six WebGL maps at most, under what
 * phones keep (8 or more).
 */
export const mapCardSlots = createMapCardSlots(2);
