// What a Timeline card shows (spec #628): its filters' match
// (`dashboardTimelineMatch`), worked out by the card from the Dashboard's one
// read (`timelineCardData`), with the Tags its chosen Tags reach. Null until
// everything it is worked out from is read.
import { useMemo } from "react";
import { dashboardTimelineMatch, type DashboardTimelineFilters, type DashboardTimelineMatch } from "@/lib/dashboardTimeline";
import type { TimelineData } from "@/lib/timelineData";
import { useStore } from "@/lib/store";
import { useTagsByDoc } from "@/lib/useTagsByDoc";

const NO_TAGS: never[] = [];

export function useTimelineCardMatch(filters: DashboardTimelineFilters, data: TimelineData | null): DashboardTimelineMatch | null {
  const s = useStore();
  const tagsByDoc = useTagsByDoc(filters.tags, data?.docTags ?? NO_TAGS);
  return useMemo(() => {
    if (!data) return null;
    return dashboardTimelineMatch({
      filters,
      rows: data.rows,
      links: data.links,
      characters: data.characters,
      docs: s.docs,
      placeTies: data.placeTies,
      members: data.members,
      tagsByDoc,
    });
  }, [filters, data, s.docs, tagsByDoc]);
}
