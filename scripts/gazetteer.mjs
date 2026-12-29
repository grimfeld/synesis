// Builds the bundled list of Bible places, crates/engine/data/gazetteer.tsv
// (PLAN §14.6, §27.12, §40), from OpenBible.info's Bible Geocoding Data. The
// output is committed, so no build needs the network; a rerun on the same
// source gives the same bytes.
//
//   node scripts/gazetteer.mjs            fetch ancient.jsonl and rewrite
//   node scripts/gazetteer.mjs FILE       use a local copy instead
//
// One line per OpenBible place that has a modern identification, sorted by
// name (code points), then the regions added by hand. For each place the
// highest-scoring modern identification gives the coordinates and the modern
// name. A place with the same name (without its number) at the same spot as
// an earlier one names that one in `same_as`: the engine offers them as one,
// with the verses and names of all, and keeps each row for "Fill in kinds".
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SOURCE =
  "https://raw.githubusercontent.com/openbibleinfo/Bible-Geocoding-Data/main/data/ancient.jsonl";
const TSV = join(dirname(fileURLToPath(import.meta.url)), "../crates/engine/data/gazetteer.tsv");

/**
 * OpenBible type -> built-in kind. Unlisted types map to nothing. OpenBible
 * lists types most important first; a place takes the kind of the first type
 * that maps onto one of the five. A type with no clear kind (a campsite, a
 * valley, a road, a people group) maps to nothing, and a place with no mapped
 * type is left blank: the plain pin is honest, a guessed shape is not.
 */
export const KIND_OF_TYPE = {
  settlement: "settlement",
  "district in settlement": "settlement",
  fortification: "settlement",
  mountain: "mountain",
  hill: "mountain",
  "mountain range": "mountain",
  "mountain ridge": "mountain",
  "mountain pass": "mountain",
  cliff: "mountain",
  promontory: "mountain",
  river: "water",
  spring: "water",
  "body of water": "water",
  pool: "water",
  well: "water",
  wadi: "water",
  canal: "water",
  ford: "water",
  region: "region",
  "natural area": "region",
  island: "region",
  forest: "region",
  gate: "site",
  altar: "site",
  structure: "site",
  garden: "site",
  hall: "site",
  room: "site",
  tree: "site",
  "stone heap": "site",
  rock: "site",
  mine: "site",
  field: "site",
};

/**
 * Names OpenBible gives another place, by the ID of the place they mean.
 * Luke 5:1's "lake of Gennesaret" is the Sea of Galilee, which OpenBible
 * files under the region Gennesaret.
 */
const EXTRA_NAMES = {
  a562fcc: ["Lake of Gennesaret", "Lake Gennesaret"],
};

/**
 * Regions OpenBible has no entry for, added by hand: no verses (OpenBible
 * counts "Israel" and "Judah" as people, not places) and no Border. Judah is
 * where the demo Vault has it; Israel, the northern kingdom, near Samaria.
 * Their IDs cannot collide with OpenBible's (`a` and six hex digits).
 */
const BY_HAND = [
  { id: "synesis-israel", name: "Israel", lat: 32.3, lon: 35.25, names: ["Kingdom of Israel"] },
  { id: "synesis-judah", name: "Judah", lat: 31.55, lon: 35.0, names: ["Kingdom of Judah"] },
];

/** A distinguishing note longer than this is a scholar's comment, not a label. */
const NOTE_MAX = 80;

async function source() {
  const local = process.argv[2];
  if (local) return readFileSync(local, "utf8");
  const res = await fetch(SOURCE);
  if (!res.ok) throw new Error(`${SOURCE}: ${res.status}`);
  return res.text();
}

/** As the engine compares names: no accents, no case. */
const fold = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
const baseName = (name) => name.replace(/\s*\d+$/, "");
const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function clean(field, s) {
  if (/[\t\n|]/.test(s)) throw new Error(`${field} holds a tab, newline or "|": ${JSON.stringify(s)}`);
  return s;
}

/** The comment's first clause as plain text: "in <ancient …>Pisidia</ancient>" is "in Pisidia". */
function noteOf(comment) {
  if (!comment) return "";
  const text = comment
    .replace(/<[^>]*>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
  const first = text.split(";")[0].trim();
  return first.length <= NOTE_MAX ? first : "";
}

/**
 * Verses as `book:chapter.verse,verse;chapter.verse book:…`, canonical order,
 * book numbers as in crates/engine/src/versification.rs. OpenBible's `sort`
 * is the engine's VerseId packing (book·10⁶ + chapter·10³ + verse).
 */
function versesOf(verses) {
  const ids = [...new Set((verses ?? []).map((v) => Number(v.sort)))].sort((a, b) => a - b);
  const books = [];
  for (const id of ids) {
    const book = Math.floor(id / 1e6);
    const chapter = Math.floor(id / 1e3) % 1e3;
    const verse = id % 1e3;
    if (book < 1 || book > 66 || chapter < 1 || verse < 1) throw new Error(`bad verse ${id}`);
    let b = books.at(-1);
    if (b?.book !== book) books.push((b = { book, chapters: [] }));
    let c = b.chapters.at(-1);
    if (c?.chapter !== chapter) b.chapters.push((c = { chapter, verses: [] }));
    c.verses.push(verse);
  }
  return books
    .map((b) => `${b.book}:` + b.chapters.map((c) => `${c.chapter}.${c.verses.join(",")}`).join(";"))
    .join(" ");
}

/** The other names a place is searched by, most used first, none repeating its own or its modern name. */
function namesOf(own, modern, counts, extra) {
  const seen = new Set([fold(own), fold(modern)]);
  const names = [];
  const ranked = Object.entries(counts ?? {}).sort((a, b) => b[1] - a[1] || byCodePoint(a[0], b[0]));
  for (const name of [...ranked.map(([n]) => n), ...extra]) {
    const key = fold(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    names.push(clean("name", name.trim()));
  }
  return names;
}

function placeOf(d) {
  const [modernId, best] = Object.entries(d.modern_associations).sort((a, b) => b[1].score - a[1].score)[0];
  let lonlat;
  for (const i of d.identifications)
    for (const r of i.resolutions ?? []) if (r.modern_basis_id === modernId && r.lonlat && !lonlat) lonlat = r.lonlat;
  if (!lonlat) throw new Error(`${d.friendly_id}: no position for ${modernId}`);
  const [lon, lat] = lonlat.split(",").map(Number);
  return {
    id: d.id,
    name: clean("name", d.friendly_id),
    lat: lat.toFixed(4),
    lon: lon.toFixed(4),
    modern: clean("modern name", best.name),
    kind: (d.types ?? []).map((t) => KIND_OF_TYPE[t]).find(Boolean) ?? "",
    slug: d.url_slug,
    names: namesOf(baseName(d.friendly_id), best.name, d.translation_name_counts, EXTRA_NAMES[d.id] ?? []),
    comment: d.comment,
    verses: versesOf(d.verses),
  };
}

const places = (await source())
  .split("\n")
  .filter((l) => l.trim())
  .map((l) => JSON.parse(l))
  // A place with no modern identification has no spot to put it (a tabernacle
  // room, Nod): left out.
  .filter((d) => d.modern_associations && Object.keys(d.modern_associations).length)
  .map(placeOf)
  .sort((a, b) => byCodePoint(a.name, b.name) || byCodePoint(a.id, b.id));

const first = new Map();
for (const p of places) {
  const spot = `${fold(baseName(p.name))}|${p.lat}|${p.lon}`;
  if (first.has(spot)) p.sameAs = first.get(spot).id;
  else first.set(spot, p);
}
// A note tells apart places that share a name, so only those carry one.
const sharing = new Map();
for (const p of places)
  if (!p.sameAs) sharing.set(fold(baseName(p.name)), (sharing.get(fold(baseName(p.name))) ?? 0) + 1);

const own = new Set(places.map((p) => fold(baseName(p.name))));
for (const h of BY_HAND) if (own.has(fold(h.name))) throw new Error(`${h.name} is in the source now`);

const HEADER = "# id\tname\tlat\tlon\tmodern_name\tkind\tsame_as\tslug\tnames\tnote\tverses";
const out = [HEADER];
for (const p of places) {
  const note = sharing.get(fold(baseName(p.name))) > 1 && !p.sameAs ? clean("note", noteOf(p.comment)) : "";
  out.push(
    [p.id, p.name, p.lat, p.lon, p.modern, p.kind, p.sameAs ?? "", p.slug, p.names.join("|"), note, p.verses].join("\t"),
  );
}
for (const h of BY_HAND)
  out.push([h.id, h.name, h.lat.toFixed(4), h.lon.toFixed(4), "", "region", "", "", h.names.join("|"), "", ""].join("\t"));
writeFileSync(TSV, out.join("\n") + "\n");
const merged = places.filter((p) => p.sameAs).length;
console.log(
  `gazetteer.tsv: ${places.length} source rows (${merged} merged into another), ${BY_HAND.length} by hand, ` +
    `${places.filter((p) => p.kind).length} with a kind`,
);
