// Minimal, line-preserving YAML frontmatter editing. Only touches the line of
// the key being changed; everything else stays byte-for-byte (ADR 0003).

export interface Split {
  fm: string; // raw frontmatter including fences, "" if none
  body: string;
}

export function splitFrontmatter(text: string): Split {
  const m =
    /^(?:﻿)?---\r?\n([\s\S]*?)(?:\r?\n)?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(
      text,
    );
  if (!m || !text.startsWith(m[0])) return { fm: "", body: text };
  return { fm: m[0], body: text.slice(m[0].length) };
}

export function joinFrontmatter(fm: string, body: string): string {
  return fm + body;
}

export function yamlScalar(v: string): string {
  const needs =
    v === "" ||
    /[:#\[\]{},&*!|>'"%@`]/.test(v) ||
    /^[-?\s]/.test(v) ||
    /\s$/.test(v) ||
    /^(true|false|null|yes|no|~)$/i.test(v) ||
    (!isNaN(Number(v)) && v.trim() !== "");
  return needs ? `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"` : v;
}

function keyRegex(key: string): RegExp {
  return new RegExp(`^${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*:`, "m");
}

/** Lines of the frontmatter block without the fences. */
function fmLines(fm: string): string[] {
  const lines = fm.split(/\r?\n/);
  // drop leading '---' and trailing fence + trailing empty
  while (lines.length && lines[lines.length - 1] === "") lines.pop();
  if (lines[0]?.replace(/^﻿/, "") === "---") lines.shift();
  if (
    lines.length &&
    (lines[lines.length - 1] === "---" || lines[lines.length - 1] === "...")
  )
    lines.pop();
  return lines;
}

function buildFm(lines: string[]): string {
  return lines.length ? `---\n${lines.join("\n")}\n---\n` : "";
}

/** A line that carries on the value of the key above it: a block list's item, a nested map. */
const CONTINUES = /^(\s+\S|\s*-\s)/;

/**
 * Whether `setField` would replace the whole of `key`'s value. It stops at a
 * blank line, a comment or a bracket at the start of a line, so a value that
 * goes on after one would leave its other lines behind, broken YAML; a
 * quoted key it does not find, and would add again.
 */
export function wholeField(fm: string, key: string): boolean {
  const lines = fmLines(fm);
  const re = keyRegex(key);
  let i = lines.findIndex((l) => re.test(l));
  if (i < 0) return !lines.some((l) => /^["']/.test(l) && re.test(l.replace(/^(["'])(.*?)\1/, "$2")));
  i++;
  while (i < lines.length && CONTINUES.test(lines[i])) i++;
  while (i < lines.length && /^\s*(#.*)?$/.test(lines[i])) i++;
  return i >= lines.length || !/^(\s|-(\s|$)|[\]}])/.test(lines[i]);
}

/**
 * Replace or add a value for `key`. A string is written as a YAML scalar
 * (quoted when needed), a string array as a flow list, a number or boolean
 * bare (so `lat: 37.9` stays a number and `done: true` a boolean). With
 * `block`, a string array is written as a block list (`- a` lines), the shape
 * a hand-written list often has.
 */
export function setField(
  fm: string,
  key: string,
  value: string | string[] | number | boolean | null,
  opts: { block?: boolean } = {},
): string {
  const lines = fmLines(fm);
  const re = keyRegex(key);
  const idx = lines.findIndex((l) => re.test(l));
  const rendered =
    value === null
      ? null
      : Array.isArray(value)
        ? opts.block && value.length
          ? [`${key}:`, ...value.map((v) => `  - ${yamlScalar(v)}`)].join("\n")
          : `${key}: [${value.map(yamlScalar).join(", ")}]`
        : typeof value === "number" || typeof value === "boolean"
          ? `${key}: ${String(value)}`
          : `${key}: ${yamlScalar(value)}`;
  if (idx >= 0) {
    // Remove continuation lines (block lists / nested maps) under this key.
    let end = idx + 1;
    while (end < lines.length && CONTINUES.test(lines[end])) end++;
    if (rendered === null) lines.splice(idx, end - idx);
    else lines.splice(idx, end - idx, rendered);
  } else if (rendered !== null) {
    lines.push(rendered);
  }
  return buildFm(lines);
}

export function removeField(fm: string, key: string): string {
  return setField(fm, key, null);
}

/** `"a \"b\""` → `a "b"`, `'it''s'` → `it's`, `bare # note` → `bare`; `undefined` for a nested list or map, or an escape such as `\u00c9`. */
function readScalar(raw: string): string | null | undefined {
  const v = raw.trim();
  if (v.startsWith('"')) {
    const m = /^"((?:[^"\\]|\\.)*)"\s*(?:#.*)?$/.exec(v);
    if (!m || /\\[^"\\]/.test(m[1].replace(/\\\\/g, ""))) return undefined;
    return m[1].replace(/\\(.)/g, "$1");
  }
  if (v.startsWith("'")) {
    const m = /^'((?:[^']|'')*)'\s*(?:#.*)?$/.exec(v);
    return m ? m[1].replace(/''/g, "'") : undefined;
  }
  // Flow maps and lists, block scalars (`|`, `>`), anchors, aliases and tags.
  if (/^[[{|>&*!]/.test(v)) return undefined;
  const bare = v.replace(/(^|\s+)#.*$/, "").trim();
  // `name: David` is a map to YAML, not a string.
  if (/:(\s|$)/.test(bare)) return undefined;
  return bare === "" || bare === "~" || bare === "null" ? null : bare;
}

/** The items of a flow list's inside (`"[[Leah]]", Rachel`); `undefined` when one is not a scalar. */
function readFlowItems(inner: string): string[] | undefined {
  const out: string[] = [];
  let i = 0;
  const n = inner.length;
  while (i < n) {
    while (i < n && /\s/.test(inner[i])) i++;
    if (i >= n) break;
    let item: string;
    const q = inner[i];
    if (q === '"' || q === "'") {
      let j = i + 1;
      while (j < n) {
        if (q === '"' && inner[j] === "\\") j += 2;
        else if (inner[j] === q && q === "'" && inner[j + 1] === "'") j += 2;
        else if (inner[j] === q) break;
        else j++;
      }
      if (j >= n) return undefined;
      item = inner.slice(i, j + 1);
      i = j + 1;
    } else {
      const j = inner.indexOf(",", i);
      item = inner.slice(i, j < 0 ? n : j);
      i = j < 0 ? n : j;
    }
    const v = readScalar(item);
    if (v === undefined) return undefined;
    if (v !== null) out.push(v);
    while (i < n && /\s/.test(inner[i])) i++;
    if (i < n && inner[i] !== ",") return undefined;
    i++;
  }
  return out;
}

/** Whether `key` is written as a block list (`key:` then `- a` lines). */
export function isBlockList(fm: string, key: string): boolean {
  const lines = fmLines(fm);
  const idx = lines.findIndex((l) => keyRegex(key).test(l));
  if (idx < 0) return false;
  const rest = lines[idx].slice(lines[idx].indexOf(":") + 1).trim();
  return (rest === "" || rest.startsWith("#")) && /^\s*-\s/.test(lines[idx + 1] ?? "");
}

/**
 * `[[A]]` written bare in a YAML value, quoted: `"[[A]]"`. YAML reads a bare
 * one as a nested list, the engine (and Obsidian) as the link it looks like.
 * Only a whole item is quoted; a link with more words after it is left as it
 * is, so the line still does not read back. Quoted text is never touched.
 */
function quoteBareLinks(line: string): string {
  let out = "";
  let i = 0;
  let quote: '"' | "'" | null = null;
  while (i < line.length) {
    const c = line[i];
    if (quote) {
      out += c;
      if (quote === '"' && c === "\\") {
        out += line[i + 1] ?? "";
        i += 2;
        continue;
      }
      if (c === quote) quote = null;
      i++;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      out += c;
      i++;
      continue;
    }
    // `[[[A]]]`: the first bracket opens a flow list, the link starts after it.
    if (c === "[" && line[i + 1] === "[" && line[i + 2] !== "[") {
      const end = line.indexOf("]]", i + 2);
      const before = out.trimEnd();
      const after = end < 0 ? "" : line.slice(end + 2).trimStart();
      const whole =
        end >= 0 &&
        !/[[\]]/.test(line.slice(i + 2, end)) &&
        (before === "" || /[:,[-]$/.test(before)) &&
        (after === "" || /^[,\]#]/.test(after));
      if (whole) {
        const link = line.slice(i, end + 2);
        out += `"${link.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
        i = end + 2;
        continue;
      }
    }
    out += c;
    i++;
  }
  return out;
}

/**
 * Whether `line` holds a YAML comment: a `#` at its start or after whitespace,
 * outside quotes. Bare links are quoted first, so an apostrophe in one
 * (`[[Rock 'n roll]]`) does not open a quote that hides the comment.
 */
function lineHasComment(line: string): boolean {
  const text = quoteBareLinks(line);
  let quote: '"' | "'" | null = null;
  // Whether a value starts here: only there does a quote open a quoted scalar.
  let start = true;
  let flow = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (quote === '"' && c === "\\") i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (/\s/.test(c)) continue;
    if (c === "#" && (i === 0 || /\s/.test(text[i - 1]))) return true;
    const spaced = /^(\s|$)/.test(text.slice(i + 1));
    if (start && (c === '"' || c === "'")) {
      quote = c;
      start = false;
    } else if (start && (c === "[" || c === "{")) flow++;
    else if (flow && (c === "]" || c === "}")) {
      flow--;
      start = false;
    } else {
      // An item's `- `, a key's `: `, or a `,` in a flow collection.
      start = (start && c === "-" && spaced) || (c === ":" && spaced) || (flow > 0 && c === ",");
    }
  }
  return false;
}

/**
 * Whether `key`'s lines carry a YAML comment: on the key's line, on an item,
 * or on a line among its items. Rewriting such a value would drop the
 * comment, so it is not one to write back.
 */
export function hasComment(fm: string, key: string): boolean {
  const lines = fmLines(fm);
  const idx = lines.findIndex((l) => keyRegex(key).test(l));
  if (idx < 0) return false;
  if (lineHasComment(lines[idx].slice(lines[idx].indexOf(":") + 1))) return true;
  for (let i = idx + 1; i < lines.length; i++) {
    if (/^(\s+\S|\s*-\s)/.test(lines[i])) {
      if (lineHasComment(lines[i])) return true;
      continue;
    }
    // A comment line at the margin belongs to the value when its items go on after it.
    if (!lines[i].startsWith("#")) return false;
    let j = i;
    while (j < lines.length && lines[j].startsWith("#")) j++;
    return /^(\s+\S|\s*-\s)/.test(lines[j] ?? "");
  }
  return false;
}

/**
 * Whether the value whose lines stop before `end` goes on after a blank line:
 * an item or indented line follows, past blank and comment lines.
 */
function goesOnAfterBlank(lines: string[], end: number): boolean {
  let i = end;
  while (i < lines.length && /^(\s*$|#)/.test(lines[i])) i++;
  return i > end && /^(\s+\S|\s*-\s)/.test(lines[i] ?? "");
}

/**
 * `readField` for a Property of links: an unquoted `[[A]]` (`place:
 * [[Jerusalem]]`, `- [[David]]`, `[[[David]], [[Saul]]]`) reads as the link
 * the engine sees, not as YAML's nested list. `undefined` too for a value
 * going on after a blank line, which would be read, and rewritten, in part.
 */
export function readLinkField(fm: string, key: string): string | string[] | null | undefined {
  const lines = fmLines(fm);
  const idx = lines.findIndex((l) => keyRegex(key).test(l));
  if (idx < 0) return null;
  let end = idx + 1;
  while (end < lines.length && /^(\s+\S|\s*-\s)/.test(lines[end])) end++;
  if (goesOnAfterBlank(lines, end)) return undefined;
  const colon = lines[idx].indexOf(":") + 1;
  const own = [
    lines[idx].slice(0, colon) + quoteBareLinks(lines[idx].slice(colon)),
    ...lines.slice(idx + 1, end).map(quoteBareLinks),
  ];
  return readField(buildFm(own), key);
}

/**
 * `key`'s value as written in `fm`, for reading back what `setField` wrote: a
 * scalar as a string, a flow (`[a, "b"]`) or block (`- a`) list of scalars as
 * strings, `null` when absent or empty. `undefined` for any other form (a
 * map, a nested list), which the caller then reads from the parsed front
 * matter instead.
 */
export function readField(fm: string, key: string): string | string[] | null | undefined {
  const lines = fmLines(fm);
  const re = keyRegex(key);
  const idx = lines.findIndex((l) => re.test(l));
  if (idx < 0) return null;
  const rest = lines[idx].slice(lines[idx].indexOf(":") + 1).trim();
  if (rest === "" || rest.startsWith("#")) {
    const items: string[] = [];
    for (let i = idx + 1; i < lines.length && CONTINUES.test(lines[i]); i++) {
      const m = /^\s*-\s+(.*)$/.exec(lines[i]);
      if (!m) return undefined;
      const v = readScalar(m[1]);
      if (v === undefined) return undefined;
      if (v !== null) items.push(v);
    }
    return items.length ? items : null;
  }
  if (rest.startsWith("[")) {
    const m = /^\[(.*)\]\s*(?:#.*)?$/.exec(rest);
    return m ? readFlowItems(m[1]) : undefined;
  }
  // A plain scalar folded over indented lines is not one this reads.
  if (idx + 1 < lines.length && /^\s+\S/.test(lines[idx + 1])) return undefined;
  return readScalar(rest);
}
