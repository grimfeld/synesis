// The Map's Clear filters (spec #533): its own filters, and the Period,
// Places and Tags shared with the Timeline. The Journeys drawn and the
// colours stay: they hide nothing. One for the filter row and the empty state.
import { clearMapFilters } from "./mapActive";
import { NO_PERIOD_FILTER } from "./period";
import { useStore } from "./store";

export function useClearMapFilters(): () => void {
  const s = useStore();
  return () => {
    s.setMapFilters(clearMapFilters(s.mapFilters));
    s.setPeriodFilter(NO_PERIOD_FILTER);
  };
}
