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

/** One of the sidebar's groups of Artifacts: a kind, or null for none. */
export interface KindGroup<D> {
  kind: ArtifactKind | null;
  docs: D[];
}

/** The key of the group without a kind, in the sidebar's open set and its `data-kind`. */
export const NO_KIND_KEY = "none";

/** A group's key: its kind, or NO_KIND_KEY. */
export function kindGroupKey(kind: ArtifactKind | null): string {
  return kind ?? NO_KIND_KEY;
}

/**
 * The sidebar's groups of Artifacts (spec #669): one per kind in use, in the
 * order of ARTIFACT_KINDS, then those without a kind, which holds another word
 * too. Each keeps the order the Artifacts came in.
 */
export function kindGroups<D extends { artifact_kind: string | null }>(docs: D[]): KindGroup<D>[] {
  return [...ARTIFACT_KINDS, null]
    .map((kind) => ({ kind, docs: docs.filter((d) => artifactKind(d.artifact_kind ?? "") === kind) }))
    .filter((g) => g.docs.length > 0);
}
