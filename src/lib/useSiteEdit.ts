// Writing an edit of a Place's sites (ADR 0033), from its Possible sites
// section and from Set location: the engine says what changes, the page's
// front matter takes it in one save.
import { useCallback } from "react";
import { toast } from "sonner";
import { propertyLabel, useT } from "@/i18n";
import { api, type SiteEdit } from "./api";
import { applyMove, applySiteChanges } from "./placeSites";
import { useTieWrite } from "./useTieWrite";

/**
 * `edit(id, e)` writes what `e` changes on the Place `id` and answers what
 * became of it, as `useTieWrite` does, which says a failed save. A Property
 * that cannot be rewritten without losing something of it is named in a
 * toast: nothing is written then, but for Set location, which leaves only
 * the user's word on the site as it is.
 */
export function useSiteEdit() {
  const t = useT();
  const { busy, write } = useTieWrite();
  const edit = useCallback(
    async (id: string, e: SiteEdit) => {
      let left: string | undefined;
      const outcome = await write(id, async (fm) => {
        const changes = await api.editPlaceSites(fm, e);
        const next: ReturnType<typeof applyMove> = e.kind === "move" ? applyMove(fm, changes) : applySiteChanges(fm, changes);
        left = "fm" in next ? next.kept : next.unreadable;
        return "fm" in next ? next.fm : null;
      });
      if (left && outcome) {
        toast.error(t.ties_edit.unreadable(propertyLabel(left, t)), { id: "tie-save-failed" });
      }
      return outcome;
    },
    [t, write],
  );
  return { busy, edit };
}
