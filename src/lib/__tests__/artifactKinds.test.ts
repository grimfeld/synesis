// An Artifact's kind is one of five or none (spec #667); a word that is not
// one of them stays in the file as typed and is read as no kind.
import { describe, expect, it } from "vitest";
import { ARTIFACT_KINDS, artifactKind } from "../artifactKinds";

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
