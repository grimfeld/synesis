// A Translation's translators (CONTEXT.md, Translation; spec #687), read from
// the Person's side: the pages their Translations section lists are not
// listed again among their backlinks. Pure, so it is tested without a Vault.
import type { Backlink, DocSummary } from "./api";

/**
 * The Person's backlinks without those from the Translations naming them
 * among their translators (`api.translationsBy`): each is shown once, in the
 * Translations section. All of them while those are not known yet.
 */
export function withoutTranslations(backlinks: Backlink[], translations: DocSummary[] | null | undefined): Backlink[] {
  if (!translations || translations.length === 0) return backlinks;
  const listed = new Set(translations.map((d) => d.id));
  return backlinks.filter((b) => !listed.has(b.doc.id));
}
