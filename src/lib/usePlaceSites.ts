import { api, type PlaceSites } from "./api";
import { useQuery } from "./useQuery";

/**
 * The possible sites of the Place `id` (ADR 0033), from its page's live front
 * matter `fm`, so an edit not saved yet is in them. `undefined` until the
 * engine answers for this page (the last answer stays while `fm` changes),
 * `null` when it cannot, or for a page that is no Place (`enabled`).
 */
export function usePlaceSites(id: string, fm: string, enabled = true): PlaceSites | null | undefined {
  const { data, status } = useQuery({
    key: [id, fm],
    // Nothing but the front matter it is given: no other document matters.
    deps: { none: true },
    fetch: async () => ({ id, sites: await api.placeSites(fm) }),
    enabled,
  });
  if (!enabled || status === "error") return null;
  return data?.id === id ? data.sites : undefined;
}
