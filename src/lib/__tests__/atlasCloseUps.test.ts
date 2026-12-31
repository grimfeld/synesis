// The Map's close-up heights on the committed bundle (`public/atlas`, built by
// `scripts/atlas.mjs`, ADR 0030): Israel with the Jordan valley and fourteen
// places outside it hold zoom 12, and the whole bundle stays within its size.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { AtlasData } from "../atlasStyle";
import { heightPixel } from "../heightTiles";

const atlas = resolve(__dirname, "../../../public/atlas");
const index = (JSON.parse(readFileSync(join(atlas, "atlas.json"), "utf8")) as AtlasData).heights;

/** Every Place of the built-in list: name, latitude, longitude. */
const places = readFileSync(resolve(__dirname, "../../../crates/engine/data/gazetteer.tsv"), "utf8")
  .split("\n")
  .filter((l) => l && !l.startsWith("#"))
  .map((l) => l.split("\t"))
  .map(([, name, lat, lon]) => ({ name, lat: Number(lat), lon: Number(lon) }))
  .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));

/** The areas the Map shows close up: those reaching zoom 12. */
const closeUps = Object.entries(index.areas).filter(([, a]) => a.maxZoom === 12);
const inside = (p: { lat: number; lon: number }, [w, s, e, n]: [number, number, number, number]) =>
  p.lon >= w && p.lon <= e && p.lat >= s && p.lat <= n;

describe("the close-up heights", () => {
  it("cover Israel with the Jordan valley, and the fourteen places outside it", () => {
    const named = [
      "Damascus",
      "Antioch 1", // in Syria
      "Antioch 2", // in Pisidia
      "Ephesus",
      "Corinth",
      "Athens",
      "Philippi",
      "Thessalonica",
      "Berea",
      "Rome",
      "Babylon 1",
      "Nineveh",
      "Mount Sinai",
      "Memphis",
      "Rameses",
      "Jerusalem",
      "Capernaum",
      "Jericho 1",
      "Beersheba 1",
    ];
    const missing = named.filter((name) => {
      const p = places.find((q) => q.name === name);
      return !p || !closeUps.some(([, a]) => inside(p, a.bounds));
    });
    expect(missing).toEqual([]);
    // Israel and fourteen areas: Thessalonica shares one with Berea.
    expect(closeUps.length).toBe(15);
  });

  it("give every built-in Place in a close-up area zoom 12 heights", () => {
    const within = places.filter((p) => closeUps.some(([, a]) => inside(p, a.bounds)));
    expect(within.length).toBeGreaterThan(300);
    const coarse = within.filter((p) => heightPixel(index, [p.lat, p.lon])?.tile.z !== 12).map((p) => p.name);
    expect(coarse).toEqual([]);
  });
});

describe("the bundled heights", () => {
  const size = (dir: string): number =>
    readdirSync(dir, { withFileTypes: true }).reduce(
      (n, e) => n + (e.isDirectory() ? size(join(dir, e.name)) : statSync(join(dir, e.name)).size),
      0,
    );

  it("take at most 92 MB together", () => {
    expect(size(join(atlas, "heights"))).toBeLessThanOrEqual(92_000_000);
  });
});
