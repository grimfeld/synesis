// The Artifacts that carry a Translation (spec #688): its backlinks leave out
// the pages its Carried by list already shows.
import { describe, expect, it } from "vitest";
import { withoutCarriers } from "../carries";
import type { Backlink, DocSummary, DocType } from "../api";

const doc = (id: string, title: string, type: DocType): DocSummary =>
  ({ id, title, label: title, path: `${title}.md`, type }) as DocSummary;
const bl = (d: DocSummary) => ({ doc: d, kind: "link", start: 0 }) as Backlink;

const sinaiticus = doc("a1", "Codex Sinaiticus", "artifact");
const vaticanus = doc("a2", "Codex Vaticanus", "artifact");
const note = doc("n", "Reading the Septuagint", "note");

describe("withoutCarriers", () => {
  it("drops every backlink from an Artifact that carries the page", () => {
    const kept = withoutCarriers([bl(sinaiticus), bl(note), bl(vaticanus), bl(sinaiticus)], [sinaiticus, vaticanus]);
    expect(kept.map((b) => b.doc.id)).toEqual(["n"]);
  });

  it("keeps an Artifact that links to the page without carrying it", () => {
    const kept = withoutCarriers([bl(vaticanus), bl(note)], [sinaiticus]);
    expect(kept.map((b) => b.doc.id)).toEqual(["a2", "n"]);
  });

  it("keeps every backlink while the carrying Artifacts are not known, or none", () => {
    const all = [bl(sinaiticus), bl(note)];
    expect(withoutCarriers(all, undefined)).toBe(all);
    expect(withoutCarriers(all, [])).toBe(all);
  });
});
