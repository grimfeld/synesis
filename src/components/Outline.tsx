// The Outline (PLAN §35.3): a Writing's headings in its right panel, to jump
// to a Section, with the Section at the top of the editor highlighted.
import { useEffect, useState } from "react";
import type { EditorView } from "@codemirror/view";
import { cn } from "cn";
import { currentEntry, type OutlineEntry } from "@/lib/outline";
import { topVisiblePos } from "@/editor/scrollToHeading";

/**
 * The start of the editor's top visible line, kept current as `scroller`
 * scrolls, as the text changes (`text`), and as the editor's lines change
 * height (a switch between Live Preview and Source mode, a narrower window).
 * Null until both the editor and its scroller are there.
 */
function useTopLine(
  view: EditorView | null | undefined,
  scroller: HTMLElement | null | undefined,
  text: string,
): number | null {
  const [top, setTop] = useState<number | null>(null);
  useEffect(() => {
    if (!view || !scroller) return void setTop(null);
    let frame = 0;
    // Once a frame at most, and after CodeMirror has laid out the change.
    const measure = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        setTop(topVisiblePos(view, scroller));
      });
    };
    measure();
    scroller.addEventListener("scroll", measure, { passive: true });
    const ro = new ResizeObserver(measure);
    ro.observe(view.contentDOM);
    return () => {
      cancelAnimationFrame(frame);
      scroller.removeEventListener("scroll", measure);
      ro.disconnect();
    };
  }, [view, scroller, text]);
  return top;
}

export function OutlineList({
  entries,
  text,
  view,
  scroller,
  onJump,
}: {
  entries: OutlineEntry[];
  /** The editor's text the entries came from: the top line is re-read when it changes. */
  text: string;
  view?: EditorView | null;
  /** The element that scrolls the editor (DocView's talk). */
  scroller?: HTMLElement | null;
  /** Scroll the heading starting at `pos` to the top of the editor. */
  onJump: (pos: number) => void;
}) {
  const top = useTopLine(view, scroller, text);
  const current = top == null ? -1 : currentEntry(entries, top);
  return (
    <ul className="space-y-0.5" data-testid="outline-list">
      {entries.map((e, i) => (
        <li key={`${e.from}`} className="min-w-0" style={{ paddingLeft: `${e.indent * 0.75}rem` }}>
          <button
            type="button"
            data-testid="outline-entry"
            data-level={e.level}
            data-current={i === current ? "true" : undefined}
            aria-current={i === current ? "location" : undefined}
            title={e.text}
            className={cn(
              "block min-h-7 w-full min-w-0 rounded px-2 py-1 text-left text-sm break-words transition-colors hover:bg-accent/60",
              i === current
                ? "bg-accent font-medium text-accent-foreground"
                : "text-sidebar-foreground/90",
            )}
            onClick={() => onJump(e.from)}
          >
            <span className="line-clamp-2">{e.text}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
