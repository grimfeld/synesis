// The Artifacts that carry a Translation, on its page (CONTEXT.md, Carries;
// spec #688): the backlinks its Carried by list already shows are not listed
// again. Pure, so it is tested without a Vault.
import type { Backlink, DocSummary } from "./api";

/**
 * The page's backlinks without those from the Artifacts that carry it: each
 * is shown once, in the list of those Artifacts. All of them while that list
 * is not known yet.
 */
export function withoutCarriers(backlinks: Backlink[], carriers: DocSummary[] | null | undefined): Backlink[] {
  if (!carriers || carriers.length === 0) return backlinks;
  const listed = new Set(carriers.map((d) => d.id));
  return backlinks.filter((b) => !listed.has(b.doc.id));
}
