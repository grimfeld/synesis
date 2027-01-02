// Which Map cards on a page hold a live map (spec #627, ticket #630): a
// browser keeps only a few WebGL maps and blanks the oldest past that, so a
// card draws its still picture only when its turn comes, a few at a time, and
// one card at most is live, the one last tapped or clicked.
import { describe, expect, it } from "vitest";
import { createMapCardSlots } from "../mapCardSlots";

describe("createMapCardSlots", () => {
  it("lets a card draw at once while a slot is free, and makes the rest wait their turn in order", () => {
    const s = createMapCardSlots(2);
    s.want("a");
    s.want("b");
    s.want("c");
    s.want("d");
    expect(["a", "b", "c", "d"].map(s.phaseOf)).toEqual(["draw", "draw", "wait", "wait"]);
    s.drawn("b");
    expect(["a", "b", "c", "d"].map(s.phaseOf)).toEqual(["draw", "idle", "draw", "wait"]);
    s.drawn("a");
    s.drawn("c");
    expect(s.phaseOf("d")).toBe("draw");
  });

  it("frees a card's turn when it goes away, drawing or waiting", () => {
    const s = createMapCardSlots(1);
    s.want("a");
    s.want("b");
    s.want("c");
    s.leave("b");
    s.leave("a");
    expect(s.phaseOf("c")).toBe("draw");
    expect(s.phaseOf("a")).toBe("idle");
    expect(s.phaseOf("b")).toBe("idle");
  });

  it("asking twice keeps one place in the line", () => {
    const s = createMapCardSlots(1);
    s.want("a");
    s.want("b");
    s.want("b");
    s.drawn("a");
    s.drawn("b");
    expect(s.phaseOf("b")).toBe("idle");
  });

  it("keeps one live card, the last woken; the one before goes back to its picture", () => {
    const s = createMapCardSlots(2);
    s.wake("a");
    expect(s.phaseOf("a")).toBe("live");
    s.wake("b");
    expect(s.phaseOf("a")).toBe("idle");
    expect(s.phaseOf("b")).toBe("live");
    s.sleep("a");
    expect(s.phaseOf("b")).toBe("live");
    s.sleep("b");
    expect(s.phaseOf("b")).toBe("idle");
  });

  it("a drawing card woken keeps its map, now live, and gives its turn to the next", () => {
    const s = createMapCardSlots(1);
    s.want("a");
    s.want("b");
    s.wake("a");
    expect(s.phaseOf("a")).toBe("live");
    expect(s.phaseOf("b")).toBe("draw");
  });

  it("never lets more maps live at once than the drawing slots and the one live card", () => {
    const s = createMapCardSlots(2);
    for (const id of ["a", "b", "c", "d", "e", "f"]) s.want(id);
    s.wake("e");
    s.wake("f");
    const live = ["a", "b", "c", "d", "e", "f"].filter((id) => s.phaseOf(id) !== "idle" && s.phaseOf(id) !== "wait");
    expect(live.length).toBeLessThanOrEqual(3);
  });

  it("tells its listeners after every change, until they leave", () => {
    const s = createMapCardSlots(1);
    let heard = 0;
    const off = s.subscribe(() => heard++);
    s.want("a");
    s.wake("a");
    off();
    s.sleep("a");
    expect(heard).toBe(2);
  });

  it("gives a card's turn to the next when its map cannot be drawn or its picture fails, and keeps it as it is", () => {
    const s = createMapCardSlots(2);
    for (const id of ["a", "b", "c", "d"]) s.want(id);
    s.failed("a");
    s.failed("b");
    expect(["a", "b", "c", "d"].map(s.phaseOf)).toEqual(["failed", "failed", "draw", "draw"]);
    // In view still, it does not ask again: it shows its map as it is.
    s.want("a");
    expect(s.phaseOf("a")).toBe("failed");
    // Woken, it moves; put back, it is as it was.
    s.wake("a");
    expect(s.phaseOf("a")).toBe("live");
    s.wake("c");
    expect(s.phaseOf("a")).toBe("failed");
  });

  it("lets a card that failed try again once it has left the view", () => {
    const s = createMapCardSlots(1);
    s.want("a");
    s.failed("a");
    s.sleep("a");
    expect(s.phaseOf("a")).toBe("idle");
    s.want("a");
    expect(s.phaseOf("a")).toBe("draw");
  });
});
