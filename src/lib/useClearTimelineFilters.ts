// The Timeline's Clear filters (PLAN §53): its own filters, and the Period,
// Places and Tags shared with the Map. One for the filter row and the empty
// state.
import { NO_PERIOD_FILTER } from "./period";
import { useStore } from "./store";
import { clearFilters } from "./timeline";

export function useClearTimelineFilters(): () => void {
  const s = useStore();
  return () => {
    s.setTimelineFilters(clearFilters);
    s.setPeriodFilter(NO_PERIOD_FILTER);
  };
}
