// A Translation's Descent on its page (spec #686): which written Made from
// entries are listed, which are left out and why, and which backlinks the
// page no longer repeats once its Descent lists them.
import { describe, expect, it } from "vitest";
import { madeFromLeftOut, withoutDescent } from "../descent";
import { tieRows } from "../tieList";
import type { Backlink, Descent, DocSummary, DocType } from "../api";

const doc = (id: string, title: string, type: DocType = "translation"): DocSummary =>
  ({ id, title, label: title, path: `Translations/${title}.md`, type }) as DocSummary;

const vulgate = doc("v", "Vulgate");
const septuagint = doc("s", "Septuagint");
const masoretic = doc("m", "Masoretic Text");
const jerome = doc("j", "Jerome", "character");
const docs = [vulgate, septuagint, masoretic, jerome];

describe("madeFromLeftOut", () => {
  const leftOut = (entries: string[]) => madeFromLeftOut(tieRows(entries, "translation", docs), vulgate.id);

  it("leaves out none of the written Translations, nor a link to no page", () => {
    expect(leftOut(["[[Septuagint]]", "[[Masoretic Text]]", "[[Old Latin]]"])).toEqual([]);
  });

  it("leaves out a link to the page itself, saying it is a self-link", () => {
    expect(leftOut(["[[Septuagint]]", "[[Vulgate]]"])).toEqual([
      { row: { entry: "[[Vulgate]]", index: 1, doc: vulgate, problem: null }, why: "self_link" },
    ]);
  });

  it("leaves out a link to a page that is not a Translation", () => {
    expect(leftOut(["[[Jerome]]"])).toEqual([
      { row: { entry: "[[Jerome]]", index: 0, doc: jerome, problem: "wrong_type" }, why: "not_a_translation" },
    ]);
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
