// The review's picks for "Link my Places to the Bible places list" (PLAN §48).
import { describe, expect, it } from "vitest";
import type { GazetteerHit, PlaceLink } from "../api";
import { chosenPicks, initialPicks, markMentionSeen, mentionSeen, pickChoice, tickPlace } from "../linkPlaces";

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

describe("the one-time mention of the linking Command", () => {
  const memory = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  };

  it("is unseen until marked, per Vault", () => {
    const st = memory();
    expect(mentionSeen("v1", st)).toBe(false);
    markMentionSeen("v1", st);
    expect(mentionSeen("v1", st)).toBe(true);
    expect(mentionSeen("v2", st)).toBe(false);
  });

  it("reads as seen when the Device cannot remember it, so it is never repeated", () => {
    const broken = {
      getItem: () => {
        throw new Error("sandboxed");
      },
      setItem: () => {
        throw new Error("full");
      },
    };
    expect(() => markMentionSeen("v1", broken)).not.toThrow();
    expect(mentionSeen("v1", broken)).toBe(true);
  });
});
