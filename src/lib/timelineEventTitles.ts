// The Events Lane's titles (spec #384): each Event shows its title under its
// mark, on up to three lines. Events whose titles would overlap share one
// block: two or three list their titles together, one line each; more show a
// count instead ("8 Events"), which opens as a Cluster does. Also which Event
// lines are drawn: all with the Event lines setting, else only the Event
// pointed at or picked.
import type { EventLine, Mark, Placed } from "@/lib/timeline";

/** How wide a title block is, in pixels. */
export const TITLE_W = 120;
/** The least room between two title blocks. */
export const TITLE_GAP = 8;
/** The lines a title block has. */
export const TITLE_LINES = 3;
/** The most Events whose titles are listed together; more show a count. */
export const TITLES_TOGETHER = 3;

/** One title block on the Events Lane: one Event's title, a few listed, or a count. */
export interface TitleGroup {
  key: string;
  /** Plot x of the block's left edge, always inside the plot. */
  x: number;
  /** Every Event in it, in year order. */
  marks: Mark[];
  /** The titles drawn, each cut into its lines; empty when a count is drawn instead. */
  titles: { mark: Mark; lines: string[] }[];
  /** How many Events, when there are too many to list; null when titles are drawn. */
  count: number | null;
}

/**
 * The title blocks for the Events Lane's placed marks (`placeMarks`), left
 * to right. A block starts at its first mark (a Span's at the plot's edge
 * when it starts before it), kept inside the plot; a mark whose block would
 * start within `width` + TITLE_GAP of the current one joins it. A Cluster
 * counts as each of its Events. Marks off the plot have no title.
 */
export function eventTitles(
  placed: Placed[],
  plot: [number, number],
  widthOf: (text: string) => number,
  width = TITLE_W,
): TitleGroup[] {
  const [left, right] = plot;
  const anchor = (p: Placed) => Math.max(left, Math.min(p.x, right - width));
  const shown = placed
    .filter((p) => (p.x2 ?? p.x) >= left && p.x <= right)
    .map((p) => ({ p, at: anchor(p) }))
    .sort((a, b) => a.at - b.at || a.p.x - b.p.x || a.p.key.localeCompare(b.p.key));
  const groups: { x: number; placed: Placed[] }[] = [];
  for (const { p, at } of shown) {
    const g = groups[groups.length - 1];
    if (g && at < g.x + width + TITLE_GAP) g.placed.push(p);
    else groups.push({ x: at, placed: [p] });
  }
  return groups.map((g) => {
    const marks = g.placed.flatMap((p) => p.marks).sort((a, b) => a.from - b.from);
    const listed = marks.length <= TITLES_TOGETHER;
    const lines = Math.max(1, Math.floor(TITLE_LINES / marks.length));
    return {
      key: `titles:${marks[0].key}`,
      x: g.x,
      marks,
      titles: listed
        ? marks.map((m) => ({ mark: m, lines: wrapTitle(m.doc.title, width, widthOf, lines) }))
        : [],
      count: listed ? null : marks.length,
    };
  });
}

const ELLIPSIS = "…";

/** `text` cut to fit `width`, with an ellipsis. */
function cut(text: string, width: number, widthOf: (text: string) => number): string {
  let s = text;
  while (s.length > 0 && widthOf(s + ELLIPSIS) > width) s = s.slice(0, -1);
  return s.trimEnd() + ELLIPSIS;
}

/**
 * A title broken into at most `maxLines` lines of `width`, between words;
 * the last line ends in an ellipsis when the title runs on, and a word wider
 * than a line is cut.
 */
export function wrapTitle(
  title: string,
  width: number,
  widthOf: (text: string) => number,
  maxLines: number,
): string[] {
  const words = title.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let line = "";
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const next = line ? `${line} ${w}` : w;
    if (widthOf(next) <= width) {
      line = next;
      continue;
    }
    if (!line) {
      // One word wider than the line: cut, and the title ends there.
      out.push(cut(w, width, widthOf));
      return out;
    }
    out.push(line);
    line = w;
    if (out.length === maxLines) {
      out[out.length - 1] = cut(out[out.length - 1], width, widthOf);
      return out;
    }
    if (widthOf(line) > width) {
      out.push(cut(line, width, widthOf));
      return out;
    }
  }
  if (line) out.push(line);
  return out;
}

/**
 * The Event lines to draw: every one with the Event lines setting (`all`),
 * else only those of the Events pointed at (`active`, line keys) and of the
 * picked Event (`picked`, its document id).
 */
export function linesShown(
  lines: EventLine[],
  { all, active, picked }: { all: boolean; active: ReadonlySet<string>; picked: string | null },
): EventLine[] {
  return all ? lines : lines.filter((l) => active.has(l.key) || l.doc === picked);
}
