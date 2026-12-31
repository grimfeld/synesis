import { expect, it } from "vitest";
import { inTurn } from "./inTurn";
import { flushPending } from "./pending";

/** An edit that is over when told so. */
function held(log: string[], name: string) {
  let end!: { ok: () => void; fail: (e: Error) => void };
  const over = new Promise<void>((ok, fail) => (end = { ok, fail }));
  const edit = async () => {
    log.push(name);
    await over;
    return name;
  };
  return { edit, ...end };
}
const settle = () => new Promise((r) => setTimeout(r, 0));

it("runs a page's edits one after the other, and another page's at once", async () => {
  const log: string[] = [];
  const [a, b, c] = ["a", "b", "c"].map((n) => held(log, n));
  const first = inTurn("p", a.edit);
  const second = inTurn("p", b.edit);
  void inTurn("q", c.edit);
  await settle();
  expect(log).toEqual(["a", "c"]);
  a.ok();
  expect(await first).toBe("a");
  await settle();
  expect(log).toEqual(["a", "c", "b"]);
  b.ok();
  expect(await second).toBe("b");
  c.ok();
});

it("runs an edit after one that failed, whose caller hears of it", async () => {
  const log: string[] = [];
  const a = held(log, "a");
  const first = inTurn("p", a.edit);
  const second = inTurn("p", async () => "b");
  a.fail(new Error("disk full"));
  await expect(first).rejects.toThrow("disk full");
  expect(await second).toBe("b");
});

it("a flush waits for every edit asked for", async () => {
  const log: string[] = [];
  const [a, b] = ["a", "b"].map((n) => held(log, n));
  void inTurn("p", a.edit);
  void inTurn("p", b.edit);
  let flushed = false;
  const flush = flushPending().then(() => (flushed = true));
  a.ok();
  await settle();
  expect(log).toEqual(["a", "b"]);
  expect(flushed).toBe(false);
  b.ok();
  await flush;
});
