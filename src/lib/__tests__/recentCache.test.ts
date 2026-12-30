// The Map's cache of decoded height tiles (`recentCache.ts`): the latest few
// kept, and a failed read tried again rather than remembered as missing.
import { describe, expect, it } from "vitest";
import { recentCache } from "../recentCache";

describe("recentCache", () => {
  it("reads a key once while it is kept", async () => {
    let reads = 0;
    const get = recentCache(2, async (k) => (reads++, k.length));
    expect(await get("abc")).toBe(3);
    expect(await get("abc")).toBe(3);
    expect(reads).toBe(1);
  });

  it("forgets the least recently used past its size", async () => {
    const read: string[] = [];
    const get = recentCache(2, async (k) => (read.push(k), k));
    await get("a");
    await get("b");
    await get("a");
    await get("c"); // b goes
    await get("a");
    await get("b");
    expect(read).toEqual(["a", "b", "c", "b"]);
  });

  it("reads again after a read that failed, or found nothing", async () => {
    let fail = 2;
    const get = recentCache(4, async (k) => {
      if (fail-- === 2) throw new Error("network");
      if (fail === 0) return null;
      return k;
    });
    expect(await get("a")).toBeNull();
    expect(await get("a")).toBeNull();
    expect(await get("a")).toBe("a");
  });
});
