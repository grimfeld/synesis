// Writing an edit of a Place's sites (ADR 0033), from its Possible sites
// section and from Set location: the engine says what changes, the page's
// front matter takes it in one save.
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { propertyLabel, useT } from "@/i18n";
import { api, type SiteEdit, type SiteRef } from "./api";
import { registerFlush } from "./pending";
import { applyMove, applySiteChanges, stillApplies } from "./placeSites";
import { createTurns } from "./turns";
import { useTieWrite } from "./useTieWrite";

// Not in the hook: an edit still waiting when its page is left is written all
// the same, and a page's two callers never write over each other. A closing
// Window and a change of Vault wait for them.
const turns = createTurns();
registerFlush("site-edits", turns.settled);

/**
 * `edit(id, e)` writes what `e` changes on the Place `id` and answers what
 * became of it, as `useTieWrite` does, which says a failed save. An edit asked
 * while another of that Place is saving waits its turn, and is worked out from
 * what that one left; `busy` until the last is over. One that no longer means
 * what the user chose (`stillApplies`; `main` is the main site the page
 * showed) changes nothing and is said in a toast. A Property
 * that cannot be rewritten without losing something of it is named in a
 * toast: nothing is written then, but for Set location, which leaves only
 * the user's word on the site as it is.
 */
export function useSiteEdit() {
  const t = useT();
  const { write } = useTieWrite();
  const [waiting, setWaiting] = useState(0);
  const edit = useCallback(
    async (id: string, e: SiteEdit, main?: SiteRef) => {
      let left: string | undefined;
      let stale = false;
      setWaiting((n) => n + 1);
      const outcome = await turns.take(id, () =>
        write(id, async (fm) => {
          stale = !stillApplies(await api.placeSites(fm), e, main);
          if (stale) return fm;
          const changes = await api.editPlaceSites(fm, e);
          const next: ReturnType<typeof applyMove> = e.kind === "move" ? applyMove(fm, changes) : applySiteChanges(fm, changes);
          left = "fm" in next ? next.kept : next.unreadable;
          return "fm" in next ? next.fm : null;
        }),
      );
      setWaiting((n) => n - 1);
      if (stale && outcome) toast.error(t.sites.changed);
      if (left && outcome) {
        toast.error(t.ties_edit.unreadable(propertyLabel(left, t)), { id: "tie-save-failed" });
      }
      return outcome;
    },
    [t, write],
  );
  return { busy: waiting > 0, edit };
}
