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
