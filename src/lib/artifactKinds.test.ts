import { describe, expect, it } from "vitest";
import { kindFolders } from "./artifactKinds";

const doc = (title: string, kind: string | null) => ({ id: title, title, artifact_kind: kind });
const shape = (docs: ReturnType<typeof doc>[]) =>
  kindFolders(docs).map((f) => `${f.kind ?? "none"}: ${f.docs.map((d) => d.title).join(", ")}`);

describe("kindFolders (spec #669)", () => {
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

  it("makes no folder for an empty list, and none for 'without a kind' when every one has one", () => {
    expect(shape([])).toEqual([]);
    expect(shape([doc("A", "coin")])).toEqual(["coin: A"]);
  });
});
