import { api, type PlaceSites } from "./api";
import { useQuery } from "./useQuery";

/**
 * The possible sites of the Place `id` (ADR 0033), from its page's live front
 * matter `fm`, so an edit not saved yet is in them. `undefined` until the
 * engine answers for this page (the last answer stays while `fm` changes),
 * `null` when it cannot, or for a page that is no Place (`enabled`).
 */
export function usePlaceSites(id: string, fm: string, enabled = true): PlaceSites | null | undefined {
  return usePlaceSitesNow(id, fm, enabled).sites;
}

/**
 * The same, and whether the answer is for `fm` as it is now (`current`), not
 * the last one kept while the engine works out the next.
 */
export function usePlaceSitesNow(id: string, fm: string, enabled = true) {
  const { data, status } = useQuery({
    key: [id, fm],
    // Nothing but the front matter it is given: no other document matters.
    deps: { none: true },
    fetch: async () => ({ id, fm, sites: await api.placeSites(fm) }),
    enabled,
  });
  const sites: PlaceSites | null | undefined =
    !enabled || status === "error" ? null : data?.id === id ? data.sites : undefined;
  return { sites, current: !!sites && data?.fm === fm };
}
