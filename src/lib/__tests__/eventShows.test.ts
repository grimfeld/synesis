import { describe, expect, it } from "vitest";
import type { EventCharacters } from "@/lib/api";
import { eventShowing, onAllTimelinesLeftOut, overruleFm } from "@/lib/eventShows";

const ev = (
  count: number,
  characters: string[],
  on_all_timelines: boolean | null = null,
): EventCharacters => ({ event: "e", count, characters, on_all_timelines });

const FM = "---\ntype: event\ncharacters: [\"[[David]]\"]\n---\n";

describe("overruleFm", () => {
  it("writes the overrule when the switch goes against the count", () => {
    // One Character: only theirs by count, so everyone is an overrule.
    expect(overruleFm(FM, ev(1, ["david"]), true)).toBe(
      "---\ntype: event\ncharacters: [\"[[David]]\"]\non_all_timelines: true\n---\n",
    );
    // Two Characters: everyone by count, so only theirs is an overrule.
    expect(overruleFm(FM, ev(2, ["david", "saul"]), false)).toBe(
      "---\ntype: event\ncharacters: [\"[[David]]\"]\non_all_timelines: false\n---\n",
    );
  });

  it("removes the Property when the switch is back to what the count says", () => {
    const on = "---\ntype: event\non_all_timelines: true\n---\n";
    expect(overruleFm(on, ev(1, ["david"], true), false)).toBe("---\ntype: event\n---\n");
    const off = "---\ntype: event\non_all_timelines: false\n---\n";
    expect(overruleFm(off, ev(2, ["david", "saul"], false), true)).toBe(
      "---\ntype: event\n---\n",
    );
  });

  it("writes nothing when the switch already agrees with the count and no Property is set", () => {
    expect(overruleFm(FM, ev(1, ["david"]), false)).toBe(FM);
    expect(overruleFm(FM, ev(2, ["david", "saul"]), true)).toBe(FM);
  });
});

describe("eventShowing", () => {
  it("has no switch on an Event naming no Character, which shows for everyone", () => {
    expect(eventShowing(ev(0, []), {})).toEqual({
      everyone: true,
      switchable: false,
      only: [],
    });
  });

  it("has no switch when none of the named Characters has a page", () => {
    expect(eventShowing(ev(1, []), {})).toEqual({
      everyone: true,
      switchable: false,
      only: [],
    });
  });

  it("says which Characters' timelines alone show it", () => {
    expect(eventShowing(ev(1, ["david"]), {})).toEqual({
      everyone: false,
      switchable: true,
      only: ["david"],
    });
    expect(eventShowing(ev(2, ["david", "saul"]), { on_all_timelines: false })).toEqual({
      everyone: false,
      switchable: true,
      only: ["david", "saul"],
    });
  });

  it("reads the overrule from the file, as a yes or no only", () => {
    expect(eventShowing(ev(1, ["david"]), { on_all_timelines: true }).everyone).toBe(true);
    // The engine's value may lag a save; the file says what is written now.
    expect(eventShowing(ev(1, ["david"], true), {}).everyone).toBe(false);
    expect(eventShowing(ev(1, ["david"]), { on_all_timelines: "yes" }).everyone).toBe(false);
  });
});

describe("onAllTimelinesLeftOut", () => {
  it("leaves a yes or no out of Properties where the switch shows it", () => {
    expect(onAllTimelinesLeftOut(ev(1, ["david"]), { on_all_timelines: true })).toEqual([
      "on_all_timelines",
    ]);
    expect(onAllTimelinesLeftOut(ev(2, ["a", "b"]), { on_all_timelines: false })).toEqual([
      "on_all_timelines",
    ]);
  });

  it("keeps it in Properties when it is not a yes or no, or there is no switch", () => {
    expect(onAllTimelinesLeftOut(ev(1, ["david"]), { on_all_timelines: "yes" })).toEqual([]);
    expect(onAllTimelinesLeftOut(ev(0, []), { on_all_timelines: true })).toEqual([]);
    expect(onAllTimelinesLeftOut(undefined, { on_all_timelines: true })).toEqual([]);
  });
});
