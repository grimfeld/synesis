// The Artifacts that carry a Translation (CONTEXT.md, Carries; spec #688) as
// its page reads them: its list of them, and the backlinks, which leave them
// out.
import { api, type DocSummary } from "./api";
import { useQuery, type UseQueryResult } from "./useQuery";

export function useArtifactsCarrying(id: string, mtime: number, enabled = true): UseQueryResult<DocSummary[]> {
  return useQuery({
    key: ["artifactsCarrying", id, mtime],
    // Any page can become an Artifact naming this one in its Carries, or this
    // page stop being a Translation: no type list will do.
    deps: { any: true },
    fetch: () => api.artifactsCarrying(id),
    // Any change reads it again: the same answer keeps its object.
    equal: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    enabled,
  });
}
