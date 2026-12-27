// The smallest change from one text to another, so an edit made in the
// other Pane leaves this one's caret where it was (issue #50).
import { describe, expect, it } from "vitest";
import { textChange, textChanges, type TextChange } from "../textChange";
import { randomEdit, rng } from "@/lib/__tests__/randomText";

const apply = (a: string, c: ReturnType<typeof textChange>) =>
  c ? a.slice(0, c.from) + c.insert + a.slice(c.to) : a;

describe("textChange", () => {
  it("is null for equal texts", () => {
    expect(textChange("abc", "abc")).toBeNull();
  });

  it("covers only what was typed", () => {
    expect(textChange("hello world", "hello brave world")).toEqual({ from: 6, to: 6, insert: "brave " });
  });

  it("covers only what was deleted", () => {
    // "one t|wo t|hree": the common start runs into the "t" of "three".
    expect(textChange("one two three", "one three")).toEqual({ from: 5, to: 9, insert: "" });
  });

  it("does not let prefix and suffix overlap in a repeated run", () => {
    const c = textChange("aaa", "aaaa");
    expect(apply("aaa", c)).toBe("aaaa");
    expect(c!.to - c!.from).toBe(0);
  });

  it("never splits a surrogate pair", () => {
    const a = "x\u{1F600}y";
    const b = "x\u{1F601}y";
    const c = textChange(a, b)!;
    expect(apply(a, c)).toBe(b);
    expect(c).toEqual({ from: 1, to: 3, insert: "\u{1F601}" });
  });

  it("never splits a pair that shares its second half", () => {
    // U+10600 and U+1F600 end in the same low surrogate.
    const a = "x\u{10600}";
    const b = "x\u{1F600}";
    expect(textChange(a, b)).toEqual({ from: 1, to: 3, insert: "\u{1F600}" });
  });
});

const applyAll = (a: string, cs: TextChange[]) =>
  [...cs].reverse().reduce((t, c) => t.slice(0, c.from) + c.insert + t.slice(c.to), a);

describe("textChanges", () => {
  it("is empty for equal texts", () => {
    expect(textChanges("a\nb\n", "a\nb\n")).toEqual([]);
  });

  it("makes one change per region, leaving the lines between untouched", () => {
    const a = "one\ntwo\nthree\nfour\nfive\n";
    const b = "one\nTWO\nthree\nfour\nFIVE\n";
    expect(textChanges(a, b)).toEqual([
      { from: 4, to: 7, insert: "TWO" },
      { from: 19, to: 23, insert: "FIVE" },
    ]);
  });

  it("narrows each region to the characters that differ", () => {
    expect(textChanges("say hi\nmid\nbye now\n", "say hello\nmid\nbye, now\n")).toEqual([
      { from: 5, to: 6, insert: "ello" },
      { from: 14, to: 14, insert: "," },
    ]);
  });

  it("never splits a surrogate pair", () => {
    const a = "x\u{10600}\nmid\n\u{1F600}y";
    const b = "x\u{1F600}\nmid\n\u{1F601}y";
    const cs = textChanges(a, b);
    expect(applyAll(a, cs)).toBe(b);
    expect(cs.map((c) => c.insert)).toEqual(["\u{1F600}", "\u{1F601}"]);
  });

  it("turns any text into any other, in ordered changes that do not touch (seeded)", () => {
    const r = rng(297);
    for (let n = 0; n < 500; n++) {
      let a = "";
      for (let k = Math.floor(r() * 12); k > 0; k--) a += ["ab\n", "\n", "c", "é\u{1F600}\n", "ab"][Math.floor(r() * 5)];
      let b = a;
      for (let k = 1 + Math.floor(r() * 4); k > 0; k--) b = randomEdit(b, r);
      const cs = textChanges(a, b);
      expect(applyAll(a, cs), JSON.stringify({ a, b })).toBe(b);
      for (let i = 0; i < cs.length; i++) {
        expect(cs[i].from).toBeLessThanOrEqual(cs[i].to);
        if (i > 0) expect(cs[i].from).toBeGreaterThan(cs[i - 1].to);
      }
      expect(cs.length === 0).toBe(a === b);
    }
  });
});
