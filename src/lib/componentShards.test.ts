// scripts/component-shards.mjs divides the component specs between CI's
// machines. What it must never do is leave one out.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { componentSpecs, parseShard, shardSpecs } from "../../scripts/component-shards.mjs";

const onDisk = readdirSync("cypress/component", { recursive: true })
  .map((f) => String(f).replace(/\\/g, "/"))
  .filter((f) => f.endsWith(".cy.ts"))
  .sort();

describe("shardSpecs", () => {
  it("gives every component spec of the folder to exactly one machine", () => {
    expect(onDisk.length).toBeGreaterThan(0);
    expect(shardSpecs(componentSpecs(), 3).flat().sort()).toEqual(onDisk);
  });

  it("still runs a spec with no recorded time, and ignores a time with no spec", () => {
    const parts = shardSpecs(["a", "new", "b"], 2, { a: 300, b: 250, gone: 9000 });
    expect(parts).toEqual([["a"], ["b", "new"]]);
  });

  it("balances by time, not by count", () => {
    expect(shardSpecs(["a", "b", "c", "d"], 2, { a: 90, b: 30, c: 30, d: 30 })).toEqual([["a"], ["b", "c", "d"]]);
  });
});

describe("parseShard", () => {
  it("reads a part, and refuses what names none", () => {
    expect(parseShard("2/3")).toEqual([2, 3]);
    for (const bad of ["", "0/3", "4/3", "2", "2/0", "a/b", "--no-build"]) expect(() => parseShard(bad)).toThrow();
  });
});

describe("the workflows that run them", () => {
  for (const file of ["components.yml", "nightly-e2e.yml"])
    it(`${file} starts one machine for each part`, () => {
      const text = readFileSync(`.github/workflows/${file}`, "utf8");
      const job = text.slice(text.indexOf("name: Component tests ${{ matrix.shard }}"));
      const machines = JSON.parse(/shard: (\[[\d, ]+\])/.exec(job)![1]) as number[];
      const shards = Number(/shard: \$\{\{ matrix\.shard \}\}\/(\d+)/.exec(job)![1]);
      expect(machines).toEqual(Array.from({ length: shards }, (_, i) => i + 1));
    });
});
