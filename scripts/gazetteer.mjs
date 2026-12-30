// Builds the bundled list of Bible places, crates/engine/data/gazetteer.tsv
// (PLAN §14.6, §27.12, §40), from OpenBible.info's Bible Geocoding Data, and
// their French names, crates/engine/data/gazetteer-fr.tsv, from ACAI by
// Mission Mutual; and every site OpenBible proposes for each place, with its
// score, crates/engine/data/gazetteer-sites.tsv. The output is committed, so no build needs the network; a
// rerun on the same sources gives the same bytes.
//
//   node scripts/gazetteer.mjs                    fetch both sources and rewrite
//   node scripts/gazetteer.mjs FILE               a local ancient.jsonl instead
//   node scripts/gazetteer.mjs FILE ACAI          and a local ACAI: its tarball
//                                                 (.tar.gz) or an unpacked copy
//   node scripts/gazetteer.mjs FILE ACAI DICTS    and a folder holding the two
//                                                 word lists, en_US.dic and fr.dic
//
// It also writes the doubtful names, crates/engine/data/gazetteer-doubtful.tsv
// (PLAN §51): those prose may use for something else, which the engine offers
// only when the text cites a verse naming the place, or its Chapter.
//
// One line per OpenBible place that has a modern identification, sorted by
// name (code points), then the regions added by hand. For each place the
// highest-scoring modern identification gives the coordinates and the modern
// name. A place with the same name (without its number) at the same spot as
// an earlier one names that one in `same_as`: the engine offers them as one,
// with the verses and names of all, and keeps each row for "Fill in kinds".
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { OPENBIBLE_COMMIT } from "./openbible.mjs";

const SOURCE = `https://raw.githubusercontent.com/openbibleinfo/Bible-Geocoding-Data/${OPENBIBLE_COMMIT}/data/ancient.jsonl`;
/** ACAI is read at this commit, so a rerun reads the same records. Move it to take ACAI's changes. */
const ACAI_COMMIT = "d63ac077f8dcfaebc53ec26c483b85928341ea6c";
const ACAI_SOURCE = `https://codeload.github.com/BibleAquifer/ACAI/tar.gz/${ACAI_COMMIT}`;
const DATA = join(dirname(fileURLToPath(import.meta.url)), "../crates/engine/data");
const TSV = join(DATA, "gazetteer.tsv");
const SITES_TSV = join(DATA, "gazetteer-sites.tsv");
const FR_TSV = join(DATA, "gazetteer-fr.tsv");
const FR_CORRECTIONS = join(DATA, "gazetteer-fr-corrections.tsv");
const DOUBTFUL_TSV = join(DATA, "gazetteer-doubtful.tsv");
/**
 * The word lists are LibreOffice's Hunspell dictionaries, read at this commit
 * so a rerun reads the same words. Move it to take their changes.
 */
const DICTIONARIES_COMMIT = "79195b017e6d70151337856c59e7d13d311d6630";
const DICTIONARIES = {
  en: "en/en_US.dic",
  fr: "fr_FR/dictionaries/fr.dic",
};
/** A name of this many letters or fewer is doubtful: "Ur", "Tyr". */
const SHORT = 3;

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
  { id: "synesis-israel", name: "Israel", fr: "Israël", lat: 32.3, lon: 35.25, names: ["Kingdom of Israel"] },
  { id: "synesis-judah", name: "Judah", fr: "Juda", lat: 31.55, lon: 35.0, names: ["Kingdom of Judah"] },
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

/** The files of a tar archive, as [path, bytes]; pax headers give long paths and GitHub's commit. */
function untar(buf) {
  const files = [];
  let commit;
  let paxPath;
  for (let off = 0; off + 512 <= buf.length; ) {
    const h = buf.subarray(off, off + 512);
    if (h.every((b) => b === 0)) break;
    const field = (a, b) => h.subarray(a, b).toString("utf8").replace(/\0.*$/s, "");
    const size = parseInt(field(124, 136).trim() || "0", 8);
    const type = String.fromCharCode(h[156]);
    const body = buf.subarray(off + 512, off + 512 + size);
    off += 512 + Math.ceil(size / 512) * 512;
    const pax = (key) => new RegExp(`^\\d+ ${key}=(.*)$`, "m").exec(body.toString("utf8"))?.[1];
    if (type === "g") commit ??= pax("comment");
    else if (type === "x") paxPath = pax("path");
    else if (type === "0" || type === "\0") {
      const prefix = field(345, 500);
      files.push([paxPath ?? (prefix ? `${prefix}/${field(0, 100)}` : field(0, 100)), body]);
      paxPath = undefined;
    } else paxPath = undefined;
  }
  return { files, commit };
}

/** Every file of an unpacked copy, as [path, bytes]. */
function walk(dir, out = []) {
  for (const name of readdirSync(dir).sort(byCodePoint)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\/(places|people)\/json\/[^/]+\.json$/.test(path)) out.push([path, readFileSync(path)]);
  }
  return out;
}

/** ACAI's place records, from its tarball at ACAI_COMMIT or a local copy. */
async function acaiSource() {
  const local = process.argv[3];
  let files;
  if (local && statSync(local).isDirectory()) files = walk(local);
  else {
    let bytes;
    if (local) bytes = readFileSync(local);
    else {
      const res = await fetch(ACAI_SOURCE);
      if (!res.ok) throw new Error(`${ACAI_SOURCE}: ${res.status}`);
      bytes = Buffer.from(await res.arrayBuffer());
    }
    const tar = untar(gunzipSync(bytes));
    if (tar.commit && tar.commit !== ACAI_COMMIT)
      throw new Error(`ACAI tarball is commit ${tar.commit}, not ACAI_COMMIT ${ACAI_COMMIT}`);
    files = tar.files;
  }
  const records = (dir, type) =>
    files
      .filter(([path]) => new RegExp(`(^|/)${dir}/json/[^/]+\\.json$`).test(path))
      .map(([, bytes]) => JSON.parse(bytes.toString("utf8")))
      .filter((r) => r.type === type)
      .sort((a, b) => byCodePoint(a.id, b.id));
  return { places: records("places", "place"), people: records("people", "person") };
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

/**
 * The modern sites proposed for a place, the highest score first: OpenBible's
 * confidence in each, out of 1,000 (below 0: more votes against than for). An
 * identification that is no site ("unknown location", another Bible place)
 * has no modern ID, so it is not among them.
 */
function sitesOf(d) {
  const positions = new Map();
  for (const i of d.identifications)
    for (const r of i.resolutions ?? [])
      if (r.modern_basis_id && r.lonlat && !positions.has(r.modern_basis_id)) positions.set(r.modern_basis_id, r.lonlat);
  return Object.entries(d.modern_associations)
    .sort((a, b) => b[1].score - a[1].score)
    .map(([id, { name, score }]) => {
      const [lon, lat] = (positions.get(id) ?? "").split(",").map((n) => Number(n).toFixed(4));
      return { id, name: clean("site name", name), lat, lon, score, placed: positions.has(id) };
    });
}

function placeOf(d) {
  const sites = sitesOf(d);
  const [best] = sites;
  if (!best.placed) throw new Error(`${d.friendly_id}: no position for ${best.id}`);
  return {
    id: clean("id", d.id),
    name: clean("name", d.friendly_id),
    lat: best.lat,
    lon: best.lon,
    // A site with no position cannot be on a map or be made the main one.
    sites: sites.filter((s) => s.placed),
    modern: clean("modern name", best.name),
    kind: (d.types ?? []).map((t) => KIND_OF_TYPE[t]).find(Boolean) ?? "",
    slug: clean("slug", d.url_slug),
    names: namesOf(baseName(d.friendly_id), best.name, d.translation_name_counts, EXTRA_NAMES[d.id] ?? []),
    comment: d.comment,
    verses: versesOf(d.verses),
    verseIds: new Set((d.verses ?? []).map((v) => Number(v.sort))),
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
// How many places have each name, a merged row counting with the one it is
// merged into. A note tells apart places that share a name, so only those
// carry one; a French name is matched by name only where one place has it.
const sharing = new Map();
for (const p of places)
  if (!p.sameAs) sharing.set(fold(baseName(p.name)), (sharing.get(fold(baseName(p.name))) ?? 0) + 1);

/** The place shares its name with another, not merged into it: its row carries a note. */
const sharesName = (p) => sharing.get(fold(baseName(p.name))) > 1 && !p.sameAs;

const own = new Set(places.map((p) => fold(baseName(p.name))));
for (const h of BY_HAND) if (own.has(fold(h.name))) throw new Error(`${h.name} is in the source now`);

const HEADER = "# id\tname\tlat\tlon\tmodern_name\tkind\tsame_as\tslug\tnames\tnote\tverses";
const out = [HEADER];
for (const p of places) {
  const note = sharesName(p) ? clean("note", noteOf(p.comment)) : "";
  out.push(
    [p.id, p.name, p.lat, p.lon, p.modern, p.kind, p.sameAs ?? "", p.slug, p.names.join("|"), note, p.verses].join("\t"),
  );
}
for (const h of BY_HAND)
  out.push([h.id, h.name, h.lat.toFixed(4), h.lon.toFixed(4), "", "region", "", "", h.names.join("|"), "", ""].join("\t"));
writeFileSync(TSV, out.join("\n") + "\n");
const sites = places.flatMap((p) => p.sites.map((s) => [p.id, s.name, s.lat, s.lon, s.score].join("\t")));
writeFileSync(SITES_TSV, ["# id\tname\tlat\tlon\tscore", ...sites].join("\n") + "\n");
console.log(`gazetteer-sites.tsv: ${sites.length} possible sites`);
const merged = places.filter((p) => p.sameAs).length;
console.log(
  `gazetteer.tsv: ${places.length} source rows (${merged} merged into another), ${BY_HAND.length} by hand, ` +
    `${places.filter((p) => p.kind).length} with a kind`,
);

// French names, from ACAI. Each OpenBible row is matched to an ACAI record by
// the OpenBible ID the record carries, else by a name only one record has,
// else by the verses naming it. A match that is not certain leaves the row in
// English.

/**
 * ACAI's label as a title: without its note ("Antioche (de Pisidie)",
 * "Jéricho (Ancien Testament)"), with a capital ("mer Rouge" is "Mer
 * Rouge") and French apostrophes.
 */
function frenchName(label) {
  const name = label
    .replace(/\s*\([^)]*\)\s*$/, "")
    .replace(/'/g, "’")
    .replace(/\s+/g, " ")
    .trim();
  return clean("French name", name.charAt(0).toLocaleUpperCase("fr") + name.slice(1));
}

/**
 * The note in ACAI's label, as plain text: "Antioche (de Pisidie)" is "de
 * Pisidie". What tells apart places of one name in French, as the English
 * note does; "" where the label has none or it is too long for a label.
 */
function frenchNote(label) {
  const note = (/\(([^)]*)\)\s*$/.exec(label)?.[1] ?? "").replace(/'/g, "’").replace(/\s+/g, " ").trim();
  return note.length <= NOTE_MAX ? clean("French note", note) : "";
}

/** ACAI's English label without its note: what it is matched on by name. */
const englishBase = (r) => fold(r.localizations?.eng?.preferred_label?.replace(/\s*\([^)]*\)\s*$/, "") ?? "");

/** ACAI's verses, BBCCCVVV: the packing of OpenBible's (and the engine's). */
const acaiVerses = (r) => new Set((r.references ?? []).map(Number));

/**
 * How alike two places' verses are: those they share against all of them
 * (1 is the same verses), and how many of `a`'s the other has. ACAI counts
 * verses as the Hebrew Bible does, which in some chapters is one verse off
 * the English count, so a verse next to one of the other's counts as shared.
 */
function likeness(a, b) {
  let n = 0;
  for (const x of a) n += b.has(x) || b.has(x - 1) || b.has(x + 1);
  n = Math.min(n, a.size, b.size);
  return { same: n ? n / (a.size + b.size - n) : 0, covered: a.size ? n / a.size : 0 };
}

/**
 * A verse match is certain when the record has most of the place's verses
 * and is at least twice as like it as any other record of the name.
 */
const COVERED_SURE = 0.5;

function matchFrench(places, acai, sharing) {
  const byObi = new Map();
  for (const r of acai) for (const id of r.alternate_sources?.obi ?? []) byObi.set(id, r);
  const claimed = new Set([...byObi.values()]);
  const byName = new Map();
  for (const r of acai) {
    const key = englishBase(r);
    if (key) byName.set(key, [...(byName.get(key) ?? []), r]);
  }
  const how = { id: 0, name: 0, verses: 0, none: 0 };
  const matched = new Map();
  for (const p of places) {
    let r = byObi.get(p.id);
    if (r) how.id++;
    else {
      const key = fold(baseName(p.name));
      const records = byName.get(key) ?? [];
      const candidates = records.filter((c) => !claimed.has(c));
      // One ACAI record and one OpenBible place of the name: they are the same place.
      const oneRecord = records.length === 1 && sharing.get(key) === 1;
      if (oneRecord && candidates.length === 1) {
        r = candidates[0];
        how.name++;
      } else if (candidates.length) {
        const scored = candidates
          .map((c) => ({ c, ...likeness(p.verseIds, acaiVerses(c)) }))
          .sort((a, b) => b.same - a.same || byCodePoint(a.c.id, b.c.id));
        const [best, second] = scored;
        if (best.covered >= COVERED_SURE && (!second || second.same * 2 <= best.same)) {
          r = best.c;
          how.verses++;
        }
      }
    }
    if (!r) {
      how.none++;
      continue;
    }
    const label = r.localizations.fra.preferred_label;
    matched.set(p.id, { name: frenchName(label), note: frenchNote(label) });
  }
  return { matched, how };
}

/**
 * The owner's corrections to ACAI's French names, by OpenBible ID: `from` is
 * the name the build makes of ACAI's label (blank where it gives none), `to`
 * the one shown. The name it replaces stays searchable. A `from` that no longer matches stops the build,
 * so a correction is never applied to a label ACAI has since changed.
 */
function corrections() {
  const out = new Map();
  for (const line of readFileSync(FR_CORRECTIONS, "utf8").split("\n")) {
    if (!line.trim() || line.startsWith("#")) continue;
    const [id, from, to] = line.split("\t");
    if (from === undefined || !to) throw new Error(`gazetteer-fr-corrections.tsv: ${JSON.stringify(line)}`);
    out.set(id, { from, to: clean("French name", to) });
  }
  return out;
}

const { places: acai, people } = await acaiSource();
const { matched, how } = matchFrench(places, acai, sharing);
const fixes = corrections();
// A French note is kept where the English one is, on a place that shares its
// name, and only when no other place of that name has the same one: "Jéricho
// (Ancien Testament)" names both Jerichos, so tells neither apart.
const frNote = (p) => (sharesName(p) && matched.get(p.id)?.note) || "";
const notesOfName = new Map();
for (const p of places) {
  const key = `${fold(baseName(p.name))}|${fold(frNote(p))}`;
  if (frNote(p)) notesOfName.set(key, (notesOfName.get(key) ?? 0) + 1);
}
const FR_HEADER = "# id\tname_fr\tnames_fr\tnote_fr";
const fr = [FR_HEADER];
for (const p of places) {
  const name = matched.get(p.id)?.name;
  const note = notesOfName.get(`${fold(baseName(p.name))}|${fold(frNote(p))}`) === 1 ? frNote(p) : "";
  const fix = fixes.get(p.id);
  if (fix && fix.from !== (name ?? ""))
    throw new Error(`correction of ${p.id} (${p.name}): ACAI's name is ${name ?? "none"} now, not ${fix.from}`);
  const shown = fix?.to ?? name;
  if (shown) fr.push([p.id, shown, fix?.from && fold(fix.from) !== fold(fix.to) ? fix.from : "", note].join("\t"));
}
for (const id of fixes.keys()) if (!places.some((p) => p.id === id)) throw new Error(`correction of ${id}: no such place`);
for (const h of BY_HAND) fr.push([h.id, h.fr, "", ""].join("\t"));
writeFileSync(FR_TSV, fr.join("\n") + "\n");
console.log(
  `gazetteer-fr.tsv: ${fr.length - 1} French names (${how.id} by ID, ${how.name} by name, ${how.verses} by verses, ` +
    `${BY_HAND.length} by hand), ${how.none} rows not matched, ${fixes.size} corrections`,
);

// Doubtful names: every name the engine looks for in prose (each place's
// title without its number, in English and French, and its other Bible
// spellings) that is also an ordinary word in English or French, the name of
// a person in the Bible, or very short. "Pont" is a bridge, "Abel" a son of
// Adam, "On" both.

/** The lowercase words of a Hunspell dictionary: its entries without their flags. */
function hunspellWords(text) {
  const words = new Set();
  for (const line of text.split("\n").slice(1)) {
    const word = line.split(/[/\t ]/)[0].trim();
    // An entry with a capital is a name ("Paris"), not an ordinary word.
    if (word && word === word.toLocaleLowerCase()) words.add(word);
  }
  return words;
}

async function dictionary(lang) {
  const local = process.argv[4];
  if (local) return hunspellWords(readFileSync(join(local, DICTIONARIES[lang].split("/").at(-1)), "utf8"));
  const url = `https://raw.githubusercontent.com/LibreOffice/dictionaries/${DICTIONARIES_COMMIT}/${DICTIONARIES[lang]}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return hunspellWords(await res.text());
}

const words = { en: await dictionary("en"), fr: await dictionary("fr") };
/** The names of people in the 66 books, in English and French, without ACAI's note ("Dan (Patriarch)"). */
const personNames = new Set(
  people
    .filter((r) => !r.non_biblical && !r.only_mentioned_in_apocrypha)
    .flatMap((r) => [r.localizations?.eng?.preferred_label, r.localizations?.fra?.preferred_label])
    .filter(Boolean)
    .map((label) => frenchName(label).toLocaleLowerCase()),
);
const proseNames = new Set([
  ...places.flatMap((p) => [baseName(p.name), ...p.names]),
  ...BY_HAND.flatMap((h) => [h.name, ...h.names]),
  ...fr.slice(1).map((l) => l.split("\t")[1]),
]);
/** Why a name is doubtful, "" when it is not. */
function doubt(name) {
  const low = name.toLocaleLowerCase();
  return [
    words.en.has(low) && "word-en",
    words.fr.has(low) && "word-fr",
    personNames.has(low.replace(/'/g, "’")) && "person",
    [...low.replace(/[^\p{L}]/gu, "")].length <= SHORT && "short",
  ]
    .filter(Boolean)
    .join(",");
}
const doubtful = [...proseNames]
  .sort(byCodePoint)
  .map((name) => [name, doubt(name)])
  .filter(([, why]) => why);
writeFileSync(
  DOUBTFUL_TSV,
  ["# name\twhy", ...doubtful.map(([name, why]) => `${clean("doubtful name", name)}\t${why}`)].join("\n") + "\n",
);
console.log(`gazetteer-doubtful.tsv: ${doubtful.length} doubtful names of ${proseNames.size}`);
