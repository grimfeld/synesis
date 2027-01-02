// A Translation's Descent on its page (CONTEXT.md, Descent; spec #686): its
// written Made from entries split into those listed and those left out, as
// the engine reads them (`crates/engine/src/descent.rs`), and the backlinks
// its Descent sections already list. Pure, so it is tested without a Vault.
import type { Backlink, Descent, DocSummary } from "./api";
import type { NameIndex } from "./names";
import { tieRows, type TieRow } from "./tieList";

/** The Property a Translation names what it was made from in. */
export const MADE_FROM = "made_from";

/** A written Made from entry left out of the list, and why (the file keeps it). */
export interface LeftOutRow {
  entry: string;
  index: number;
  doc: DocSummary;
  why: "self_link" | "not_a_translation";
}

/**
 * The entries of a Translation's `made_from`, as written: `listed` are the
 * Translations it names, and the links naming no page (shown as a missing
 * page, as a tie section shows one) or written as no link; `leftOut` the
 * link to the page itself and the links to a page of another type, each with
 * its reason, as the engine leaves them out.
 */
export function madeFromRows(
  entries: string[],
  self: string,
  docs: DocSummary[],
  names?: NameIndex,
): { listed: TieRow[]; leftOut: LeftOutRow[] } {
  const listed: TieRow[] = [];
  const leftOut: LeftOutRow[] = [];
  for (const r of tieRows(entries, "translation", docs, names)) {
    if (r.doc && r.doc.id === self) leftOut.push({ entry: r.entry, index: r.index, doc: r.doc, why: "self_link" });
    else if (r.doc && r.problem === "wrong_type")
      leftOut.push({ entry: r.entry, index: r.index, doc: r.doc, why: "not_a_translation" });
    else listed.push(r);
  }
  return { listed, leftOut };
}

/**
 * The page's backlinks without those from the pages its Descent lists, on
 * either side: each is shown once, in its Descent section. All of them while
 * the Descent is not known yet.
 */
export function withoutDescent(backlinks: Backlink[], descent: Descent | null | undefined): Backlink[] {
  if (!descent) return backlinks;
  const listed = new Set<string>([
    ...descent.made_from.flatMap((m) => (m.doc ? [m.doc.id] : [])),
    ...descent.made_from_it.map((d) => d.id),
  ]);
  if (listed.size === 0) return backlinks;
  return backlinks.filter((b) => !listed.has(b.doc.id));
}

/** The item after `removed` in `keys`, where the focus goes once it is removed; null when none. */
export function nextFocus(keys: string[], removed: string): string | null {
  const at = keys.indexOf(removed);
  return at >= 0 && at + 1 < keys.length ? keys[at + 1] : null;
}
