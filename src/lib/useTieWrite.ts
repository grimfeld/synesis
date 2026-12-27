// Writing a tie from a Hub (specs #362, #363): an Event's Place and
// Characters on its Hub, a Character's `places`, an Event's Characters or
// Place from a Character's or a Place's Hub. One write at a time per section.
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { useT } from "@/i18n";
import { api } from "./api";
import { editFrontmatter, type EditOutcome, type FrontmatterEdit } from "./editFrontmatter";
import { live } from "./live";
import { useStore } from "./store";

/**
 * `write(id, edit)` applies `edit` to page `id`'s front matter
 * (`editFrontmatter`: typing in that page's own Pane is saved first and kept)
 * and answers what became of it, `written`, `unchanged`, `unreadable` or
 * `taken`, for the caller to say why nothing was written. A failed save is
 * said here, in a toast, and answers `null`. `busy` while a write runs.
 */
export function useTieWrite() {
  const t = useT();
  const { announceChanged } = useStore();
  const [busy, setBusy] = useState(false);
  const write = useCallback(
    async (id: string, edit: FrontmatterEdit): Promise<EditOutcome | null> => {
      setBusy(true);
      try {
        return await editFrontmatter({ engine: api, live, announce: announceChanged }, id, edit);
      } catch (e) {
        console.error(e);
        toast.error(t.ties_edit.save_failed, { id: "tie-save-failed" });
        return null;
      } finally {
        setBusy(false);
      }
    },
    [announceChanged, t],
  );
  return { busy, write };
}
