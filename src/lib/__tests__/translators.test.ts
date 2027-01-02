// A Person's Translations on their page (spec #687): the backlinks it no
// longer repeats once its Translations section lists the pages.
import { describe, expect, it } from "vitest";
import { withoutTranslations } from "../translators";
import type { Backlink, DocSummary, DocType } from "../api";

const doc = (id: string, title: string, type: DocType = "translation"): DocSummary =>
  ({ id, title, label: title, path: `Translations/${title}.md`, type }) as DocSummary;
const bl = (d: DocSummary) => ({ doc: d, kind: "link", start: 0 }) as Backlink;

const vulgate = doc("v", "Vulgate");
const septuagint = doc("s", "Septuagint");
const note = doc("n", "Reading notes", "note");

describe("withoutTranslations", () => {
  it("drops every backlink from a page the Translations section lists", () => {
    const kept = withoutTranslations([bl(vulgate), bl(note), bl(vulgate), bl(septuagint)], [vulgate]);
    expect(kept.map((b) => b.doc.id)).toEqual(["n", "s"]);
  });

  it("keeps every backlink while the Translations are not known, or there are none", () => {
    expect(withoutTranslations([bl(vulgate)], undefined)).toHaveLength(1);
    expect(withoutTranslations([bl(vulgate)], [])).toHaveLength(1);
  });
});
