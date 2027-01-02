// A Person's Translations (spec #687) as their page reads them: the section
// listing them, and the backlinks, which leave those pages out.
import { api, type DocSummary } from "./api";
import { useQuery, type UseQueryResult } from "./useQuery";

export function useTranslationsBy(id: string, mtime: number, enabled = true): UseQueryResult<DocSummary[]> {
  return useQuery({
    key: ["translationsBy", id, mtime],
    // Any page can become a Translation naming this Person, or stop being
    // one, and an Alias added here changes which links reach them.
    deps: { any: true },
    fetch: () => api.translationsBy(id),
    equal: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    enabled,
  });
}
