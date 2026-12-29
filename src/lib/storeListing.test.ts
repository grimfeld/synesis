// The store texts in docs/release/store-listing.md, against the limit each heading names.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const doc = readFileSync("docs/release/store-listing.md", "utf8");
const texts = [...doc.matchAll(/^### (.+?) \(max (\d+) (characters|bytes)\)\n\n```text\n([\s\S]*?)\n```/gm)].map(([, field, max, unit, text]) => ({
  field: field!,
  max: Number(max),
  size: unit === "bytes" ? new TextEncoder().encode(text!).length : [...text!].length,
}));

describe("store listing", () => {
  it("has every text, in both languages", () => {
    expect(texts).toHaveLength(2 * 5 + 2 * 3);
  });

  it.each(texts)("$field fits in $max", ({ size, max }) => {
    expect(size).toBeGreaterThan(0);
    expect(size).toBeLessThanOrEqual(max);
  });
});
