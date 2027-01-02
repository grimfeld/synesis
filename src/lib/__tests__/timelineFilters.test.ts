// How the Timeline filters are set, shown and saved (PLAN §16.5): the hidden
// Lanes per Vault, the kinds and modes per Device.
import { describe, expect, it, vi } from "vitest";
import type { DatedProperty, DocSummary, DocType, EventCharacters } from "../api";
import { matchedLanes, NO_FILTERS, type Filters } from "../timeline";
import {
  hideLane,
  inOrder,
  onTimeline,
  openInTimeline,
  TIMELINE_TYPES,
  timelineFilterSetter,
  timelineRows,
  withKnownLanes,
} from "../timelineFilters";
import { pickedLane } from "../timelinePick";
import { pickedEventMark } from "../timelineEventPick";

function harness(opts: { known?: string[] | null; failLanes?: boolean } = {}) {
  let current: Filters = NO_FILTERS;
  const shown: Filters[] = [];
  const savedLanes: string[][] = [];
  const savedKinds: Filters[] = [];
  const errors: unknown[] = [];
  const known = opts.known === undefined ? ["paul", "moses", "ruth"] : opts.known;
  const set = timelineFilterSetter({
    current: () => current,
    show: (f) => {
      current = f;
      shown.push(f);
    },
    knownIds: () => (known ? new Set(known) : null),
    saveKinds: async (f) => void savedKinds.push(f),
    saveHiddenLanes: (ids) => {
      savedLanes.push(ids);
      return opts.failLanes ? Promise.reject(new Error("disk full")) : Promise.resolve();
    },
    onError: (e) => errors.push(e),
  });
  return { set, now: () => current, shown, savedLanes, savedKinds, errors };
}

describe("TIMELINE_TYPES", () => {
  it("offers Translations under Kinds, last, as their section sits last", () => {
    expect(TIMELINE_TYPES.at(-1)).toBe("translation");
  });
});

describe("timelineFilterSetter", () => {
  it("keeps every Lane hidden in one quick burst, not only the last", () => {
    const h = harness();
    h.set(hideLane("paul"));
    h.set(hideLane("moses"));
    expect(h.now().hiddenLanes).toEqual(["paul", "moses"]);
    expect(h.savedLanes.at(-1)).toEqual(["paul", "moses"]);
  });

  it("saves the hidden Lanes alone when only they change, and the kinds alone when only they change", () => {
    const h = harness();
    h.set(hideLane("paul"));
    expect(h.savedLanes).toEqual([["paul"]]);
    expect(h.savedKinds).toEqual([]);
    h.set((f) => ({ ...f, hiddenTypes: ["place"] }));
    expect(h.savedLanes).toEqual([["paul"]]);
    expect(h.savedKinds.map((f) => f.hiddenTypes)).toEqual([["place"]]);
    h.set((f) => ({ ...f, search: "Ru" }));
    expect(h.savedLanes).toHaveLength(1);
    expect(h.savedKinds).toHaveLength(1);
  });

  it("drops ids with no document the next time the list is saved", () => {
    const h = harness();
    h.set({ ...NO_FILTERS, hiddenLanes: ["gone", "paul"] });
    h.set(hideLane("ruth"));
    expect(h.savedLanes.at(-1)).toEqual(["paul", "ruth"]);
    expect(h.now().hiddenLanes).toEqual(["paul", "ruth"]);
  });

  it("prunes nothing while the documents are not known yet", () => {
    const h = harness({ known: null });
    h.set(hideLane("paul"));
    expect(h.savedLanes).toEqual([["paul"]]);
  });

  it("keeps a Lane hidden for the session when saving fails, and reports the failure", async () => {
    const h = harness({ failLanes: true });
    h.set(hideLane("paul"));
    await vi.waitFor(() => expect(h.errors).toHaveLength(1));
    expect(h.now().hiddenLanes).toEqual(["paul"]);
  });
});

describe("hideLane", () => {
  it("adds an id once", () => {
    const f = hideLane("paul")(hideLane("paul")(NO_FILTERS));
    expect(f.hiddenLanes).toEqual(["paul"]);
  });
});

describe("openInTimeline", () => {
  const summary = (id: string, title: string, type: DocType): DocSummary => ({
    id,
    path: `${title}.md`,
    title,
    label: title,
    type,
    mtime: 0,
    book: null,
    chapter: null,
    verse: null,
    lat: null,
    lon: null,
    first_verse: null,
    start: null,
    end: null,
    artifact_kind: null,
  });
  const jeremiah = summary("jeremiah", "Jeremiah", "character");
  const baruch = summary("baruch", "Baruch", "character");
  const discovery = summary("discovery", "Discovery of the book of the law", "event");
  const one: EventCharacters = {
    event: "discovery",
    count: 1,
    characters: ["jeremiah"],
    on_all_timelines: null,
  };

  const jeremiahLanes = (f: Filters) =>
    matchedLanes(
      {
        rows: [
          { doc: jeremiah, name: "born", text: "650 BC", date: { year: -650, month: null, day: null, certainty: "exact", last_year: null }, precision: "year" },
          { doc: baruch, name: "born", text: "640 BC", date: { year: -640, month: null, day: null, certainty: "exact", last_year: null }, precision: "year" },
        ],
        links: [],
        characters: [],
        docs: [jeremiah, baruch],
        eventsTitle: "Events",
      },
      f,
    );

  it("picks a Subject, and leaves the filters alone, when its kind is filtered off", () => {
    const f: Filters = { ...NO_FILTERS, hiddenTypes: ["character"] };
    const opened = openInTimeline(jeremiah);
    expect(opened).toEqual({ pick: { kind: "subject", id: "jeremiah" } });
    // No Lane of its kind is drawn, yet the pick is shown: its Lane comes
    // from the unfiltered Lanes.
    expect(jeremiahLanes(f).map((l) => l.id)).toEqual([]);
    expect(pickedLane(jeremiahLanes(NO_FILTERS), opened.pick!)?.id).toBe("jeremiah");
  });

  it("picks a Subject whose Lane is hidden, and keeps it hidden", () => {
    const f: Filters = { ...NO_FILTERS, hiddenLanes: ["jeremiah", "baruch"], search: "Baruch" };
    const opened = openInTimeline(jeremiah);
    expect(opened).toEqual({ pick: { kind: "subject", id: "jeremiah" } });
    expect("filters" in opened).toBe(false);
    expect(jeremiahLanes(f).map((l) => l.id)).toEqual([]);
    expect(pickedLane(jeremiahLanes(NO_FILTERS), opened.pick!)?.id).toBe("jeremiah");
  });

  it("picks an Event, and never fills in the search or changes the filters", () => {
    const opened = openInTimeline(discovery);
    expect(opened).toEqual({ pick: { kind: "event", id: "discovery" } });
    expect("filters" in opened).toBe(false);
  });

  it("picks an Event its kind's filter, a hidden Lane or the search leaves out", () => {
    const f: Filters = { ...NO_FILTERS, hiddenTypes: ["event"], hiddenLanes: ["jeremiah"], search: "Baruch" };
    const opened = openInTimeline(discovery);
    const input = (filters: Filters) =>
      matchedLanes(
        {
          rows: [
            { doc: jeremiah, name: "born", text: "650 BC", date: { year: -650, month: null, day: null, certainty: "exact", last_year: null }, precision: "year" },
            { doc: discovery, name: "date", text: "622 BC", date: { year: -622, month: null, day: null, certainty: "exact", last_year: null }, precision: "year" },
          ],
          links: [{ event: "discovery", subject: "jeremiah", tie: "character" }],
          characters: [one],
          docs: [jeremiah, baruch, discovery],
          eventsTitle: "Events",
        },
        filters,
      );
    // Nothing the filters draw holds it, yet the pick finds it in the
    // unfiltered Lanes, on its one Character's Lane (ADR 0028).
    expect(input(f).flatMap((l) => l.marks).some((m) => m.doc.id === "discovery")).toBe(false);
    expect(pickedEventMark(input(NO_FILTERS), opened.pick.id)?.from).toBe(-622);
  });
});

describe("withKnownLanes", () => {
  it("ignores hidden ids with no document, and keeps the filters as they are otherwise", () => {
    const f: Filters = { ...NO_FILTERS, search: "x", hiddenLanes: ["gone", "paul"] };
    expect(withKnownLanes(f, new Set(["paul"]))).toEqual({ ...f, hiddenLanes: ["paul"] });
    const clean: Filters = { ...NO_FILTERS, hiddenLanes: ["paul"] };
    expect(withKnownLanes(clean, new Set(["paul"]))).toBe(clean);
  });
});

describe("inOrder", () => {
  it("starts each save after the one before has finished, so the newest list lands last", async () => {
    const landed: string[][] = [];
    const pending: (() => void)[] = [];
    // A slow first save: it lands only when released, after the second was asked for.
    const save = inOrder(
      (ids: string[]) =>
        new Promise<void>((done) => {
          pending.push(() => {
            landed.push(ids);
            done();
          });
        }),
    );
    const first = save(["timothy"]);
    const second = save(["timothy", "paul"]);
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    // The second waits for the first: nothing else started.
    await Promise.resolve();
    expect(pending).toHaveLength(1);
    pending.shift()!();
    await first;
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    pending.shift()!();
    await second;
    expect(landed).toEqual([["timothy"], ["timothy", "paul"]]);
  });

  it("goes on after a failed save, and reports the failure to its own caller", async () => {
    let calls = 0;
    const save = inOrder(async (ids: string[]) => {
      calls++;
      if (ids.length === 1) throw new Error("disk full");
    });
    await expect(save(["timothy"])).rejects.toThrow("disk full");
    await expect(save(["timothy", "paul"])).resolves.toBeUndefined();
    expect(calls).toBe(2);
  });
});

describe("onTimeline", () => {
  // Until #669 gives Artifacts their section, an Artifact's Made is no Lane,
  // and the Timeline opens as it did before there were Artifacts (spec #667).
  const row = (type: DocType, id: string) =>
    ({ doc: { id, type, title: id }, name: "made", text: "c. 125 BCE", year: -124 }) as unknown as DatedProperty;

  it("leaves the Artifacts' Dates out and keeps every other kind's", () => {
    const rows = [row("character", "paul"), row("artifact", "scroll"), row("event", "flood"), row("concept", "faith")];
    expect(onTimeline({ rows, docTags: [] }).rows.map((r) => r.doc.id)).toEqual(["paul", "flood", "faith"]);
  });

  it("leaves the Tags only an Artifact carries out of the Tag chips", () => {
    const rows = [row("character", "paul"), row("artifact", "scroll")];
    const docTags = [
      { doc: "paul", tag: "apostles" },
      { doc: "scroll", tag: "qumran" },
    ];
    expect(onTimeline({ rows, docTags }).docTags).toEqual([{ doc: "paul", tag: "apostles" }]);
  });

  it("gives the Map's Period slider the same rows, so an Artifact's Made stretches neither", () => {
    const rows = [row("character", "paul"), row("artifact", "scroll"), row("journey", "exodus")];
    expect(timelineRows(rows).map((r) => r.doc.id)).toEqual(["paul", "exodus"]);
    expect(timelineRows(rows)).toEqual(onTimeline({ rows, docTags: [] }).rows);
  });
});
