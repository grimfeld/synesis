#!/usr/bin/env node
// Fail when a 64-bit library in an Android package cannot load on a device
// with 16 KB memory pages, which Google Play requires
// (https://developer.android.com/guide/practices/page-sizes):
//
//   node scripts/check-page-size.mjs Synesis.apk Synesis.aab
//
// Every LOAD segment of every arm64-v8a and x86_64 `.so` must be aligned to
// 16 KB, and in an APK a library stored uncompressed must also start on a
// 16 KB boundary (`zipalign -P 16`). In an AAB the offset does not matter:
// Google Play makes the APKs. The release workflow runs it on both.
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";

export const PAGE = 0x4000;
const LIB = /(^|\/)lib\/(arm64-v8a|x86_64)\/[^/]+\.so$/;
const PT_LOAD = 1;

/** The files of a zip: name, whether it is stored uncompressed, where its bytes start, and the bytes. */
export function zipEntries(zip) {
  // The end-of-central-directory record is last, before a comment of up to 64 KB.
  let end = zip.length - 22;
  while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error("not a zip file");
  const entries = [];
  let at = zip.readUInt32LE(end + 16);
  for (let n = zip.readUInt16LE(end + 10); n > 0; n--) {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw new Error("damaged zip directory");
    const method = zip.readUInt16LE(at + 10);
    const size = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const local = zip.readUInt32LE(at + 42);
    const name = zip.toString("utf8", at + 46, at + 46 + nameLength);
    const offset = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    entries.push({
      name,
      stored: method === 0,
      offset,
      read: () => {
        const raw = zip.subarray(offset, offset + size);
        return method === 0 ? raw : inflateRawSync(raw);
      },
    });
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return entries;
}

/** The alignment of each LOAD segment of a 64-bit little-endian ELF file. */
export function loadAlignments(elf) {
  if (elf.length < 64 || elf.readUInt32BE(0) !== 0x7f454c46 || elf[4] !== 2 || elf[5] !== 1) throw new Error("not a 64-bit ELF file");
  const start = Number(elf.readBigUInt64LE(32));
  const size = elf.readUInt16LE(54);
  const out = [];
  for (let i = 0; i < elf.readUInt16LE(56); i++) {
    const at = start + i * size;
    if (elf.readUInt32LE(at) === PT_LOAD) out.push(Number(elf.readBigUInt64LE(at + 48)));
  }
  return out;
}

/** What is wrong with a package, one line each, and the libraries looked at. */
export function check(zip, { apk }) {
  const libs = zipEntries(zip).filter((e) => LIB.test(e.name));
  const problems = [];
  // A check that looked at nothing must not pass.
  if (libs.length === 0) problems.push("no arm64-v8a or x86_64 library inside");
  for (const lib of libs) {
    const aligned = loadAlignments(lib.read());
    const least = Math.min(...aligned);
    if (aligned.length === 0) problems.push(`${lib.name}: no LOAD segment`);
    else if (least % PAGE !== 0) problems.push(`${lib.name}: LOAD segments aligned to 0x${least.toString(16)}, not 0x4000`);
    if (apk && lib.stored && lib.offset % PAGE !== 0) problems.push(`${lib.name}: starts at ${lib.offset} in the APK, not on a 16 KB boundary (zipalign -P 16)`);
  }
  return { libs: libs.map((l) => l.name), problems };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = process.argv.slice(2);
  if (files.length === 0) {
    console.error("usage: check-page-size.mjs <file.apk|file.aab>...");
    process.exit(2);
  }
  let failed = false;
  for (const file of files) {
    const { libs, problems } = check(readFileSync(file), { apk: file.endsWith(".apk") });
    for (const p of problems) console.error(`::error::${basename(file)}: ${p}`);
    if (problems.length) failed = true;
    else console.log(`${basename(file)}: 16 KB pages ok (${libs.join(", ")})`);
  }
  process.exit(failed ? 1 : 0);
}
