// Writing one page's front matter from somewhere else in the app: a Hub's tie
// sections (spec #362), on the page itself or on another. All file access
// goes through the engine (ADR 0004).
import { joinFrontmatter, splitFrontmatter } from "./frontmatter";
import type { LiveDocuments, LiveEngine } from "./liveDocument";

export interface FrontmatterWriter {
  engine: LiveEngine;
  live: Pick<LiveDocuments, "peek">;
  /** Tell the app a page was rewritten outside its live document (`announceChanged`). */
  announce: (ids: string[]) => Promise<void>;
}

/**
 * Apply `edit` to page `id`'s front matter and save it. `edit` answers `null`
 * to write nothing (a value it cannot read back safely). True when written.
 *
 * A page a Pane holds is saved first, as Add child does, and edited in its
 * live document, so typing in it is kept and every Pane shows the change; if
 * that first save fails, nothing is written and this throws. Any other page
 * is read from the engine and written back. A failed write throws.
 */
export async function editFrontmatter(
  w: FrontmatterWriter,
  id: string,
  edit: (fm: string) => string | null,
): Promise<boolean> {
  const d = w.live.peek(id);
  if (d?.snapshot().doc) {
    await d.flush();
    if (d.snapshot().status === "error") throw new Error(`could not save ${id} before writing to it`);
    const fm = d.snapshot().fm;
    const next = edit(fm);
    if (next === null || next === fm) return false;
    d.editFm(next);
    await d.flush();
    if (d.snapshot().status === "error") throw new Error(`could not save ${id}`);
    return true;
  }
  const file = await w.engine.getDocument(id);
  const sp = splitFrontmatter(file.text);
  const next = edit(sp.fm);
  if (next === null || next === sp.fm) return false;
  await w.engine.saveDocument(id, joinFrontmatter(next, sp.body));
  await w.announce([id]);
  return true;
}
