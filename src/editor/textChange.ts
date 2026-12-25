// The smallest change that turns one text into another: the common start and
// end are kept (`textChange`), or every stretch the two share (`textChanges`).
// An edit made in the other Pane is applied this way, so the caret and the
// undo history of this one are mapped through it rather than reset by a
// wholesale replacement (issue #50). Offsets are UTF-16.

export interface TextChange {
  from: number;
  to: number;
  insert: string;
}

const isHigh = (c: number) => c >= 0xd800 && c <= 0xdbff;
const isLow = (c: number) => c >= 0xdc00 && c <= 0xdfff;

/** How many code units `a` and `b` share at their start, never ending inside a surrogate pair. */
function commonStart(a: string, b: string): number {
  const max = Math.min(a.length, b.length);
  let start = 0;
  while (start < max && a.charCodeAt(start) === b.charCodeAt(start)) start++;
  return start > 0 && isHigh(a.charCodeAt(start - 1)) ? start - 1 : start;
}

/** How many code units `a` and `b` share at their end, after `start` and never beginning inside a surrogate pair. */
function commonEnd(a: string, b: string, start: number): number {
  const max = Math.min(a.length, b.length) - start;
  let end = 0;
  while (end < max && a.charCodeAt(a.length - 1 - end) === b.charCodeAt(b.length - 1 - end)) end++;
  return end > 0 && isLow(a.charCodeAt(a.length - end)) ? end - 1 : end;
}

export function textChange(a: string, b: string): TextChange | null {
  if (a === b) return null;
  const start = commonStart(a, b);
  const end = commonEnd(a, b, start);
  return { from: start, to: a.length - end, insert: b.slice(start, b.length - end) };
}

/** Each line of `s` with its line break; never an empty one. */
function lines(s: string): string[] {
  const out: string[] = [];
  for (let at = 0; at < s.length; ) {
    const nl = s.indexOf("\n", at);
    const end = nl < 0 ? s.length : nl + 1;
    out.push(s.slice(at, end));
    at = end;
  }
  return out;
}

/** Past this many line edits the texts are taken as one change, rather than spend time on the alignment. */
const MOST_EDITS = 2000;

/**
 * For each line of `a`, whether it is kept in `b`, on a shortest edit script
 * (Myers, 1986); null past MOST_EDITS. The kept lines of `a` and of `b` pair
 * up in order.
 */
function keptLines(a: string[], b: string[]): { a: boolean[]; b: boolean[] } | null {
  const n = a.length;
  const m = b.length;
  const keptA = new Array<boolean>(n).fill(false);
  const keptB = new Array<boolean>(m).fill(false);
  const most = Math.min(n + m, MOST_EDITS);
  const off = most + 1;
  const v = new Int32Array(2 * off + 1);
  // trace[d]: v over diagonals -d..d as it stood before step d.
  const trace: Int32Array[] = [];
  let edits = -1;
  outer: for (let d = 0; d <= most; d++) {
    trace.push(v.slice(off - d, off + d + 1));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[off + k] = x;
      if (x >= n && y >= m) {
        edits = d;
        break outer;
      }
    }
  }
  if (edits < 0) return null;
  let x = n;
  let y = m;
  const keep = () => {
    x--;
    y--;
    keptA[x] = true;
    keptB[y] = true;
  };
  for (let d = edits; d > 0; d--) {
    const w = trace[d];
    const at = (k: number) => w[k + d];
    const k = x - y;
    const prev = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1;
    const px = at(prev);
    const py = px - prev;
    while (x > px && y > py) keep();
    x = px;
    y = py;
  }
  while (x > 0 && y > 0) keep();
  return { a: keptA, b: keptB };
}

/**
 * The change from `a` to `b` as one change per region that differs, in `a`'s
 * offsets, for CodeMirror to apply at once. An arriving edit that touched two
 * places leaves the caret and the typing between them where they were, which
 * one span from the first difference to the last would not. The regions are
 * found line by line, then narrowed character by character; never splits a
 * surrogate pair.
 */
export function textChanges(a: string, b: string): TextChange[] {
  const whole = textChange(a, b);
  if (!whole) return [];
  // Only the lines the common start and end leave are aligned.
  // Widened to whole lines, which `a` and `b` share as they share the start and end.
  const from = whole.from === 0 ? 0 : a.lastIndexOf("\n", whole.from - 1) + 1;
  const nl = a.indexOf("\n", whole.to);
  const toA = nl < 0 ? a.length : nl + 1;
  const toB = b.length - (a.length - toA);
  const la = lines(a.slice(from, toA));
  const lb = lines(b.slice(from, toB));
  const kept = keptLines(la, lb);
  if (!kept) return [whole];
  const out: TextChange[] = [];
  let i = 0;
  let j = 0;
  let at = from;
  while (i < la.length || j < lb.length) {
    if (i < la.length && j < lb.length && kept.a[i] && kept.b[j]) {
      at += la[i++].length;
      j++;
      continue;
    }
    let gone = "";
    while (i < la.length && !kept.a[i]) gone += la[i++];
    let added = "";
    while (j < lb.length && !kept.b[j]) added += lb[j++];
    const c = textChange(gone, added);
    if (c) out.push({ from: at + c.from, to: at + c.to, insert: c.insert });
    at += gone.length;
  }
  return out;
}
