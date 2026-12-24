// Which row of the Command Palette is highlighted, and so what Enter runs.
//
// Left to itself, cmdk highlights the first row when the query changes and
// then keeps that row. The search answers after the last keystroke, so the
// row it kept was the only one there at the time: "New · <query>", with the
// documents found drawn above it.

/** The row the user moved to, and the query they moved in. */
export interface Moved {
  query: string;
  value: string;
}

/**
 * The highlighted row among `rows` (their values, in the order drawn): the
 * first, whatever arrives, unless the user moved to another one for this very
 * query and it is still there.
 */
export function highlightedRow(rows: string[], moved: Moved | null, query: string): string {
  if (moved && moved.query === query && rows.includes(moved.value)) return moved.value;
  return rows[0] ?? "";
}

/**
 * What a new highlight means: the first row is where it rests by itself, so
 * only another row is a move.
 */
export function movedTo(rows: string[], value: string, query: string): Moved | null {
  return value === (rows[0] ?? "") ? null : { query, value };
}
