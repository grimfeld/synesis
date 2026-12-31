// Writing an edit of a Place's sites (ADR 0033), from its Possible sites
// section and from Set location: the engine says what changes, the page's
// front matter takes it in one save.
import { useCallback } from "react";
import { toast } from "sonner";
import { propertyLabel, useT } from "@/i18n";
import { api, type SiteEdit, type SiteRef } from "./api";
import { inTurn } from "./inTurn";
import { applyMove, applySiteChanges, asOfNow, stillApplies } from "./placeSites";
import { useTieWrite } from "./useTieWrite";

/**
 * `edit(id, e)` writes what `e` changes on the Place `id` and answers what
 * became of it, as `useTieWrite` does, which says a failed save. A Property
 * that cannot be rewritten without losing something of it is named in a
 * toast: nothing is written then, but for Set location, which leaves only
 * the user's word on the site as it is. An edit asked for while another of
 * the same page is being saved waits its turn (`inTurn`), and is worked out
 * from what that one left. One that no longer means what the user chose then
 * (`stillApplies`; `main` is the main site the page showed) changes nothing,
 * a toast says so, and it answers `stale`.
 */
export function useSiteEdit() {
  const t = useT();
  const { write } = useTieWrite();
  const edit = useCallback(
    (id: string, e: SiteEdit, main?: SiteRef) =>
      inTurn(id, async () => {
        let left: string | undefined;
        let stale = false;
        const outcome = await write(id, async (fm) => {
          const now = await api.placeSites(fm);
          stale = !stillApplies(now, e, main);
          if (stale) return fm;
          const changes = await api.editPlaceSites(fm, asOfNow(now, e));
          const next: ReturnType<typeof applyMove> = e.kind === "move" ? applyMove(fm, changes) : applySiteChanges(fm, changes);
          left = "fm" in next ? next.kept : next.unreadable;
          return "fm" in next ? next.fm : null;
        });
        if (stale && outcome) {
          toast.error(t.sites.changed);
          return "stale" as const;
        }
        if (left && outcome) {
          toast.error(t.ties_edit.unreadable(propertyLabel(left, t)), { id: "tie-save-failed" });
        }
        return outcome;
      }),
    [t, write],
  );
  return { edit };
}
