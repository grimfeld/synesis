// The result file of one Cypress spec, for runs that must notice a spec that
// never ran: Cypress writes it when the spec ends (`writeResults`, called by
// both Cypress configs), and a run that never got there leaves none.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

/** Write each spec's result to the file named by E2E_RESULT, when it is set. */
export function writeResults(on) {
  const file = process.env.E2E_RESULT;
  if (!file) return;
  on("after:spec", (_spec, results) => {
    const tests = (results?.tests ?? []).map((t) => ({
      title: t.title.join(" › "),
      state: t.state,
      error: t.displayError ?? "",
    }));
    writeFileSync(file, JSON.stringify({ tests, ms: results?.stats?.duration ?? 0, error: results?.error ?? "" }));
  });
}

/** The file holding a spec's results of one try, in a results folder. The nightly report finds them by it. */
export const resultName = (spec, attempt) => `${spec.replace(/[\\/]/g, "__")}.${attempt}.json`;

/** A result file's content, or null when there is none to read. */
export function readResult(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/** The title of a failure that is of no single test. */
export const WHOLE = "(the whole spec)";

/**
 * What went wrong with a spec; empty only when it ran at least one test and
 * every one passed. With `skips`, skipped tests are no failure (a run by title).
 */
export function specFailures(result, { skips = false } = {}) {
  const whole = (error) => ({ title: WHOLE, error });
  if (!result) return [whole("it did not run to its end")];
  if (result.tests.length === 0) return [whole(result.error || "it ran no test")];
  const bad = result.tests
    .filter((t) => t.state !== "passed" && !(skips && t.state === "pending"))
    .map((t) => ({ title: t.title, error: t.error || `the test was ${t.state}, not run` }));
  if (result.error) bad.push(whole(result.error));
  return bad;
}

/**
 * What every `cypress run` of these scripts takes: screenshots of the specs
 * before it are kept, and the browser is Chrome or Chromium when there is
 * one, else Cypress's own Electron. In Electron a screenshot slows the page's
 * timers for the rest of the spec, so one failure makes the cases after it
 * slow, or fail too.
 */
export function runArgs() {
  const chrome = [
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/opt/pw-browsers/chromium",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].find((p) => existsSync(p));
  return ["--config", "trashAssetsBeforeRuns=false", ...(chrome ? ["--browser", chrome] : [])];
}
