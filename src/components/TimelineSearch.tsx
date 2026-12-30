// The Timeline's search (PLAN §53): it goes to a Subject or an Event and hides
// nothing. Its list (the shared `SearchList`) is every match by title
// (`searchTimeline`), each with its kind, its Dates as written, and whether
// the Timeline leaves it out; choosing one picks it, or opens its Hub when
// nothing can be drawn. Last, "Show only matches for '…'" sets the title filter.
import { useCallback, useMemo } from "react";
import type { DatedProperty, DocSummary } from "@/lib/api";
import type { Lane } from "@/lib/timeline";
import { openInTimeline } from "@/lib/timelineFilters";
import type { TimelinePick } from "@/lib/timelinePick";
import { matchFacts, searchTimeline, timelineFacts } from "@/lib/timelineSearch";
import { focusHubOnOpen } from "@/lib/hubFocus";
import { useStore } from "@/lib/store";
import { useT } from "@/i18n";
import { SearchList, type SearchOption } from "@/components/SearchList";

export function TimelineSearch({
  rows,
  lanes,
  matched,
  hiddenLanes,
  loaded,
  wide = false,
  onPick,
  onShowOnly,
}: {
  /** Every Date row, unfiltered. */
  rows: DatedProperty[];
  /** The Lanes with no filter: what the Timeline can draw. */
  lanes: Lane[];
  /** The Lanes the filters leave, before "only what's on screen". */
  matched: Lane[];
  hiddenLanes: string[];
  /** The Dates are read: until then no match can say what it has. */
  loaded: boolean;
  /** The box takes the row's width (a phone's row). */
  wide?: boolean;
  /** Pick this and move to its years, the focus on what it opens. */
  onPick: (pick: TimelinePick) => void;
  /** Set the title filter. */
  onShowOnly: (text: string) => void;
}) {
  const s = useStore();
  const t = useT();
  const facts = useMemo(
    () => timelineFacts({ rows, lanes, matched, hiddenLanes }),
    [rows, lanes, matched, hiddenLanes],
  );
  const find = useCallback((q: string) => searchTimeline(s.docs, q), [s.docs]);
  const describe = (doc: DocSummary): SearchOption => {
    const { state, dates: own } = matchFacts(doc, facts);
    const dates = own.length > 0 ? own.join(" · ") : state === "undrawn" ? null : t.tl_search_by_events;
    const note =
      state === "undrawn"
        ? t.tl_search_undrawn
        : state === "hidden"
          ? t.tl_search_hidden
          : state === "filtered"
            ? t.tl_search_filtered
            : null;
    return { doc, detail: `${t.types[doc.type] ?? doc.type}${dates ? ` · ${dates}` : ""}`, note, state };
  };
  const choose = (doc: DocSummary) => {
    if (matchFacts(doc, facts).state !== "undrawn") return onPick(openInTimeline(doc).pick);
    focusHubOnOpen(doc.id);
    s.openDoc(doc.id);
  };

  return (
    <SearchList
      testid="tl-search"
      words={{
        placeholder: t.tl_search,
        label: t.tl_search_label,
        none: t.tl_search_none,
        more: t.tl_search_more,
        only: t.tl_search_only,
      }}
      find={find}
      describe={describe}
      loaded={loaded}
      wide={wide}
      onChoose={choose}
      onShowOnly={onShowOnly}
    />
  );
}
