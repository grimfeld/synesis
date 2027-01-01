// A tile made once for every reader of it: the Map's made heights
// (`maplibre.ts`), which the relief's two sources and the contours all read.
import { recentCache } from "./recentCache";
import type { TileId } from "./heightTiles";

/**
 * `make` behind a cache of the `kept` tiles read most recently, shared while
 * one is being made: three readers of a tile make it once. The making takes
 * no reader's abort signal, so one reader leaving stops no other; each reader
 * checks its own once it has the tile. A making that fails, or finds nothing,
 * comes back as null and is not kept. Readers share what comes back: copy it
 * before changing it.
 */
export function sharedTiles<V>(kept: number, make: (t: TileId) => Promise<V | null>): (t: TileId, signal: AbortSignal) => Promise<V | null> {
  const get = recentCache(kept, (key) => {
    const [z, x, y] = key.split("/").map(Number);
    return make({ z, x, y });
  });
  return async (t, signal) => {
    const v = await get(`${t.z}/${t.x}/${t.y}`);
    if (signal.aborted) throw new DOMException("aborted", "AbortError");
    return v;
  };
}
