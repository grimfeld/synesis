// A Translation's Descent on its page (CONTEXT.md, Descent; spec #686): the
// written Made from entries left out of its list, as the engine leaves them
// out (`crates/engine/src/descent.rs`), and the backlinks its Descent
// sections already list. Pure, so it is tested without a Vault.
import type { Backlink, Descent, DocSummary } from "./api";
import type { TieRow } from "./tieList";

/** A written Made from entry left out of the list, and why (the file keeps it). */
export interface LeftOutRow {
  row: TieRow & { doc: DocSummary };
  why: "self_link" | "not_a_translation";
}

/**
 * Which of a Translation's `made_from` entries (`tieRows`, of type
 * `translation`) are left out of its list, each with its reason, as the
 * engine leaves them out: the link to the page itself, and the links to a
 * page of another type. Every other entry is listed, a link to no page as a
 * missing page.
 */
export function madeFromLeftOut(rows: TieRow[], self: string): LeftOutRow[] {
  return rows.flatMap((r): LeftOutRow[] => {
    if (!r.doc) return [];
    if (r.doc.id === self) return [{ row: { ...r, doc: r.doc }, why: "self_link" }];
    if (r.problem === "wrong_type") return [{ row: { ...r, doc: r.doc }, why: "not_a_translation" }];
    return [];
  });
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
