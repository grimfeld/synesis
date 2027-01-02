// The Dashboards list (spec #614): the last used on this Device first. Which
// was used when is kept per Device and per Vault, never in the Vault.
import { describe, expect, it } from "vitest";
import { loadUsed, markUsed, orderDashboards } from "../dashboards";

function memory(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
    clear: () => m.clear(),
    key: (i) => [...m.keys()][i] ?? null,
    get length() {
      return m.size;
    },
  };
}

const dash = (id: string, label: string) => ({ id, label });

describe("the Dashboards' last use on this Device", () => {
  it("remembers when each was opened, per Vault", () => {
    const st = memory();
    markUsed("/v/a", "d1", 100, st);
    markUsed("/v/a", "d2", 200, st);
    markUsed("/v/b", "d1", 300, st);
    expect(loadUsed("/v/a", st)).toEqual({ d1: 100, d2: 200 });
    expect(loadUsed("/v/b", st)).toEqual({ d1: 300 });
  });

  it("keeps the latest opening of a Dashboard opened twice", () => {
    const st = memory();
    markUsed("/v", "d1", 100, st);
    markUsed("/v", "d1", 500, st);
    expect(loadUsed("/v", st)).toEqual({ d1: 500 });
  });

  it("reads nothing from a broken or missing entry", () => {
    const st = memory();
    expect(loadUsed("/v", st)).toEqual({});
    st.setItem("synesis.dashboards.used:/v", "{not json");
    expect(loadUsed("/v", st)).toEqual({});
    st.setItem("synesis.dashboards.used:/v", JSON.stringify({ d1: "soon", d2: 7 }));
    expect(loadUsed("/v", st)).toEqual({ d2: 7 });
    expect(loadUsed("/v", undefined)).toEqual({});
  });
});

describe("orderDashboards", () => {
  it("puts the last used first, then the never used by label", () => {
    const list = [dash("a", "Acts"), dash("b", "Babel"), dash("c", "Corinth"), dash("d", "David")];
    expect(orderDashboards(list, { c: 10, a: 30 }).map((d) => d.id)).toEqual(["a", "c", "b", "d"]);
  });

  it("orders the never used by label in natural order, whatever their case", () => {
    const list = [dash("x", "war 10"), dash("y", "War 2"), dash("z", "apostles")];
    expect(orderDashboards(list, {}).map((d) => d.id)).toEqual(["z", "y", "x"]);
  });

  it("leaves the list it was given as it was", () => {
    const list = [dash("a", "B"), dash("b", "A")];
    orderDashboards(list, { a: 1 });
    expect(list.map((d) => d.id)).toEqual(["a", "b"]);
  });
});
