// The review's picks for "Link my Places to the Bible places list" (PLAN §48).
import { describe, expect, it } from "vitest";
import type { GazetteerHit, PlaceLink } from "../api";
import { chosenPicks, initialPicks, pickChoice, tickPlace } from "../linkPlaces";

const hit = (id: string) => ({ id }) as GazetteerHit;
const links: PlaceLink[] = [
  { id: "a", title: "Antioch", choices: [hit("a2")], ticked: "a2" },
  { id: "j", title: "Jericho", choices: [hit("j1"), hit("j2")], ticked: null },
];

describe("link places review", () => {
  it("starts with only the sure ones ticked", () => {
    expect(initialPicks(links)).toEqual({ a: "a2", j: null });
  });

  it("ticks a doubt as its most-mentioned choice, a pick ticks it, and unticking picks none", () => {
    let p = initialPicks(links);
    p = tickPlace(p, links[1], true);
    expect(p.j).toBe("j1");
    p = pickChoice(p, links[1], "j2");
    expect(p.j).toBe("j2");
    // Ticked again, it keeps the one picked.
    expect(tickPlace(p, links[1], true).j).toBe("j2");
    p = tickPlace(p, links[0], false);
    expect(chosenPicks(links, p)).toEqual([{ id: "j", bible_place: "j2" }]);
  });
});
