// The List card (spec #616): what its choices say, read from the card's free
// `choices` map, and which of its states it is in.
import { describe, expect, it } from "vitest";
import type { DocSummary, ListCard } from "../api";
import { listCardState, listChoices } from "../listCard";

const doc = (id: string): DocSummary => ({ id, title: id, type: "note", path: `Notes/${id}.md` }) as DocSummary;
const answer = (over: Partial<ListCard> = {}): ListCard => ({ items: [], missingSource: false, missingSubject: false, ...over });

describe("a List card's choices", () => {
  it("reads the Source, Tags, Subject and kinds kept in the card, with the titles they had", () => {
    expect(
      listChoices({
        source: "s1",
        sourceTitle: "Jesus, the Way",
        tags: ["prayer", "#faith"],
        subject: "p1",
        subjectTitle: "Gethsemane",
        kinds: ["note", "clipping"],
      }),
    ).toEqual({
      source: "s1",
      sourceTitle: "Jesus, the Way",
      tags: ["prayer", "faith"],
      subject: "p1",
      subjectTitle: "Gethsemane",
      kinds: ["note", "clipping"],
    });
  });

  it("drops what is blank or not of its shape, as a newer app or a hand edit may leave", () => {
    expect(listChoices({ source: "", tags: ["", 3, " "], subject: 7, kinds: ["note", "dashboard", "nonsense"], page: "x" })).toEqual({
      source: "",
      sourceTitle: "",
      tags: [],
      subject: "",
      subjectTitle: "",
      kinds: ["note"],
    });
    expect(listChoices(undefined).tags).toEqual([]);
  });
});

describe("a List card's state", () => {
  const none = listChoices({});
  const tagged = listChoices({ tags: ["prayer"] });

  it("is not set up while no choice names anything, whatever the engine says", () => {
    expect(listCardState(none, answer())).toEqual({ kind: "not-set-up" });
  });

  it("says nothing matches when its choices find nothing, which is not the same as not set up", () => {
    expect(listCardState(tagged, answer())).toEqual({ kind: "nothing" });
  });

  it("names the Source or Subject that is gone, by the title it had", () => {
    const c = listChoices({ source: "s1", sourceTitle: "Jesus, the Way", subject: "p1", subjectTitle: "Gethsemane" });
    expect(listCardState(c, answer({ missingSource: true }))).toEqual({ kind: "missing", source: "Jesus, the Way", subject: null });
    expect(listCardState(c, answer({ missingSubject: true }))).toEqual({ kind: "missing", source: null, subject: "Gethsemane" });
    expect(listCardState(c, answer({ missingSource: true, missingSubject: true }))).toEqual({
      kind: "missing",
      source: "Jesus, the Way",
      subject: "Gethsemane",
    });
  });

  it("shows what matches, in the engine's order", () => {
    const items = [doc("b"), doc("a")].map((d) => ({ doc: d, locator: null, created: null }));
    expect(listCardState(tagged, answer({ items }))).toEqual({ kind: "items", items });
  });

  it("waits while there is no answer yet", () => {
    expect(listCardState(tagged, null)).toEqual({ kind: "loading" });
  });
});
