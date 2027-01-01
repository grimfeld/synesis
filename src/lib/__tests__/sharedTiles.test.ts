// The Map's made height tiles shared by their readers (`sharedTiles.ts`): the
// relief's two sources and the contours read each tile, made once.
import { describe, expect, it } from "vitest";
import { sharedTiles } from "../sharedTiles";

const tile = { z: 13, x: 4890, y: 3290 };

describe("sharedTiles", () => {
  it("makes a tile once for three readers, at once and after", async () => {
    let made = 0;
    const read = sharedTiles(8, async (t) => (made++, new Float32Array([t.z, t.x, t.y])));
    const got = await Promise.all([1, 2, 3].map(() => read(tile, new AbortController().signal)));
    expect(made).toBe(1);
    expect(Array.from(got[0]!)).toEqual([13, 4890, 3290]);
    await read(tile, new AbortController().signal);
    expect(made).toBe(1);
  });

  it("goes on for the other readers when one is aborted", async () => {
    let made = 0;
    let finish!: () => void;
    const read = sharedTiles(8, (t) => {
      made++;
      return new Promise<Float32Array>((ok) => (finish = () => ok(new Float32Array([t.x]))));
    });
    const gone = new AbortController();
    const first = read(tile, gone.signal);
    const second = read(tile, new AbortController().signal);
    gone.abort();
    finish();
    await expect(first).rejects.toMatchObject({ name: "AbortError" });
    expect(Array.from((await second)!)).toEqual([4890]);
    expect(made).toBe(1);
  });

  it("makes a tile again after it failed", async () => {
    let made = 0;
    const read = sharedTiles(8, async () => {
      if (made++ === 0) throw new Error("unreadable");
      return new Float32Array(1);
    });
    expect(await read(tile, new AbortController().signal)).toBeNull();
    expect(await read(tile, new AbortController().signal)).not.toBeNull();
    expect(made).toBe(2);
  });
});
