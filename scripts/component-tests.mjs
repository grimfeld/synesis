#!/usr/bin/env node
// The component tests: Cypress specs of one screen, dialog or component, on
// the engine built to WebAssembly (cypress.component.config.ts).
//
//   npm run test:component                                    all of them, a few at once
//   npm run test:component -- locales.fr --cases "Timeline"   one spec, some of its cases by title
//   npm run test:component -- --no-engine                     keep the engine already in target/web
//   npm run test:component -- --no-build                      keep the whole build in target/component
//   npm run test:component -- --shard 2/3                     the second of three parts, as CI's machines share them
//
// Fails when a spec fails, does not finish, or runs no test.
import { execSync, spawn, spawnSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { availableParallelism } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { componentSpecs, parseShard, shardSpecs } from "./component-shards.mjs";
import { resultName, runArgs, runEnv, readResult, specFailures, WHOLE } from "./cypress-results.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const RESULTS = join(ROOT, "target", "component-results");

const args = process.argv.slice(2);
const flag = (name) => args.includes(name) && args.splice(args.indexOf(name), 1).length > 0;
const noBuild = flag("--no-build");
const noEngine = flag("--no-engine");
const option = (name) => (args.includes(name) ? (args.splice(args.indexOf(name), 2)[1] ?? "") : null);
const cases = option("--cases");
const part = option("--shard");
const [shard, shards] = part === null ? [1, 1] : parseShard(part);

const chosen = componentSpecs().filter((f) => args.length === 0 || args.some((a) => f.includes(a)));
if (chosen.length === 0) throw new Error(`no component spec matches ${args.join(", ") || "at all"}`);
const specs = shardSpecs(chosen, shards)[shard - 1];
if (specs.length === 0) throw new Error(`part ${shard} of ${shards} has no spec`);
if (part !== null) console.log(`Part ${shard} of ${shards}, ${specs.length} of ${chosen.length} specs: ${specs.join(", ")}`);

if (!noBuild) {
  const run = (cmd) => execSync(cmd, { cwd: ROOT, stdio: "inherit" });
  run(`node scripts/build-web.mjs ${noEngine ? "--vault" : "--engine"}`);
  run("npx vite build --mode component --logLevel warn");
}

for (const old of [RESULTS, join(ROOT, "cypress", "screenshots", "component")]) rmSync(old, { recursive: true, force: true });
mkdirSync(RESULTS, { recursive: true });
const failed = [];
let total = 0;

// Without a display Cypress starts one, always number 99: two at once clash.
const xvfb = process.platform === "linux" && !process.env.DISPLAY && spawnSync("which", ["xvfb-run"]).status === 0;

/** Run one spec, and print its output in one piece when it ends. */
async function runSpec(spec, runner) {
  const file = join(RESULTS, resultName(`cypress/component/${spec}`, 1));
  const cypress = ["cypress", "run", "--config-file", "cypress.component.config.ts", "--spec", `cypress/component/${spec}`];
  const only = cases ? ["--expose", `cases=${cases}`] : [];
  const command = ["npx", ...cypress, ...runArgs(), ...only];
  if (xvfb) command.unshift("xvfb-run", "-a", "-n", String(120 + 20 * runner));
  const child = spawn(command[0], command.slice(1), {
    cwd: ROOT,
    shell: process.platform === "win32",
    env: runEnv(file),
  });
  let output = "";
  child.stdout.on("data", (d) => (output += d));
  child.stderr.on("data", (d) => (output += d));
  const code = await new Promise((done) => child.on("close", done));
  const result = readResult(file);
  const bad = specFailures(result, { skips: cases !== null });
  if (bad.length === 0 && code !== 0) bad.push({ title: WHOLE, error: `Cypress ended with ${code}` });
  if (bad.length > 0) {
    console.log(output);
    failed.push(...bad.map((f) => `${spec}: ${f.title}`));
  }
  const ran = result?.tests.filter((t) => t.state !== "pending").length ?? 0;
  total += ran;
  console.log(`${bad.length === 0 ? "✓" : "✗"} ${spec}: ${ran} cases in ${Math.round((result?.ms ?? 0) / 1000)} s`);
}

// Each browser keeps about two cores busy.
const queue = [...specs];
const runners = Math.max(1, Math.floor(availableParallelism() / 2));
await Promise.all(
  Array.from({ length: runners }, async (_, runner) => {
    for (let spec = queue.shift(); spec; spec = queue.shift()) await runSpec(spec, runner);
  }),
);
console.log(`${total} cases in ${specs.length} specs`);
if (failed.length > 0) {
  console.error(`\n${failed.length} failing:\n${failed.map((f) => `  ${f}`).join("\n")}`);
  process.exitCode = 1;
}
