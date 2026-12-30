// Where a Place's possible sites show (ADR 0033): the section, or Properties.
import { describe, expect, it } from "vitest";
import type { PlaceSite, PlaceSites } from "../api";
import { showsSection, sitesInProperties, splitSites } from "../placeSites";

const site = (origin: PlaceSite["origin"], rest: Partial<PlaceSite> = {}): PlaceSite => ({
  name: "Qalunya",
  lat: 31.7929,
  lon: 35.1642,
  origin,
  main: false,
  score: null,
  low: false,
  ...rest,
});
const sites = (rest: Partial<PlaceSites> = {}): PlaceSites => ({
  sites: [],
  certainty: null,
  settled: false,
  unreadable: [],
  certainty_unreadable: false,
  ...rest,
});

describe("showsSection", () => {
  it("shows the sites of a Place that is not settled", () => {
    expect(showsSection(sites({ sites: [site("list", { main: true })] }))).toBe(true);
    expect(showsSection(sites({ sites: [site("own")] }))).toBe(true);
    expect(showsSection(sites({ sites: [site("list", { main: true })], settled: true }))).toBe(false);
  });

  it("has nothing to show on a Place with only its own position", () => {
    expect(showsSection(sites())).toBe(false);
    expect(showsSection(sites({ sites: [site("position", { main: true })] }))).toBe(false);
  });
});

describe("sitesInProperties", () => {
  const own = { possible_sites: ["Har Karkom (30.28, 34.73)"] };

  it("leaves out what the section shows", () => {
    expect(sitesInProperties(own, sites({ sites: [site("own")] }))).toEqual({ leftOut: ["possible_sites"], hinted: [] });
    const said = sites({ sites: [site("list", { main: true })], certainty: { level: "likely", by_user: true } });
    expect(sitesInProperties({ site_certainty: "likely" }, said)).toEqual({ leftOut: ["site_certainty"], hinted: [] });
    expect(sitesInProperties({ lat: 1 }, said)).toEqual({ leftOut: [], hinted: [] });
  });

  it("keeps an unreadable value, as written, with a hint", () => {
    const some = sites({ sites: [site("own")], unreadable: ["Har Karkom"] });
    expect(sitesInProperties(own, some)).toEqual({ leftOut: [], hinted: ["possible_sites"] });
    expect(sitesInProperties({ site_certainty: "sure" }, sites({ certainty_unreadable: true }))).toEqual({
      leftOut: [],
      hinted: ["site_certainty"],
    });
  });

  it("keeps a readable value no section shows, so it can still be changed", () => {
    // The user's word settled the Place, or stands on one with no other site.
    const settled = sites({
      sites: [site("list", { main: true })],
      settled: true,
      certainty: { level: "well_established", by_user: true },
    });
    expect(sitesInProperties({ site_certainty: "well established" }, settled)).toEqual({ leftOut: [], hinted: [] });
    // A list just added, still empty.
    expect(sitesInProperties({ possible_sites: [] }, sites())).toEqual({ leftOut: [], hinted: [] });
  });

  it("leaves both out until the engine answers, and shows both when it cannot", () => {
    const both = { ...own, site_certainty: "likely" };
    expect(sitesInProperties(both, undefined).leftOut).toEqual(["possible_sites", "site_certainty"]);
    expect(sitesInProperties(both, null)).toEqual({ leftOut: [], hinted: [] });
  });
});

describe("splitSites", () => {
  it("parts the entries typed in Properties at the commas between them, not those of a position", () => {
    expect(splitSites("Har Karkom (30.28, 34.73), Latrun , (north) X (1, 2)")).toEqual([
      "Har Karkom (30.28, 34.73)",
      "Latrun",
      "(north) X (1, 2)",
    ]);
    expect(splitSites(" , ")).toEqual([]);
  });
});
