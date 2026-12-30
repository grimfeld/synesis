#!/usr/bin/env node
// The nightly Cypress run (.github/workflows/nightly-e2e.yml).
//
//   node scripts/e2e-night.mjs run <shard> <shards>   run this runner's part of the suite
//   node scripts/e2e-night.mjs run --spec <spec>...    run these specs, the same way
//   node scripts/e2e-night.mjs report <dir>...        judge every spec from the results of all runners
//
// `run` needs a debug build of the app (`cargo build -p synesis`) and a
// display (`xvfb-run`). Every spec gets the app freshly started with empty
// app data, so one spec cannot slow down or break the next. A spec that fails
// runs once more, only to say whether it fails every time: the run is red
// either way.
//
// `report` starts from the spec files in the checkout, never from the results:
// a spec with no result, or whose result holds no test, is a failure. It
// judges the component specs too, which run in a job of their own
// (scripts/component-tests.mjs), so an engine change that breaks one shows.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { resultName, runArgs, readResult, specFailures, WHOLE } from "./cypress-results.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const RESULTS = join(ROOT, "target", "e2e-night");
const SPEC_TIMEOUT_MS = 30 * 60_000;

/** Every spec of a suite (`e2e` or `component`), as its Cypress config finds them, with its size. */
export function listSpecs(suite = "e2e", root = ROOT) {
  const base = join(root, "cypress", suite);
  return readdirSync(base, { recursive: true })
    .map(String)
    .filter((f) => f.endsWith(".cy.ts"))
    .map((f) => ({ spec: relative(root, join(base, f)).split(sep).join("/"), size: statSync(join(base, f)).size }))
    .sort((a, b) => a.spec.localeCompare(b.spec));
}

/** The specs of each of `shards` runners: the longest first, each to the runner with the least. */
export function split(specs, shards) {
  const bins = Array.from({ length: shards }, () => ({ size: 0, specs: [] }));
  for (const s of [...specs].sort((a, b) => b.size - a.size || a.spec.localeCompare(b.spec))) {
    const least = bins.reduce((min, b) => (b.size < min.size ? b : min));
    least.size += s.size;
    least.specs.push(s.spec);
  }
  return bins.map((b) => b.specs);
}

/**
 * Judge every spec of `specs`. `read(spec, attempt)` gives a try's result, or
 * null when there is none. A failure that the other try did not have is
 * `flaky`; it is still a failure. `jobs` gives the result of each job of the
 * run by name: one that went wrong with every spec passed is a failure too.
 */
export function judge(specs, read, jobs = {}) {
  const failures = [];
  let tests = 0;
  let ms = 0;
  if (specs.length === 0) failures.push({ spec: "cypress/e2e", title: "(the whole suite)", error: "no spec was found", flaky: false });
  for (const spec of specs) {
    const first = read(spec, 1);
    const second = read(spec, 2);
    tests += first?.tests.length ?? 0;
    ms += (first?.ms ?? 0) + (second?.ms ?? 0);
    const bad1 = specFailures(first);
    const bad2 = second ? specFailures(second) : [];
    // A try that broke as a whole says nothing of its cases: it had every failure of the other.
    const had = (bad, f) => bad.some((o) => o.title === f.title || o.title === WHOLE || f.title === WHOLE);
    for (const f of bad1) failures.push({ spec, ...f, flaky: second !== null && !had(bad2, f) });
    // Only the second try failed it: a failure all the same.
    for (const f of bad2) if (!bad1.some((o) => o.title === f.title)) failures.push({ spec, ...f, flaky: !had(bad1, f) });
  }
  if (failures.length === 0)
    for (const [job, result] of Object.entries(jobs))
      if (result !== "success") failures.push({ spec: ".github/workflows/nightly-e2e.yml", title: `(the job ${job})`, error: `it ended with ${result}, though every spec passed`, flaky: false });
  return { specs: specs.length, tests, ms, failures };
}

/** An error's first line, short enough for a list, with nothing in it Markdown or GitHub would act on. */
const short = (text) => {
  const line = text.split("\n").find((l) => l.trim() !== "") ?? "";
  const plain = line.trim().replace(/`/g, "'");
  return plain.length > 240 ? `${plain.slice(0, 240)}…` : plain;
};

/** The report as Markdown: the issue's text, and the run's summary. */
export function markdown({ specs, tests, ms, failures }, { runUrl = "", commit = "" } = {}) {
  const where = [commit && `\`${commit.slice(0, 7)}\``, runUrl && `[run](${runUrl})`].filter(Boolean).join(", ");
  const head = `${tests} cases in ${specs} specs, ${Math.round(ms / 60_000)} minutes of tests${where ? ` (${where})` : ""}.`;
  if (failures.length === 0) return `Every case passed: ${head}\n`;
  const lines = [`**${failures.length} failing**, of ${head}`, ""];
  let spec = "";
  // GitHub refuses an issue longer than 65536 characters.
  let room = 55_000;
  for (const [i, f] of failures.entries()) {
    const item = `- \`${f.title.replace(/`/g, "'")}\`${f.flaky ? " (failed one try of two)" : ""}\n  \`${short(f.error)}\``;
    const block = f.spec === spec ? [item] : [`\n#### \`${f.spec}\`\n`, item];
    room -= block.join("\n").length + 1;
    if (room < 0) {
      lines.push("", `…and ${failures.length - i} more: see the run.`);
      break;
    }
    spec = f.spec;
    lines.push(...block);
  }
  return `${lines.join("\n")}\n`;
}

/** Wait until `url` answers, whatever it says. */
async function answers(url, seconds, init) {
  for (let i = 0; i < seconds * 4; i++) {
    try {
      const r = await fetch(url, { ...init, signal: AbortSignal.timeout(2000) });
      await r.arrayBuffer();
      return;
    } catch {
      await delay(250);
    }
  }
  throw new Error(`${url} did not answer within ${seconds} s`);
}

/** End a process and everything it started. */
async function stop(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const ended = new Promise((r) => child.once("exit", r));
  for (const signal of ["SIGTERM", "SIGKILL"]) {
    try {
      process.kill(-child.pid, signal);
    } catch {
      return;
    }
    if (await Promise.race([ended.then(() => true), delay(5000, false, { ref: false })])) return;
  }
}

async function run(mine, shard) {
  mkdirSync(RESULTS, { recursive: true });
  const app = join(ROOT, "target", "debug", "synesis");
  if (!existsSync(app)) throw new Error("no debug build of the app: cargo build -p synesis");

  // Bundle the packages before the first page asks for them: Vite reloads a page when it finds a new one.
  spawnSync("npx", ["vite", "optimize"], { cwd: ROOT, stdio: "inherit" });
  const started = [];
  const stopAll = () => Promise.all(started.map(stop));
  const log = (name) => openSync(join(RESULTS, name), "a");
  const start = (cmd, args, name, env = {}) => {
    const out = log(name);
    const child = spawn(cmd, args, { cwd: ROOT, detached: true, stdio: ["ignore", out, out], env: { ...process.env, ...env } });
    started.push(child);
    return child;
  };
  // Stopped by hand, take the app and Vite along.
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => stopAll().then(() => process.exit(1)));
  const vite = start("npx", ["vite"], `vite-${shard}.log`);
  let failed = 0;
  try {
    await answers("http://localhost:1420/", 60);
    for (const [i, spec] of mine.entries()) {
      // An earlier run here may have left some: a try that breaks must not read them.
      for (const attempt of [1, 2]) rmSync(join(RESULTS, resultName(spec, attempt)), { force: true });
      for (const attempt of [1, 2]) {
        console.log(`\n=== ${i + 1}/${mine.length} ${spec}${attempt === 2 ? ", again" : ""}`);
        const home = mkdtempSync(join(tmpdir(), "synesis-e2e-app-"));
        const dirs = { XDG_DATA_HOME: join(home, "data"), XDG_CONFIG_HOME: join(home, "config") };
        const running = start("xvfb-run", ["-a", app], `app-${shard}.log`, dirs);
        const file = join(RESULTS, resultName(spec, attempt));
        try {
          await answers("http://127.0.0.1:4321/invoke/get_settings", 60, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: "{}",
          });
          const cypress = spawn("npx", ["cypress", "run", "--spec", spec, ...runArgs()], {
            cwd: ROOT,
            detached: true,
            stdio: ["ignore", "inherit", "inherit"],
            // XDG_CONFIG_HOME stays Cypress's own; XDG_DATA_HOME tells cypress.config.ts where the app's data is.
            env: { ...process.env, XDG_DATA_HOME: dirs.XDG_DATA_HOME, E2E_RESULT: file },
          });
          started.push(cypress);
          const ended = new Promise((r) => cypress.once("exit", (code, signal) => r(code ?? signal)));
          const code = await Promise.race([ended, delay(SPEC_TIMEOUT_MS, "no end in time", { ref: false })]);
          await stop(cypress);
          // Every test passed and Cypress still failed: the result says so, for `report`.
          const result = readResult(file);
          if (code !== 0 && result && specFailures(result).length === 0)
            writeFileSync(file, JSON.stringify({ ...result, error: `Cypress ended with ${code}` }));
        } catch (e) {
          console.error(`${spec}: ${e.message}`);
        } finally {
          await stop(running);
        }
        const bad = specFailures(readResult(file));
        if (bad.length === 0) break;
        if (attempt === 1) failed++;
        for (const f of bad) console.log(`FAILED ${f.title}\n       ${short(f.error)}`);
      }
    }
  } finally {
    await stop(vite);
  }
  console.log(`\n${mine.length - failed} of ${mine.length} specs passed on this runner.`);
  // Not judged here: `report` sees every runner, this one's missing specs included.
}

function report(dirs) {
  // Wherever the results lie in these folders: each runner's are a folder of their own.
  const files = dirs.flatMap((d) => readdirSync(d, { recursive: true }).map((f) => join(d, String(f))));
  const read = (spec, attempt) => {
    const name = resultName(spec, attempt);
    const file = files.find((f) => basename(f) === name);
    return file ? readResult(file) : null;
  };
  const jobs = JSON.parse(process.env.JOBS || "{}");
  const verdict = judge([...listSpecs("e2e"), ...listSpecs("component")].map((s) => s.spec), read, jobs);
  const text = markdown(verdict, { runUrl: process.env.RUN_URL, commit: process.env.GITHUB_SHA });
  mkdirSync(RESULTS, { recursive: true });
  writeFileSync(join(RESULTS, "report.md"), text);
  console.log(text);
  process.exitCode = verdict.failures.length > 0 ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [what, ...args] = process.argv.slice(2);
  if (what === "run" && args[0] === "--spec" && args.length > 1) await run(args.slice(1), "some");
  else if (what === "run") {
    const [shard, shards] = args.map(Number);
    const mine = split(listSpecs(), shards)[shard - 1];
    if (!mine?.length) throw new Error(`runner ${shard} of ${shards} has no spec`);
    await run(mine, shard);
  }
  else if (what === "report") report(args.length ? args : [RESULTS]);
  else throw new Error("e2e-night.mjs run <shard> <shards> | run --spec <spec>... | report <dir>...");
}
