// Choosing a Source's Study note (spec #244): the Note citing that very Source
// through its `source` Property, with no Locator, most recently edited first.
import { describe, expect, it } from "vitest";
import { chooseStudyNote } from "../studyNote";
import type { Backlink, DocSummary, DocType, TrailEntry } from "../api";

const SOURCE = "article";

const doc = (id: string, over: Partial<DocSummary> = {}): DocSummary =>
  ({ id, path: `Notes/${id}.md`, title: id, label: id, type: "note" as DocType, mtime: 1, ...over }) as DocSummary;

const entry = (
  id: string,
  over: { locator?: string | null; source?: string; type?: DocType; mtime?: number } = {},
): TrailEntry => ({
  doc: doc(id, { type: over.type ?? "note", mtime: over.mtime ?? 1 }),
  source: doc(over.source ?? SOURCE, { type: "source" }),
  locator: over.locator ?? null,
});

/** `id` cites the Source through a Property (`source` unless named). */
const cites = (id: string, property: string | null = "source"): Backlink =>
  ({
    doc: doc(id),
    kind: property ? "property" : "link",
    via: null,
    property,
    excerpt: "",
    start: 0,
    inferred: false,
  }) as Backlink;

describe("chooseStudyNote", () => {
  it("is the Note citing the Source with no Locator", () => {
    const got = chooseStudyNote([entry("study")], [cites("study")], SOURCE);
    expect(got?.id).toBe("study");
  });

  it("is none when nothing cites the Source", () => {
    expect(chooseStudyNote([], [], SOURCE)).toBeNull();
  });

  it("never counts a Note citing the Source with a Locator", () => {
    const trail = [entry("par12", { locator: "par. 12" }), entry("blank", { locator: "  " })];
    const got = chooseStudyNote(trail, [cites("par12"), cites("blank")], SOURCE);
    // A Locator of nothing but spaces is no Locator.
    expect(got?.id).toBe("blank");
    expect(chooseStudyNote(trail.slice(0, 1), [cites("par12")], SOURCE)).toBeNull();
  });

  it("never counts a Note citing one of the Source's parts", () => {
    const trail = [entry("onPart", { source: "part" })];
    expect(chooseStudyNote(trail, [], SOURCE)).toBeNull();
  });

  it("never counts what only links to the Source in its text", () => {
    // In the reading trail all the same: it links to the Source.
    expect(chooseStudyNote([entry("mentions")], [cites("mentions", null)], SOURCE)).toBeNull();
    // A `sources` list is a Composition's, never a Study note's.
    expect(chooseStudyNote([entry("talk", { type: "composition" })], [cites("talk", "sources")], SOURCE)).toBeNull();
  });

  it("is only ever a Note", () => {
    const trail = [entry("talk", { type: "composition" }), entry("kept", { type: "clipping" })];
    expect(chooseStudyNote(trail, [cites("talk"), cites("kept")], SOURCE)).toBeNull();
  });

  it("takes the most recently edited of several", () => {
    const trail = [entry("old", { mtime: 100 }), entry("new", { mtime: 300 }), entry("mid", { mtime: 200 })];
    const got = chooseStudyNote(trail, ["old", "new", "mid"].map((id) => cites(id)), SOURCE);
    expect(got?.id).toBe("new");
  });

  it("breaks a tie in edits by the Note created last", () => {
    // Ids are ULIDs, so the later one sorts after: a copied Vault gives every
    // file the same time, and the answer must not depend on the trail's order.
    const a = "01M26CD13KS54HNNV93JKGSRVC";
    const b = "01M3K1P4ZQ8N6V2HXJ7RB5TC9D";
    const trail = [entry(b), entry(a)];
    expect(chooseStudyNote(trail, [cites(a), cites(b)], SOURCE)?.id).toBe(b);
    expect(chooseStudyNote(trail.reverse(), [cites(a), cites(b)], SOURCE)?.id).toBe(b);
  });
});
