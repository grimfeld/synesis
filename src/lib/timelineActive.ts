// What the Timeline's filter row writes out (PLAN §53): one entry for each
// active filter, in the order of the row's buttons, and what removing one
// leaves. "Only what's on screen" and Event lines are not filters, so they
// are never entries. The hidden Subjects are one entry, however many.
import { propertyLabel } from "@/i18n";
import type { Dict } from "@/i18n/en";
import type { DocType } from "./api";
import { formatPeriod, ordered, type PeriodFilter } from "./period";
import type { Filters } from "./timeline";
import { TIMELINE_TYPES } from "./timelineFilters";

export type ActiveKind = "period" | "place" | "kind" | "date" | "tag" | "title" | "hidden";

/** One entry of a filter row: the Timeline's kinds, or the Map's (`mapActive`). */
export interface ActiveFilter<K extends string = ActiveKind> {
  /** Its own in the row, whatever the others are. */
  key: string;
  kind: K;
  /** What it filters by: a Place's id, a kind, a Property name, a Tag; "" for the kinds there is one of. */
  value: string;
  text: string;
}

/** Every active filter, written out. `titleOf` is a document's title, by id; `number` writes a count. */
export function activeFilters(
  f: Filters,
  pf: PeriodFilter,
  titleOf: (id: string) => string | undefined,
  t: Dict,
  number: (n: number) => string,
): ActiveFilter[] {
  const entry = (kind: ActiveKind, value: string, text: string): ActiveFilter => ({ key: `${kind}:${value}`, kind, value, text });
  const period = ordered(pf.period);
  const search = f.search.trim();
  const kinds = [
    ...TIMELINE_TYPES.filter((ty) => f.hiddenTypes.includes(ty)),
    ...f.hiddenTypes.filter((ty) => !TIMELINE_TYPES.includes(ty)),
  ];
  return [
    ...(period ? [entry("period", "", formatPeriod(period, { bce: t.bce, ce: t.ce }))] : []),
    ...pf.places.map((id) => entry("place", id, titleOf(id) ?? id)),
    ...kinds.map((ty) => entry("kind", ty, t.tl_active_kind(t.types_plural[ty] ?? ty))),
    ...f.props.map((name) => entry("date", name, propertyLabel(name, t))),
    ...pf.tags.map((tag) => entry("tag", tag, tag)),
    ...(search ? [entry("title", "", t.tl_active_title(search))] : []),
    ...(f.hiddenLanes.length > 0 ? [entry("hidden", "", t.tl_active_hidden(number(f.hiddenLanes.length), f.hiddenLanes.length))] : []),
  ];
}

/** The Timeline's own filters without this entry; the same object when it is none of theirs. */
export function dropFromFilters(f: Filters, e: ActiveFilter): Filters {
  switch (e.kind) {
    case "kind":
      return { ...f, hiddenTypes: f.hiddenTypes.filter((ty: DocType) => ty !== e.value) };
    case "date":
      return { ...f, props: f.props.filter((p) => p !== e.value) };
    case "title":
      return { ...f, search: "" };
    case "hidden":
      return { ...f, hiddenLanes: [] };
    default:
      return f;
  }
}

/** The filter shared by the Timeline and the Map without this entry; the same object when it is none of its. */
export function dropFromPeriod(pf: PeriodFilter, e: ActiveFilter<string>): PeriodFilter {
  switch (e.kind) {
    case "period":
      return { ...pf, period: null };
    case "place":
      return { ...pf, places: pf.places.filter((id) => id !== e.value) };
    case "tag":
      return { ...pf, tags: pf.tags.filter((tag) => tag !== e.value) };
    default:
      return pf;
  }
}

/**
 * Where the focus goes once the entry `key` is removed: the next entry's key,
 * or null for the button the removed one belongs to.
 */
export function focusAfter(entries: ActiveFilter<string>[], key: string): string | null {
  const i = entries.findIndex((e) => e.key === key);
  return entries[i + 1]?.key ?? null;
}
