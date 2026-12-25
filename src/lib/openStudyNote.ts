import { toast } from "sonner";
import { api, type DocSummary } from "./api";
import { sourceLink } from "./docPicker";
import { chooseStudyNote } from "./studyNote";
import type { useStore } from "./store";
import type { Dict } from "@/i18n/en";

type Store = ReturnType<typeof useStore>;

/** The Study note of the Source `sourceId`, if it has one (spec #244). */
export async function findStudyNote(sourceId: string): Promise<DocSummary | null> {
  const [trail, backlinks] = await Promise.all([api.sourceTrail(sourceId), api.backlinks(sourceId)]);
  return chooseStudyNote(trail, backlinks, sourceId);
}

/**
 * The Hub's Study note button and the palette command: open the Source's
 * Study note beside its page, creating one first if it has none. Opening
 * beside falls back to this Pane where two do not fit (a phone). Reading mode
 * never creates a document, so there it only opens one that exists.
 */
export async function openStudyNote(s: Store, t: Dict, source: DocSummary): Promise<void> {
  const found = await findStudyNote(source.id);
  if (found) return s.openDoc(found.id, true);
  if (s.readingMode) {
    toast(t.study_note_locked);
    return;
  }
  // Titled after the Source but never the same, so `[[<Source title>]]`
  // keeps naming the Source alone. Cited with no Locator: the whole Source,
  // by a path link when another document shares its title.
  const d = await s.createDoc(
    "note",
    t.study_note_title(source.title),
    { source: sourceLink(source, s.docs) },
    undefined,
    false,
  );
  s.openDoc(d.summary.id, true);
}
