// One write at a time per page, none dropped, Vitest: `npm run test:unit`.
import { describe, expect, it } from "vitest";
import { createTurns } from "../turns";

function deferred() {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
const settle = () => new Promise((r) => setTimeout(r));

describe("createTurns", () => {
  it("runs one at a time per key, in the order asked", async () => {
    const turns = createTurns();
    const slow = deferred();
    const ran: string[] = [];
    const first = turns.take("a", async () => {
      ran.push("first");
      await slow.promise;
      return 1;
    });
    const second = turns.take("a", async () => (ran.push("second"), 2));
    const other = turns.take("b", async () => (ran.push("other"), 3));
    expect(await other).toBe(3);
    expect(ran).toEqual(["first", "other"]);
    slow.resolve();
    expect([await first, await second]).toEqual([1, 2]);
    expect(ran).toEqual(["first", "other", "second"]);
  });

  it("a failure is its own: what waits behind it still runs", async () => {
    const turns = createTurns();
    const first = turns.take("a", () => Promise.reject(new Error("disk full")));
    const second = turns.take("a", async () => "written");
    await expect(first).rejects.toThrow("disk full");
    expect(await second).toBe("written");
  });

  it("`settled` waits for everything asked, what joined meanwhile included", async () => {
    const turns = createTurns();
    await turns.settled();
    const [one, two] = [deferred(), deferred()];
    let done = false;
    void turns.take("a", () => one.promise);
    const all = turns.settled().then(() => (done = true));
    void turns.take("a", () => two.promise);
    one.resolve();
    await settle();
    expect(done).toBe(false);
    two.resolve();
    await all;
    expect(done).toBe(true);
  });
});
