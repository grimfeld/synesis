// A Place's possible sites (ADR 0033) as its page shows them. What they are,
// which is the main one and how sure it is come from the engine
// (`api.placeSites`); this is where each part of the page shows them.
import type { Frontmatter, PlaceSites, PropertyChange } from "./api";
import { isBlockList, setField, wholeField } from "./frontmatter";
import { readTies } from "./tieList";

/**
 * Whether the page has its Possible sites section open: the Place is not
 * settled, and has a site to show besides its bare position.
 */
export function showsSection(p: PlaceSites): boolean {
  return !p.settled && p.sites.some((s) => s.origin !== "position");
}

/**
 * Whether the page can write `key` anew and lose nothing of it: no comment of
 * the user's, no form `setField` would replace in part.
 */
const rewritable = (fm: string, key: string) => wholeField(fm, key) && readTies(fm, key).readable;

/**
 * `fm` with what an edit of the Place's sites changes (`api.editPlaceSites`),
 * or the Property that cannot be rewritten safely: nothing is written then.
 */
export function applySiteChanges(fm: string, changes: PropertyChange[]): { fm: string } | { unreadable: string } {
  const unreadable = changes.find((c) => !rewritable(fm, c.key));
  if (unreadable) return { unreadable: unreadable.key };
  return { fm: changes.reduce((f, c) => setField(f, c.key, c.value, { block: isBlockList(f, c.key) }), fm) };
}

/**
 * What a Place's page does with `possible_sites` and `site_certainty` in its
 * Properties: `leftOut` when the page shows the whole value (the user's word
 * always is, with or without the section) and can write it; `hinted` when
 * it cannot be read, shown there as written, with a hint, and still editable.
 * Any other value is in neither: an ordinary Property, so it never has
 * nowhere to be changed. `p` is `undefined` before the engine
 * answers (both are left out, not to flash there) and `null` when it cannot.
 */
export function sitesInProperties(
  frontmatter: Frontmatter,
  fm: string,
  p: PlaceSites | null | undefined,
): { leftOut: string[]; hinted: string[] } {
  if (p === null) return { leftOut: [], hinted: [] };
  const has = (key: string) => Object.hasOwn(frontmatter, key);
  const rows = [
    {
      key: "possible_sites",
      unread: !!p?.unreadable.length,
      shown: !p || (showsSection(p) && p.sites.some((s) => s.origin === "own")),
    },
    { key: "site_certainty", unread: !!p?.certainty_unreadable, shown: !p || !!p.certainty?.by_user },
  ].filter((r) => has(r.key));
  return {
    leftOut: rows.filter((r) => !r.unread && r.shown && (!p || rewritable(fm, r.key))).map((r) => r.key),
    hinted: rows.filter((r) => r.unread).map((r) => r.key),
  };
}

/** The entries of `possible_sites` typed on one line: a position's own comma, in brackets, parts nothing. */
export function splitSites(text: string): string[] {
  return text
    .split(/,(?![^()]*\))/)
    .map((x) => x.trim())
    .filter(Boolean);
}
