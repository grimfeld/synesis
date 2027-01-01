// How CI's machines share the component specs (scripts/component-tests.mjs
// --shard): by the time each took on CI, as recorded in
// cypress/component/durations.json. The list is only a guide to an even
// division: the specs come from the folder, so one missing from it still runs,
// and one it names that is not there changes nothing.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { listSpecs, split } from "./e2e-night.mjs";

const FOLDER = "cypress/component/";
const DURATIONS = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", FOLDER, "durations.json"), "utf8"));

/** Seconds counted for a spec with no recorded time: about the average of those that have one. */
const UNKNOWN = 200;

/** Every component spec, by its path in cypress/component. */
export const componentSpecs = () => listSpecs("component").map((s) => s.spec.slice(FOLDER.length));

/** The specs of each of `shards` machines, the longest first. */
export const shardSpecs = (specs, shards, seconds = DURATIONS) =>
  split(specs.map((spec) => ({ spec, size: seconds[spec] ?? UNKNOWN })), shards);

/** `2/3` as `[2, 3]`. Anything that names no part is an error: it must not run nothing, or everything. */
export function parseShard(text) {
  const [, shard, shards] = (/^(\d+)\/(\d+)$/.exec(text) ?? []).map(Number);
  if (!(shard >= 1 && shard <= shards)) throw new Error(`--shard takes a part such as 2/3, not "${text}"`);
  return [shard, shards];
}
