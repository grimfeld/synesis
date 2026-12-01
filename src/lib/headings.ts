// A Writing's headings and its Sections (PLAN §35.2), for the editor.
//
// The engine owns the heading rule (`atx_heading`, `headings` and `zones` in
// crates/engine/src/document.rs) and the nested-subpath rule
// (`heading_section` in crates/engine/src/excerpt.rs). The UI resolves a
// Section against the text in the editor, which may be newer than the index,
// so it needs the same rules here: keep the two in step, case for case.
// Offsets are UTF-16, over whatever text is passed (the editor's own).

export interface Heading {
  /** Start of the heading line. */
  from: number;
  /** End of the heading line, newline included. */
  to: number;
  /** 1 to 6. */
  level: number;
  /** What follows the hashes, trimmed. */
  text: string;
}

/** A Section named by its heading path, outermost first: `["par. 12", "Hope"]`. */
export type SectionPath = string[];

// What no heading may start inside: the engine's SKIP_RE. Only a code fence
// can actually hold a line start, but the whole pattern is copied so a fence
// is opened (or not) exactly where the engine opens it. An unclosed fence runs
// to the end.
const PICTURE = String.raw`!\[\[[^\[\]\n]*\.(?:[pP][nN][gG]|[jJ][pP][eE]?[gG]|[gG][iI][fF]|[wW][eE][bB][pP])(?:\|[^\[\]\n]*)?\]\]|!\[[^\]\n]*\]\([^)\n]*\)`;
const SKIP = new RegExp(String.raw`\`\`\`[\s\S]*?(?:\`\`\`|$)|\`[^\`\n]*\`|https?:\/\/[^\s)>\]]+|` + PICTURE, "g");

function zones(text: string): [number, number][] {
  return [...text.matchAll(SKIP)].map((m) => [m.index, m.index + m[0].length]);
}

/** `[level, text]` when `line` is an ATX heading (CommonMark): the engine's `atx_heading`. */
function atxHeading(line: string): [number, string] | null {
  const indent = line.length - line.replace(/^ +/, "").length;
  if (indent > 3) return null;
  const t = line.slice(indent);
  const level = t.length - t.replace(/^#+/, "").length;
  if (level < 1 || level > 6) return null;
  const rest = t.slice(level);
  if (rest !== "" && !/^[ \t\n\r]/.test(rest)) return null;
  return [level, rest.trim()];
}

/** Every ATX heading of `text` not inside code, in order. */
export function headings(text: string): Heading[] {
  const skip = zones(text);
  const out: Heading[] = [];
  // Line by line, each newline kept with its line. No regex lookbehind: Safari
  // has it only from 16.4, and the app runs on iOS 15.
  for (let at = 0; at < text.length; ) {
    const nl = text.indexOf("\n", at);
    const end = nl < 0 ? text.length : nl + 1;
    const h = atxHeading(text.slice(at, end));
    if (h && !skip.some(([a, b]) => a <= at && at < b)) {
      out.push({ from: at, to: end, level: h[0], text: h[1] });
    }
    at = end;
  }
  return out;
}

/** ASCII-only case folding, as the engine's `eq_ignore_ascii_case`. */
function fold(s: string): string {
  return s.replace(/[A-Z]/g, (c) => c.toLowerCase());
}

/**
 * The heading a Section path names, by Obsidian's nested-subpath rule: the
 * first heading matching the first part, then the first matching the next
 * part within that heading's Section (at any depth), and so on. A Section runs
 * to the next heading of the same or a higher level. Undefined when any part
 * is not found (renamed or removed since the path was taken), or the path is
 * empty.
 */
export function sectionAt(all: Heading[], path: SectionPath): Heading | undefined {
  let scope = all;
  let found: Heading | undefined;
  for (const part of path) {
    const want = fold(part);
    const i = scope.findIndex((h) => fold(h.text) === want);
    if (i < 0) return undefined;
    found = scope[i];
    const level = found.level;
    const end = scope.findIndex((h, j) => j > i && h.level <= level);
    scope = scope.slice(i + 1, end < 0 ? undefined : end);
  }
  return found;
}

/**
 * The Section a link's subpath names (`#par. 12#Hope`), or undefined for a
 * block id (`#^quote1`) or nothing, which open the Writing at the top.
 */
export function subpathSection(subpath: string | undefined): SectionPath | undefined {
  const want = subpath?.replace(/^#+/, "") ?? "";
  if (!want || want.startsWith("^")) return undefined;
  const path = want.split("#").filter(Boolean);
  return path.length ? path : undefined;
}
