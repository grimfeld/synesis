// Writing one page's front matter from somewhere else in the app: a Hub's tie
// sections (spec #362), on the page itself or on another. All file access
// goes through the engine (ADR 0004).
import { joinFrontmatter, splitFrontmatter } from "./frontmatter";
import type { LiveDocuments, LiveEngine } from "./liveDocument";

export interface FrontmatterWriter {
  engine: LiveEngine;
  live: Pick<LiveDocuments, "peek">;
  /** Tell the app a page was rewritten, so the lists naming it ask again (`announceChanged`). */
  announce: (ids: string[]) => Promise<void>;
}

/**
 * What an edit answers when the Property already names another page there,
 * which is never replaced (an Event's Place, set from another Place's Hub):
 * nothing is written.
 */
export const TAKEN: unique symbol = Symbol("taken");

/**
 * An edit of a page's front matter: the front matter to write; `null` when
 * the value cannot be read back safely; `TAKEN` when it already names
 * another page that is never replaced from here. An edit the engine works out
 * answers later; it is asked again if the front matter changed meanwhile.
 */
export type FrontmatterEdit = (fm: string) => EditAnswer | Promise<EditAnswer>;
type EditAnswer = string | null | typeof TAKEN;

/**
 * What became of an edit: `written`; `unchanged` (already as asked);
 * `unreadable` (the edit answered `null`) or `taken` (it answered `TAKEN`),
 * both writing nothing, which the caller says.
 */
export type EditOutcome = "written" | "unchanged" | "unreadable" | "taken";

/** What became of an edit that writes nothing: `next` is its answer. */
function unwritten(next: EditAnswer): EditOutcome {
  return next === null ? "unreadable" : next === TAKEN ? "taken" : "unchanged";
}

/**
 * Apply `edit` to page `id`'s front matter and save it, then tell the app
 * the page changed (`announce`), so every list naming it asks again.
 *
 * A page a Pane holds is saved first, as Add child does, and edited in its
 * live document, so typing in it is kept and every Pane shows the change; if
 * that first save fails, nothing is written and this throws. Any other page
 * is read from the engine and written back. A failed write throws, and the
 * page's front matter is as it was: the live document would otherwise show
 * the edit, and save it later, after the user was told it failed.
 * Except when another Property changed during that save: the page then keeps
 * both, never to lose what the user typed.
 */
export async function editFrontmatter(
  w: FrontmatterWriter,
  id: string,
  edit: FrontmatterEdit,
): Promise<EditOutcome> {
  const d = w.live.peek(id);
  if (d?.snapshot().doc) {
    await d.flush();
    if (d.snapshot().status === "error") throw new Error(`could not save ${id} before writing to it`);
    let fm: string;
    let next: EditAnswer;
    do {
      fm = d.snapshot().fm;
      next = await edit(fm);
    } while (d.snapshot().fm !== fm);
    if (next === null || next === TAKEN || next === fm) return unwritten(next);
    d.editFm(next);
    await d.flush();
    if (d.snapshot().status === "error") {
      if (d.snapshot().fm === next) d.editFm(fm);
      throw new Error(`could not save ${id}`);
    }
    // The live document's save tells no query.
    await w.announce([id]);
    return "written";
  }
  const file = await w.engine.getDocument(id);
  const sp = splitFrontmatter(file.text);
  const next = await edit(sp.fm);
  if (next === null || next === TAKEN || next === sp.fm) return unwritten(next);
  await w.engine.saveDocument(id, joinFrontmatter(next, sp.body));
  await w.announce([id]);
  return "written";
}
