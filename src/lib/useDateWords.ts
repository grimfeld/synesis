import { api, type DateWords, type Lang } from "@/lib/api";
import { useQuery } from "@/lib/useQuery";

/**
 * The words Dates are written with, from the engine for `lang`
 * (`date_words`): the same tables a pick writes from and the parser reads.
 * Null until the engine answers. Each user asks for itself: the answer is a
 * table lookup in the engine, and a failure is reported like any other read.
 */
export function useDateWords(lang: Lang): DateWords | null {
  const { data } = useQuery<DateWords>({
    key: [lang],
    deps: { none: true },
    fetch: () => api.dateWords(lang),
  });
  return data ?? null;
}
