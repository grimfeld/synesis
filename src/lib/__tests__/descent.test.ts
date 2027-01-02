// A Translation's Descent on its page (spec #686): which written Made from
// entries are listed, which are left out and why, and which backlinks the
// page no longer repeats once its Descent lists them.
import { describe, expect, it } from "vitest";
import { madeFromRows, nextFocus, withoutDescent } from "../descent";
import type { Backlink, Descent, DocSummary, DocType } from "../api";

const doc = (id: string, title: string, type: DocType = "translation"): DocSummary =>
  ({ id, title, label: title, path: `Translations/${title}.md`, type }) as DocSummary;

const vulgate = doc("v", "Vulgate");
const septuagint = doc("s", "Septuagint");
const masoretic = doc("m", "Masoretic Text");
const jerome = doc("j", "Jerome", "character");
const docs = [vulgate, septuagint, masoretic, jerome];

describe("madeFromRows", () => {
  it("lists each written Translation in the order written", () => {
    const r = madeFromRows(["[[Septuagint]]", "[[Masoretic Text]]"], vulgate.id, docs);
    expect(r.listed.map((x) => x.doc?.id)).toEqual(["s", "m"]);
    expect(r.leftOut).toEqual([]);
  });

  it("lists a link to no page as written, marked as a missing page", () => {
    const r = madeFromRows(["[[Old Latin]]"], vulgate.id, docs);
    expect(r.listed).toEqual([{ entry: "[[Old Latin]]", index: 0, doc: null, problem: "no_page" }]);
  });

  it("leaves out a link to the page itself, saying it is a self-link", () => {
    const r = madeFromRows(["[[Vulgate]]", "[[Septuagint]]"], vulgate.id, docs);
    expect(r.listed.map((x) => x.entry)).toEqual(["[[Septuagint]]"]);
    expect(r.leftOut).toEqual([{ entry: "[[Vulgate]]", index: 0, doc: vulgate, why: "self_link" }]);
  });

  it("leaves out a link to a page that is not a Translation", () => {
    const r = madeFromRows(["[[Jerome]]"], vulgate.id, docs);
    expect(r.listed).toEqual([]);
    expect(r.leftOut).toEqual([{ entry: "[[Jerome]]", index: 0, doc: jerome, why: "not_a_translation" }]);
  });
});

describe("withoutDescent", () => {
  const bl = (d: DocSummary) => ({ doc: d, kind: "link", start: 0 }) as Backlink;

  it("drops the backlinks from pages the Descent lists, on either side", () => {
    const descent: Descent = {
      made_from: [{ target: "Septuagint", doc: septuagint }, { target: "Old Latin", doc: null }],
      made_from_it: [masoretic],
      left_out: [],
    };
    const note = doc("n", "Reading notes", "note");
    const kept = withoutDescent([bl(septuagint), bl(note), bl(masoretic), bl(septuagint)], descent);
    expect(kept.map((b) => b.doc.id)).toEqual(["n"]);
  });

  it("keeps every backlink while the Descent is not known", () => {
    expect(withoutDescent([bl(septuagint)], null)).toHaveLength(1);
  });
});

describe("nextFocus", () => {
  it("is the item after the one removed", () => {
    expect(nextFocus(["a", "b", "c"], "b")).toBe("c");
  });

  it("is nothing after the last one, so the caller falls back to Add", () => {
    expect(nextFocus(["a", "b"], "b")).toBeNull();
    expect(nextFocus(["a"], "z")).toBeNull();
  });
});
