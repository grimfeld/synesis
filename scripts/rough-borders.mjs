// Builds the rough outlines of regions that come with the app,
// crates/engine/data/rough-borders.tsv (PLAN §46), from OpenBible.info's Bible
// Geocoding Data. The output is committed, so no build needs the network; a
// rerun on the same source gives the same bytes.
//
//   node scripts/rough-borders.mjs        fetch the source and rewrite
//   node scripts/rough-borders.mjs DIR    a local copy of its repository instead
//                                         (DIR/data/*.jsonl, DIR/geometry/*.geojson)
//
// OpenBible draws a region as up to nine bands of confidence, from loose (10%)
// to strict (90%). The third loosest (30%) is kept. A place of gazetteer.tsv
// has the outline of the region it is identified with there: the same modern
// identification that gives the place its position.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { OPENBIBLE_COMMIT } from "./openbible.mjs";

const SOURCE = `https://raw.githubusercontent.com/openbibleinfo/Bible-Geocoding-Data/${OPENBIBLE_COMMIT}`;
const DATA = join(dirname(fileURLToPath(import.meta.url)), "../crates/engine/data");

/** The 30% band: the bands are listed from the loosest. */
const BAND = 2;

/** One file of the source, from the local copy when one is given. */
async function read(path) {
  const local = process.argv[2];
  if (local) return readFileSync(join(local, path), "utf8");
  const res = await fetch(`${SOURCE}/${path}`);
  if (!res.ok) throw new Error(`${SOURCE}/${path}: ${res.status}`);
  return res.text();
}

const readLines = async (path) =>
  (await read(path))
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));

const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * How gazetteer.mjs places an entry: the resolution of its highest-scoring
 * modern identification that gives the position. With the geometries it is
 * drawn as there: the resolution's own, then its identification's.
 */
function resolutionOf(d) {
  const [modernId] = Object.entries(d.modern_associations).sort((a, b) => b[1].score - a[1].score)[0];
  return d.identifications
    .flatMap((i) => (i.resolutions ?? []).map((r) => ({ ...r, geometries: [r.geometry_id, i.geometry_id] })))
    .find((r) => r.modern_basis_id === modernId && r.lonlat);
}

/** The position of each row of gazetteer.tsv, to check that both scripts place an entry alike. */
const listed = new Map(
  readFileSync(join(DATA, "gazetteer.tsv"), "utf8")
    .split("\n")
    .filter((l) => l && !l.startsWith("#"))
    .map((l) => l.split("\t"))
    .map(([id, , lat, lon]) => [id, `${lat},${lon}`]),
);

const drawn = new Map(
  (await readLines("data/geometry.jsonl")).filter((g) => g.isobands_geojson_file).map((g) => [g.id, g]),
);

/** Geometry ID -> the IDs of the places it outlines. */
const places = new Map();
for (const d of await readLines("data/ancient.jsonl")) {
  if (!Object.keys(d.modern_associations ?? {}).length) continue;
  const r = resolutionOf(d);
  const geometry = r?.geometries.map((id) => drawn.get(id)).find(Boolean);
  if (!geometry) continue;
  const [lon, lat] = r.lonlat.split(",").map(Number);
  if (listed.get(d.id) !== `${lat.toFixed(4)},${lon.toFixed(4)}`)
    throw new Error(`${d.friendly_id} is not where gazetteer.tsv has it: rebuild that first`);
  // "<" is somewhere inside the region (Uz, in Edom), not the region itself,
  // unless the outline is the place's own.
  if (r.modifier === "<" && geometry.name !== d.friendly_id) continue;
  places.set(geometry.id, [...(places.get(geometry.id) ?? []), d.id]);
}

/** The 30% band as one closed ring of [lon, lat], or nothing where the source has too few bands. */
async function outlineOf(geometry) {
  const { type, coordinates } = JSON.parse(await read(`geometry/${geometry.isobands_geojson_file}`)).geometry;
  if (type !== "MultiPolygon") throw new Error(`${geometry.name}: a ${type}, not bands`);
  const band = coordinates[BAND];
  if (!band) return undefined;
  if (band.length !== 1) throw new Error(`${geometry.name}: a band of ${band.length} rings`);
  return band[0];
}

const rows = [];
const dropped = [];
for (const [id, ids] of places) {
  const geometry = drawn.get(id);
  if (/[\t\n]/.test(geometry.name)) throw new Error(`name holds a tab or newline: ${JSON.stringify(geometry.name)}`);
  const ring = await outlineOf(geometry);
  if (!ring) dropped.push(geometry.name);
  else
    rows.push({
      name: geometry.name,
      id,
      line: [id, geometry.name, ids.sort(byCodePoint).join("|"), ring.map(([lon, lat]) => `${lat},${lon}`).join(" ")],
    });
}
rows.sort((a, b) => byCodePoint(a.name, b.name) || byCodePoint(a.id, b.id));
const out = ["# geometry\tname\tplaces\toutline", ...rows.map((r) => r.line.join("\t"))];
writeFileSync(join(DATA, "rough-borders.tsv"), out.join("\n") + "\n");
console.log(
  `rough-borders.tsv: ${rows.length} outlines for ${rows.reduce((n, r) => n + r.line[2].split("|").length, 0)} places; ` +
    `too few bands: ${dropped.sort(byCodePoint).join(", ") || "none"}`,
);
