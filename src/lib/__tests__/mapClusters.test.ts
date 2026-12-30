// Clusters on the Map (PLAN §48, CONTEXT.md: Cluster): pins that would
// overlap at a zoom are drawn as one, named after the most-mentioned Place.
import { describe, expect, it } from "vitest";
import { clusterEvents, clusterPaint, clustersAt, separateZoom, type ClusterPin } from "../mapClusters";
import type { PinPaint } from "../map";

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

describe("clusterPaint: the colours a Cluster wears", () => {
  const plain = (token: string): PinPaint => ({ tokens: [token], more: false, muted: false });
  const split = (tokens: string[], more = false): PinPaint => ({ tokens, more, muted: false });
  const muted: PinPaint = { tokens: ["--c-place-muted"], more: false, muted: true };

  it("wears its Places' colours, each once, the lead's first", () => {
    expect(clusterPaint([plain("--c-city"), plain("--c-site"), plain("--c-city")])).toEqual(split(["--c-city", "--c-site"]));
    expect(clusterPaint([plain("--c-city"), plain("--c-city")])).toEqual(plain("--c-city"));
  });

  it("splits into three at most, then says +", () => {
    expect(clusterPaint([split(["--r0", "--r1"]), plain("--r2")])).toEqual(split(["--r0", "--r1", "--r2"]));
    expect(clusterPaint([split(["--r0", "--r1"]), split(["--r2", "--r3"])])).toEqual(split(["--r0", "--r1", "--r2"], true));
    // One of its Places already says +: so does the Cluster.
    expect(clusterPaint([split(["--r0", "--r1", "--r2"], true), plain("--r0")])).toEqual(split(["--r0", "--r1", "--r2"], true));
  });

  it("takes no colour from a muted Place", () => {
    expect(clusterPaint([muted, plain("--r1"), muted])).toEqual(plain("--r1"));
  });

  it("is muted when every one of its Places is", () => {
    expect(clusterPaint([muted, muted])).toEqual(muted);
  });
});

describe("clusterEvents: the Events a Cluster's one mark lists", () => {
  const mk = (event: string, place: string) => ({ event: { id: event }, place });

  it("lists the Events of its Places, its lead's first, each with its Place", () => {
    const [group] = clustersAt([gethsemane, jerusalem, anathoth], 5);
    const marks = [mk("arrest", "geth"), mk("rome-fire", "rome"), mk("temple", "jer"), mk("david", "jer"), mk("jeremiah", "ana")];
    expect(clusterEvents(group.members, marks)).toEqual([mk("temple", "jer"), mk("david", "jer"), mk("arrest", "geth"), mk("jeremiah", "ana")]);
  });

  it("lists an Event of two of its Places once for each", () => {
    const marks = [mk("passion", "geth"), mk("passion", "jer")];
    expect(clusterEvents([jerusalem, gethsemane], marks)).toEqual([mk("passion", "jer"), mk("passion", "geth")]);
  });

  it("is empty when none of its Places has an Event in the Period", () => {
    expect(clusterEvents([jerusalem, gethsemane], [mk("rome-fire", "rome")])).toEqual([]);
  });
});
