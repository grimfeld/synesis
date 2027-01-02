// An Artifact's kind is one of five or none (spec #667); a word that is not
// one of them stays in the file as typed and is read as no kind.
import { describe, expect, it } from "vitest";
import { ARTIFACT_KINDS, artifactKind, kindGroupKey, kindGroups } from "../artifactKinds";

describe("artifactKind", () => {
  it("reads the five kinds, in any case", () => {
    expect(artifactKind("manuscript")).toBe("manuscript");
    expect(artifactKind("Inscription")).toBe("inscription");
    expect(artifactKind(" seal ")).toBe("seal");
    expect(artifactKind("COIN")).toBe("coin");
    expect(artifactKind("object")).toBe("object");
    expect(ARTIFACT_KINDS).toEqual(["manuscript", "inscription", "seal", "coin", "object"]);
  });

  it("reads none, and another word, as no kind", () => {
    expect(artifactKind("")).toBeNull();
    expect(artifactKind("papyrus")).toBeNull();
  });
});

const doc = (title: string, kind: string | null) => ({ id: title, title, artifact_kind: kind });
const shape = (docs: ReturnType<typeof doc>[]) =>
  kindGroups(docs).map((g) => `${kindGroupKey(g.kind)}: ${g.docs.map((d) => d.title).join(", ")}`);

describe("kindGroups (spec #669)", () => {
  it("groups in the picker's order, only the kinds in use, those without a kind last", () => {
    expect(
      shape([
        doc("Rylands Papyrus", "manuscript"),
        doc("Widow's mite", "coin"),
        doc("Tel Dan", "inscription"),
        doc("Unsorted", null),
        doc("Isaiah Scroll", "manuscript"),
      ]),
    ).toEqual([
      "manuscript: Rylands Papyrus, Isaiah Scroll",
      "inscription: Tel Dan",
      "coin: Widow's mite",
      "none: Unsorted",
    ]);
  });

  it("reads the kind in any case, and files another word with those without a kind", () => {
    expect(shape([doc("A", "Seal"), doc("B", "ostracon"), doc("C", " OBJECT ")])).toEqual([
      "seal: A",
      "object: C",
      "none: B",
    ]);
  });

  it("makes no group for an empty list, and none for 'without a kind' when every one has one", () => {
    expect(shape([])).toEqual([]);
    expect(shape([doc("A", "coin")])).toEqual(["coin: A"]);
  });
});
