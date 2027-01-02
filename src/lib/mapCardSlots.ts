// Which Map cards hold a live map (spec #627, ticket #630). A browser keeps
// only a few WebGL maps alive and blanks the oldest past that, so a page of
// Map cards never makes them all at once: a card that comes into view asks
// for a turn to draw its still picture (`want`), draws while it holds one,
// gives it back once the picture is taken (`drawn`), and shows the picture
// from then on. One card at most is live, the one last tapped or clicked
// (`wake`); waking another puts the first back to its picture. So a page never
// holds more than `limit` drawing maps and one live one, whatever its size.
// A card whose map cannot be made, or whose picture cannot be taken, gives
// its turn back too (`failed`) and shows its map as it is, so one card never
// keeps the others from drawing; it tries again once it has left the view.

/**
 * `draw`: holds a turn to draw its picture; `live`: tapped, the map moves;
 * `failed`: its picture could not be drawn, it shows its map as it is;
 * `wait`: in line; `idle`: none of these.
 */
export type MapCardPhase = "idle" | "wait" | "draw" | "live" | "failed";

export interface MapCardSlots {
  /** Ask for a turn to draw (a card came into view without its picture). */
  want(id: string): void;
  /** The picture is taken: the turn goes to the next card in line. */
  drawn(id: string): void;
  /** Its map could not be made, or its picture taken: the turn goes to the next, and it asks no more while in view. */
  failed(id: string): void;
  /** Make `id` the live card; the one before goes back to its picture. */
  wake(id: string): void;
  /** `id` stops being live (it left the view, or the page is closing it); one that failed may try again. */
  sleep(id: string): void;
  /** The card is gone: its turn, its place in line and its life go with it. */
  leave(id: string): void;
  phaseOf(id: string): MapCardPhase;
  subscribe(listener: () => void): () => void;
}

export function createMapCardSlots(limit: number): MapCardSlots {
  const waiting: string[] = [];
  const drawing = new Set<string>();
  const failed = new Set<string>();
  let live: string | null = null;
  const listeners = new Set<() => void>();

  const grant = () => {
    while (drawing.size < limit && waiting.length > 0) drawing.add(waiting.shift()!);
  };
  const changed = () => {
    grant();
    for (const l of [...listeners]) l();
  };
  const unqueue = (id: string) => {
    const i = waiting.indexOf(id);
    if (i >= 0) waiting.splice(i, 1);
  };

  return {
    want(id) {
      if (live === id || drawing.has(id) || failed.has(id) || waiting.includes(id)) return;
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
      failed.add(id);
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
      if (failed.delete(id) || wasLive) changed();
    },
    leave(id) {
      drawing.delete(id);
      unqueue(id);
      failed.delete(id);
      if (live === id) live = null;
      changed();
    },
    phaseOf(id) {
      if (live === id) return "live";
      if (drawing.has(id)) return "draw";
      if (failed.has(id)) return "failed";
      return waiting.includes(id) ? "wait" : "idle";
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/**
 * The app's one set: two cards draw at a time, plus the live one and an
 * enlarged Map, four WebGL maps at most, well under what phones keep (8 or more).
 */
export const mapCardSlots = createMapCardSlots(2);
