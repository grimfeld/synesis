// An Artifact's kind (spec #667, ADR 0038): one of five, or none. The one list
// of the five; a word that is not one of them stays in the file as typed.

/** The five kinds, in the order the picker offers them. */
export const ARTIFACT_KINDS = ["manuscript", "inscription", "seal", "coin", "object"] as const;

/** What sort of thing an Artifact is. All five have the same facts. */
export type ArtifactKind = (typeof ARTIFACT_KINDS)[number];

/** The kind a `kind:` text names, in any case; null for none or another word. */
export function artifactKind(raw: string): ArtifactKind | null {
  const lower = raw.trim().toLowerCase();
  return ARTIFACT_KINDS.find((k) => k === lower) ?? null;
}
