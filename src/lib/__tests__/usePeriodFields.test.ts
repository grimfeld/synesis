// The Period's year fields: the Period follows every key; a year is reported
// as entered once, when the reader is done with it.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Period, PeriodFilter } from "../period";
import { usePeriodFields, type PeriodFields } from "../usePeriodFields";

let filter: PeriodFilter;
vi.mock("../store", () => ({
  useStore: () => ({ periodFilter: filter, setPeriodFilter: (f: PeriodFilter) => (filter = f) }),
}));

let root: Root;
let fields: PeriodFields;
const entered = vi.fn<(p: Period | null) => void>();
const Probe = () => {
  fields = usePeriodFields(entered);
  return null;
};
const render = () => act(() => root.render(createElement(Probe)));
const type = (end: "from" | "to", text: string, bce = true) => {
  act(() => fields.change(end, { text, bce }));
  render();
};

describe("usePeriodFields", () => {
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    filter = { period: null, places: ["p"], tags: [] };
    entered.mockClear();
    root = createRoot(document.createElement("div"));
    render();
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  });

  it("filters at every key, and reports the Period once when the year is entered", () => {
    for (const text of ["1", "11", "110", "1100"]) type("from", text);
    expect(filter).toEqual({ period: { from: -1099, to: null }, places: ["p"], tags: [] });
    expect(entered).not.toHaveBeenCalled();
    act(() => fields.entered());
    act(() => fields.entered());
    expect(entered.mock.calls).toEqual([[{ from: -1099, to: null }]]);
  });

  it("reports the Period the fields hold even before they are drawn again", () => {
    act(() => {
      fields.change("to", { text: "30", bce: false });
      fields.entered();
    });
    expect(entered.mock.calls).toEqual([[{ from: null, to: 30 }]]);
  });

  it("reports null once both fields are emptied, and nothing when they were not touched", () => {
    act(() => fields.entered());
    expect(entered).not.toHaveBeenCalled();
    type("from", "1100");
    type("from", "");
    act(() => fields.entered());
    expect(entered.mock.calls).toEqual([[null]]);
  });

  it("follows a Period set elsewhere, and keeps a half-typed year", () => {
    filter = { ...filter, period: { from: -639, to: 33 } };
    render();
    expect([fields.from, fields.to]).toEqual([
      { text: "640", bce: true },
      { text: "33", bce: false },
    ]);
    type("from", "x");
    expect(fields.from.text).toBe("x");
    expect(filter.period).toEqual({ from: null, to: 33 });
  });

  it("reports nothing when the era of an empty field changes: the Period is the same", () => {
    filter = { ...filter, period: { from: -639, to: null } };
    render();
    act(() => {
      fields.change("to", { text: "", bce: false });
      fields.entered();
    });
    expect(entered).not.toHaveBeenCalled();
  });

  it("drops a year still waiting to be entered, keeping the Period it made", () => {
    type("from", "1100");
    act(() => {
      fields.drop();
      fields.entered();
    });
    expect(entered).not.toHaveBeenCalled();
    expect(filter.period).toEqual({ from: -1099, to: null });
  });

  it("forgets a year not yet entered once the Period is set elsewhere", () => {
    type("from", "1100");
    filter = { ...filter, period: { from: -639, to: 33 } };
    render();
    act(() => fields.entered());
    expect(entered).not.toHaveBeenCalled();
  });
});
