import { describe, expect, it } from "vitest";
import { createMapCardSlots } from "./mapCardSlots";

const phases = (slots: ReturnType<typeof createMapCardSlots>, ids: string[]) => ids.map((id) => slots.phaseOf(id));

describe("mapCardSlots", () => {
  it("gives two turns at a time, in the order asked", () => {
    const slots = createMapCardSlots(2);
    for (const id of ["a", "b", "c"]) slots.want(id);
    expect(phases(slots, ["a", "b", "c"])).toEqual(["draw", "draw", "wait"]);
    slots.drawn("a");
    expect(phases(slots, ["a", "b", "c"])).toEqual(["idle", "draw", "draw"]);
  });

  it("takes a card that leaves the view out of the line, so the cards on screen go first", () => {
    const slots = createMapCardSlots(2);
    for (const id of ["a", "b", "c", "d", "e"]) slots.want(id);
    // Scrolled past: c and d are off screen before their turn came.
    slots.sleep("c");
    slots.sleep("d");
    slots.drawn("a");
    expect(phases(slots, ["b", "c", "d", "e"])).toEqual(["draw", "idle", "idle", "draw"]);
  });

  it("gives up the turn of a card still drawing when it leaves the view", () => {
    const slots = createMapCardSlots(2);
    for (const id of ["a", "b", "c"]) slots.want(id);
    slots.sleep("a");
    expect(phases(slots, ["a", "b", "c"])).toEqual(["idle", "draw", "draw"]);
    // Back in view, it asks again and waits its turn.
    slots.want("a");
    expect(slots.phaseOf("a")).toBe("wait");
  });

  it("keeps the maps of no more failed cards than the limit, the others spent, whatever fails", () => {
    const slots = createMapCardSlots(2);
    const ids = ["a", "b", "c", "d", "e", "f"];
    for (const id of ids) slots.want(id);
    // Each card that holds a turn fails, and the turn goes to the next.
    for (let round = 0; round < ids.length; round++) {
      for (const id of ids) if (slots.phaseOf(id) === "draw") slots.failed(id);
      const mounted = ids.filter((id) => ["draw", "live", "failed"].includes(slots.phaseOf(id)));
      expect(mounted.length, `maps kept after round ${round}`).toBeLessThanOrEqual(2);
    }
    expect(phases(slots, ids)).toEqual(["failed", "failed", "spent", "spent", "spent", "spent"]);
    // A failed card leaves the view: one spent in view keeps its map in its place.
    slots.sleep("a");
    expect(phases(slots, ids)).toEqual(["idle", "failed", "failed", "spent", "spent", "spent"]);
    // A spent card can still be woken: the live one is its own.
    slots.wake("f");
    expect(slots.phaseOf("f")).toBe("live");
  });

  it("keeps the failed and spent cards from asking again until they leave the view", () => {
    const slots = createMapCardSlots(1);
    slots.want("a");
    slots.failed("a");
    slots.want("b");
    slots.failed("b");
    slots.want("a");
    slots.want("b");
    expect(phases(slots, ["a", "b"])).toEqual(["failed", "spent"]);
    slots.sleep("b");
    slots.want("b");
    expect(slots.phaseOf("b")).toBe("draw");
  });
});
