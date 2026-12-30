// The rough Borders that come with the app (PLAN §46): which regions one is
// offered for, and using it.
import { useCallback, useMemo } from "react";
import { toast } from "sonner";
import { useT } from "@/i18n";
import { api } from "./api";
import { useStore } from "./store";
import { useQuery } from "./useQuery";

/** The ids of the regions a rough Border is offered for: those the app has an outline of, with no Border. */
export function useRoughBorderIds(): Set<string> {
  const { info } = useStore();
  const { data } = useQuery<string[]>({
    key: [],
    deps: { types: ["place"] },
    // The Commands are built on the setup wizard too, before any Vault is open.
    enabled: info !== null,
    fetch: () => api.roughBorders(),
  });
  return useMemo(() => new Set(data ?? []), [data]);
}

/** Give a region its rough Border: the engine writes the outline as its Border file. */
export function useRoughBorder(): (id: string) => Promise<void> {
  const { announceChanged } = useStore();
  const t = useT();
  return useCallback(
    (id: string) =>
      api
        .useRoughBorder(id)
        .then(() => {
          toast(t.border_rough_used, { id: "border" });
          return announceChanged([id]);
        })
        .catch((e) => void toast.error(t.border_rough_failed(String(e)), { id: "border" })),
    [announceChanged, t],
  );
}
