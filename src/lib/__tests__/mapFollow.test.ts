// Following a Journey on the Map (spec #544): the steps the follow panel goes
// through, and the keys that move it.
import { describe, expect, it } from "vitest";
import { journeySteps, stepAfterKey } from "../mapFollow";

const stop = (
  target: string,
  status: "ok" | "no_coords" | "unresolved" | "not_a_place",
  doc: { id: string; title: string; lat: number | null; lon: number | null } | null,
) => ({ target, status, doc });

// Paul's second missionary journey as the demo Vault writes it: out from
// Antioch and back to it, Troas with no coordinates.
const PAUL = [
  stop("Antioch", "ok", { id: "a", title: "Antioch", lat: 36.2, lon: 36.16 }),
  stop("Troas", "no_coords", { id: "t", title: "Troas", lat: null, lon: null }),
  stop("Corinth", "ok", { id: "c", title: "Corinth", lat: 37.9, lon: 22.9 }),
  stop("Lystra", "unresolved", null),
  stop("Antioch", "ok", { id: "a", title: "Antioch", lat: 36.2, lon: 36.16 }),
];

describe("journeySteps", () => {
  it("is every Stop in travel order, numbered from 1", () => {
    expect(journeySteps(PAUL).map((s) => [s.n, s.title])).toEqual([
      [1, "Antioch"],
      [2, "Troas"],
      [3, "Corinth"],
      [4, "Lystra"],
      [5, "Antioch"],
    ]);
  });

  it("makes a Place visited twice two Steps, each with its own key and number", () => {
    const steps = journeySteps(PAUL).filter((s) => s.place === "a");
    expect(steps.map((s) => s.n)).toEqual([1, 5]);
    expect(steps[0].key).not.toEqual(steps[1].key);
  });

  it("keeps a Stop with no position, with no point to go to and why", () => {
    const [, troas, , lystra] = journeySteps(PAUL);
    expect(troas).toMatchObject({ place: "t", at: null, status: "no_coords" });
    // Named as written when no page answers the link.
    expect(lystra).toMatchObject({ place: null, title: "Lystra", at: null, status: "unresolved" });
  });

  it("gives a drawable Stop its position", () => {
    expect(journeySteps(PAUL)[2].at).toEqual([37.9, 22.9]);
  });

  it("is empty for a Journey with no Stops", () => {
    expect(journeySteps([])).toEqual([]);
  });
});

describe("stepAfterKey", () => {
  it("goes back with Left and Up, on with Right and Down", () => {
    expect(stepAfterKey("ArrowLeft", 2, 5)).toBe(1);
    expect(stepAfterKey("ArrowUp", 2, 5)).toBe(1);
    expect(stepAfterKey("ArrowRight", 2, 5)).toBe(3);
    expect(stepAfterKey("ArrowDown", 2, 5)).toBe(3);
  });

  it("goes nowhere before the first or past the last", () => {
    expect(stepAfterKey("ArrowLeft", 0, 5)).toBeNull();
    expect(stepAfterKey("ArrowRight", 4, 5)).toBeNull();
  });

  it("goes to the first with Home and the last with End", () => {
    expect(stepAfterKey("Home", 3, 5)).toBe(0);
    expect(stepAfterKey("End", 1, 5)).toBe(4);
    expect(stepAfterKey("Home", 0, 5)).toBeNull();
  });

  it("ignores other keys", () => {
    expect(stepAfterKey("Enter", 2, 5)).toBeNull();
  });
});
