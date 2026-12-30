// scripts/e2e-night.mjs judges the nightly run and scripts/cypress-results.mjs
// a single spec. What they must never do is pass a spec that did not run.
import { describe, expect, it } from "vitest";
import { judge, listSpecs, markdown, split } from "../../scripts/e2e-night.mjs";
import { specFailures, type SpecResult } from "../../scripts/cypress-results.mjs";

const result = (states: Record<string, string>, error = ""): SpecResult => ({
  tests: Object.entries(states).map(([title, state]) => ({ title, state, error: state === "failed" ? `${title} broke` : "" })),
  ms: 60_000,
  error,
});

describe("specFailures", () => {
  it("passes a spec only when it ran a test and every one passed", () => {
    expect(specFailures(result({ a: "passed" }))).toEqual([]);
    expect(specFailures(null)).toHaveLength(1);
    expect(specFailures(result({}))).toHaveLength(1);
    expect(specFailures(result({ a: "passed" }, "crashed"))).toHaveLength(1);
  });

  it("counts a test that was skipped or left pending as a failure", () => {
    expect(specFailures(result({ a: "passed", b: "skipped", c: "pending" })).map((f) => f.title)).toEqual(["b", "c"]);
    expect(specFailures(result({ a: "passed", c: "pending" }), { skips: true })).toEqual([]);
  });
});

describe("judge", () => {
  const read = (all: Record<string, SpecResult>) => (spec: string, attempt: number) => all[`${spec}.${attempt}`] ?? null;

  it("fails a spec with no result, though every other one passed", () => {
    const { failures } = judge(["a", "b"], read({ "a.1": result({ x: "passed" }) }));
    expect(failures.map((f) => f.spec)).toEqual(["b"]);
  });

  it("fails a run that found no spec", () => {
    expect(judge([], read({})).failures).toHaveLength(1);
  });

  it("keeps a case that passed on its second try as a failure, and says so", () => {
    const { failures } = judge(["a"], read({ "a.1": result({ x: "failed", y: "failed" }), "a.2": result({ x: "passed", y: "failed" }) }));
    expect(failures.map((f) => [f.title, f.flaky])).toEqual([["x", true], ["y", false]]);
  });

  it("does not call a spec flaky when both tries failed, one of them as a whole", () => {
    const first = judge(["a"], read({ "a.2": result({ x: "failed", y: "passed" }) })).failures;
    expect(first.map((f) => [f.title, f.flaky])).toEqual([["(the whole spec)", false], ["x", false]]);
    const second = judge(["a"], read({ "a.1": result({ x: "failed" }), "a.2": result({ x: "passed" }, "crashed") })).failures;
    expect(second.map((f) => [f.title, f.flaky])).toEqual([["x", false], ["(the whole spec)", false]]);
  });

  it("calls a failure only one try had flaky, whichever try it was", () => {
    const { failures } = judge(["a"], read({ "a.1": result({ x: "failed", y: "passed" }), "a.2": result({ x: "passed", y: "failed" }) }));
    expect(failures.map((f) => [f.title, f.flaky])).toEqual([["x", true], ["y", true]]);
    expect(judge(["a"], read({ "a.2": result({ x: "passed" }) })).failures.map((f) => f.flaky)).toEqual([true]);
  });

  it("fails a run whose specs all passed when one of its jobs did not", () => {
    const passed = read({ "a.1": result({ x: "passed" }) });
    expect(judge(["a"], passed, { build: "success", e2e: "success" }).failures).toEqual([]);
    expect(judge(["a"], passed, { build: "success", e2e: "failure" }).failures.map((f) => f.title)).toEqual(["(the job e2e)"]);
    expect(judge(["a"], passed, { components: "skipped" }).failures).toHaveLength(1);
  });
});

describe("split", () => {
  it("gives every spec of the suite to exactly one runner", () => {
    const specs = listSpecs("e2e");
    expect(specs.length).toBeGreaterThan(0);
    expect(split(specs, 8).flat().sort()).toEqual(specs.map((s) => s.spec).sort());
  });
});

describe("markdown", () => {
  it("stays under GitHub's limit and says how many it left out", () => {
    const failures = Array.from({ length: 2000 }, (_, i) => ({ spec: "a", title: `case ${i}`, error: "e".repeat(500), flaky: false }));
    const text = markdown({ specs: 1, tests: 2000, ms: 0, failures });
    expect(text.length).toBeLessThan(65_536);
    expect(text).toMatch(/…and \d+ more/);
  });
});
