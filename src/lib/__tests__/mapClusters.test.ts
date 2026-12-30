// Clusters on the Map (PLAN §48, CONTEXT.md: Cluster): pins that would
// overlap at a zoom are drawn as one, named after the most-mentioned Place.
import { describe, expect, it } from "vitest";
import { clustersAt, separateZoom, type ClusterPin } from "../mapClusters";

// Around Jerusalem, as the demo Vault places them.
const jerusalem: ClusterPin = { id: "jer", title: "Jerusalem", at: [31.7767, 35.2342], weight: 12 };
const gethsemane: ClusterPin = { id: "geth", title: "Gethsemane", at: [31.7794, 35.2394], weight: 2 };
const anathoth: ClusterPin = { id: "ana", title: "Anathoth", at: [31.8106, 35.2622], weight: 1 };
const bethlehem: ClusterPin = { id: "beth", title: "Bethlehem", at: [31.7043, 35.2076], weight: 5 };
const rome: ClusterPin = { id: "rome", title: "Rome", at: [41.8922, 12.4852], weight: 3 };

const ids = (groups: ReturnType<typeof clustersAt>) => groups.map((g) => g.members.map((m) => m.id));

describe("clustersAt: the pins that join at a zoom", () => {
  it("draws pins far apart alone", () => {
    expect(ids(clustersAt([jerusalem, rome], 5))).toEqual([["jer"], ["rome"]]);
  });

  it("joins pins that would overlap, the most-mentioned first, and draws the Cluster at its place", () => {
    const groups = clustersAt([gethsemane, anathoth, rome, jerusalem, bethlehem], 5);
    expect(ids(groups)).toEqual([["jer", "beth", "geth", "ana"], ["rome"]]);
    expect(groups[0].key).toBe("cluster:jer");
    expect(groups[0].at).toEqual(jerusalem.at);
    expect(groups[1].key).toBe("rome");
  });

  it("splits as the zoom comes closer: Bethlehem first, Gethsemane last", () => {
    // At 8, Bethlehem is 30 px from Jerusalem, Anathoth 18, Gethsemane 2.
    expect(ids(clustersAt([jerusalem, gethsemane, anathoth, bethlehem], 8))).toEqual([
      ["jer", "geth", "ana"],
      ["beth"],
    ]);
    expect(ids(clustersAt([jerusalem, gethsemane, anathoth, bethlehem], 9))).toEqual([["jer", "geth"], ["beth"], ["ana"]]);
    expect(ids(clustersAt([jerusalem, gethsemane, bethlehem], 12))).toEqual([["jer"], ["beth"], ["geth"]]);
  });

  it("never joins a pin kept apart: a drawn Journey's Stop, the open card's Place, a region's name", () => {
    const stop = { ...gethsemane, apart: true };
    expect(ids(clustersAt([jerusalem, stop, anathoth], 5))).toEqual([["jer", "ana"], ["geth"]]);
    // Kept apart, the most-mentioned no longer leads: the next one does.
    expect(ids(clustersAt([{ ...jerusalem, apart: true }, gethsemane, anathoth], 5))).toEqual([["jer"], ["geth", "ana"]]);
  });

  it("is the same wherever the view is: it depends on the zoom alone, and on no order", () => {
    const a = clustersAt([jerusalem, gethsemane, anathoth, bethlehem], 7.5);
    const b = clustersAt([bethlehem, anathoth, gethsemane, jerusalem], 7.5);
    expect(ids(a)).toEqual(ids(b));
  });

  it("breaks a tie in mentions by title, then id", () => {
    const a = { ...gethsemane, weight: 2, title: "B" };
    const b = { ...anathoth, weight: 2, title: "A" };
    expect(clustersAt([a, b], 5)[0].members.map((m) => m.title)).toEqual(["A", "B"]);
  });

  it("holds hundreds of pins", () => {
    const many: ClusterPin[] = Array.from({ length: 1500 }, (_, i) => ({
      id: `p${i}`,
      title: `P${i}`,
      at: [30 + (i % 40) * 0.05, 34 + Math.floor(i / 40) * 0.05],
      weight: i % 7,
    }));
    const groups = clustersAt(many, 6);
    expect(groups.flatMap((g) => g.members).length).toBe(1500);
    expect(groups.length).toBeLessThan(1500);
  });
});

describe("separateZoom: where a click on a Cluster zooms", () => {
  it("is the zoom at which every one of them stands apart", () => {
    const z = separateZoom([jerusalem, gethsemane, anathoth], 15);
    expect(z).not.toBeNull();
    expect(ids(clustersAt([jerusalem, gethsemane, anathoth], z!))).toEqual([["jer"], ["geth"], ["ana"]]);
    expect(ids(clustersAt([jerusalem, gethsemane, anathoth], z! - 0.2))).not.toEqual([["jer"], ["geth"], ["ana"]]);
  });

  it("is null when they still overlap at the closest zoom: the Cluster lists them", () => {
    const twin = { ...gethsemane, id: "twin", at: jerusalem.at };
    expect(separateZoom([jerusalem, twin], 15)).toBeNull();
    // 10 m apart: still 1 px at 15.
    expect(separateZoom([jerusalem, { ...twin, at: [31.7768, 35.2342] }], 15)).toBeNull();
  });
});
