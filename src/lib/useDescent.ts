// A Translation's Descent (CONTEXT.md, Descent; spec #686) as its page reads
// it: the Made from and Translations made from it sections, and the
// backlinks, which leave out the pages those list.
import { api, type Descent } from "./api";
import { useQuery, type UseQueryResult } from "./useQuery";

export function useDescent(id: string, mtime: number, enabled = true): UseQueryResult<Descent> {
  return useQuery({
    key: ["descent", id, mtime],
    // Any page can name this one in its Made from, or become or stop being a
    // Translation: no type list will do.
    deps: { any: true },
    fetch: () => api.descent(id),
    // Any change reads it again: the same answer keeps its object.
    equal: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    enabled,
  });
}
