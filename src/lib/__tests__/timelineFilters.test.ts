// How the Timeline filters are set, shown and saved (PLAN §16.5): the hidden
// Lanes per Vault, the kinds and modes per Device.
import { describe, expect, it, vi } from "vitest";
import { NO_FILTERS, type Filters } from "../timeline";
import { hideLane, inOrder, timelineFilterSetter, withKnownLanes } from "../timelineFilters";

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
