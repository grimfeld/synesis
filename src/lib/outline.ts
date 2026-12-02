// A Writing's Outline (PLAN §35.3): its headings, listed beside it to jump
// through. Built from the editor's current text with the engine's heading rule
// (`headings`), never from the index, so it follows typing.
import { headings } from "@/lib/headings";

export interface OutlineEntry {
  /** Start of the heading line, in the editor's text (UTF-16). */
  from: number;
  /** 1 to 6. */
  level: number;
  /** What the line shows: the heading's text, or its hashes when it has none. */
  text: string;
  /** Steps of indent: the level less one, no deeper than level 4's. */
  indent: number;
}

const MAX_INDENT = 3;

/** Every heading of `text`, in order. Empty when it has none: no Outline. */
export function outline(text: string): OutlineEntry[] {
  return headings(text).map((h) => ({
    from: h.from,
    level: h.level,
    text: h.text || "#".repeat(h.level),
    indent: Math.min(h.level - 1, MAX_INDENT),
  }));
}

/**
 * The index of the current entry: the last heading at or above `top`, the
 * start of the editor's top visible line. -1 while the text above the first
 * heading is at the top, or there are no headings.
 */
export function currentEntry(entries: readonly { from: number }[], top: number): number {
  let current = -1;
  for (let i = 0; i < entries.length && entries[i].from <= top; i++) current = i;
  return current;
}
