// What the Map's filter row writes out (spec #533): one entry for each active
// filter, in the order of the row's buttons, and what removing one leaves.
// The Journeys drawn and Colour by hide nothing, so they are never entries.
// The Map's own Tags sit beside the shared ones until there is one Tag filter
// (#536).
import type { Dict } from "@/i18n/en";
import type { MapFilters } from "./map";
import { formatPeriod, ordered, type PeriodFilter } from "./period";
import type { ActiveFilter } from "./timelineActive";

export type MapActiveKind = "period" | "place" | "tag" | "maptag" | "book" | "mentioned" | "title";

export type MapActiveFilter = ActiveFilter<MapActiveKind>;

/** Every active filter on the Map, written out. `titleOf` is a document's title, by id. */
export function mapActiveFilters(
  f: MapFilters,
  pf: PeriodFilter,
  titleOf: (id: string) => string | undefined,
  bookName: (n: number) => string,
  t: Dict,
): MapActiveFilter[] {
  const entry = (kind: MapActiveKind, value: string, text: string): MapActiveFilter => ({ key: `${kind}:${value}`, kind, value, text });
  const period = ordered(pf.period);
  const search = f.search.trim();
  return [
    ...(period ? [entry("period", "", formatPeriod(period, { bce: t.bce, ce: t.ce }))] : []),
    ...pf.places.map((id) => entry("place", id, titleOf(id) ?? id)),
    ...pf.tags.map((tag) => entry("tag", tag, tag)),
    ...f.tags.map((tag) => entry("maptag", tag, tag)),
    ...f.books.map((n) => entry("book", String(n), bookName(n))),
    ...(f.mentionedOnly ? [entry("mentioned", "", t.map_filter_mentioned)] : []),
    ...(search ? [entry("title", "", t.tl_active_title(search))] : []),
  ];
}

/** The Map's own filters without this entry; the same object when it is none of theirs. */
export function dropFromMapFilters(f: MapFilters, e: MapActiveFilter): MapFilters {
  switch (e.kind) {
    case "maptag":
      return { ...f, tags: f.tags.filter((tag) => tag !== e.value) };
    case "book":
      return { ...f, books: f.books.filter((n) => String(n) !== e.value) };
    case "mentioned":
      return { ...f, mentionedOnly: false };
    case "title":
      return { ...f, search: "" };
    default:
      return f;
  }
}

/** The Map's own filters, all off: the Journeys drawn and the colours stay. */
export function clearMapFilters(f: MapFilters): MapFilters {
  return { ...f, tags: [], books: [], search: "", mentionedOnly: false };
}
