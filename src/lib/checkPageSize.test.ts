// scripts/check-page-size.mjs keeps a library Google Play would refuse out of
// a release, so it must fail on 4 KB pages, on a badly placed library and on
// a package it found nothing in.
// @vitest-environment node
import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { check, PAGE } from "../../scripts/check-page-size.mjs";

/** The headers of an arm64 library with one LOAD segment per alignment. */
function elf(...alignments: number[]): Buffer {
  const b = Buffer.alloc(64 + 56 * alignments.length);
  b.writeUInt32BE(0x7f454c46, 0);
  b[4] = 2; // 64-bit
  b[5] = 1; // little-endian
  b.writeBigUInt64LE(64n, 32);
  b.writeUInt16LE(56, 54);
  b.writeUInt16LE(alignments.length, 56);
  alignments.forEach((a, i) => {
    b.writeUInt32LE(1, 64 + 56 * i);
    b.writeBigUInt64LE(BigInt(a), 64 + 56 * i + 48);
  });
  return b;
}

/** A zip of one file, its bytes starting at `offset` when stored. */
function zip(name: string, body: Buffer, o: { offset?: number; deflate?: boolean } = {}): Buffer {
  const bytes = o.deflate ? deflateRawSync(body) : body;
  const pad = o.offset === undefined ? 0 : o.offset - 30 - name.length;
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(name.length, 26);
  local.writeUInt16LE(pad, 28);
  const start = 30 + name.length + pad + bytes.length;
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(o.deflate ? 8 : 0, 10);
  central.writeUInt32LE(bytes.length, 20);
  central.writeUInt16LE(name.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(start, 16);
  return Buffer.concat([local, Buffer.from(name), Buffer.alloc(pad), bytes, central, Buffer.from(name), end]);
}

const LIB = "lib/arm64-v8a/libsynesis_lib.so";

describe("check-page-size", () => {
  it("passes a 16 KB library on a 16 KB boundary", () => {
    expect(check(zip(LIB, elf(PAGE, PAGE), { offset: PAGE }), { apk: true })).toEqual({ libs: [LIB], problems: [] });
  });

  it("refuses a library with one 4 KB segment, compressed or not", () => {
    for (const deflate of [false, true]) {
      const { problems } = check(zip(LIB, elf(PAGE, 0x1000), { deflate }), { apk: false });
      expect(problems).toHaveLength(1);
      expect(problems[0]).toContain("0x1000");
    }
  });

  it("refuses an uncompressed library off the boundary in an APK, not in an AAB", () => {
    const aab = `base/${LIB}`;
    expect(check(zip(LIB, elf(PAGE), { offset: 0x1000 }), { apk: true }).problems[0]).toContain("zipalign");
    expect(check(zip(aab, elf(PAGE), { offset: 0x1000 }), { apk: false })).toEqual({ libs: [aab], problems: [] });
  });

  it("refuses a package with no 64-bit library", () => {
    expect(check(zip("lib/armeabi-v7a/libx.so", elf(PAGE)), { apk: true }).problems).toHaveLength(1);
  });
});
