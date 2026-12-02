// Scrolling a Writing to one of its headings (PLAN §35.2): the one step
// behind opening a Writing at a Section, and behind the Outline.
import { EditorView } from "@codemirror/view";
import { headings, sectionAt, type SectionPath } from "@/lib/headings";

/**
 * Scroll so the line at `pos` (a heading's start) sits at the top of the
 * editor's scrolling container: CodeMirror scrolls whichever ancestor
 * scrolls, which for a Writing is the talk around the title and the text.
 * Neither moves the cursor nor focuses, so it works in Reading mode and does
 * not raise a phone's keyboard.
 */
export function scrollHeadingToTop(view: EditorView, pos: number): void {
  const at = Math.max(0, Math.min(pos, view.state.doc.length));
  view.dispatch({ effects: EditorView.scrollIntoView(at, { y: "start" }) });
}

/**
 * Scroll the Section `path` names to the top, resolved against the editor's
 * current text by Obsidian's nested-subpath rule. False, and nothing moves,
 * when the heading is no longer there.
 */
export function scrollToSection(view: EditorView, path: SectionPath): boolean {
  const h = sectionAt(headings(view.state.doc.toString()), path);
  if (!h) return false;
  scrollHeadingToTop(view, h.from);
  return true;
}

// A heading scrolled to the top sits `scrollIntoView`'s default 5px margin
// below the container's edge, so the top line is read a little lower than the
// edge: just far enough to land on that heading, not on the line above it.
const TOP_PROBE_PX = 8;

/**
 * The start of the editor's top visible line: the line at the top edge of
 * `scroller`, the container that scrolls the editor. While the title above
 * the text is still in view, that is the first line. Read from CodeMirror's
 * height map, so it holds for lines far outside the rendered viewport, and in
 * Live Preview, Source mode and Reading mode alike.
 */
export function topVisiblePos(view: EditorView, scroller: HTMLElement): number {
  const edge = scroller.getBoundingClientRect().top + TOP_PROBE_PX;
  return view.lineBlockAtHeight(edge - view.documentTop).from;
}
