// A Place's possible sites (ADR 0033) as its page shows them. What they are,
// which is the main one and how sure it is come from the engine
// (`api.placeSites`); this is where each part of the page shows them.
import type { Frontmatter, PlaceSite, PlaceSites, PropertyChange, SiteCertainty, SiteEdit, SiteRef } from "./api";
import type { Dict } from "@/i18n/en";
import { isBlockList, setField, wholeField } from "./frontmatter";
import { readTies } from "./tieList";

/**
 * How sure the main site is, in words that say whose word it is ("Uncertain,
 * says the list of Bible places"): the Place's page and its card on the Map
 * say it alike.
 */
export function certaintyWords(words: Dict["sites"], c: SiteCertainty): string {
  return (c.by_user ? words.by_user : words.by_list)(words.levels[c.level]);
}

/**
 * Whether the page has its Possible sites section open: the Place is not
 * settled, and has a site to show besides its bare position.
 */
export function showsSection(p: PlaceSites): boolean {
  return !p.settled && p.sites.some((s) => s.origin !== "position");
}

/**
 * The sites the page lists, in order: the main one and those that are not
 * long shots, or every one once Show more is open (`more`).
 */
export function shownSites(p: PlaceSites, more: boolean): PlaceSite[] {
  return p.sites.filter((s) => more || s.main || !s.low);
}

/**
 * The sites the Map draws beside the main one while the Place's card is open
 * (#417): those its page lists outside Show more, the main one left out,
 * which has the pin. None where the page shows no Possible sites section.
 */
export function mapSites(p: PlaceSites | null | undefined): PlaceSite[] {
  if (!p || !showsSection(p)) return [];
  return shownSites(p, false).filter((s) => !s.main);
}

/**
 * The sites `r` names, as the engine finds them (`SiteRef::is` in
 * crates/engine/src/sites.rs), but whichever is the main one now: an edit
 * asked for before may have changed that.
 */
const named = (p: PlaceSites, r: SiteRef) =>
  p.sites.filter((s) => s.name === r.name && s.lat === r.lat && s.lon === r.lon);

/**
 * Whether `e`, chosen when the page showed `main` as the main site, still
 * means the same on a Place whose sites are now `p`: an edit asked for before
 * it may have taken its site away or made another the main one. The word on
 * how sure a site is names none, so it is held to `main`. A site to remove
 * that is gone already is as asked. An `update` whose site is gone is said by
 * its dialog, which keeps what was typed.
 */
export function stillApplies(p: PlaceSites, e: SiteEdit, main?: SiteRef): boolean {
  switch (e.kind) {
    case "use_main":
      return named(p, e.site).length > 0;
    case "remove": {
      const sites = named(p, e.site);
      return sites.length === 0 || sites.some((s) => !s.main);
    }
    case "certainty":
      return !main || named(p, main).some((s) => s.main);
    default:
      return true;
  }
}

/**
 * `e` for a Place whose sites are now `p`: the user's own site an `update` is
 * about may have become the main one since its dialog opened, or no longer be
 * it, and the engine finds it by that too.
 */
export function asOfNow(p: PlaceSites, e: SiteEdit): SiteEdit {
  if (e.kind !== "update") return e;
  const own = named(p, e.site).filter((s) => s.origin === "own");
  const site = own.find((s) => s.main === e.site.main) ?? own[0];
  return site ? { ...e, site: { ...e.site, main: site.main } } : e;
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
  return { fm: changes.reduce((f, c) => setField(f, c.key, asWritten(fm, c), { block: isBlockList(f, c.key) }), fm) };
}

/**
 * `applySiteChanges` for Set location, which the user's word on the site never
 * holds back: a `site_certainty` that cannot be rewritten safely (a comment in
 * it) stays as written, and is named in `kept`.
 */
export function applyMove(
  fm: string,
  changes: PropertyChange[],
): { fm: string; kept?: string } | { unreadable: string } {
  const kept = changes.find((c) => c.key === "site_certainty" && !rewritable(fm, c.key));
  if (!kept) return applySiteChanges(fm, changes);
  const next = applySiteChanges(fm, changes.filter((c) => c !== kept));
  return "fm" in next ? { ...next, kept: kept.key } : next;
}

/** A list's new value, an entry that is a bare number (`3.10`, to the engine 3.1) kept as the file has it. */
function asWritten(fm: string, { key, value }: PropertyChange): PropertyChange["value"] {
  if (!Array.isArray(value)) return value;
  const ties = readTies(fm, key);
  const before = ties.readable ? ties.entries : [];
  const number = (x: string) => (x.trim() ? Number(x) : NaN);
  return value.map((v) => (before.includes(v) ? v : (before.find((b) => number(b) === number(v)) ?? v)));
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

/**
 * The entries of `possible_sites` typed on one line: a position's own comma,
 * in brackets, parts nothing, nor does one in the name of an entry that was
 * there `before` and was not touched.
 */
export function splitSites(text: string, before: string[] = []): string[] {
  const whole = before.map((b) => b.trim()).filter((b) => b.includes(","));
  const out: string[] = [];
  let rest = text;
  while ((rest = rest.replace(/^[\s,]+/, ""))) {
    const kept = whole.find((b) => rest.startsWith(b) && /^\s*(,|$)/.test(rest.slice(b.length)));
    const end = kept ? kept.length : rest.search(/,(?![^()]*\))|$/);
    out.push(rest.slice(0, end).trim());
    rest = rest.slice(end);
  }
  return out;
}
