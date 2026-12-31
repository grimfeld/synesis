// Where a Place's possible sites show (ADR 0033): the section, or Properties.
import { describe, expect, it } from "vitest";
import type { Frontmatter, PlaceSite, PlaceSites } from "../api";
import { readField } from "../frontmatter";
import { en } from "@/i18n/en";
import { fr } from "@/i18n/fr";
import {
  applyMove,
  applySiteChanges,
  asOfNow,
  certaintyWords,
  mapSites,
  showsSection,
  shownSites,
  sitesInProperties,
  splitSites,
  stillApplies,
} from "../placeSites";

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
  list_certainty: null,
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
  const OWN_FM = '---\npossible_sites: ["Har Karkom (30.28, 34.73)"]\n---\n';
  const at = (fields: Frontmatter, p: PlaceSites | null | undefined, fm = OWN_FM) => sitesInProperties(fields, fm, p);

  it("leaves out what the section shows", () => {
    expect(at(own, sites({ sites: [site("own")] }))).toEqual({ leftOut: ["possible_sites"], hinted: [] });
    const said = sites({ sites: [site("list", { main: true })], certainty: { level: "likely", by_user: true } });
    expect(at({ site_certainty: "likely" }, said)).toEqual({ leftOut: ["site_certainty"], hinted: [] });
    expect(at({ lat: 1 }, said)).toEqual({ leftOut: [], hinted: [] });
  });

  it("keeps an unreadable value, as written, with a hint", () => {
    const some = sites({ sites: [site("own")], unreadable: ["Har Karkom"] });
    expect(at(own, some)).toEqual({ leftOut: [], hinted: ["possible_sites"] });
    expect(at({ site_certainty: "sure" }, sites({ certainty_unreadable: true }))).toEqual({
      leftOut: [],
      hinted: ["site_certainty"],
    });
  });

  it("leaves out the user's word wherever it stands: the page says it, and takes it back", () => {
    const settled = sites({
      sites: [site("list", { main: true })],
      settled: true,
      certainty: { level: "well_established", by_user: true },
    });
    expect(at({ site_certainty: "well established" }, settled)).toEqual({
      leftOut: ["site_certainty"],
      hinted: [],
    });
  });

  it("keeps a readable value no part of the page shows, so it can still be changed", () => {
    // A word on no main site; a list just added, still empty.
    expect(at({ site_certainty: "likely" }, sites())).toEqual({ leftOut: [], hinted: [] });
    expect(at({ possible_sites: [] }, sites())).toEqual({ leftOut: [], hinted: [] });
  });

  it("keeps a value the page could not write back: one with the user's comment in it", () => {
    const shown = sites({ sites: [site("own")], certainty: { level: "likely", by_user: true } });
    const fm = "---\npossible_sites:\n  - Har Karkom (30.28, 34.73) # Anati\nsite_certainty: likely # Dalman\n---\n";
    expect(at({ ...own, site_certainty: "likely" }, shown, fm)).toEqual({ leftOut: [], hinted: [] });
  });

  it("leaves both out until the engine answers, and shows both when it cannot", () => {
    const both = { ...own, site_certainty: "likely" };
    expect(at(both, undefined).leftOut).toEqual(["possible_sites", "site_certainty"]);
    expect(at(both, null)).toEqual({ leftOut: [], hinted: [] });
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

  it("keeps an entry already there whole, whatever commas its name holds", () => {
    const before = ["Tell, by the road (1, 2)", "Motza", "Motza, old (3, 4)"];
    expect(splitSites(before.join(", "), before)).toEqual(before);
    expect(splitSites(`${before[0]}, Motza (5, 6), new, ${before[2]}`, before)).toEqual([
      before[0],
      "Motza (5, 6)",
      "new",
      before[2],
    ]);
  });
});

describe("stillApplies", () => {
  const qalunya = site("list", { main: true });
  const latrun = site("own", { name: "Latrun", lat: 31.838, lon: 34.98 });
  const now = sites({ sites: [qalunya, latrun] });
  const swapped = sites({ sites: [{ ...latrun, main: true }, { ...qalunya, main: false }] });
  const gone = sites({ sites: [qalunya] });

  it("a site to use: while it is there, the main one already or not", () => {
    const use = { kind: "use_main", site: latrun, unnamed: "" } as const;
    expect([now, swapped, gone].map((p) => stillApplies(p, use))).toEqual([true, true, false]);
  });

  it("a site to remove: unless it is the main one; gone already, it is as asked", () => {
    const remove = { kind: "remove", site: latrun } as const;
    expect([now, swapped, gone].map((p) => stillApplies(p, remove))).toEqual([true, false, true]);
  });

  it("the word on the main site: while that one is the main one", () => {
    const say = { kind: "certainty", level: "likely" } as const;
    expect([now, swapped, gone].map((p) => stillApplies(p, say, qalunya))).toEqual([true, false, true]);
  });

  it("a site added, edited, or Set location is never held back here", () => {
    const at = { name: "Abu", lat: 1, lon: 2 };
    expect(stillApplies(gone, { kind: "add", ...at })).toBe(true);
    expect(stillApplies(gone, { kind: "update", site: latrun, ...at })).toBe(true);
    expect(stillApplies(gone, { kind: "move", lat: 1, lon: 2, modern_name: null })).toBe(true);
  });
});

describe("asOfNow", () => {
  const latrun = site("own", { name: "Latrun", lat: 31.838, lon: 34.98 });
  const update = (main: boolean) => ({ kind: "update", site: { name: "Latrun", lat: 31.838, lon: 34.98, main }, name: "Abbey", lat: 1, lon: 2 }) as const;
  const mainNow = { ...latrun, main: true };

  it("an edited site made the main one since, or no longer it, is still found", () => {
    expect(asOfNow(sites({ sites: [mainNow] }), update(false))).toEqual(update(true));
    expect(asOfNow(sites({ sites: [latrun] }), update(true))).toEqual(update(false));
  });

  it("of one written twice, the one it was opened for", () => {
    const twice = sites({ sites: [mainNow, latrun] });
    expect(asOfNow(twice, update(false))).toEqual(update(false));
    expect(asOfNow(twice, update(true))).toEqual(update(true));
  });

  it("a site gone, one of the list's, and any other edit stay as they are", () => {
    expect(asOfNow(sites(), update(false))).toEqual(update(false));
    expect(asOfNow(sites({ sites: [{ ...mainNow, origin: "list" }] }), update(false))).toEqual(update(false));
    const remove = { kind: "remove", site: latrun } as const;
    expect(asOfNow(sites({ sites: [mainNow] }), remove)).toBe(remove);
  });
});

describe("applySiteChanges", () => {
  it("writes a name with commas, brackets or quotes so that it reads back, in either form of list", () => {
    const value = ['Tell (north), "the old" (1, 2)', "X (1, 2) (3, 4)"];
    for (const fm of ["---\nlat: 1\n---\n", "---\npossible_sites:\n  - Motza\n---\n"]) {
      const next = applySiteChanges(fm, [{ key: "possible_sites", value }]);
      expect("fm" in next && readField(next.fm, "possible_sites")).toEqual(value);
    }
  });

  it("keeps an entry that is a bare number as it is written", () => {
    const fm = "---\npossible_sites: [3.10, Motza]\n---\n";
    const next = applySiteChanges(fm, [{ key: "possible_sites", value: ["3.1", "Motza", "X (1, 2)"] }]);
    expect(next).toEqual({ fm: '---\npossible_sites: ["3.10", Motza, "X (1, 2)"]\n---\n' });
  });

  const moved = [
    { key: "lat", value: 31.8399 },
    { key: "modern_name", value: "El Qubeibeh" },
    { key: "site_certainty", value: null },
    { key: "possible_sites", value: ["Motza", "Latrun (31.9, 35)"] },
  ];

  it("writes and removes each Property, every other line as it was", () => {
    const fm =
      "---\ntype: place\nlat: 31.9\nsite_certainty: likely\npossible_sites:\n  - Motza\nkind: town # or village\n---\n";
    expect(applySiteChanges(fm, moved)).toEqual({
      fm: '---\ntype: place\nlat: 31.8399\npossible_sites:\n  - Motza\n  - "Latrun (31.9, 35)"\nkind: town # or village\nmodern_name: El Qubeibeh\n---\n',
    });
  });

  it("writes nothing when one of them holds what a rewrite would lose, and names it", () => {
    const comment = "---\nlat: 31.9\npossible_sites:\n  - Motza # Dalman\n---\n";
    expect(applySiteChanges(comment, moved)).toEqual({ unreadable: "possible_sites" });
    // setField does not find a quoted key, and would write it twice.
    expect(applySiteChanges('---\n"lat": 31.9\n---\n', moved)).toEqual({ unreadable: "lat" });
  });
});

describe("applyMove", () => {
  const moved = [
    { key: "lat", value: 32 },
    { key: "site_certainty", value: null },
  ];

  it("moves the Place and takes the user's word out", () => {
    expect(applyMove("---\nlat: 31.9\nsite_certainty: likely\n---\n", moved)).toEqual({ fm: "---\nlat: 32\n---\n" });
  });

  it("moves the Place all the same when the word has a comment, left as written and named", () => {
    expect(applyMove("---\nlat: 31.9\nsite_certainty: likely # Dalman\n---\n", moved)).toEqual({
      fm: "---\nlat: 32\nsite_certainty: likely # Dalman\n---\n",
      kept: "site_certainty",
    });
  });

  it("writes nothing when the position itself has one", () => {
    const fm = "---\nlat: 31.9 # Dalman\nsite_certainty: likely # Dalman\n---\n";
    expect(applyMove(fm, moved)).toEqual({ unreadable: "lat" });
  });
});

describe("certaintyWords", () => {
  it("says the word and whose it is, in the app's language", () => {
    expect(certaintyWords(en.sites, { level: "uncertain", by_user: false })).toBe("Uncertain, says the list of Bible places");
    expect(certaintyWords(en.sites, { level: "likely", by_user: true })).toBe("Likely, in your judgement");
    expect(certaintyWords(fr.sites, { level: "uncertain", by_user: false })).toBe("Incertain, selon la liste des lieux bibliques");
  });
});

describe("shownSites", () => {
  const main = site("list", { main: true, name: "Artas", low: true });
  const nicopolis = site("list", { name: "Emmaus Nicopolis", score: 300 });
  const longShot = site("list", { name: "Khirbet Beit Mizza", score: 20, low: true });
  const p = sites({ sites: [main, nicopolis, longShot] });

  it("lists the main site and those outside Show more, a long shot main one too", () => {
    expect(shownSites(p, false).map((s) => s.name)).toEqual(["Artas", "Emmaus Nicopolis"]);
  });

  it("lists every site, in order, once Show more is open", () => {
    expect(shownSites(p, true).map((s) => s.name)).toEqual(["Artas", "Emmaus Nicopolis", "Khirbet Beit Mizza"]);
  });
});

describe("mapSites", () => {
  const main = site("list", { main: true, name: "Qalunya" });
  const nicopolis = site("list", { name: "Emmaus Nicopolis", lat: 31.839, lon: 34.989, score: 300 });
  const longShot = site("list", { name: "Artas", lat: 31.69, lon: 35.18, score: 20, low: true });
  const own = site("own", { name: "Deir el Azar", lat: 31.809, lon: 35.1038 });

  it("draws the other sites the page shows outside Show more, never the main one", () => {
    const p = sites({ sites: [main, nicopolis, longShot, own], certainty: { level: "uncertain", by_user: false } });
    expect(mapSites(p).map((s) => s.name)).toEqual(["Emmaus Nicopolis", "Deir el Azar"]);
  });

  it("draws nothing where the page shows no Possible sites section", () => {
    expect(mapSites(sites({ sites: [main, nicopolis], settled: true }))).toEqual([]);
    expect(mapSites(sites({ sites: [site("position", { main: true })] }))).toEqual([]);
    expect(mapSites(sites({ sites: [main, longShot] }))).toEqual([]);
    expect(mapSites(null)).toEqual([]);
    expect(mapSites(undefined)).toEqual([]);
  });
});
